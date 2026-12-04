/**
 * npm-modern-lock.ts — pure planning for the opt-in "npm-modern-v1" lock profile: a bounded, modern
 * npm lockfile (v3) with scoped and nested registry packages and platform-filtered optional packages,
 * evaluated for ONE explicit target platform. No I/O, no process, no network. Written by Kiro without
 * running the compiler or the tests: UNVERIFIED until the operator runs the suite.
 *
 * What it produces. For an accepted lock, a deterministic TARBALL PLAN: every lock entry that
 * `npm ci --ignore-scripts` is expected to install on the target, with its canonical registry URL,
 * its single canonical sha512 integrity (and the hex that names the cacache content file), and the
 * entries npm is expected to skip (platform-mismatched optional packages, their optional-only
 * subtree, and dev packages when dev is omitted). For a refused lock, bounded per-package findings
 * with a count per code, so a long run of one kind cannot hide another kind.
 *
 * What it does NOT do. It fetches nothing and installs nothing. The legacy single-package and nested
 * profiles (npm-lock-policy.ts, npm-operator-fixture.ts, npm-nested-policy.ts) are unchanged and do not
 * call this module for acceptance; a modern plan never turns a legacy refusal into an acceptance. The
 * registry acquisition that would download the planned tarballs (one at a time, checked by
 * `verifyPlannedTarball`) and build the offline cache from them is NOT implemented here.
 *
 * Accepted (everything else is a finding):
 *  - package.json <= limits.maxPackageJsonBytes, an object without workspaces, overrides, resolutions,
 *    bundle(d)Dependencies, pnpm or packageManager. Its four dependency maps must equal the lock
 *    root's. Scripts are not judged here: the install always runs with --ignore-scripts, and the
 *    npm-scripts planners judge build/test/hook scripts.
 *  - package-lock.json <= limits.maxLockBytes, lockfileVersion exactly 3, no legacy `dependencies`
 *    tree, only the keys name, version, lockfileVersion, requires, packages.
 *  - Keys `node_modules/<name>(/node_modules/<name>)*` with scoped or unscoped names, at most
 *    limits.maxDepth levels; no workspace, link or traversal paths.
 *  - Entries: a plain semver version (prerelease allowed, build metadata not), `resolved` exactly
 *    `https://registry.npmjs.org/<name>/-/<unscoped name>-<version>.tgz`, `integrity` exactly one
 *    canonical `sha512-` value (64 bytes, canonical base64), only known npm entry fields, and none of
 *    link, inBundle, bundleDependencies, hasShrinkwrap, extraneous or an alias `name`.
 *  - Dependency specs are version ranges or dist-tags only (git, url, file, link, workspace and npm:
 *    alias specs are refused; they all contain ":" or "/").
 *  - Platform filters (`os`, `cpu`, `libc`) are evaluated against the target exactly like
 *    npm-install-checks' checkPlatform: "!x" negates, a single "any" matches, libc applies only when
 *    the target has one. A mismatched entry flagged optional or devOptional is
 *    SKIPPED, as npm does; nothing is aliased or rewritten. A mismatched required entry is a finding
 *    (npm would fail with EBADPLATFORM).
 *  - Dependency edges are resolved with node's lookup rule (own node_modules, then each ancestor's).
 *    Every installed entry must be reachable from the root over installed edges; entries reachable only
 *    through skipped entries must be flagged optional (they are skipped too). A required edge into a
 *    skipped entry, an unresolved required edge, an extraneous entry, or a dev flag that contradicts
 *    reachability is a finding. Unresolved required peers are reported (`unresolvedPeers`), not refused:
 *    npm ci installs the lock's tree and a missing peer can only fail the repository's own build.
 *  - `hasInstallScript` on an installed entry is reported (`installScriptsNotRun`), not refused: the
 *    script is never run. On a skipped entry (the fsevents marker on Linux) it is irrelevant.
 *
 * Not covered: whether a version satisfies the range that requires it (npm ci checks it), whether the
 * registry serves bytes matching the integrity (verifyPlannedTarball checks that per download), and
 * what the packages contain.
 *
 * @module npm-modern-lock
 */

import { createHash } from "node:crypto";

export const MODERN_PROFILE_ID = "npm-modern-v1";
export const MODERN_REGISTRY_ORIGIN = "https://registry.npmjs.org";

export interface ModernLimits {
  maxPackageJsonBytes: number;
  maxLockBytes: number;
  /** Non-root lock entries. */
  maxPackages: number;
  /** Nesting levels of `node_modules/` in a key. */
  maxDepth: number;
  maxDepsPerMap: number;
  /** For the follow-up downloader; a lockfile does not record tarball sizes. */
  maxTarballBytes: number;
  maxTotalTarballBytes: number;
}

/** Hard ceilings. A caller may pass tighter limits, never looser ones. */
export const MODERN_HARD_LIMITS: Readonly<ModernLimits> = Object.freeze({
  maxPackageJsonBytes: 64 * 1024,
  maxLockBytes: 1024 * 1024,
  maxPackages: 1500,
  maxDepth: 8,
  maxDepsPerMap: 200,
  maxTarballBytes: 32 * 1024 * 1024,
  maxTotalTarballBytes: 512 * 1024 * 1024,
});

export const MODERN_DEFAULT_LIMITS: Readonly<ModernLimits> = MODERN_HARD_LIMITS;

export type TargetOs = "linux";
export type TargetCpu = "x64" | "arm64";
export type TargetLibc = "musl" | "glibc";

/** The platform the offline container actually runs on (for node:22-alpine on amd64: linux/x64/musl). */
export interface TargetPlatform {
  os: TargetOs;
  cpu: TargetCpu;
  libc: TargetLibc;
}

export const NODE_ALPINE_X64: Readonly<TargetPlatform> = Object.freeze({ os: "linux", cpu: "x64", libc: "musl" });

export type ModernFindingCode =
  | "invalid-options"
  | "input-unusable"
  | "lockfile-version"
  | "lock-shape"
  | "forbidden-root-field"
  | "root-mismatch"
  | "too-many-packages"
  | "invalid-key"
  | "too-deep"
  | "forbidden-entry-field"
  | "unknown-entry-field"
  | "alias-entry"
  | "invalid-version"
  | "non-registry-resolved"
  | "non-canonical-integrity"
  | "integrity-conflict"
  | "invalid-spec"
  | "invalid-platform-field"
  | "platform-mismatch-required"
  | "required-edge-to-skipped"
  | "missing-dependency"
  | "extraneous-entry"
  | "flag-inconsistent";

export interface ModernFinding {
  code: ModernFindingCode;
  /** Lock key, or "" for whole-file findings. Printable ASCII, bounded. */
  path: string;
  detail: string;
}

export interface PlannedTarball {
  path: string;
  name: string;
  version: string;
  url: string;
  integrity: string;
  /** 128 lowercase hex: the SHA-512 the downloaded bytes must have. */
  sha512Hex: string;
  dev: boolean;
  optional: boolean;
  hasInstallScript: boolean;
}

export type SkipReason = "platform" | "optional-subtree" | "dev-omitted";

export interface SkippedEntry {
  path: string;
  name: string;
  version: string;
  reason: SkipReason;
}

export interface ModernLockPlan {
  ok: true;
  profile: typeof MODERN_PROFILE_ID;
  target: TargetPlatform;
  includeDev: boolean;
  packageJsonSha256: string;
  lockSha256: string;
  /** Sorted by path. One per installed lock entry. */
  installs: PlannedTarball[];
  /** Distinct downloads (by URL), sorted by URL. Nested duplicates of one name@version share one. */
  downloads: Array<Pick<PlannedTarball, "name" | "version" | "url" | "integrity" | "sha512Hex">>;
  skipped: SkippedEntry[];
  installScriptsNotRun: string[];
  unresolvedPeers: string[];
  limits: Pick<ModernLimits, "maxTarballBytes" | "maxTotalTarballBytes">;
}

export interface ModernLockRefusal {
  ok: false;
  /** At most MAX_FINDINGS, at most PER_CODE_LISTED per code. */
  findings: ModernFinding[];
  /** Total per code, including the ones not listed. */
  counts: Partial<Record<ModernFindingCode, number>>;
  truncated: boolean;
}

export type ModernLockResult = ModernLockPlan | ModernLockRefusal;

export interface ModernLockOptions {
  target: TargetPlatform;
  /** true: dev packages are installed (`npm ci --include=dev`); false: they are skipped as dev-omitted. */
  includeDev: boolean;
  limits?: Partial<ModernLimits>;
}

export const MAX_FINDINGS = 40;
export const PER_CODE_LISTED = 5;

const NAME_SEG = "[A-Za-z0-9][A-Za-z0-9._-]{0,99}";
const NAME_RE = new RegExp(`^(?:@[a-z0-9][a-z0-9._-]{0,99}/)?${NAME_SEG}$`);
const KEY_SEG = `(?:@[a-z0-9][a-z0-9._-]{0,99}/)?${NAME_SEG}`;
const KEY_RE = new RegExp(`^node_modules/${KEY_SEG}(?:/node_modules/${KEY_SEG})*$`);
const VERSION_RE = /^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})(?:-[0-9A-Za-z-]{1,40}(?:\.[0-9A-Za-z-]{1,40}){0,5})?$/;
/** A range (digit, operator, x, *) or a dist-tag. ":", "/", "@", "#" and "\" cannot occur. */
const RANGE_RE = /^[0-9^~<>=*xXv][0-9A-Za-z.^~<>=*|+\- ]{0,199}$/;
const TAG_RE = /^[a-z][a-z0-9._-]{0,31}$/;
const INTEGRITY_RE = /^sha512-([A-Za-z0-9+/]{86}==)$/;
const PLATFORM_VALUE_RE = /^!?[a-z0-9_]{1,24}$/;

const LOCK_KEYS: readonly string[] = ["name", "version", "lockfileVersion", "requires", "packages"];
const FORBIDDEN_ROOT_FIELDS: readonly string[] = [
  "workspaces", "overrides", "resolutions", "bundleDependencies", "bundledDependencies", "pnpm", "packageManager",
];
const DEP_MAPS = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"] as const;
const FORBIDDEN_ENTRY_FIELDS: readonly string[] = [
  "link", "inBundle", "bundleDependencies", "bundledDependencies", "hasShrinkwrap", "extraneous",
];
const KNOWN_ENTRY_FIELDS: readonly string[] = [
  "version", "resolved", "integrity", "dev", "optional", "devOptional", "peer", "hasInstallScript",
  "bin", "license", "engines", "os", "cpu", "libc", "deprecated", "funding",
  "dependencies", "optionalDependencies", "peerDependencies", "peerDependenciesMeta",
];

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const has = (o: Record<string, unknown>, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);
const sha256 = (s: string): string => createHash("sha256").update(s, "utf8").digest("hex");
/** Printable ASCII only and bounded, so a finding cannot carry control characters from the input. */
const safe = (s: string, n = 160): string => {
  const t = s.replace(/[^\x20-\x7e]/g, "?");
  return t.length > n ? `${t.slice(0, n)}…` : t;
};
const byPath = <T extends { path: string }>(a: T, b: T): number => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);

// ---------------------------------------------------------------------------
// Small public helpers
// ---------------------------------------------------------------------------

/** The canonical registry tarball URL npm writes for name@version (scoped: `@s/n/-/n-1.0.0.tgz`). */
export function canonicalTarballUrl(name: string, version: string): string {
  const base = name.startsWith("@") ? name.slice(name.indexOf("/") + 1) : name;
  return `${MODERN_REGISTRY_ORIGIN}/${name}/-/${base}-${version}.tgz`;
}

/** A single canonical `sha512-` integrity to its 128-char hex, or null. */
export function canonicalSha512Hex(integrity: unknown): string | null {
  if (typeof integrity !== "string") return null;
  const m = INTEGRITY_RE.exec(integrity);
  if (m === null) return null;
  const raw = Buffer.from(m[1] as string, "base64");
  if (raw.length !== 64 || raw.toString("base64") !== m[1]) return null;
  return raw.toString("hex");
}

/** The package name a lock key installs (the segment after the last `node_modules/`). */
export function nameOfKey(key: string): string {
  return key.slice(key.lastIndexOf("node_modules/") + "node_modules/".length);
}

/** Parent install location of a key: "" for a top-level key. */
function parentOfKey(key: string): string {
  const i = key.lastIndexOf("/node_modules/");
  return i < 0 ? "" : key.slice(0, i);
}

function depthOfKey(key: string): number {
  return key.split("node_modules/").length - 1;
}

/**
 * npm-install-checks `checkList`: a single "any" matches; any matching "!x" fails; otherwise it
 * matches when a positive entry equals the value or every entry is negated.
 */
function checkList(value: string | null, list: readonly string[]): boolean {
  if (list.length === 1 && list[0] === "any") return true;
  let negated = 0;
  let match = false;
  for (const entry of list) {
    const negate = entry.startsWith("!");
    const test = negate ? entry.slice(1) : entry;
    if (negate) {
      negated += 1;
      if (value === test) return false;
    } else {
      match = match || value === test;
    }
  }
  return match || negated === list.length;
}

/** True when npm would consider an entry with these filters installable on `target`. */
export function platformMatches(filters: { os?: readonly string[]; cpu?: readonly string[]; libc?: readonly string[] }, target: TargetPlatform): boolean {
  const osOk = filters.os === undefined ? true : checkList(target.os, filters.os);
  const cpuOk = filters.cpu === undefined ? true : checkList(target.cpu, filters.cpu);
  const libc = target.os === "linux" ? target.libc : null;
  let libcOk = filters.libc === undefined ? true : checkList(libc, filters.libc);
  if (filters.libc !== undefined && libc === null) libcOk = false;
  return osOk && cpuOk && libcOk;
}

/** Validates a target platform object; returns a frozen copy or null. */
export function parseTargetPlatform(v: unknown): TargetPlatform | null {
  if (!isObj(v)) return null;
  const keys = Object.keys(v).sort().join(",");
  if (keys !== "cpu,libc,os") return null;
  const os = v["os"];
  const cpu = v["cpu"];
  const libc = v["libc"];
  if (os !== "linux") return null;
  if (cpu !== "x64" && cpu !== "arm64") return null;
  if (libc !== "musl" && libc !== "glibc") return null;
  return Object.freeze({ os, cpu, libc });
}

// ---------------------------------------------------------------------------
// Findings collector
// ---------------------------------------------------------------------------

class Findings {
  readonly listed: ModernFinding[] = [];
  readonly counts = new Map<ModernFindingCode, number>();
  total = 0;
  add(code: ModernFindingCode, path: string, detail: string): void {
    this.total += 1;
    const n = (this.counts.get(code) ?? 0) + 1;
    this.counts.set(code, n);
    if (n <= PER_CODE_LISTED && this.listed.length < MAX_FINDINGS) {
      this.listed.push({ code, path: safe(path, 200), detail: safe(detail) });
    }
  }
  get any(): boolean {
    return this.total > 0;
  }
  refusal(): ModernLockRefusal {
    const counts: Partial<Record<ModernFindingCode, number>> = {};
    for (const [k, v] of [...this.counts.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) counts[k] = v;
    return { ok: false, findings: [...this.listed], counts, truncated: this.listed.length < this.total };
  }
}

// ---------------------------------------------------------------------------
// Planner
// ---------------------------------------------------------------------------

function resolveLimits(partial: Partial<ModernLimits> | undefined): ModernLimits | null {
  const out: ModernLimits = { ...MODERN_HARD_LIMITS };
  if (partial === undefined) return out;
  if (!isObj(partial)) return null;
  for (const k of Object.keys(partial)) {
    if (!has(MODERN_HARD_LIMITS as unknown as Record<string, unknown>, k)) return null;
    const v = (partial as Record<string, unknown>)[k];
    const cap = (MODERN_HARD_LIMITS as unknown as Record<string, number>)[k] as number;
    if (typeof v !== "number" || !Number.isInteger(v) || v < 1 || v > cap) return null;
    (out as unknown as Record<string, number>)[k] = v;
  }
  return out;
}

function parseText(text: unknown, max: number, what: string, f: Findings): Record<string, unknown> | null {
  if (typeof text !== "string" || text.length === 0) {
    f.add("input-unusable", "", `${what} is missing or empty`);
    return null;
  }
  if (Buffer.byteLength(text, "utf8") > max) {
    f.add("input-unusable", "", `${what} is larger than ${max} bytes`);
    return null;
  }
  try {
    const doc: unknown = JSON.parse(text);
    if (isObj(doc)) return doc;
    f.add("input-unusable", "", `${what} is not a JSON object`);
  } catch {
    f.add("input-unusable", "", `${what} is not valid JSON`);
  }
  return null;
}

function specOk(spec: unknown): boolean {
  return typeof spec === "string" && (RANGE_RE.test(spec) || TAG_RE.test(spec));
}

/** Checks one dependency map; returns its names (only valid ones) or null when it is not an object. */
function depNames(map: unknown, where: string, limits: ModernLimits, f: Findings): string[] {
  if (map === undefined) return [];
  if (!isObj(map)) {
    f.add("lock-shape", where, "a dependency map is not an object");
    return [];
  }
  const names = Object.keys(map);
  if (names.length > limits.maxDepsPerMap) f.add("lock-shape", where, `a dependency map has more than ${limits.maxDepsPerMap} entries`);
  const out: string[] = [];
  for (const n of names.slice(0, limits.maxDepsPerMap)) {
    if (!NAME_RE.test(n)) {
      f.add("invalid-spec", where, `dependency name ${safe(n, 60)} is not a valid npm name`);
    } else if (!specOk(map[n])) {
      f.add("invalid-spec", where, `${n} has a spec that is not a version range or tag (git, url, file, link, workspace and npm: alias specs are refused)`);
    } else {
      out.push(n);
    }
  }
  return out;
}

function sameMap(a: unknown, b: unknown): boolean {
  const empty = (v: unknown): boolean => v === undefined || (isObj(v) && Object.keys(v).length === 0);
  if (empty(a) && empty(b)) return true;
  if (!isObj(a) || !isObj(b)) return false;
  const ka = Object.keys(a).sort();
  const kb = Object.keys(b).sort();
  return ka.length === kb.length && ka.every((n, i) => n === kb[i] && a[n] === b[n]);
}

function platformList(e: Record<string, unknown>, field: "os" | "cpu" | "libc", key: string, f: Findings): string[] | undefined | null {
  if (!has(e, field)) return undefined;
  const v = e[field];
  const list = typeof v === "string" ? [v] : v;
  if (!Array.isArray(list) || list.length === 0 || list.length > 32 || !list.every((x) => typeof x === "string" && PLATFORM_VALUE_RE.test(x))) {
    f.add("invalid-platform-field", key, `${field} is not a short list of platform names`);
    return null;
  }
  return list as string[];
}

interface Edge {
  name: string;
  /** "required": dependencies and non-optional peers; "optional": optionalDependencies; "peer-optional". */
  kind: "required" | "optional" | "peer" | "peer-optional";
}

interface Node {
  key: string;
  name: string;
  version: string;
  url: string;
  integrity: string;
  hex: string;
  dev: boolean;
  optional: boolean;
  devOptional: boolean;
  peer: boolean;
  hasInstallScript: boolean;
  platformOk: boolean;
  edges: Edge[];
}

function edgesOf(e: Record<string, unknown>, key: string, limits: ModernLimits, f: Findings): Edge[] {
  const out: Edge[] = [];
  for (const n of depNames(e["dependencies"], key, limits, f)) out.push({ name: n, kind: "required" });
  for (const n of depNames(e["optionalDependencies"], key, limits, f)) out.push({ name: n, kind: "optional" });
  const meta = e["peerDependenciesMeta"];
  if (meta !== undefined && !isObj(meta)) f.add("lock-shape", key, "peerDependenciesMeta is not an object");
  for (const n of depNames(e["peerDependencies"], key, limits, f)) {
    const m = isObj(meta) ? meta[n] : undefined;
    out.push({ name: n, kind: isObj(m) && m["optional"] === true ? "peer-optional" : "peer" });
  }
  return out;
}

/** Node's lookup rule over lock keys: own node_modules first, then every ancestor's, then the root's. */
function resolveEdge(from: string, name: string, nodes: ReadonlyMap<string, Node>): string | null {
  let base = from;
  for (;;) {
    const candidate = base === "" ? `node_modules/${name}` : `${base}/node_modules/${name}`;
    if (nodes.has(candidate)) return candidate;
    if (base === "") return null;
    base = parentOfKey(base);
  }
}

/**
 * Plans the install of one npm package directory (its package.json and package-lock.json texts) for
 * `options.target`. Never throws.
 */
export function planModernLock(packageJsonText: unknown, lockText: unknown, options: ModernLockOptions): ModernLockResult {
  const f = new Findings();
  const target = parseTargetPlatform(options?.target);
  const limits = resolveLimits(options?.limits);
  if (target === null || limits === null || typeof options?.includeDev !== "boolean") {
    f.add("invalid-options", "", "target platform, includeDev or limits are invalid");
    return f.refusal();
  }
  const includeDev = options.includeDev;
  const pkg = parseText(packageJsonText, limits.maxPackageJsonBytes, "package.json", f);
  const lock = parseText(lockText, limits.maxLockBytes, "package-lock.json", f);
  if (pkg === null || lock === null) return f.refusal();

  for (const k of FORBIDDEN_ROOT_FIELDS) if (has(pkg, k)) f.add("forbidden-root-field", "", `package.json field ${k} is not supported`);
  for (const k of Object.keys(lock)) if (!LOCK_KEYS.includes(k)) f.add("lock-shape", "", `lock top-level key ${safe(k, 40)} is not allowed`);
  if (lock["lockfileVersion"] !== 3) f.add("lockfile-version", "", "lockfileVersion must be exactly 3 (regenerate with npm 9 or later)");
  if (has(lock, "requires") && lock["requires"] !== true) f.add("lock-shape", "", "requires must be true when present");
  const packages = lock["packages"];
  if (!isObj(packages)) {
    f.add("lock-shape", "", "the packages map is missing");
    return f.refusal();
  }
  const root = packages[""];
  if (!isObj(root)) {
    f.add("lock-shape", "", "the lock root entry is missing");
    return f.refusal();
  }
  for (const k of FORBIDDEN_ROOT_FIELDS) if (has(root, k)) f.add("forbidden-root-field", "", `lock root field ${k} is not supported`);
  for (const k of ["link", "inBundle", "hasShrinkwrap", "resolved"]) {
    if (has(root, k)) f.add("forbidden-root-field", "", `lock root field ${k} is not supported`);
  }
  if (has(root, "hasInstallScript") && root["hasInstallScript"] !== true) {
    f.add("lock-shape", "", "lock root hasInstallScript must be true when present");
  }
  for (const m of DEP_MAPS) {
    if (!sameMap(pkg[m], root[m])) f.add("root-mismatch", "", `package.json ${m} differ from the lock root (npm ci would refuse)`);
  }
  const keys = Object.keys(packages).filter((k) => k !== "");
  if (keys.length > limits.maxPackages) {
    f.add("too-many-packages", "", `the lock lists ${keys.length} packages; at most ${limits.maxPackages} are supported`);
    return f.refusal();
  }

  // ---- entries
  const nodes = new Map<string, Node>();
  const urlIntegrity = new Map<string, string>();
  const integrityUrl = new Map<string, string>();
  for (const key of keys) {
    if (key.length > 1000 || !KEY_RE.test(key)) {
      f.add("invalid-key", key, "not a plain node_modules path (workspace, link and traversal paths are refused)");
      continue;
    }
    if (depthOfKey(key) > limits.maxDepth) {
      f.add("too-deep", key, `nested deeper than ${limits.maxDepth} node_modules levels`);
      continue;
    }
    const e = packages[key];
    if (!isObj(e)) {
      f.add("lock-shape", key, "entry is not an object");
      continue;
    }
    const name = nameOfKey(key);
    const os = platformList(e, "os", key, f);
    const cpu = platformList(e, "cpu", key, f);
    const libc = platformList(e, "libc", key, f);
    if (os === null || cpu === null || libc === null) continue;
    const platformOk = platformMatches({ os: os ?? [], cpu: cpu ?? [], libc: libc ?? [] }, target);
    let bad = false;
    for (const k of Object.keys(e)) {
      if (k === "name") {
        f.add("alias-entry", key, "aliased packages (a name field) are not supported");
        bad = true;
      } else if (FORBIDDEN_ENTRY_FIELDS.includes(k)) {
        if (k === "bundleDependencies" && e["optional"] === true && !platformOk) continue;
        f.add("forbidden-entry-field", key, `field ${k} is not supported`);
        bad = true;
      } else if (!KNOWN_ENTRY_FIELDS.includes(k)) {
        f.add("unknown-entry-field", key, `field ${safe(k, 40)} is not a known npm lock field`);
        bad = true;
      }
    }
    for (const k of ["dev", "optional", "devOptional", "peer", "hasInstallScript"]) {
      if (has(e, k) && e[k] !== true) {
        f.add("lock-shape", key, `${k} must be true when present`);
        bad = true;
      }
    }
    const version = e["version"];
    if (typeof version !== "string" || !VERSION_RE.test(version)) {
      f.add("invalid-version", key, "version is missing or not a plain semver version");
      continue;
    }
    const url = canonicalTarballUrl(name, version);
    if (e["resolved"] !== url) {
      f.add("non-registry-resolved", key, `resolved is not ${MODERN_REGISTRY_ORIGIN}/<name>/-/<file>-<version>.tgz`);
      bad = true;
    }
    const integrity = e["integrity"];
    const hex = canonicalSha512Hex(integrity);
    if (hex === null || typeof integrity !== "string") {
      f.add("non-canonical-integrity", key, "integrity is not exactly one canonical sha512 value");
      continue;
    }
    // One name@version has one tarball; two different tarballs must not share an integrity.
    const priorIntegrity = urlIntegrity.get(url);
    const priorUrl = integrityUrl.get(integrity);
    if ((priorIntegrity !== undefined && priorIntegrity !== integrity) || (priorUrl !== undefined && priorUrl !== url)) {
      f.add("integrity-conflict", key, "the same tarball URL or integrity is bound to different values elsewhere in the lock");
      bad = true;
    }
    urlIntegrity.set(url, integrity);
    integrityUrl.set(integrity, url);
    const edges = edgesOf(e, key, limits, f);
    if (bad) continue;
    nodes.set(key, {
      key,
      name,
      version,
      url,
      integrity,
      hex,
      dev: e["dev"] === true,
      optional: e["optional"] === true,
      devOptional: e["devOptional"] === true,
      peer: e["peer"] === true,
      hasInstallScript: e["hasInstallScript"] === true,
      platformOk,
      edges,
    });
  }
  if (f.any) return f.refusal();

  // ---- platform and dev selection
  const skipped = new Map<string, SkipReason>();
  for (const n of nodes.values()) {
    if (!includeDev && n.dev) {
      skipped.set(n.key, "dev-omitted");
      continue;
    }
    if (!n.platformOk) {
      // optional and devOptional entries are allowed to fail on this platform; npm then skips them.
      const mayFail = n.optional || n.devOptional;
      if (mayFail) skipped.set(n.key, "platform");
      else f.add("platform-mismatch-required", n.key, `${n.name}@${n.version} does not support ${target.os}/${target.cpu}/${target.libc} and is not optional`);
    }
  }
  if (f.any) return f.refusal();

  // ---- reachability over installed edges
  const rootEdges: Edge[] = [];
  const rootDeps = root["dependencies"];
  const rootOpt = root["optionalDependencies"];
  const rootDev = root["devDependencies"];
  const rootPeer = root["peerDependencies"];
  const rootNames = (m: unknown): string[] => depNames(m, "lock root", limits, f);
  for (const n of rootNames(rootDeps)) rootEdges.push({ name: n, kind: "required" });
  for (const n of rootNames(rootOpt)) rootEdges.push({ name: n, kind: "optional" });
  for (const n of rootNames(rootPeer)) rootEdges.push({ name: n, kind: "peer" });
  const devRootEdges: Edge[] = rootNames(rootDev).map((n) => ({ name: n, kind: "required" }));
  if (includeDev) rootEdges.push(...devRootEdges);
  if (f.any) return f.refusal();

  const reached = new Set<string>();
  const unresolvedPeers = new Set<string>();
  const queue: Array<{ from: string; edges: readonly Edge[] }> = [{ from: "", edges: rootEdges }];
  while (queue.length > 0) {
    const { from, edges } = queue.pop() as { from: string; edges: readonly Edge[] };
    for (const edge of edges) {
      const at = resolveEdge(from, edge.name, nodes);
      const where = from === "" ? "lock root" : from;
      if (at === null) {
        if (edge.kind === "required") f.add("missing-dependency", where, `${edge.name} has no lock entry it resolves to`);
        else if (edge.kind === "peer") unresolvedPeers.add(`${where} -> ${edge.name}`);
        continue;
      }
      const skip = skipped.get(at);
      if (skip !== undefined) {
        if (skip === "platform" && edge.kind === "required") {
          f.add("required-edge-to-skipped", where, `${edge.name} is required but is skipped on this platform`);
        }
        if (skip === "dev-omitted" && edge.kind === "required") {
          f.add("flag-inconsistent", at, "flagged dev but required by a production package");
        }
        continue;
      }
      if (reached.has(at)) continue;
      reached.add(at);
      queue.push({ from: at, edges: (nodes.get(at) as Node).edges });
    }
  }
  if (f.any) return f.refusal();

  // Entries not reached: the dev-only part when dev is omitted, the optional subtree of a skipped
  // entry, or extraneous. (With dev included the dev flag does not change the install set, so it is
  // not cross-checked against reachability.)
  for (const n of nodes.values()) {
    if (reached.has(n.key) || skipped.has(n.key)) continue;
    if (!includeDev && n.devOptional) {
      skipped.set(n.key, "dev-omitted");
    } else if (n.optional || (includeDev && n.devOptional)) {
      skipped.set(n.key, "optional-subtree");
    } else {
      f.add("extraneous-entry", n.key, "not reachable from the root dependencies over installed packages");
    }
  }
  if (f.any) return f.refusal();

  const installs: PlannedTarball[] = [...reached]
    .map((k) => nodes.get(k) as Node)
    .map((n) => ({
      path: n.key,
      name: n.name,
      version: n.version,
      url: n.url,
      integrity: n.integrity,
      sha512Hex: n.hex,
      dev: n.dev,
      optional: n.optional || n.devOptional,
      hasInstallScript: n.hasInstallScript,
    }))
    .sort(byPath);
  const downloadsByUrl = new Map<string, ModernLockPlan["downloads"][number]>();
  for (const t of installs) {
    if (!downloadsByUrl.has(t.url)) downloadsByUrl.set(t.url, { name: t.name, version: t.version, url: t.url, integrity: t.integrity, sha512Hex: t.sha512Hex });
  }
  const downloads = [...downloadsByUrl.values()].sort((a, b) => (a.url < b.url ? -1 : a.url > b.url ? 1 : 0));
  const skippedOut: SkippedEntry[] = [...skipped.entries()]
    .map(([k, reason]) => {
      const n = nodes.get(k) as Node;
      return { path: k, name: n.name, version: n.version, reason };
    })
    .sort(byPath);

  return {
    ok: true,
    profile: MODERN_PROFILE_ID,
    target: { ...target },
    includeDev,
    packageJsonSha256: sha256(packageJsonText as string),
    lockSha256: sha256(lockText as string),
    installs,
    downloads,
    skipped: skippedOut,
    installScriptsNotRun: installs.filter((t) => t.hasInstallScript).map((t) => t.path),
    unresolvedPeers: [...unresolvedPeers].sort(),
    limits: { maxTarballBytes: limits.maxTarballBytes, maxTotalTarballBytes: limits.maxTotalTarballBytes },
  };
}

// ---------------------------------------------------------------------------
// Follow-up downloader check
// ---------------------------------------------------------------------------

export type TarballCheck = { ok: true; bytes: number } | { ok: false; reason: string };

/**
 * Checks one downloaded tarball against its planned download: the URL it was fetched from must be the
 * planned canonical URL, the size within the plan's bound, the bytes gzip-framed and their SHA-512
 * exactly the locked integrity. Never echoes the bytes.
 */
export function verifyPlannedTarball(
  planned: Pick<PlannedTarball, "url" | "sha512Hex">,
  fetchedUrl: string,
  bytes: Uint8Array,
  maxTarballBytes: number = MODERN_HARD_LIMITS.maxTarballBytes,
): TarballCheck {
  if (fetchedUrl !== planned.url) return { ok: false, reason: "fetched URL is not the planned canonical URL" };
  if (!(bytes instanceof Uint8Array)) return { ok: false, reason: "tarball bytes are missing" };
  if (bytes.length < 2 || bytes.length > Math.min(maxTarballBytes, MODERN_HARD_LIMITS.maxTarballBytes)) {
    return { ok: false, reason: "tarball size is out of range" };
  }
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return { ok: false, reason: "tarball is not gzip data" };
  if (createHash("sha512").update(bytes).digest("hex") !== planned.sha512Hex) {
    return { ok: false, reason: "tarball SHA-512 differs from the locked integrity" };
  }
  return { ok: true, bytes: bytes.length };
}

/**
 * A bounded, human-readable one-line summary of a modern result, for a finding detail. Never contains
 * input text beyond sanitized lock keys and counts.
 */
export function summarizeModernResult(r: ModernLockResult): string {
  if (r.ok) {
    const platform = r.skipped.filter((s) => s.reason === "platform").length;
    const subtree = r.skipped.filter((s) => s.reason === "optional-subtree").length;
    return safe(
      `${MODERN_PROFILE_ID} for ${r.target.os}/${r.target.cpu}/${r.target.libc}: ${r.installs.length} packages to install ` +
        `(${r.downloads.length} distinct tarballs), ${platform + subtree} optional packages skipped for this platform, ` +
        `${r.installScriptsNotRun.length} install scripts that would not run`,
      300,
    );
  }
  const parts = Object.entries(r.counts).map(([code, n]) => `${code} x${n}`);
  const first = r.findings[0];
  return safe(`${MODERN_PROFILE_ID} refused: ${parts.join(", ")}${first === undefined ? "" : `; first: ${first.path === "" ? "" : `${first.path}: `}${first.detail}`}`, 300);
}
