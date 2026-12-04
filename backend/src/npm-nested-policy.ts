/**
 * npm-nested-policy.ts — pure planning of the "root package plus one child package" npm layout for the
 * opt-in npm-scripts mode. No I/O, no process, no network. Written without running the compiler or the
 * tests (UNVERIFIED until the operator runs the suite and a real-Docker check).
 *
 * The one layout it accepts. The root package.json has `scripts.postinstall` of EXACTLY
 * `npm --prefix <dir> install` or `npm --prefix <dir> ci` (project-detect.parseNestedInstallHook;
 * `<dir>` is one plain directory name directly below the root). This is the TRACEWISE shape
 * (`npm --prefix Frontend install`). The hook is NEVER executed. Instead the offline container runs a
 * fixed `npm ci --offline --ignore-scripts` in the validated child directory, after the root's own
 * `npm ci --offline --ignore-scripts`. `install` is translated to `ci` on purpose: the lockfile is
 * then authoritative and nothing is resolved at run time.
 *
 * Each directory is validated INDEPENDENTLY with the same gates the single-package profile uses
 * (npm-scripts-policy.ts):
 *   root   scripts.build / scripts.test, no pre/post hooks of them, ordinary metadata, a lock root
 *          `engines` equal to the manifest's; gate 1 (checkNpmFixture) on the original manifest with
 *          ONLY the recognized postinstall removed, so any other install-time script still refuses;
 *          gate 2 (checkOperatorFixture) on the sanitized manifest with the unchanged lockfile.
 *          A root whose lock lists no packages and whose manifest has no dependencies is accepted as
 *          "nothing to install" (rootInstall: false); every other gate-1 violation still refuses.
 *   child  ordinary metadata, a lock root `engines` equal to the manifest's, no pre/post hook of any
 *          declared script (a nested `npm run` inherits --ignore-scripts and would skip them), gate 1
 *          on the original child manifest (so the child's own install scripts refuse it), gate 2 on
 *          its sanitized manifest. The child does not need build or test scripts of its own.
 * The shared dev-dependency option applies to both directories. All bounds are the existing ones per
 * directory (at most 8 flat unscoped registry packages, 64 KiB lockfile, sha512 integrity, no
 * platform-filtered or optional packages). Nothing here widens them.
 *
 * Without a recognized hook, planScriptsProject is exactly planNpmScripts; with a known tree layout it
 * puts detection findings (pnpm, Yarn, Bun, workspaces, unrecognized install hooks) in front of the
 * policy findings of a refused plan, and never turns a refusal into an acceptance or the reverse.
 *
 * Opt-in `modernProfile` (2026-12-04, written by Kiro without running anything): for a REFUSED plan
 * only, one advisory `modern-profile-assessed` finding per npm directory states whether that directory
 * fits the npm-modern-v1 lock profile (npm-modern-lock.ts) for the given target platform, or its
 * per-package refusal counts. It is never an acceptance; nothing is acquired or installed for it.
 *
 * @module npm-nested-policy
 */

import { createHash } from "node:crypto";
import { sanitize } from "./acquisition-policy.js";
import { summarizePolicyViolations } from "./dependency-diagnostics.js";
import { MAX_ROOT_FILE_BYTES, type RootFiles } from "./github-analysis.js";
import { checkNpmFixture, type NpmDependencyPolicy } from "./npm-lock-policy.js";
import { checkOperatorFixture } from "./npm-operator-fixture.js";
import { planModernLock, summarizeModernResult, type ModernLockResult, type TargetPlatform } from "./npm-modern-lock.js";
import {
  checkMetadata,
  lockRootEnginesOf,
  planNpmScripts,
  precheckScriptsManifest,
  sanitizeManifest,
  type NestedChildPlan,
  type ScriptsFinding,
  type ScriptsFindingCode,
  type ScriptsPlan,
  type ScriptsPlanOk,
} from "./npm-scripts-policy.js";
import { detectProject, rootNestedInstallHook, type DetectionCode, type NestedInstallHook } from "./project-detect.js";

const MAX_FINDINGS = 8;
const MAX_POLICY_FINDINGS = 4;
const NO_PACKAGES = "lock: no installable packages";
const DEP_MAPS: readonly string[] = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"];

export type ScriptsProjectFiles = Pick<RootFiles, "packageJson" | "packageLock" | "nestedNpm" | "layout">;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const has = (o: Record<string, unknown>, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);
const sha256 = (s: string): string => createHash("sha256").update(s, "utf8").digest("hex");

function parseObject(text: string): Record<string, unknown> | null {
  try {
    const doc: unknown = JSON.parse(text);
    return isObj(doc) ? doc : null;
  } catch {
    return null;
  }
}

const DETECTION_TO_FINDING: Readonly<Partial<Record<DetectionCode, ScriptsFindingCode>>> = {
  "pnpm-not-supported": "package-manager-not-supported",
  "yarn-not-supported": "package-manager-not-supported",
  "bun-not-supported": "package-manager-not-supported",
  "workspaces-not-supported": "workspaces-not-supported",
  "nested-lockfile-not-npm": "nested-install-unsupported",
  "nested-lockfile-missing": "nested-install-unsupported",
  "install-hook-not-recognized": "install-hook-not-supported",
};

function detectionFindings(files: ScriptsProjectFiles): ScriptsFinding[] {
  if (files.layout === undefined) return [];
  const d = detectProject({ layout: files.layout, packageJson: files.packageJson, nestedPackageJson: files.nestedNpm?.packageJson ?? null });
  const out: ScriptsFinding[] = [];
  for (const f of d.unsupported) {
    const code = DETECTION_TO_FINDING[f.code];
    if (code !== undefined) out.push({ code, detail: f.detail });
  }
  return out;
}

/**
 * The plan the runner uses for a repository whose package.json declares `scripts`. Never throws.
 * Without the recognized nested hook it is planNpmScripts (plus detection findings in front of a
 * refusal when the tree layout is known). With the hook it is the root + child plan below.
 */
export function planScriptsProject(
  files: ScriptsProjectFiles,
  opts: { dependencyAcquisition: boolean; modernProfile?: ModernProfileOption } & NpmDependencyPolicy,
): ScriptsPlan {
  const plan = planScriptsProjectLegacy(files, opts);
  if (plan.ok || opts.modernProfile === undefined) return plan;
  const modern = modernFindings(files, opts.modernProfile);
  if (modern.length === 0) return plan;
  return { ok: false, findings: [...plan.findings.slice(0, MAX_FINDINGS - modern.length), ...modern] };
}

/**
 * Opt-in advisory assessment (npm-modern-v1). Applied ONLY to a plan that is already refused; it adds
 * at most one finding per npm directory and never turns a refusal into an acceptance.
 */
export interface ModernProfileOption {
  target: TargetPlatform;
  includeDev: boolean;
}

export interface ModernDirectoryAssessment {
  /** "" for the repository root, else the nested directory name. */
  directory: string;
  result: ModernLockResult;
}

/** The npm-modern-v1 plan of the root and (when read) the nested package. Pure; never throws. */
export function assessModernProject(files: ScriptsProjectFiles, modern: ModernProfileOption): ModernDirectoryAssessment[] {
  const out: ModernDirectoryAssessment[] = [];
  if (files.packageJson !== null && files.packageLock !== null) {
    out.push({ directory: "", result: planModernLock(files.packageJson, files.packageLock, modern) });
  }
  const n = files.nestedNpm;
  if (n !== undefined && typeof n.packageJson === "string" && typeof n.packageLock === "string") {
    out.push({ directory: n.directory, result: planModernLock(n.packageJson, n.packageLock, modern) });
  }
  return out;
}

function modernFindings(files: ScriptsProjectFiles, modern: ModernProfileOption): ScriptsFinding[] {
  return assessModernProject(files, modern).map(({ directory, result }) => ({
    code: "modern-profile-assessed" as const,
    detail: sanitize(
      `${directory === "" ? "" : `${directory}/`}${summarizeModernResult(result)}.${result.ok ? " Not installed: acquisition for this profile is not implemented." : ""}`,
      300,
    ),
  }));
}

function planScriptsProjectLegacy(
  files: ScriptsProjectFiles,
  opts: { dependencyAcquisition: boolean } & NpmDependencyPolicy,
): ScriptsPlan {
  const hook = rootNestedInstallHook(files.packageJson);
  if (hook === null) {
    const plan = planNpmScripts(files, opts);
    if (plan.ok) return plan;
    const front = detectionFindings(files);
    return front.length === 0 ? plan : { ok: false, findings: [...front, ...plan.findings].slice(0, MAX_FINDINGS) };
  }
  return planNested(files, hook, opts);
}

/** True when the manifest declares no dependencies and the lock has only its root entry. */
function isEmptyRoot(doc: Record<string, unknown>, lockText: string): boolean {
  for (const m of DEP_MAPS) {
    const v = doc[m];
    if (v !== undefined && (!isObj(v) || Object.keys(v).length > 0)) return false;
  }
  const lock = parseObject(lockText);
  const packages = lock === null ? null : lock["packages"];
  if (!isObj(packages)) return false;
  const keys = Object.keys(packages);
  if (keys.length !== 1 || keys[0] !== "") return false;
  const root = packages[""];
  if (!isObj(root)) return false;
  return DEP_MAPS.every((m) => root[m] === undefined || (isObj(root[m]) && Object.keys(root[m] as object).length === 0));
}

function policyFindings(code: ScriptsFindingCode, prefix: string, violations: readonly string[]): ScriptsFinding[] {
  return summarizePolicyViolations(violations, MAX_POLICY_FINDINGS).map((v) => ({ code, detail: sanitize(`${prefix}${v}`, 220) }));
}

function planNested(
  files: ScriptsProjectFiles,
  hook: NestedInstallHook,
  opts: { dependencyAcquisition: boolean } & NpmDependencyPolicy,
): ScriptsPlan {
  const dev = opts.allowDevDependencies === true;
  const policy: NpmDependencyPolicy = dev ? { allowDevDependencies: true } : {};
  const dir = hook.directory;
  const findings: ScriptsFinding[] = [...detectionFindings(files)];
  // A missing root file gets the single-package profile's own findings.
  if (files.packageJson === null || files.packageLock === null) {
    const base = planNpmScripts(files, opts);
    return base.ok ? { ok: false, findings: [{ code: "no-package-lock", detail: "There is no usable package-lock.json at the repository root; npm ci needs one." }] } : base;
  }
  const packageJson = files.packageJson;
  const packageLock = files.packageLock;
  const doc = parseObject(packageJson);
  const scripts = doc === null ? undefined : doc["scripts"];
  if (doc === null || !isObj(scripts) || scripts["postinstall"] !== hook.command) {
    return { ok: false, findings: [{ code: "package-json-unparsable", detail: "package.json changed shape while it was being planned." }] };
  }

  // ---- root: the single-package checks with ONLY the recognized hook removed.
  const rootScripts: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(scripts)) if (k !== "postinstall") rootScripts[k] = v;
  const rootDoc: Record<string, unknown> = { ...doc, scripts: rootScripts };
  const rootWithoutHook = `${JSON.stringify(rootDoc, null, 2)}\n`;
  let root: { sanitized: string; sanitizedSha: string; count: number; install: boolean; build: string; test: string; engines: boolean } | null = null;
  const pre = precheckScriptsManifest(rootDoc, packageLock);
  if (!pre.ok) {
    findings.push(...pre.findings);
  } else if (isEmptyRoot(rootDoc, packageLock)) {
    const g1 = checkNpmFixture(rootWithoutHook, packageLock, policy);
    const onlyEmpty = !g1.ok && g1.violations.length > 0 && g1.violations.every((v) => v === NO_PACKAGES);
    if (!onlyEmpty) {
      findings.push(...policyFindings("dependency-policy-rejected", "", g1.ok ? ["root lock and manifest disagree about dependencies"] : g1.violations));
    } else {
      const sanitized = sanitizeManifest(packageJson);
      root = { sanitized, sanitizedSha: sha256(sanitized), count: 0, install: false, build: pre.buildScript, test: pre.testScript, engines: pre.lockRootEngines };
    }
  } else {
    const g1 = checkNpmFixture(rootWithoutHook, packageLock, policy);
    if (!g1.ok) {
      findings.push(...policyFindings("dependency-policy-rejected", "", g1.violations));
    } else {
      const g2 = checkOperatorFixture(sanitizeManifest(packageJson), packageLock, { allowLockRootEngines: true, ...policy });
      if (!g2.ok) findings.push(...policyFindings("dependency-policy-rejected", "", g2.violations));
      else root = { sanitized: g2.packageJson, sanitizedSha: g2.packageJsonSha256, count: g2.packageCount, install: true, build: pre.buildScript, test: pre.testScript, engines: pre.lockRootEngines };
    }
  }

  // ---- child: validated on its own.
  const child = planChild(files, hook, policy, findings);

  if (findings.length > 0 || root === null || child === null) {
    return { ok: false, findings: findings.length > 0 ? findings.slice(0, MAX_FINDINGS) : [{ code: "nested-install-unsupported", detail: `The ${dir}/ install could not be planned.` }] };
  }
  if (!opts.dependencyAcquisition) {
    return {
      ok: false,
      findings: [{
        code: "dependency-acquisition-not-configured",
        detail: "The repository fits the root plus child npm profile, but this worker has no registry egress configured, so its dependencies cannot be acquired.",
      }],
    };
  }
  const plan: ScriptsPlanOk = {
    ok: true,
    sanitizedPackageJson: root.sanitized,
    buildScript: root.build,
    testScript: root.test,
    expectedPackages: root.count,
    originalPackageJsonSha256: sha256(packageJson),
    sanitizedPackageJsonSha256: root.sanitizedSha,
    packageLockSha256: sha256(packageLock),
    lockRootEngines: root.engines,
    ...(dev ? { allowDevDependencies: true as const } : {}),
    nested: child,
    rootInstall: root.install,
  };
  return plan;
}

function planChild(files: ScriptsProjectFiles, hook: NestedInstallHook, policy: NpmDependencyPolicy, findings: ScriptsFinding[]): NestedChildPlan | null {
  const dir = hook.directory;
  const nested = files.nestedNpm;
  const prefix = `${dir}/`;
  const unsupported = (detail: string): null => {
    findings.push({ code: "nested-install-unsupported", detail });
    return null;
  };
  if (nested === undefined || nested.directory !== dir || nested.packageJson === undefined || nested.packageLock === undefined) {
    return unsupported(`The root install hook installs ${prefix}, but its package files were not read, so nothing is installed there.`);
  }
  const unusable = nested.unusable ?? [];
  if (unusable.length > 0) {
    return unsupported(`${unusable.join(" and ")} must be a regular file of at most ${MAX_ROOT_FILE_BYTES} bytes.`);
  }
  if (nested.packageJson === null || nested.packageLock === null) {
    const missing = [...(nested.packageJson === null ? ["package.json"] : []), ...(nested.packageLock === null ? ["package-lock.json"] : [])];
    return unsupported(`The root install hook installs ${prefix}, which has no regular ${missing.join(" or ")}. Only a locked npm package can be installed.`);
  }
  const text = nested.packageJson;
  const lock = nested.packageLock;
  const doc = parseObject(text);
  if (doc === null) return unsupported(`${prefix}package.json is not a JSON object.`);

  const before = findings.length;
  const reject = (detail: string): void => {
    findings.push({ code: "nested-policy-rejected", detail: sanitize(`${prefix}${detail}`, 220) });
  };
  const scripts = doc["scripts"];
  if (scripts !== undefined && !isObj(scripts)) reject("package.json scripts is not an object.");
  if (isObj(scripts)) {
    for (const name of Object.keys(scripts)) {
      const m = /^(pre|post)(.+)$/.exec(name);
      const base = m?.[2];
      if (base !== undefined && has(scripts, base)) {
        reject(`scripts.${name} is a lifecycle hook of scripts.${base}. A nested \`npm run\` inherits --ignore-scripts and would skip it, so the package would not run as its author intended.`);
      }
    }
  }
  for (const m of checkMetadata(doc).slice(0, 3)) reject(m);
  if (lockRootEnginesOf(doc, lock) === "mismatch") reject("the lock root engines differ from package.json engines.");
  if (findings.length > before) return null;

  const g1 = checkNpmFixture(text, lock, policy);
  if (!g1.ok) {
    findings.push(...policyFindings("nested-policy-rejected", prefix, g1.violations));
    return null;
  }
  const g2 = checkOperatorFixture(sanitizeManifest(text), lock, { allowLockRootEngines: true, ...policy });
  if (!g2.ok) {
    findings.push(...policyFindings("nested-policy-rejected", prefix, g2.violations));
    return null;
  }
  return {
    directory: dir,
    hookCommand: hook.command,
    sanitizedPackageJson: g2.packageJson,
    originalPackageJson: text,
    packageLock: lock,
    expectedPackages: g2.packageCount,
    originalPackageJsonSha256: sha256(text),
    sanitizedPackageJsonSha256: g2.packageJsonSha256,
    packageLockSha256: g2.lockSha256,
    lockRootEngines: lockRootEnginesOf(doc, lock) === "equal",
    ...((policy.allowDevDependencies === true) ? { allowDevDependencies: true as const } : {}),
  };
}

/** The stored-result section of a nested plan, or null for a single-package plan. */
export function nestedResultSection(plan: ScriptsPlanOk): Record<string, unknown> | null {
  const n = plan.nested;
  if (n === undefined) return null;
  return {
    directory: n.directory,
    hook: {
      command: n.hookCommand,
      executed: false,
      translatedTo: `npm ci --offline --ignore-scripts in ${n.directory}/`,
    },
    rootInstalled: plan.rootInstall !== false,
    expectedPackages: { root: plan.expectedPackages, nested: n.expectedPackages },
    packageJsonSha256: n.originalPackageJsonSha256,
    installManifestSha256: n.sanitizedPackageJsonSha256,
    packageLockSha256: n.packageLockSha256,
  };
}
