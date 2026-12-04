/**
 * project-detect.ts — pure, bounded detection of a fetched commit's project layout: package managers
 * (npm, pnpm, Yarn, Bun), workspaces, a recognized nested npm install hook, other languages, and the
 * declared build and test commands. No I/O, no process, no network. Written without running the
 * compiler or the tests (UNVERIFIED until the operator runs the suite).
 *
 * Inputs are data that the worker already has:
 *   - `layout`: a bounded list of marker paths (root files and files one directory deep) taken from
 *     the `git ls-tree -r -l -z --full-tree` listing that git-acquisition.ts already ran and
 *     validated with checkTreeListing (collectLayoutPaths below). Only presence is used; no file
 *     content beyond the root package.json is read for detection;
 *   - the root package.json text (github-source.ts), and for a recognized nested hook the child's
 *     package.json text.
 *
 * What it decides is descriptive only. It never makes a repository runnable: the npm policies
 * (npm-scripts-policy.ts, npm-nested-policy.ts, npm-lock-policy.ts, npm-operator-fixture.ts) decide
 * that. It produces clear "unsupported" findings for combinations this worker does not execute:
 * pnpm, Yarn and Bun projects, workspaces, a lockfile other than package-lock.json in a nested
 * install directory, unrecognized install hooks and non-Node projects.
 *
 * Why pnpm and Yarn are detected and not run: the acquisition container runs `npm ci` through the
 * registry.npmjs.org-only proxy and the host verifies an npm cacache export against the lockfile
 * integrities (npm-registry-cache.ts). pnpm needs its own store layout and usually a corepack
 * download of pnpm itself, and Yarn needs its own cache format (and for Yarn Berry, corepack and
 * often committed plugins). Neither has a host-side cache verifier here, so executing them would
 * require either unverified caches or broader egress. Both are refused.
 *
 * @module project-detect
 */

/** Root-level and one-level-deep file names whose presence is recorded. */
const MARKER_NAMES: ReadonlySet<string> = new Set([
  // Node.js package managers
  "package.json",
  "package-lock.json",
  "npm-shrinkwrap.json",
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
  "yarn.lock",
  ".yarnrc.yml",
  ".yarnrc",
  "bun.lockb",
  "bun.lock",
  "lerna.json",
  "nx.json",
  "turbo.json",
  "deno.json",
  "deno.jsonc",
  // Other languages and build systems
  "pyproject.toml",
  "requirements.txt",
  "setup.py",
  "Pipfile",
  "poetry.lock",
  "uv.lock",
  "go.mod",
  "Cargo.toml",
  "pom.xml",
  "build.gradle",
  "build.gradle.kts",
  "Gemfile",
  "composer.json",
  "mix.exs",
  "Package.swift",
  "CMakeLists.txt",
  "Makefile",
]);
/** Root-level extensions that identify a .NET project. */
const DOTNET_EXT_RE = /\.(?:sln|csproj|fsproj|vbproj)$/;

export const MAX_LAYOUT_PATHS = 64;
const TREE_LINE_RE = /^([0-7]{6}) (blob|commit|tree) ([0-9a-f]{40}) +(-|[0-9]{1,15})\t([\s\S]+)$/;
const DIR_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const MAX_COMMAND_CHARS = 200;

/** Marker paths of one commit, from the validated tree listing. `truncated` is true when more existed. */
export interface ProjectLayout {
  readonly paths: readonly string[];
  readonly truncated: boolean;
}

/**
 * Collects marker paths from `git ls-tree -r -l -z --full-tree` output that checkTreeListing has
 * already accepted. Keeps regular blobs at the root or one directory deep whose base name is a
 * marker (plus root .NET project files), never anything below node_modules. Sorted, bounded.
 * Never throws; a record it does not understand is skipped (the listing was validated before).
 */
export function collectLayoutPaths(listing: string): ProjectLayout {
  const found = new Set<string>();
  let truncated = false;
  for (const rec of listing.split("\0")) {
    if (rec === "") continue;
    const m = TREE_LINE_RE.exec(rec);
    if (m === null) continue;
    const mode = m[1] as string;
    if (m[2] !== "blob" || (mode !== "100644" && mode !== "100755")) continue;
    const path = m[5] as string;
    const segs = path.split("/");
    if (segs.length > 2 || segs.some((s) => s.toLowerCase() === "node_modules")) continue;
    const base = segs[segs.length - 1] as string;
    const marker = MARKER_NAMES.has(base) || (segs.length === 1 && DOTNET_EXT_RE.test(base));
    if (!marker) continue;
    if (segs.length === 2 && !DIR_RE.test(segs[0] as string)) continue;
    if (found.size >= MAX_LAYOUT_PATHS) {
      truncated = true;
      continue;
    }
    found.add(path);
  }
  return { paths: [...found].sort(), truncated };
}

// ---------------------------------------------------------------------------
// Nested npm install hook
// ---------------------------------------------------------------------------

/** The ONLY recognized root install hook: `npm --prefix <dir> install` or `npm --prefix <dir> ci`. */
const NESTED_INSTALL_RE = /^npm --prefix (?:\.\/)?([A-Za-z0-9][A-Za-z0-9_-]{0,63}) (install|ci)$/;

export interface NestedInstallHook {
  /** A single plain directory name directly below the repository root. */
  directory: string;
  verb: "install" | "ci";
  /** The exact hook text (validated by the pattern above, so printable and bounded). */
  command: string;
}

/**
 * Recognizes exactly `npm --prefix <dir> install|ci` (optionally `./<dir>`), with no surrounding
 * whitespace, no other flags and no other command. `<dir>` is one plain path segment and never
 * node_modules. Everything else is null: the hook is then not translated and the existing install
 * script policy refuses the repository.
 */
export function parseNestedInstallHook(command: unknown): NestedInstallHook | null {
  if (typeof command !== "string") return null;
  const m = NESTED_INSTALL_RE.exec(command);
  if (m === null) return null;
  const directory = m[1] as string;
  if (directory.toLowerCase() === "node_modules") return null;
  return { directory, verb: m[2] as "install" | "ci", command };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function parseObject(text: string | null | undefined): Record<string, unknown> | null {
  if (typeof text !== "string") return null;
  try {
    const doc: unknown = JSON.parse(text);
    return isObj(doc) ? doc : null;
  } catch {
    return null;
  }
}

/** The recognized nested hook of a root package.json (`scripts.postinstall`), or null. Never throws. */
export function rootNestedInstallHook(packageJsonText: string | null | undefined): NestedInstallHook | null {
  const doc = parseObject(packageJsonText);
  const scripts = doc === null ? undefined : doc["scripts"];
  return isObj(scripts) ? parseNestedInstallHook(scripts["postinstall"]) : null;
}

// ---------------------------------------------------------------------------
// Detection
// ---------------------------------------------------------------------------

export type PackageManager = "npm" | "pnpm" | "yarn" | "yarn-berry" | "bun" | "unknown";

export type DetectionCode =
  | "pnpm-not-supported"
  | "yarn-not-supported"
  | "bun-not-supported"
  | "workspaces-not-supported"
  | "nested-lockfile-not-npm"
  | "nested-lockfile-missing"
  | "install-hook-not-recognized"
  | "non-node-project";

export interface DetectionFinding {
  code: DetectionCode;
  detail: string;
}

export interface DetectedPackage {
  /** "" for the repository root, else a directory name directly below it. */
  directory: string;
  manager: PackageManager;
  lockfiles: string[];
  /** Set when the package.json declares `packageManager` (printable, bounded). */
  declaredPackageManager: string | null;
}

export interface ProjectDetection {
  /** False when no tree listing was available; then only package.json content was used. */
  layoutKnown: boolean;
  layoutTruncated: boolean;
  languages: string[];
  packages: DetectedPackage[];
  workspaces: string[];
  /** Root `scripts.build` / `scripts.test` as untrusted printable text (bounded), or null. */
  commands: { build: string | null; test: string | null };
  /** Root install-time scripts that are present (names only). */
  installHooks: string[];
  nestedInstall: { directory: string; command: string; translatedTo: string } | null;
  /** Combinations this worker does not execute. Empty does NOT mean the policies will accept the repository. */
  unsupported: DetectionFinding[];
  /** Observations that do not block by themselves. */
  notes: string[];
}

export interface DetectionInput {
  layout?: ProjectLayout | undefined;
  packageJson: string | null;
  /** The child package.json text of a recognized nested hook, when it was read. */
  nestedPackageJson?: string | null;
}

const LANGUAGE_MARKERS: ReadonlyArray<[string, readonly string[]]> = [
  ["python", ["pyproject.toml", "requirements.txt", "setup.py", "Pipfile", "poetry.lock", "uv.lock"]],
  ["go", ["go.mod"]],
  ["rust", ["Cargo.toml"]],
  ["java", ["pom.xml", "build.gradle", "build.gradle.kts"]],
  ["ruby", ["Gemfile"]],
  ["php", ["composer.json"]],
  ["elixir", ["mix.exs"]],
  ["swift", ["Package.swift"]],
  ["c-cpp", ["CMakeLists.txt"]],
  ["deno", ["deno.json", "deno.jsonc"]],
];
const INSTALL_HOOK_NAMES: readonly string[] = ["preinstall", "install", "postinstall", "prepare"];

const printable = (v: unknown, max = MAX_COMMAND_CHARS): string | null => {
  if (typeof v !== "string" || v.length === 0) return null;
  const t = v.replace(/[^\x20-\x7e]/g, "?");
  return t.length > max ? `${t.slice(0, max)}...` : t;
};

function managerOf(lockfiles: readonly string[], berry: boolean): PackageManager {
  if (lockfiles.length === 0) return "unknown";
  if (lockfiles.length > 1) return "unknown";
  const l = lockfiles[0] as string;
  if (l === "package-lock.json" || l === "npm-shrinkwrap.json") return "npm";
  if (l === "pnpm-lock.yaml") return "pnpm";
  if (l === "yarn.lock") return berry ? "yarn-berry" : "yarn";
  return "bun";
}

const LOCKFILES: readonly string[] = ["package-lock.json", "npm-shrinkwrap.json", "pnpm-lock.yaml", "yarn.lock", "bun.lockb", "bun.lock"];

/** Pure. Never throws. */
export function detectProject(input: DetectionInput): ProjectDetection {
  const layout = input.layout;
  const paths = new Set(layout?.paths ?? []);
  const root = parseObject(input.packageJson);
  const unsupported: DetectionFinding[] = [];
  const notes: string[] = [];
  const at = (dir: string, name: string): boolean => paths.has(dir === "" ? name : `${dir}/${name}`);
  const where = (dir: string): string => (dir === "" ? "the repository root" : `${dir}/`);

  // Languages: from markers (root only), plus javascript when a root package.json exists.
  const languages: string[] = [];
  if (input.packageJson !== null || at("", "package.json")) languages.push("javascript");
  for (const [lang, markers] of LANGUAGE_MARKERS) if (markers.some((m) => at("", m))) languages.push(lang);
  if ([...paths].some((p) => !p.includes("/") && DOTNET_EXT_RE.test(p))) languages.push("dotnet");

  // Package directories: the root (when it has a package.json) and first-level directories with one.
  const dirs = new Set<string>();
  if (input.packageJson !== null || at("", "package.json")) dirs.add("");
  for (const p of paths) {
    const segs = p.split("/");
    if (segs.length === 2 && segs[1] === "package.json") dirs.add(segs[0] as string);
  }
  const berryRoot = at("", ".yarnrc.yml");
  const packages: DetectedPackage[] = [];
  for (const dir of [...dirs].sort()) {
    const lockfiles = LOCKFILES.filter((l) => at(dir, l));
    const doc = dir === "" ? root : null;
    const pm = doc === null ? null : printable(doc["packageManager"], 60);
    let manager = managerOf(lockfiles, berryRoot || at(dir, ".yarnrc.yml"));
    if (manager === "unknown" && lockfiles.length === 0 && pm !== null) {
      if (pm.startsWith("pnpm@")) manager = "pnpm";
      else if (pm.startsWith("yarn@")) manager = /^yarn@1\./.test(pm) ? "yarn" : "yarn-berry";
      else if (pm.startsWith("bun@")) manager = "bun";
      else if (pm.startsWith("npm@")) manager = "npm";
    }
    packages.push({ directory: dir, manager, lockfiles, declaredPackageManager: pm });
    if (lockfiles.length > 1) notes.push(`${where(dir)} has more than one lockfile (${lockfiles.join(", ")}); only package-lock.json is ever used.`);
  }

  const rootPkg = packages.find((p) => p.directory === "");
  if (rootPkg !== undefined) {
    const rootLocks = rootPkg.lockfiles;
    const npmLock = rootLocks.includes("package-lock.json");
    if (!npmLock && (rootPkg.manager === "pnpm" || rootLocks.includes("pnpm-lock.yaml"))) {
      unsupported.push({
        code: "pnpm-not-supported",
        detail: "This is a pnpm project (pnpm-lock.yaml or packageManager pnpm). The worker installs only npm package-lock.json projects; pnpm needs its own store and a verified cache this sandbox does not have, so it is detected but not run.",
      });
    }
    if (!npmLock && (rootPkg.manager === "yarn" || rootPkg.manager === "yarn-berry" || rootLocks.includes("yarn.lock"))) {
      unsupported.push({
        code: "yarn-not-supported",
        detail: `This is a Yarn${rootPkg.manager === "yarn-berry" ? " Berry (v2+)" : ""} project (yarn.lock or packageManager yarn). The worker installs only npm package-lock.json projects; Yarn's cache cannot be verified by the host here, so it is detected but not run.`,
      });
    }
    if (!npmLock && (rootPkg.manager === "bun" || rootLocks.some((l) => l.startsWith("bun.")))) {
      unsupported.push({ code: "bun-not-supported", detail: "This is a Bun project (bun.lock or bun.lockb). Bun is not available in the sandbox image, so it is detected but not run." });
    }
  }

  // Workspaces.
  const workspaces: string[] = [];
  if (root !== null && root["workspaces"] !== undefined) workspaces.push("package.json workspaces");
  if (at("", "pnpm-workspace.yaml")) workspaces.push("pnpm-workspace.yaml");
  if (at("", "lerna.json")) workspaces.push("lerna.json");
  if (at("", "nx.json")) workspaces.push("nx.json");
  if (at("", "turbo.json")) workspaces.push("turbo.json");
  if (workspaces.length > 0) {
    unsupported.push({
      code: "workspaces-not-supported",
      detail: `The repository declares a multi-package workspace (${workspaces.join(", ")}). Workspaces are not run; the only multi-package layout supported is a root package plus one child installed by a root postinstall of exactly \`npm --prefix <dir> install\` (or ci).`,
    });
  }

  // Declared commands and install hooks of the root.
  const scripts = root !== null && isObj(root["scripts"]) ? (root["scripts"] as Record<string, unknown>) : null;
  const commands = { build: scripts === null ? null : printable(scripts["build"]), test: scripts === null ? null : printable(scripts["test"]) };
  const installHooks = scripts === null ? [] : INSTALL_HOOK_NAMES.filter((h) => Object.prototype.hasOwnProperty.call(scripts, h));

  // Nested install hook.
  const hook = rootNestedInstallHook(input.packageJson);
  let nestedInstall: ProjectDetection["nestedInstall"] = null;
  if (hook !== null) {
    nestedInstall = {
      directory: hook.directory,
      command: hook.command,
      translatedTo: `npm ci --offline --ignore-scripts in ${hook.directory}/ (the hook itself is never executed)`,
    };
    if (layout !== undefined) {
      const childLocks = LOCKFILES.filter((l) => at(hook.directory, l));
      if (!childLocks.includes("package-lock.json")) {
        if (childLocks.length > 0) {
          unsupported.push({
            code: "nested-lockfile-not-npm",
            detail: `The root install hook installs ${hook.directory}/, which has ${childLocks.join(", ")} instead of package-lock.json. Only npm lockfiles are installed.`,
          });
        } else {
          unsupported.push({
            code: "nested-lockfile-missing",
            detail: `The root install hook installs ${hook.directory}/, which has no package-lock.json. An unlocked install would resolve versions at run time, so it is not run.`,
          });
        }
      }
    }
    const child = parseObject(input.nestedPackageJson);
    if (child !== null && child["workspaces"] !== undefined) {
      unsupported.push({ code: "workspaces-not-supported", detail: `${hook.directory}/package.json declares workspaces, which are not run.` });
    }
  } else if (scripts !== null && installHooks.length > 0) {
    const shown = installHooks.map((h) => `${h}: ${printable(scripts[h], 80) ?? "(not text)"}`).join("; ");
    unsupported.push({
      code: "install-hook-not-recognized",
      detail: `package.json has install-time scripts (${shown}). Install scripts are never run. The only translated hook is a postinstall of exactly \`npm --prefix <dir> install\` or \`npm --prefix <dir> ci\`.`,
    });
  }

  // Non-Node projects.
  if (input.packageJson === null && !at("", "package.json")) {
    const other = languages.filter((l) => l !== "javascript");
    if (other.length > 0) {
      unsupported.push({
        code: "non-node-project",
        detail: `Detected ${other.join(", ")} project files at the root and no package.json. This worker builds and tests only npm projects; other languages are detected but not run.`,
      });
    }
  } else if (languages.length > 1) {
    notes.push(`Other project files were found at the root (${languages.filter((l) => l !== "javascript").join(", ")}); only the npm package is considered.`);
  }

  for (const p of packages) {
    if (p.directory !== "" && p.directory !== hook?.directory) {
      notes.push(`${p.directory}/ has its own package.json but is not installed by a recognized root hook, so its dependencies are not installed.`);
    }
  }

  return {
    layoutKnown: layout !== undefined,
    layoutTruncated: layout?.truncated === true,
    languages,
    packages,
    workspaces,
    commands,
    installHooks,
    nestedInstall,
    unsupported: unsupported.slice(0, 10),
    notes: notes.slice(0, 10),
  };
}

/** Plain JSON projection for stored results. */
export function projectDetectionSection(d: ProjectDetection): Record<string, unknown> {
  return {
    layoutKnown: d.layoutKnown,
    layoutTruncated: d.layoutTruncated,
    languages: d.languages,
    packages: d.packages.map((p) => ({ directory: p.directory, manager: p.manager, lockfiles: p.lockfiles, declaredPackageManager: p.declaredPackageManager })),
    workspaces: d.workspaces,
    declaredCommands: d.commands,
    installHooks: d.installHooks,
    nestedInstall: d.nestedInstall,
    unsupported: d.unsupported.map((f) => ({ code: f.code, detail: f.detail })),
    notes: d.notes,
  };
}
