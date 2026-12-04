/**
 * npm-nested.test.ts — focused regressions for project detection and the root + child npm layout
 * (`postinstall: npm --prefix <dir> install`, the TRACEWISE shape): the pure detector, the nested
 * policy (happy path, empty root, missing or unsafe child lock, unsupported setups), the in-container
 * driver with a fake process runner, the host pipeline's pre-flight refusals, the multi-acquisition
 * gate, the snapshot binding, and the runner wiring and cleanup through GithubJobRunner with fakes.
 *
 * No Docker, no network, no git, no npm and no repository code runs here. Written without running the
 * compiler or this file; it shows nothing about the real flow against Docker or GitHub.
 */

import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildGitArchiveTar } from "../archive-handoff.js";
import { createRunDir } from "../fixture-workspace.js";
import type { ProcessOutcome, ProcessRunner, ProcessSpec, StageResult as DriverStage } from "../fixture-pipeline-driver.js";
import type { ControlledPipelineResult, PipelineRequest } from "../controlled-pipeline.js";
import type { ProcessExecutor } from "../docker-sandbox.js";
import type { AcquisitionResult, HandoffInfo } from "../git-acquisition.js";
import type { RootFiles } from "../github-analysis.js";
import { GithubJobRunner, deriveNestedRegistryExecutionId, type GitLike, type NpmScriptsOptions, type RegistryLike } from "../github-runner.js";
import type { RegistryAcquisitionRequest, RegistryAcquisitionResult } from "../npm-registry-acquisition.js";
import {
  SCRIPTS_INSTALL_MANIFEST_NAME,
  SCRIPTS_NESTED_MANIFEST_NAME,
  SCRIPTS_NESTED_PLAN_NAME,
  encodeNestedInstallPlan,
  parseNestedInstallPlan,
  runScriptsPipeline,
} from "../npm-scripts-driver.js";
import { NpmScriptsPipeline, type NestedPipelineOptions } from "../npm-scripts-pipeline.js";
import { planNpmScripts, sanitizeManifest, type ScriptsPlan } from "../npm-scripts-policy.js";
import { planScriptsProject } from "../npm-nested-policy.js";
import { collectLayoutPaths, detectProject, parseNestedInstallHook } from "../project-detect.js";
import { runAcquisitionsThenOffline } from "../registry-pipeline.js";
import { exportSnapshot, type BytesExecutor } from "../npm-scripts-snapshot.js";
import type { CleanupProof, JobRunner, RunContext } from "../runner.js";
import { lockEntry, operatorDoc, textsOf, type OperatorDoc } from "./operator-fixture-helpers.js";

const REPO = "https://github.com/o/r";
const COMMIT = "a".repeat(40);
const SNAPSHOT_NAME = "src-0123456789ab";
const HOOK = "npm --prefix Frontend install";

let tmp: string;
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "graveyard-npm-nested-"));
});
afterEach(() => {
  rmSync(tmp, { recursive: true, force: true, maxRetries: 3 });
});

const okProof = (executionId: string): CleanupProof => ({ confirmed: true, executionId, evidence: "fake docker: nothing carries this id" });
const codesOf = (plan: ScriptsPlan): string[] => (plan.ok ? [] : plan.findings.map((f) => f.code));

/** Root: alpha -> beta -> gamma (3 packages), build/test scripts and the TRACEWISE-shaped hook. */
function rootDoc(extraScripts: Record<string, unknown> = {}): OperatorDoc {
  const d = operatorDoc();
  d.pkg["scripts"] = { build: "node build.js", test: "node --test", postinstall: HOOK, ...extraScripts };
  return d;
}

/** Child "frontend": delta -> epsilon (2 packages). No scripts needed. */
function childDoc(): OperatorDoc {
  const name = "frontend";
  const version = "0.0.0";
  const deps = { delta: "^1.0.0" };
  return {
    pkg: { name, version, private: true, type: "module", scripts: { build: "node build.js" }, dependencies: { ...deps } },
    lock: {
      name,
      version,
      lockfileVersion: 3,
      requires: true,
      packages: {
        "": { name, version, dependencies: { ...deps } },
        "node_modules/delta": lockEntry("delta", "1.0.0", { dependencies: { epsilon: "^2.0.0" } }),
        "node_modules/epsilon": lockEntry("epsilon", "2.0.0"),
      },
    },
  };
}

/** A root with nothing to install: no dependencies, a lock with only its root entry. */
function emptyRootDoc(): OperatorDoc {
  const name = "tracewise-like";
  const version = "1.0.0";
  return {
    pkg: { name, version, private: true, scripts: { build: "npm --prefix Frontend run build", test: "node --test", postinstall: HOOK } },
    lock: { name, version, lockfileVersion: 3, requires: true, packages: { "": { name, version } } },
  };
}

function nestedFiles(root: OperatorDoc = rootDoc(), child: OperatorDoc | null = childDoc(), extra: Partial<RootFiles> = {}): RootFiles {
  const r = textsOf(root);
  const c = child === null ? null : textsOf(child);
  return {
    packageJson: r.packageJson,
    packageLock: r.packageLock,
    buildMjs: null,
    testMjs: null,
    unusable: [],
    nestedNpm: {
      directory: "Frontend",
      command: HOOK,
      hasManifest: c !== null,
      hasLockfile: c !== null,
      packageJson: c?.packageJson ?? null,
      packageLock: c?.packageLock ?? null,
      unusable: [],
    },
    ...extra,
  };
}

const layoutOf = (...paths: string[]): { paths: string[]; truncated: boolean } => ({ paths: paths.sort(), truncated: false });

// ---------------------------------------------------------------------------
// Detection
// ---------------------------------------------------------------------------

describe("project detection", () => {
  it("recognizes exactly the bounded nested install hook and nothing looser", () => {
    assert.deepEqual(parseNestedInstallHook(HOOK), { directory: "Frontend", verb: "install", command: HOOK });
    assert.equal(parseNestedInstallHook("npm --prefix ./web ci")?.directory, "web");
    for (const bad of [
      `${HOOK} && curl x`,
      ` ${HOOK}`,
      `${HOOK} `,
      "npm --prefix ../x install",
      "npm --prefix a/b install",
      "npm --prefix node_modules install",
      "npm --prefix Frontend install --unsafe-perm",
      "npm --prefix Frontend run build",
      "pnpm --dir Frontend install",
      "npm install",
    ]) {
      assert.equal(parseNestedInstallHook(bad), null, bad);
    }
  });

  it("collects only root and first-level marker files from a validated tree listing", () => {
    const rec = (path: string, mode = "100644", type = "blob"): string => `${mode} ${type} ${"1".repeat(40)}      10\t${path}`;
    const listing = [
      rec("package.json"), rec("package-lock.json"), rec("Frontend/package.json"), rec("Frontend/pnpm-lock.yaml"),
      rec("a/b/package.json"), rec("node_modules/x/package.json"), rec("src/index.js"), rec("App.sln"), rec("go.mod"),
    ].join("\0");
    assert.deepEqual(collectLayoutPaths(`${listing}\0`).paths, [
      "App.sln", "Frontend/package.json", "Frontend/pnpm-lock.yaml", "go.mod", "package-lock.json", "package.json",
    ]);
  });

  it("reports pnpm, Yarn, workspaces and non-Node projects as unsupported with clear codes", () => {
    const pnpm = detectProject({ layout: layoutOf("package.json", "pnpm-lock.yaml"), packageJson: '{"name":"x"}' });
    assert.deepEqual(pnpm.unsupported.map((f) => f.code), ["pnpm-not-supported"]);
    assert.equal(pnpm.packages[0]?.manager, "pnpm");

    const berry = detectProject({ layout: layoutOf("package.json", "yarn.lock", ".yarnrc.yml"), packageJson: '{"name":"x"}' });
    assert.deepEqual(berry.unsupported.map((f) => f.code), ["yarn-not-supported"]);
    assert.equal(berry.packages[0]?.manager, "yarn-berry");

    const ws = detectProject({ layout: layoutOf("package.json", "package-lock.json"), packageJson: '{"workspaces":["packages/*"]}' });
    assert.deepEqual(ws.unsupported.map((f) => f.code), ["workspaces-not-supported"]);

    const py = detectProject({ layout: layoutOf("pyproject.toml", "requirements.txt"), packageJson: null });
    assert.deepEqual(py.unsupported.map((f) => f.code), ["non-node-project"]);
    assert.deepEqual(py.languages, ["python"]);

    const npm = detectProject({ layout: layoutOf("package.json", "package-lock.json"), packageJson: '{"scripts":{"build":"tsc","test":"vitest"}}' });
    assert.deepEqual(npm.unsupported, []);
    assert.deepEqual(npm.commands, { build: "tsc", test: "vitest" });
  });

  it("describes the nested hook and refuses a child without an npm lockfile", () => {
    const r = textsOf(rootDoc());
    const ok = detectProject({ layout: layoutOf("package.json", "package-lock.json", "Frontend/package.json", "Frontend/package-lock.json"), packageJson: r.packageJson });
    assert.equal(ok.nestedInstall?.directory, "Frontend");
    assert.deepEqual(ok.unsupported, []);
    const pnpmChild = detectProject({ layout: layoutOf("package.json", "package-lock.json", "Frontend/package.json", "Frontend/pnpm-lock.yaml"), packageJson: r.packageJson });
    assert.deepEqual(pnpmChild.unsupported.map((f) => f.code), ["nested-lockfile-not-npm"]);
    const noLock = detectProject({ layout: layoutOf("package.json", "package-lock.json", "Frontend/package.json"), packageJson: r.packageJson });
    assert.deepEqual(noLock.unsupported.map((f) => f.code), ["nested-lockfile-missing"]);
    const other = detectProject({ layout: layoutOf("package.json"), packageJson: '{"scripts":{"postinstall":"node setup.js"}}' });
    assert.deepEqual(other.unsupported.map((f) => f.code), ["install-hook-not-recognized"]);
  });
});

// ---------------------------------------------------------------------------
// Nested policy
// ---------------------------------------------------------------------------

describe("root + child npm policy", () => {
  const opts = { dependencyAcquisition: true };

  it("plans the root and the child independently and never keeps the hook", () => {
    const plan = planScriptsProject(nestedFiles(), opts);
    if (!plan.ok) return assert.fail(`expected acceptance: ${JSON.stringify(plan.findings)}`);
    assert.equal(plan.rootInstall, true);
    assert.equal(plan.expectedPackages, 3);
    assert.equal(plan.nested?.directory, "Frontend");
    assert.equal(plan.nested?.expectedPackages, 2);
    assert.equal(plan.nested?.hookCommand, HOOK);
    assert.equal(plan.sanitizedPackageJson.includes("postinstall"), false);
    assert.equal(plan.sanitizedPackageJson.includes("scripts"), false);
    assert.equal(plan.nested?.sanitizedPackageJson.includes("scripts"), false);
    assert.equal(plan.nested?.sanitizedPackageJson, sanitizeManifest(textsOf(childDoc()).packageJson));
    assert.equal(plan.buildScript, "node build.js");
  });

  it("accepts a root with nothing to install and reports rootInstall false", () => {
    const plan = planScriptsProject(nestedFiles(emptyRootDoc()), opts);
    if (!plan.ok) return assert.fail(`expected acceptance: ${JSON.stringify(plan.findings)}`);
    assert.equal(plan.rootInstall, false);
    assert.equal(plan.expectedPackages, 0);
    assert.equal(plan.nested?.expectedPackages, 2);
  });

  it("refuses a missing, unusable or unsafe child lock", () => {
    assert.deepEqual(codesOf(planScriptsProject(nestedFiles(rootDoc(), null), opts)), ["nested-install-unsupported"]);

    const unusable = nestedFiles();
    unusable.nestedNpm = { ...(unusable.nestedNpm as NonNullable<RootFiles["nestedNpm"]>), unusable: ["Frontend/package-lock.json"] };
    assert.deepEqual(codesOf(planScriptsProject(unusable, opts)), ["nested-install-unsupported"]);

    const git = childDoc();
    git.lock["packages"]["node_modules/epsilon"]["resolved"] = "git+https://github.com/x/epsilon.git";
    assert.ok(codesOf(planScriptsProject(nestedFiles(rootDoc(), git), opts)).every((c) => c === "nested-policy-rejected"));

    const native = childDoc();
    native.lock["packages"]["node_modules/epsilon"]["os"] = ["linux"];
    native.lock["packages"]["node_modules/epsilon"]["optional"] = true;
    const nativeCodes = codesOf(planScriptsProject(nestedFiles(rootDoc(), native), opts));
    assert.ok(nativeCodes.length > 0 && nativeCodes.every((c) => c === "nested-policy-rejected"));

    const many = childDoc();
    for (let i = 1; i <= 8; i += 1) {
      many.pkg["dependencies"][`pkg-${i}`] = "^1.0.0";
      many.lock["packages"][""]["dependencies"][`pkg-${i}`] = "^1.0.0";
      many.lock["packages"][`node_modules/pkg-${i}`] = lockEntry(`pkg-${i}`, "1.0.0");
    }
    assert.ok(codesOf(planScriptsProject(nestedFiles(rootDoc(), many), opts)).includes("nested-policy-rejected"), "the 8-package bound applies per directory");
  });

  it("refuses the child's own install scripts and pre/post hooks, and other root install hooks", () => {
    const childHook = childDoc();
    childHook.pkg["scripts"] = { postinstall: "node evil.js" };
    assert.ok(codesOf(planScriptsProject(nestedFiles(rootDoc(), childHook), opts)).includes("nested-policy-rejected"));

    const childPre = childDoc();
    childPre.pkg["scripts"] = { build: "vite build", prebuild: "node gen.js" };
    assert.deepEqual(codesOf(planScriptsProject(nestedFiles(rootDoc(), childPre), opts)), ["nested-policy-rejected"]);

    const rootPrepare = rootDoc({ prepare: "node x.js" });
    assert.ok(codesOf(planScriptsProject(nestedFiles(rootPrepare), opts)).includes("dependency-policy-rejected"));

    const rootPrebuild = rootDoc({ prebuild: "node x.js" });
    assert.ok(codesOf(planScriptsProject(nestedFiles(rootPrebuild), opts)).includes("lifecycle-hook-script"));
  });

  it("puts detection findings first when the layout shows an unsupported setup", () => {
    const files = nestedFiles(rootDoc(), childDoc(), {
      layout: layoutOf("package.json", "package-lock.json", "Frontend/package.json", "Frontend/package-lock.json", "Frontend/yarn.lock"),
    });
    // A package-lock.json is present, so the extra yarn.lock alone does not block.
    assert.equal(planScriptsProject(files, opts).ok, true);

    const pnpmRoot: RootFiles = {
      packageJson: textsOf(operatorDoc()).packageJson.replace('"private": true', '"private": true, "scripts": {"build": "x", "test": "y"}'),
      packageLock: null, buildMjs: null, testMjs: null, unusable: [], layout: layoutOf("package.json", "pnpm-lock.yaml"),
    };
    assert.deepEqual(codesOf(planScriptsProject(pnpmRoot, opts)), ["package-manager-not-supported", "no-package-lock"]);
  });

  it("is planNpmScripts unchanged without a recognized hook, and needs registry egress", () => {
    const single = operatorDoc();
    single.pkg["scripts"] = { build: "node build.js", test: "node --test" };
    const t = { ...textsOf(single), buildMjs: null, testMjs: null, unusable: [] };
    assert.deepEqual(planScriptsProject(t, opts), planNpmScripts(t, opts));
    assert.deepEqual(codesOf(planScriptsProject(nestedFiles(), { dependencyAcquisition: false })), ["dependency-acquisition-not-configured"]);
  });
});

// ---------------------------------------------------------------------------
// In-container driver
// ---------------------------------------------------------------------------

describe("npm scripts driver: root + child install", () => {
  const root = textsOf(rootDoc());
  const child = textsOf(childDoc());
  const rootSanitized = sanitizeManifest(root.packageJson);
  const childSanitized = sanitizeManifest(child.packageJson);

  function makeSource(plan: { rootInstall: boolean; root: number; nested: number }, rootTexts = root): { source: string; work: string } {
    const source = join(tmp, "fixture");
    const work = join(tmp, "work");
    mkdirSync(join(source, "Frontend", "src"), { recursive: true });
    mkdirSync(work, { recursive: true });
    const files: Record<string, string> = {
      "package.json": rootTexts.packageJson,
      "package-lock.json": rootTexts.packageLock,
      "Frontend/package.json": child.packageJson,
      "Frontend/package-lock.json": child.packageLock,
      "Frontend/src/App.test.js": "// original test\n",
      [SCRIPTS_INSTALL_MANIFEST_NAME]: sanitizeManifest(rootTexts.packageJson),
      [SCRIPTS_NESTED_MANIFEST_NAME]: childSanitized,
      [SCRIPTS_NESTED_PLAN_NAME]: encodeNestedInstallPlan({
        directory: "Frontend", rootInstall: plan.rootInstall, rootExpectedPackages: plan.root, nestedExpectedPackages: plan.nested,
      }),
    };
    for (const [rel, text] of Object.entries(files)) writeFileSync(join(source, ...rel.split("/")), text);
    return { source, work };
  }

  interface Call { args: string[]; cwd: string; manifest: string; childManifest: string | null; cache: string | undefined }
  function recorder(added: (spec: ProcessSpec) => number, onCall: (n: number) => void = () => undefined): { runner: ProcessRunner; calls: Call[] } {
    const calls: Call[] = [];
    const runner: ProcessRunner = (spec) => {
      const childPath = join(tmp, "work", "project", "Frontend", "package.json");
      calls.push({
        args: [...spec.args],
        cwd: spec.cwd,
        manifest: readFileSync(join(spec.cwd, "package.json"), "utf8"),
        childManifest: existsSync(childPath) ? readFileSync(childPath, "utf8") : null,
        cache: spec.env["NPM_CONFIG_CACHE"],
      });
      onCall(calls.length);
      const outcome: ProcessOutcome = {
        exitCode: 0, signal: null, stdout: `added ${added(spec)} packages in 1s\n`, stderr: "", timedOut: false, aborted: false, truncated: false,
      };
      return Promise.resolve(outcome);
    };
    return { runner, calls };
  }
  const counts = (spec: ProcessSpec): number => (spec.cwd.endsWith("Frontend") ? 2 : 3);
  const run = (source: string, work: string, runner: ProcessRunner): ReturnType<typeof runScriptsPipeline> =>
    runScriptsPipeline({ sourceDir: source, workDir: work, cacheDir: join(tmp, "cache"), nestedCacheDir: join(tmp, "cache-nested"), runner });

  it("installs root then child offline with scripts disabled, then builds and tests against both original manifests", async () => {
    const { source, work } = makeSource({ rootInstall: true, root: 3, nested: 2 });
    const { runner, calls } = recorder(counts);
    const result = await run(source, work, runner);
    assert.equal(result.status, "passed", JSON.stringify(result.stages));
    assert.equal(calls.length, 4);
    const project = join(work, "project");
    assert.equal(calls[0]?.cwd, project);
    assert.deepEqual(calls[0]?.args.slice(0, 3), ["ci", "--offline", "--ignore-scripts"]);
    assert.equal(calls[0]?.manifest, rootSanitized);
    assert.equal(calls[0]?.cache, join(tmp, "cache"));
    assert.equal(calls[1]?.cwd, join(project, "Frontend"));
    assert.deepEqual(calls[1]?.args.slice(0, 3), ["ci", "--offline", "--ignore-scripts"]);
    assert.ok(calls[1]?.args.includes(join(tmp, "cache-nested")));
    assert.equal(calls[1]?.manifest, childSanitized);
    assert.deepEqual(calls[2]?.args.slice(0, 3), ["run", "build", "--ignore-scripts"]);
    assert.equal(calls[2]?.manifest, root.packageJson);
    assert.equal(calls[2]?.childManifest, child.packageJson, "the child's original manifest is restored before the build");
    assert.deepEqual(calls[3]?.args.slice(0, 3), ["run", "test", "--ignore-scripts"]);
    assert.ok(calls.every((c) => !c.args.includes("install")), "the hook is never run");
    for (const reserved of [SCRIPTS_NESTED_PLAN_NAME, SCRIPTS_NESTED_MANIFEST_NAME]) assert.equal(existsSync(join(project, reserved)), false);
  });

  it("skips the root install when the root has nothing to install", async () => {
    const empty = textsOf(emptyRootDoc());
    const { source, work } = makeSource({ rootInstall: false, root: 0, nested: 2 }, empty);
    const { runner, calls } = recorder(counts);
    const result = await run(source, work, runner);
    assert.equal(result.status, "passed");
    assert.equal(calls.length, 3);
    assert.equal(calls[0]?.cwd, join(work, "project", "Frontend"));
  });

  it("treats a child package count mismatch as inconclusive, not a repository failure", async () => {
    const { source, work } = makeSource({ rootInstall: true, root: 3, nested: 2 });
    const { runner, calls } = recorder((spec) => (spec.cwd.endsWith("Frontend") ? 5 : 3));
    const result = await run(source, work, runner);
    const install = result.stages.find((s) => s.stage === "install") as DriverStage;
    assert.equal(install.status, "failed");
    assert.equal(install.reason, "refused");
    assert.equal(calls.length, 2, "build and test must not run");
  });

  it("does not run the tests when the build rewrote the child's lockfile or a child test", async () => {
    for (const file of ["Frontend/package-lock.json", "Frontend/src/App.test.js"]) {
      rmSync(join(tmp, "fixture"), { recursive: true, force: true });
      rmSync(join(tmp, "work"), { recursive: true, force: true });
      const { source, work } = makeSource({ rootInstall: true, root: 3, nested: 2 });
      const { runner, calls } = recorder(counts, (n) => {
        if (n === 3) writeFileSync(join(work, "project", ...file.split("/")), "rewritten\n");
      });
      const result = await run(source, work, runner);
      assert.equal(calls.length, 3, `${file}: the test script must not run`);
      assert.equal((result.stages.find((s) => s.stage === "test") as DriverStage).reason, "refused", file);
    }
  });

  it("refuses an invalid plan file or a nested manifest without a plan, and runs nothing", async () => {
    assert.equal(parseNestedInstallPlan(Buffer.from('{"directory":"../x","rootInstall":true,"rootExpectedPackages":1,"nestedExpectedPackages":1}')), null);
    assert.equal(parseNestedInstallPlan(Buffer.from('{"directory":"Frontend","rootInstall":false,"rootExpectedPackages":2,"nestedExpectedPackages":1}')), null);
    assert.equal(parseNestedInstallPlan(Buffer.from('{"directory":"Frontend","rootInstall":true,"rootExpectedPackages":1,"nestedExpectedPackages":1,"x":1}')), null);

    const { source, work } = makeSource({ rootInstall: true, root: 3, nested: 2 });
    rmSync(join(source, SCRIPTS_NESTED_PLAN_NAME));
    const { runner, calls } = recorder(counts);
    const result = await run(source, work, runner);
    assert.equal(result.stages[0]?.status, "failed");
    assert.equal(calls.length, 0);
  });
});

// ---------------------------------------------------------------------------
// Host pipeline pre-flight, multi-acquisition gate and snapshot binding
// ---------------------------------------------------------------------------

describe("NpmScriptsPipeline pre-flight with a nested package", () => {
  function setup(withChildDir: boolean): { runDir: string; exec: ProcessExecutor; calls: { n: number }; cache: string; nestedCache: string } {
    const runDir = createRunDir(tmp);
    const snapshotDir = join(runDir, SNAPSHOT_NAME);
    mkdirSync(snapshotDir);
    writeFileSync(join(snapshotDir, "package.json"), "{}\n");
    if (withChildDir) mkdirSync(join(snapshotDir, "Frontend"));
    const cache = join(tmp, "cache");
    const nestedCache = join(tmp, "cache-nested");
    mkdirSync(cache, { recursive: true });
    mkdirSync(nestedCache, { recursive: true });
    const calls = { n: 0 };
    const exec: ProcessExecutor = () => {
      calls.n += 1;
      return Promise.reject(new Error("docker must not be reached"));
    };
    return { runDir, exec, calls, cache, nestedCache };
  }
  const make = (s: ReturnType<typeof setup>, nested: Partial<NestedPipelineOptions>, expectedPackages = 3): NpmScriptsPipeline =>
    new NpmScriptsPipeline({
      executor: s.exec, runDir: s.runDir, snapshot: SNAPSHOT_NAME, cacheDir: s.cache, installManifest: "{}\n", expectedPackages,
      driverPath: join(tmp, "driver.js"),
      nested: { directory: "Frontend", installManifest: "{}\n", cacheDir: s.nestedCache, expectedPackages: 2, rootInstall: true, ...nested },
    });
  const req = { executionId: "job1:1", fixture: SNAPSHOT_NAME };

  it("refuses a missing child cache, a missing child directory and invalid nested options before Docker", async () => {
    const s = setup(true);
    assert.equal((await make(s, { cacheDir: join(tmp, "nope") }).run(req)).reason, "cache-unavailable");
    assert.equal((await make(s, { directory: "../x" }).run(req)).reason, "unconfigured");
    assert.equal((await make(s, { directory: "node_modules" }).run(req)).reason, "unconfigured");
    assert.equal((await make(s, { rootInstall: false }, 3).run(req)).reason, "unconfigured", "rootInstall false needs expectedPackages 0");
    assert.equal((await make(s, { expectedPackages: 0 }).run(req)).reason, "unconfigured");
    const noDir = setup(false);
    assert.equal((await make(noDir, {}).run(req)).reason, "unreadable-input");
    assert.equal(s.calls.n + noDir.calls.n, 0);
  });
});

describe("runAcquisitionsThenOffline", () => {
  const acquired = (req: RegistryAcquisitionRequest): RegistryAcquisitionResult =>
    ({
      kind: "acquired", cacheDir: join(req.runDir, "cache"), summary: { entries: 0 }, packagesAdded: 2, durationMs: 1,
      cleanup: okProof(req.executionId), stagingRemoved: true, driverSha256: "c".repeat(64), executionId: req.executionId,
    }) as unknown as RegistryAcquisitionResult;
  const reqFor = (executionId: string, runDir: string): RegistryAcquisitionRequest => ({
    executionId, fixture: "operator-lockfile-v3", image: "node:22-alpine", runDir,
  });
  const pipelineResult = (req: PipelineRequest): ControlledPipelineResult => ({
    status: "success", reason: "ok", detail: "ok", failedStage: null, stages: null, exitCode: 0, durationMs: 1, truncated: false,
    stderrTail: "", packagesAdded: 2, expectedPackages: 2, violations: [], cleanup: okProof(req.executionId), stagingRemoved: true,
    driverSha256: null, executionId: req.executionId,
  });

  it("runs acquisitions in order and passes every cache to the pipeline", async () => {
    const order: string[] = [];
    let caches: readonly string[] = [];
    const r = await runAcquisitionsThenOffline(
      {
        acquire: (a) => {
          order.push(a.executionId);
          return Promise.resolve(acquired(a));
        },
        makePipeline: (dirs) => {
          caches = dirs;
          return { run: (p) => Promise.resolve(pipelineResult(p)) };
        },
      },
      { acquisitions: [reqFor("j-npm:1", "/r/a"), reqFor("j-npmn:1", "/r/b")], pipeline: { executionId: "j:1", fixture: SNAPSHOT_NAME } },
    );
    assert.equal(r.status, "success");
    assert.deepEqual(order, ["j-npm:1", "j-npmn:1"]);
    assert.deepEqual(caches, [join("/r/a", "cache"), join("/r/b", "cache")]);
  });

  it("stops at the first refused acquisition and rejects shared ids or run directories", async () => {
    const order: string[] = [];
    let built = false;
    const deps = {
      acquire: (a: RegistryAcquisitionRequest): Promise<RegistryAcquisitionResult> => {
        order.push(a.executionId);
        return Promise.resolve(
          a.executionId === "j-npm:1"
            ? ({ kind: "rejected", reason: "policy", cleanup: null, stagingRemoved: null, driverSha256: null, executionId: a.executionId } as RegistryAcquisitionResult)
            : acquired(a),
        );
      },
      makePipeline: () => {
        built = true;
        return { run: (p: PipelineRequest) => Promise.resolve(pipelineResult(p)) };
      },
    };
    const refused = await runAcquisitionsThenOffline(deps, {
      acquisitions: [reqFor("j-npm:1", "/r/a"), reqFor("j-npmn:1", "/r/b")], pipeline: { executionId: "j:1", fixture: SNAPSHOT_NAME },
    });
    assert.equal(refused.status, "not-run");
    assert.deepEqual(order, ["j-npm:1"]);
    assert.equal(built, false);
    const shared = await runAcquisitionsThenOffline(deps, {
      acquisitions: [reqFor("j-npmn:1", "/r/a"), reqFor("j-npmn:1", "/r/b")], pipeline: { executionId: "j:1", fixture: SNAPSHOT_NAME },
    });
    assert.equal(shared.status, "not-run");
    const sameDir = await runAcquisitionsThenOffline(deps, {
      acquisitions: [reqFor("j-x:1", "/r/a"), reqFor("j-npmn:1", "/r/a")], pipeline: { executionId: "j:1", fixture: SNAPSHOT_NAME },
    });
    assert.equal(sameDir.status, "not-run");
    assert.deepEqual(order, ["j-npm:1"], "nothing more was acquired");
  });
});

describe("snapshot export bound to the nested files", () => {
  const root = textsOf(rootDoc());
  const child = textsOf(childDoc());
  const files = (): Record<string, string> => ({
    "package.json": root.packageJson,
    "package-lock.json": root.packageLock,
    "build.js": "console.log(1);\n",
    "Frontend/package.json": child.packageJson,
    "Frontend/package-lock.json": child.packageLock,
  });
  const info = (f: Record<string, string>): HandoffInfo => ({
    containerName: "graveyard-acq-job1_1",
    commit: COMMIT,
    manifest: { files: Object.keys(f).length, totalBytes: Object.values(f).reduce((n, s) => n + Buffer.byteLength(s, "utf8"), 0), submodulesSkipped: 0 },
    dockerBinary: "docker",
    remainingMs: 100_000,
  });
  const exec = (f: Record<string, string>): BytesExecutor => () =>
    Promise.resolve({ exitCode: 0, stdout: buildGitArchiveTar(f, COMMIT), timedOut: false, aborted: false, truncated: false });
  const expect = { ...root, nested: { directory: "Frontend", packageJson: child.packageJson, packageLock: child.packageLock } };

  it("extracts when the child files equal the planned blobs, and refuses a drift or a child .npmrc", async () => {
    const good = files();
    assert.equal((await exportSnapshot(exec(good), info(good), createRunDir(tmp), expect)).kind, "extracted");

    const drift = { ...files(), "Frontend/package-lock.json": `${child.packageLock} ` };
    assert.equal((await exportSnapshot(exec(drift), info(drift), createRunDir(tmp), expect)).kind, "refused");

    const npmrc = { ...files(), "Frontend/.npmrc": "registry=http://evil\n" };
    assert.equal((await exportSnapshot(exec(npmrc), info(npmrc), createRunDir(tmp), expect)).kind, "refused");

    const reserved = { ...files(), [SCRIPTS_NESTED_PLAN_NAME]: "{}" };
    assert.equal((await exportSnapshot(exec(reserved), info(reserved), createRunDir(tmp), expect)).kind, "refused");
  });
});

// ---------------------------------------------------------------------------
// Runner wiring and cleanup
// ---------------------------------------------------------------------------

function successResult(req: PipelineRequest): ControlledPipelineResult {
  const st = (stage: DriverStage["stage"]): DriverStage => ({ stage, status: "passed", durationMs: 5 });
  return {
    status: "success", reason: "ok", detail: "ok", failedStage: null,
    stages: [st("prepare"), st("install"), st("build"), st("test")],
    exitCode: 0, durationMs: 10, truncated: false, stderrTail: "", packagesAdded: 2, expectedPackages: 2,
    violations: [], cleanup: okProof(req.executionId), stagingRemoved: true, driverSha256: "b".repeat(64), executionId: req.executionId,
  };
}

interface Rig {
  runner: GithubJobRunner;
  ctx: RunContext;
  results: Record<string, unknown>[];
  exported: Array<Parameters<NpmScriptsOptions["exportSnapshot"]>[2]>;
  registryRequests: RegistryAcquisitionRequest[];
  registryCleanups: string[];
  pipelineBuilds: Array<Parameters<NpmScriptsOptions["makePipeline"]>[0]>;
  runsRoot: string;
  seenNestedDirDuringRun: boolean[];
}

function makeRig(files: RootFiles): Rig {
  const runsRoot = join(tmp, "runs");
  mkdirSync(runsRoot, { recursive: true });
  const results: Record<string, unknown>[] = [];
  const exported: Rig["exported"] = [];
  const registryRequests: RegistryAcquisitionRequest[] = [];
  const registryCleanups: string[] = [];
  const pipelineBuilds: Rig["pipelineBuilds"] = [];
  const seenNestedDirDuringRun: boolean[] = [];
  const handoff: HandoffInfo = {
    containerName: "graveyard-acq-test", commit: COMMIT, manifest: { files: 5, totalBytes: 100, submodulesSkipped: 0 },
    dockerBinary: "docker", remainingMs: 100_000,
  };
  const makeGit = (hook: (info: HandoffInfo) => Promise<void>): GitLike => ({
    acquire: async (req) => {
      await hook(handoff);
      const r: AcquisitionResult = { kind: "acquired", commit: COMMIT, manifest: handoff.manifest, durationMs: 1, cleanup: okProof(req.executionId) };
      return r;
    },
    cleanup: (req) => Promise.resolve(okProof(req.executionId)),
  });
  const registry: RegistryLike = {
    acquire: (req) => {
      registryRequests.push(req);
      return Promise.resolve({
        kind: "acquired", cacheDir: join(req.runDir, "cache"), summary: { entries: 0 }, packagesAdded: 2, durationMs: 1,
        cleanup: okProof(req.executionId), stagingRemoved: true, driverSha256: "c".repeat(64), executionId: req.executionId,
      } as unknown as RegistryAcquisitionResult);
    },
    cleanup: (req) => {
      registryCleanups.push(req.executionId);
      return Promise.resolve(okProof(req.executionId));
    },
  };
  const fallback: JobRunner = {
    run: () => Promise.resolve({ kind: "infrastructure-unavailable", reason: "fallback" }),
    cleanup: (req) => Promise.resolve(okProof(req.executionId)),
  };
  const npmScripts: NpmScriptsOptions = {
    exportSnapshot: (_info, runDir, expect) => {
      exported.push(expect);
      return Promise.resolve({ kind: "extracted", name: SNAPSHOT_NAME, dir: join(runDir, SNAPSHOT_NAME), files: 5, directories: 2, totalBytes: 100, archiveSha256: "d".repeat(64) });
    },
    makePipeline: (a) => {
      pipelineBuilds.push(a);
      return {
        run: (req) => {
          seenNestedDirDuringRun.push(readdirSync(runsRoot).length === 2);
          return Promise.resolve(successResult(req));
        },
      };
    },
  };
  const runner = new GithubJobRunner({
    fallback,
    fixtureUrls: new Set(),
    pins: new Map([[REPO, COMMIT]]),
    runsRoot,
    gitImage: "alpine/git:2.47.2",
    makeGit,
    readRootFiles: () => Promise.resolve(files),
    registry,
    makePipeline: () => ({ run: (req) => Promise.resolve(successResult(req)) }),
    cleanupExecution: (id) => Promise.resolve(okProof(id)),
    npmScripts,
  });
  const ctx: RunContext = {
    jobId: "job1", repoUrl: REPO, executionId: "job1:1", attempt: 1, deadlineAt: new Date(Date.now() + 600_000).toISOString(),
    signal: new AbortController().signal,
    report: {
      stage: () => true,
      result: (r) => {
        results.push(r);
        return true;
      },
    },
  };
  return { runner, ctx, results, exported, registryRequests, registryCleanups, pipelineBuilds, runsRoot, seenNestedDirDuringRun };
}

describe("root + child layout in the GitHub runner", () => {
  it("derives a distinct nested acquisition id", () => {
    assert.equal(deriveNestedRegistryExecutionId("abc-123:2"), "abc-123-npmn:2");
    assert.equal(deriveNestedRegistryExecutionId("bad id"), null);
  });

  it("acquires root and child separately, builds the pipeline with both caches, and removes both workspaces", async () => {
    const rig = makeRig(nestedFiles());
    assert.deepEqual(await rig.runner.run(rig.ctx), { kind: "completed" });
    const result = rig.results[0] as Record<string, unknown>;
    assert.equal(result["verdict"], "verified");
    assert.equal(result["runMode"], "npm-scripts");
    const section = result["nestedInstall"] as Record<string, unknown>;
    assert.equal(section["directory"], "Frontend");
    assert.deepEqual(section["hook"], { command: HOOK, executed: false, translatedTo: "npm ci --offline --ignore-scripts in Frontend/" });

    assert.equal(rig.exported[0]?.nested?.directory, "Frontend");
    assert.equal(rig.registryRequests.length, 2);
    const [rootAcq, childAcq] = rig.registryRequests;
    assert.equal(rootAcq?.executionId, "job1-npm:1");
    assert.equal(childAcq?.executionId, "job1-npmn:1");
    assert.notEqual(rootAcq?.runDir, childAcq?.runDir);
    assert.equal(childAcq?.operatorFixture?.packageJson.includes("scripts"), false);
    assert.equal(rootAcq?.operatorFixture?.packageJson.includes("postinstall"), false);

    const build = rig.pipelineBuilds[0];
    assert.equal(build?.cacheDir, join(rootAcq?.runDir as string, "cache"));
    assert.equal(build?.nested?.cacheDir, join(childAcq?.runDir as string, "cache"));
    assert.equal(build?.nested?.expectedPackages, 2);
    assert.equal(build?.expectedPackages, 3);
    assert.deepEqual(rig.seenNestedDirDuringRun, [true], "both workspaces exist while the pipeline runs");
    assert.deepEqual(readdirSync(rig.runsRoot), [], "both run directories are removed");
  });

  it("acquires only the child when the root has nothing to install", async () => {
    const rig = makeRig(nestedFiles(emptyRootDoc()));
    assert.deepEqual(await rig.runner.run(rig.ctx), { kind: "completed" });
    assert.equal(rig.results[0]?.["verdict"], "verified");
    assert.deepEqual(rig.registryRequests.map((r) => r.executionId), ["job1-npmn:1"]);
    assert.equal(rig.pipelineBuilds[0]?.nested?.rootInstall, false);
    assert.equal(rig.pipelineBuilds[0]?.expectedPackages, 0);
    assert.deepEqual(readdirSync(rig.runsRoot), []);
  });

  it("reports a missing child lock as unsupported without exporting or acquiring anything", async () => {
    const files = nestedFiles(rootDoc(), null, {
      layout: layoutOf("package.json", "package-lock.json", "Frontend/package.json"),
    });
    const rig = makeRig(files);
    assert.deepEqual(await rig.runner.run(rig.ctx), { kind: "completed" });
    const result = rig.results[0] as Record<string, unknown>;
    assert.equal(result["verdict"], "unsupported-repository");
    const codes = (result["analysis"] as { findings: Array<{ code: string }> }).findings.map((f) => f.code);
    assert.ok(codes.includes("nested-install-unsupported"));
    assert.equal((result["projectDetection"] as { nestedInstall: { directory: string } }).nestedInstall.directory, "Frontend");
    assert.equal(rig.exported.length, 0);
    assert.equal(rig.registryRequests.length, 0);
  });

  it("proves the child acquisition and removes a leftover child workspace during recovery", async () => {
    const rig = makeRig(nestedFiles());
    const leftover = createRunDir(rig.runsRoot, "abc-1-npmn:1");
    mkdirSync(join(leftover, "cache"));
    const proof = await rig.runner.cleanup({ jobId: "j", executionId: "abc-1:1", attempt: 1, workerId: null });
    assert.equal(proof.confirmed, true);
    assert.ok(rig.registryCleanups.includes("abc-1-npm:1"));
    assert.ok(rig.registryCleanups.includes("abc-1-npmn:1"));
    assert.equal(existsSync(leftover), false);
  });
});
