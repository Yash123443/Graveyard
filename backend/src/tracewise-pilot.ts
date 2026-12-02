/**
 * tracewise-pilot.ts — one narrow pilot: build and test the pinned TRACEWISE commit from a
 * trusted, operator-prepared local seed image (scripts/prepare-tracewise-image.ps1).
 *
 * What it does
 *  - Accepts only the exact repository URL and commit exported below.
 *  - Takes the operator's seed image as an immutable `sha256:<64 hex>` image ID. It never pulls.
 *    `docker image inspect` must return that same ID, the OCI `source` and `revision` labels for
 *    this repository and commit, and no declared image volumes. The seed holds the checkout and
 *    its dependencies at /opt/tracewise. No network, git or registry access happens here.
 *  - Runs two disposable containers, one per stage ("build", then "test"). Each is created first,
 *    its configuration is read back with `docker inspect` and compared with the intent, and only
 *    then started. Settings: network none, fixed non-root uid:gid 1000:1000, all capabilities
 *    dropped, no-new-privileges, read-only root filesystem, memory/swap/cpu/pids limits, bounded
 *    log size, no binds and no volumes. The only writable places are two size-bounded tmpfs
 *    mounts: /work (exec; the stage copies the checkout there) and /tmp (noexec).
 *  - Removes each container after it exits, times out or is aborted, only if its labels and name
 *    match this execution, and proves absence with `docker inspect` plus a label query.
 *  - Measures each stage by its real exit code. The result is recorded only after both cleanups
 *    are confirmed. It is verdict "verified" when both exit 0 and "repository-failing" when a
 *    stage exits with a positive code. Timeouts, aborts, signals, Docker errors, isolation
 *    mismatches and reserved internal exit codes are infrastructure failures, never verdicts.
 *  - Never proposes, applies or claims a patch.
 *
 * It uses the ProcessExecutor from docker-sandbox.ts (docker argument arrays, no shell on the
 * host). The only shell is the fixed `sh -c` text inside the disposable container below; no
 * caller value is interpolated into it.
 *
 * The test container does not see the build container's output. It runs the build again silently
 * before the tests, so a test script that needs build output still works. The reported test
 * result is the exit code of the test command only.
 *
 * @module tracewise-pilot
 */

import type { ProcessExecutor, ProcessResult } from "./docker-sandbox.js";
import type { CleanupProof, RunContext, RunOutcome } from "./runner.js";

// ---------------------------------------------------------------------------
// Fixed identity
// ---------------------------------------------------------------------------

export const TRACEWISE_REPO_URL = "https://github.com/Yash123443/TRACEWISE";
export const TRACEWISE_COMMIT_SHA = "76a170d2415cc2bab41874d2781a5b237266d7eb";
export const TRACEWISE_RUN_MODE = "tracewise-pilot";

export type TracewiseStageName = "build" | "test";

export const LABEL_PILOT = "graveyard.pilot";
export const LABEL_PILOT_STAGE = "graveyard.pilot-stage";
const LABEL_MANAGED = "graveyard.managed";
const LABEL_EXECUTION = "graveyard.execution-id";
const OCI_SOURCE = "org.opencontainers.image.source";
const OCI_REVISION = "org.opencontainers.image.revision";

const CHECKOUT_DIR = "/opt/tracewise";
const WORK_DIR = "/work";
const UID_GID = "1000:1000";
const LOG_DRIVER = "json-file";
const LOG_MAX_SIZE = "64k";
const LOG_MAX_FILE = "1";

/** Exit codes the fixed shell wrapper uses for its own failures. They are never repository results. */
const EXIT_COPY_FAILED = 96;
const EXIT_PREBUILD_FAILED = 97;
/** Exit codes 1..125 come from the command; 126, 127 and 128+ (signals, OOM kill) are not trusted. */
const MAX_COMMAND_EXIT = 125;

const SEED_IMAGE_ID_RE = /^sha256:[0-9a-f]{64}$/;
const EXECUTION_ID_RE = /^[A-Za-z0-9][A-Za-z0-9-]{0,100}:[0-9]{1,6}$/;
const MAX_REASON = 300;
const OUTPUT_TAIL_CHARS = 2_000;
const CONTROL_OUTPUT_BYTES = 256 * 1024;

export interface TracewiseLimits {
  memoryMb: number;
  cpus: number;
  pids: number;
  /** Size of the exec tmpfs at /work that receives the checkout copy. */
  workTmpfsMb: number;
  /** Size of the noexec tmpfs at /tmp (HOME and npm cache). */
  tmpTmpfsMb: number;
  stageTimeoutMs: number;
  controlTimeoutMs: number;
  maxOutputBytes: number;
}

export const TRACEWISE_LIMITS: Readonly<TracewiseLimits> = Object.freeze({
  memoryMb: 2048,
  cpus: 1,
  pids: 256,
  workTmpfsMb: 512,
  tmpTmpfsMb: 128,
  stageTimeoutMs: 240_000,
  controlTimeoutMs: 15_000,
  maxOutputBytes: 64 * 1024,
});

export interface TracewisePilotOptions {
  /** Trusted operator seed image as an immutable ID, `sha256:` plus 64 lowercase hex digits. */
  seedImageId: string;
  limits?: Partial<TracewiseLimits>;
  /** Default "docker". */
  dockerBinary?: string;
}

/** What runTracewisePilot returns: the runner outcome plus the proof for every container it created. */
export type TracewisePilotOutcome = RunOutcome & { cleanup: readonly CleanupProof[] };

const clip = (s: string): string => (s.length > MAX_REASON ? `${s.slice(0, MAX_REASON)}…` : s);

// ---------------------------------------------------------------------------
// Fixed in-container commands
// ---------------------------------------------------------------------------

const COPY_STEP = `cp -a ${CHECKOUT_DIR}/. ${WORK_DIR}/ || exit ${EXIT_COPY_FAILED}; cd ${WORK_DIR} || exit ${EXIT_COPY_FAILED};`;

const STAGE_ARGV: Readonly<Record<TracewiseStageName, readonly string[]>> = {
  build: ["sh", "-c", `${COPY_STEP} exec npm run build --ignore-scripts`],
  test: [
    "sh",
    "-c",
    `${COPY_STEP} (npm run build --ignore-scripts >/dev/null 2>&1) || exit ${EXIT_PREBUILD_FAILED}; exec npm run test --ignore-scripts`,
  ],
};

const STAGE_ENV: readonly string[] = ["HOME=/tmp", "npm_config_cache=/tmp/npm-cache", "CI=1", "NO_COLOR=1"];

// ---------------------------------------------------------------------------
// Names and labels
// ---------------------------------------------------------------------------

/** Container name for one stage of one execution. "_" cannot occur in the id, so names are injective. */
export function tracewiseContainerName(executionId: string, stage: TracewiseStageName): string {
  if (!EXECUTION_ID_RE.test(executionId)) throw new Error("invalid execution id");
  return `graveyard-tw-${executionId.replace(":", "_")}-${stage}`;
}

const STAGES: readonly TracewiseStageName[] = ["build", "test"];

// ---------------------------------------------------------------------------
// Docker helpers
// ---------------------------------------------------------------------------

function obj(v: unknown): Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

function isEmpty(v: unknown): boolean {
  if (v === null || v === undefined) return true;
  if (Array.isArray(v)) return v.length === 0;
  return typeof v === "object" && Object.keys(v as object).length === 0;
}

function sameArray(actual: unknown, expected: readonly string[]): boolean {
  return Array.isArray(actual) && actual.length === expected.length && actual.every((x, i) => x === expected[i]);
}

type InspectState =
  | { state: "absent" }
  | { state: "present"; info: Record<string, unknown> }
  | { state: "error"; reason: string };

interface Settings {
  docker: string;
  limits: TracewiseLimits;
  executor: ProcessExecutor;
}

function checkLimits(partial: Partial<TracewiseLimits> | undefined): TracewiseLimits {
  const l: TracewiseLimits = { ...TRACEWISE_LIMITS, ...(partial ?? {}) };
  const ranges: Record<keyof TracewiseLimits, [number, number]> = {
    memoryMb: [256, 4096],
    cpus: [0.25, 4],
    pids: [32, 1024],
    workTmpfsMb: [64, 2048],
    tmpTmpfsMb: [16, 512],
    stageTimeoutMs: [5_000, 600_000],
    controlTimeoutMs: [1_000, 60_000],
    maxOutputBytes: [1_024, 256 * 1024],
  };
  for (const key of Object.keys(ranges) as Array<keyof TracewiseLimits>) {
    const [lo, hi] = ranges[key];
    const v = l[key];
    if (typeof v !== "number" || !Number.isFinite(v) || v < lo || v > hi) {
      throw new Error(`limit ${key} must be a number between ${lo} and ${hi}`);
    }
  }
  if (!Number.isInteger(l.memoryMb) || !Number.isInteger(l.pids) || !Number.isInteger(l.workTmpfsMb) || !Number.isInteger(l.tmpTmpfsMb)) {
    throw new Error("memoryMb, pids and tmpfs sizes must be integers");
  }
  return l;
}

function control(s: Settings, args: readonly string[]): Promise<ProcessResult> {
  return s.executor(s.docker, args, { timeoutMs: s.limits.controlTimeoutMs, maxOutputBytes: CONTROL_OUTPUT_BYTES });
}

async function inspectContainer(s: Settings, name: string): Promise<InspectState> {
  const r = await control(s, ["inspect", "--type", "container", name]);
  if (r.timedOut || r.truncated) return { state: "error", reason: "inspect timed out or output too large" };
  if (r.exitCode === 0) {
    try {
      const parsed: unknown = JSON.parse(r.stdout);
      if (Array.isArray(parsed) && parsed.length === 1 && typeof parsed[0] === "object" && parsed[0] !== null) {
        return { state: "present", info: parsed[0] as Record<string, unknown> };
      }
    } catch { /* fall through */ }
    return { state: "error", reason: "unparsable inspect output" };
  }
  if (/no such (object|container)/i.test(r.stderr)) return { state: "absent" };
  return { state: "error", reason: clip(r.stderr.trim() || "inspect failed") };
}

function ownedBy(info: Record<string, unknown>, executionId: string, stage: TracewiseStageName): boolean {
  const labels = obj(obj(info["Config"])["Labels"]);
  return (
    labels[LABEL_MANAGED] === "true" &&
    labels[LABEL_PILOT] === "tracewise" &&
    labels[LABEL_EXECUTION] === executionId &&
    labels[LABEL_PILOT_STAGE] === stage
  );
}

/** Removes the named container if (and only if) it carries this execution's labels, then proves absence. */
async function cleanupStage(s: Settings, executionId: string, stage: TracewiseStageName): Promise<CleanupProof> {
  const fail = (reason: string): CleanupProof => ({ confirmed: false, reason: clip(reason) });
  if (!EXECUTION_ID_RE.test(executionId)) return fail("invalid execution id; cleanup not attempted");
  const name = tracewiseContainerName(executionId, stage);
  try {
    const before = await inspectContainer(s, name);
    if (before.state === "error") return fail(`inspect failed: ${before.reason}`);
    if (before.state === "present") {
      if (!ownedBy(before.info, executionId, stage)) {
        return fail("container with this name lacks this pilot's labels; refusing to remove it");
      }
      // The rm result is not trusted; the inspect below is the proof.
      await control(s, ["rm", "--force", "--volumes", name]);
      const after = await inspectContainer(s, name);
      if (after.state === "error") return fail(`inspect after removal failed: ${after.reason}`);
      if (after.state === "present") return fail("container still present after removal");
    }
    const ps = await control(s, [
      "ps", "--all", "--quiet", "--no-trunc",
      "--filter", `label=${LABEL_EXECUTION}=${executionId}`,
      "--filter", `label=${LABEL_PILOT_STAGE}=${stage}`,
    ]);
    if (ps.exitCode !== 0 || ps.timedOut || ps.truncated) return fail("label query failed");
    if (ps.stdout.trim() !== "") return fail("a container with this execution label still exists");
    return {
      confirmed: true,
      executionId,
      evidence: `docker inspect reports no container ${name}; label query for ${executionId} (${stage}) is empty`,
    };
  } catch {
    return fail("docker cleanup command could not be run");
  }
}

/**
 * Idempotent cleanup of both stage containers for an execution, for recovery by another process.
 * Confirmed only when both stages are proven absent. Never throws.
 */
export async function cleanupTracewisePilot(
  executor: ProcessExecutor,
  executionId: string,
  dockerBinary = "docker",
): Promise<CleanupProof> {
  if (!/^[A-Za-z0-9._-]{1,64}$/.test(dockerBinary)) return { confirmed: false, reason: "invalid docker binary" };
  const s: Settings = { docker: dockerBinary, limits: { ...TRACEWISE_LIMITS }, executor };
  const proofs: CleanupProof[] = [];
  for (const stage of STAGES) proofs.push(await cleanupStage(s, executionId, stage));
  const bad = proofs.find((p) => !p.confirmed);
  if (bad !== undefined) return bad;
  return {
    confirmed: true,
    executionId,
    evidence: proofs.map((p) => (p.confirmed ? p.evidence : "")).join("; "),
  };
}

// ---------------------------------------------------------------------------
// Seed image verification
// ---------------------------------------------------------------------------

/** Returns a reason when the seed image is not exactly what the operator promised, else null. */
async function verifySeedImage(s: Settings, imageId: string): Promise<string | null> {
  const r = await control(s, ["image", "inspect", imageId]);
  if (r.exitCode !== 0 || r.timedOut || r.truncated) return "seed image could not be inspected";
  let info: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(r.stdout);
    if (!Array.isArray(parsed) || parsed.length !== 1) return "seed image inspect output is unexpected";
    info = obj(parsed[0]);
  } catch {
    return "seed image inspect output is unparsable";
  }
  if (info["Id"] !== imageId) return "seed image ID does not match the configured immutable ID";
  const cfg = obj(info["Config"]);
  const labels = obj(cfg["Labels"]);
  if (labels[OCI_SOURCE] !== TRACEWISE_REPO_URL) return "seed image source label does not match the pinned repository";
  if (labels[OCI_REVISION] !== TRACEWISE_COMMIT_SHA) return "seed image revision label does not match the pinned commit";
  if (!isEmpty(cfg["Volumes"])) return "seed image declares volumes";
  return null;
}

// ---------------------------------------------------------------------------
// Container creation and isolation check
// ---------------------------------------------------------------------------

function tmpfsOptions(l: TracewiseLimits): { work: string; tmp: string } {
  return {
    work: `rw,exec,nosuid,nodev,size=${l.workTmpfsMb}m,uid=1000,gid=1000,mode=0755`,
    tmp: `rw,noexec,nosuid,nodev,size=${l.tmpTmpfsMb}m,mode=1777`,
  };
}

function createArgs(s: Settings, imageId: string, executionId: string, stage: TracewiseStageName): string[] {
  const l = s.limits;
  const t = tmpfsOptions(l);
  const args = [
    "create",
    "--name", tracewiseContainerName(executionId, stage),
    "--pull", "never",
    "--network", "none",
    "--user", UID_GID,
    "--cap-drop", "ALL",
    "--security-opt", "no-new-privileges",
    "--read-only",
    "--tmpfs", `${WORK_DIR}:${t.work}`,
    "--tmpfs", `/tmp:${t.tmp}`,
    "--shm-size", "16m",
    "--memory", `${l.memoryMb}m`,
    "--memory-swap", `${l.memoryMb}m`,
    "--cpus", String(l.cpus),
    "--pids-limit", String(l.pids),
    "--restart", "no",
    "--log-driver", LOG_DRIVER,
    "--log-opt", `max-size=${LOG_MAX_SIZE}`,
    "--log-opt", `max-file=${LOG_MAX_FILE}`,
    "--label", `${LABEL_MANAGED}=true`,
    "--label", `${LABEL_PILOT}=tracewise`,
    "--label", `${LABEL_EXECUTION}=${executionId}`,
    "--label", `${LABEL_PILOT_STAGE}=${stage}`,
    "--workdir", WORK_DIR,
    "--entrypoint", "",
  ];
  for (const e of STAGE_ENV) args.push("--env", e);
  args.push(imageId, ...STAGE_ARGV[stage]);
  return args;
}

function verifyIsolation(
  s: Settings,
  info: Record<string, unknown>,
  imageId: string,
  executionId: string,
  stage: TracewiseStageName,
): string[] {
  const v: string[] = [];
  const l = s.limits;
  const cfg = obj(info["Config"]);
  const host = obj(info["HostConfig"]);
  const labels = obj(cfg["Labels"]);

  if (info["Image"] !== imageId) v.push("image ID differs");
  if (cfg["User"] !== UID_GID) v.push("user is not the fixed non-root uid:gid");
  if (!sameArray(cfg["Cmd"], STAGE_ARGV[stage])) v.push("command differs");
  const ep = cfg["Entrypoint"];
  if (!(ep === null || ep === undefined || (Array.isArray(ep) && ep.every((e) => e === "")))) v.push("entrypoint was not cleared");
  if (!isEmpty(cfg["Volumes"])) v.push("container declares volumes");
  if (cfg["WorkingDir"] !== WORK_DIR) v.push("working directory differs");
  if (!ownedBy(info, executionId, stage)) v.push("identifying labels missing");
  if (labels[LABEL_PILOT] !== "tracewise") v.push("pilot label missing");

  if (host["NetworkMode"] !== "none") v.push("network is not none");
  if (host["Privileged"] !== false) v.push("privileged");
  if (host["ReadonlyRootfs"] !== true) v.push("root filesystem is writable");
  if (!sameArray(host["CapDrop"], ["ALL"])) v.push("capabilities not dropped");
  if (!isEmpty(host["CapAdd"])) v.push("capabilities added");
  const sec = host["SecurityOpt"];
  if (!Array.isArray(sec) || !sec.some((x) => x === "no-new-privileges" || x === "no-new-privileges=true")) {
    v.push("no-new-privileges missing");
  }
  const mem = l.memoryMb * 1024 * 1024;
  if (host["Memory"] !== mem || host["MemorySwap"] !== mem) v.push("memory limit differs");
  if (host["PidsLimit"] !== l.pids) v.push("pids limit differs");
  if (host["NanoCpus"] !== Math.round(l.cpus * 1e9)) v.push("cpu limit differs");
  if (host["PidMode"] === "host" || host["IpcMode"] === "host" || host["UTSMode"] === "host") v.push("host namespace shared");
  if (!isEmpty(host["Binds"])) v.push("unexpected binds");
  if (!isEmpty(host["Devices"])) v.push("devices attached");
  if (!isEmpty(host["VolumesFrom"])) v.push("volumes-from set");
  if (!isEmpty(host["PortBindings"])) v.push("published ports");

  const tmpfs = obj(host["Tmpfs"]);
  const keys = Object.keys(tmpfs);
  if (keys.length !== 2 || !keys.includes(WORK_DIR) || !keys.includes("/tmp")) {
    v.push("unexpected tmpfs mounts");
  } else {
    const check = (target: string, mustHave: readonly string[], mustNot: readonly string[]): void => {
      const raw = tmpfs[target];
      const opts = typeof raw === "string" ? raw.split(",").map((o) => o.trim()) : [];
      for (const need of mustHave) if (!opts.includes(need)) v.push(`tmpfs ${target} option ${need} missing`);
      for (const bad of mustNot) if (opts.includes(bad)) v.push(`tmpfs ${target} has a conflicting option`);
    };
    check(WORK_DIR, ["rw", "nosuid", "nodev", `size=${l.workTmpfsMb}m`, "uid=1000", "gid=1000"], ["noexec", "ro", "suid", "dev"]);
    check("/tmp", ["rw", "noexec", "nosuid", "nodev", `size=${l.tmpTmpfsMb}m`], ["exec", "ro", "suid", "dev"]);
  }

  const log = obj(host["LogConfig"]);
  const logCfg = obj(log["Config"]);
  const logKeys = Object.keys(logCfg).sort();
  if (
    log["Type"] !== LOG_DRIVER ||
    logKeys.length !== 2 || logKeys[0] !== "max-file" || logKeys[1] !== "max-size" ||
    logCfg["max-size"] !== LOG_MAX_SIZE || logCfg["max-file"] !== LOG_MAX_FILE
  ) {
    v.push("log config differs");
  }

  // Only tmpfs mounts at the two fixed targets may exist: no bind, no volume (so no image volume).
  const mounts = Array.isArray(info["Mounts"]) ? (info["Mounts"] as unknown[]) : [];
  for (const m of mounts) {
    const mo = obj(m);
    if (mo["Type"] !== "tmpfs" || (mo["Destination"] !== WORK_DIR && mo["Destination"] !== "/tmp")) {
      v.push("unexpected mount");
      break;
    }
  }
  return v;
}

// ---------------------------------------------------------------------------
// One stage
// ---------------------------------------------------------------------------

interface StageMeasured {
  kind: "measured";
  exitCode: number;
  durationMs: number;
  outputTail: string;
  truncated: boolean;
  testsPassed: number | null;
}
type StageRun =
  | StageMeasured
  | { kind: "aborted" }
  | { kind: "infrastructure"; reason: string };

function sanitizeTail(text: string): string {
  // eslint-disable-next-line no-control-regex
  const cleaned = text.replace(/[^\x09\x0A\x20-\x7E\u00A0-\uFFFF]/g, "");
  return cleaned.length > OUTPUT_TAIL_CHARS ? cleaned.slice(cleaned.length - OUTPUT_TAIL_CHARS) : cleaned;
}

async function runStageContainer(
  s: Settings,
  imageId: string,
  executionId: string,
  stage: TracewiseStageName,
  signal: AbortSignal,
): Promise<StageRun> {
  const name = tracewiseContainerName(executionId, stage);
  const started = Date.now();

  const created = await control(s, createArgs(s, imageId, executionId, stage));
  if (created.exitCode !== 0 || created.timedOut) {
    return { kind: "infrastructure", reason: clip(`docker create failed: ${created.stderr.trim()}`) };
  }
  const info = await inspectContainer(s, name);
  if (info.state !== "present") return { kind: "infrastructure", reason: "created container could not be inspected" };
  const violations = verifyIsolation(s, info.info, imageId, executionId, stage);
  if (violations.length > 0) {
    return { kind: "infrastructure", reason: clip(`isolation mismatch, container not started: ${violations.join("; ")}`) };
  }
  if (signal.aborted) return { kind: "aborted" };

  const run = await s.executor(s.docker, ["start", "--attach", name], {
    timeoutMs: s.limits.stageTimeoutMs,
    maxOutputBytes: s.limits.maxOutputBytes,
    signal,
  });
  if (run.aborted || signal.aborted) return { kind: "aborted" };
  if (run.timedOut) return { kind: "infrastructure", reason: `${stage} stage timed out` };
  if (run.exitCode === null) return { kind: "infrastructure", reason: "docker start ended without an exit code" };

  // Docker itself can exit nonzero without the command having run. Trust the code only if
  // inspect shows the container actually started, stopped and recorded this exit code.
  const after = await inspectContainer(s, name);
  if (after.state !== "present") return { kind: "infrastructure", reason: "container state could not be read after start" };
  const st = obj(after.info["State"]);
  const startedAt = st["StartedAt"];
  const neverStarted =
    typeof startedAt !== "string" || startedAt === "" || startedAt.startsWith("0001-01-01") || st["Status"] === "created";
  if (
    neverStarted ||
    (typeof st["Error"] === "string" && st["Error"] !== "") ||
    st["Running"] !== false ||
    st["OOMKilled"] === true ||
    st["ExitCode"] !== run.exitCode
  ) {
    return { kind: "infrastructure", reason: `${stage} container did not run to a recorded completion` };
  }
  return {
    kind: "measured",
    exitCode: run.exitCode,
    durationMs: Date.now() - started,
    outputTail: sanitizeTail(`${run.stdout}${run.stderr === "" ? "" : `\n${run.stderr}`}`),
    truncated: run.truncated,
    testsPassed: stage === "test" && !run.truncated
      ? Number(/^\s*Tests\s+(\d+) passed\b/m.exec(run.stdout.replace(/\x1b\[[0-9;]*m/g, ""))?.[1] ?? 0) || null
      : null,
  };
}

/** True when the exit code is a real result of the npm command (not Docker, the wrapper, or a signal). */
function isCommandExit(code: number): boolean {
  return code >= 0 && code <= MAX_COMMAND_EXIT && code !== EXIT_COPY_FAILED && code !== EXIT_PREBUILD_FAILED;
}

function stageRecord(stage: TracewiseStageName, m: StageMeasured): Record<string, unknown> {
  return {
    stage,
    status: m.exitCode === 0 ? "passed" : "failed",
    exitCode: m.exitCode,
    durationMs: m.durationMs,
    outputTail: m.outputTail,
    outputTruncated: m.truncated,
  };
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

/**
 * Runs the build and test stages for the pinned TRACEWISE commit and records one result through
 * ctx.report. Never throws. Returns "completed" only after the result was recorded and both
 * containers were proven removed.
 */
export async function runTracewisePilot(
  executor: ProcessExecutor,
  ctx: RunContext,
  options: TracewisePilotOptions,
): Promise<TracewisePilotOutcome> {
  const proofs: CleanupProof[] = [];
  const unavailable = (reason: string): TracewisePilotOutcome => ({
    kind: "infrastructure-unavailable",
    reason: clip(reason),
    cleanup: proofs,
  });

  let s: Settings;
  try {
    const docker = options.dockerBinary ?? "docker";
    if (!/^[A-Za-z0-9._-]{1,64}$/.test(docker)) return unavailable("invalid docker binary");
    s = { docker, limits: checkLimits(options.limits), executor };
  } catch (e) {
    return unavailable(e instanceof Error ? e.message : "invalid options");
  }

  if (typeof options.seedImageId !== "string" || !SEED_IMAGE_ID_RE.test(options.seedImageId)) {
    return unavailable("seed image must be an immutable sha256 image ID");
  }
  if (ctx.repoUrl !== TRACEWISE_REPO_URL) return unavailable("repository is not the pinned TRACEWISE pilot repository");
  if (!EXECUTION_ID_RE.test(ctx.executionId)) return unavailable("invalid execution id");
  const report = ctx.report;
  if (report === undefined) return unavailable("no progress channel; the pilot refuses to run without one");
  if (ctx.signal.aborted) return { kind: "aborted", cleanup: proofs };
  const imageId = options.seedImageId;
  const executionId = ctx.executionId;

  try {
    const v = await control(s, ["version", "--format", "{{.Server.Version}}"]);
    if (v.exitCode !== 0 || v.timedOut || v.stdout.trim() === "") return unavailable("docker daemon is not available");
    const bad = await verifySeedImage(s, imageId);
    if (bad !== null) return unavailable(bad);
  } catch {
    return unavailable("docker CLI could not be run");
  }

  const measured: Partial<Record<TracewiseStageName, StageMeasured>> = {};
  let failure: { kind: "aborted" } | { kind: "infrastructure"; reason: string } | null = null;

  for (const stage of STAGES) {
    if (stage === "test" && measured.build !== undefined && measured.build.exitCode !== 0) break;
    if (!report.stage(stage === "build" ? "building" : "testing", `Running ${stage} in a disposable container`)) {
      failure = { kind: "aborted" };
      break;
    }
    let run: StageRun;
    try {
      run = await runStageContainer(s, imageId, executionId, stage, ctx.signal);
    } catch {
      run = { kind: "infrastructure", reason: "docker command could not be run" };
    }
    // A container may exist from here on, so cleanup is always attempted before anything else.
    const proof = await cleanupStage(s, executionId, stage);
    proofs.push(proof);
    if (!proof.confirmed) return unavailable(`cleanup of the ${stage} container is not confirmed: ${proof.reason}`);
    if (run.kind === "aborted") { failure = run; break; }
    if (run.kind === "infrastructure") { failure = run; break; }
    if (!isCommandExit(run.exitCode)) {
      failure = { kind: "infrastructure", reason: `${stage} stage ended with an untrusted exit code (${run.exitCode})` };
      break;
    }
    measured[stage] = run;
  }

  if (failure !== null) {
    if (failure.kind === "aborted") return { kind: "aborted", cleanup: proofs };
    return unavailable(failure.reason);
  }
  const build = measured.build;
  const test = measured.test;
  if (build === undefined) return unavailable("build stage produced no measurement");
  if (build.exitCode === 0 && test === undefined) return unavailable("test stage produced no measurement");

  if (!report.stage("verifying", "Recording measured build and test results")) return { kind: "aborted", cleanup: proofs };

  const passed = build.exitCode === 0 && test !== undefined && test.exitCode === 0;
  const payload: Record<string, unknown> = {
    verdict: passed ? "verified" : "repository-failing",
    sourceKind: "github-pinned",
    runMode: TRACEWISE_RUN_MODE,
    repoUrl: TRACEWISE_REPO_URL,
    commit: TRACEWISE_COMMIT_SHA,
    seedImageId: imageId,
    source: { repoUrl: TRACEWISE_REPO_URL, commit: TRACEWISE_COMMIT_SHA },
    pipeline: { stages: [
      stageRecord("build", build),
      test === undefined ? { stage: "test", status: "skipped" } : stageRecord("test", test),
    ] },
    testsPassed: test?.testsPassed ?? null,
    repair: { proposed: false, patchApplied: false, verified: false },
    notes: [
      "Measured exit codes of npm run build and npm run test in disposable network-none containers from the operator seed image.",
      "No patch was proposed or applied; the original checkout was not modified.",
    ],
  };
  if (!report.result(payload)) return { kind: "aborted", cleanup: proofs };
  return { kind: "completed", cleanup: proofs };
}
