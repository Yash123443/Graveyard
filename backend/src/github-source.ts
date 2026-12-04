/**
 * github-source.ts — reads the four root files of the acquired commit INSIDE the acquisition
 * container, as the afterCheckout hook of GitAcquisition. Written without a shell; later compiled
 * and unit-tested (fake executor) in an external run. Not yet run against real Docker or GitHub.
 *
 * Why not export the tree: the host never receives the repository. It receives at most four small
 * text files, read as raw git blobs (`git cat-file blob`, which applies no checkout filters):
 *   1. `git ls-tree -z <commit> -- <fixed names>` lists which of the names exist at the root, with
 *      their mode and blob id (the names are constants; nothing from the repository is used in an
 *      argument except the 40-hex blob ids that git itself printed and this module re-validates);
 *   2. `git cat-file blob <id>` for each regular file (mode 100644 or 100755), output capped at
 *      MAX_ROOT_FILE_BYTES + 1 so an oversize file is detected, not truncated and trusted.
 * Entries that are not regular files (a directory or submodule named package.json) and oversize
 * files are reported as `unusable`; they are never read. All commands are `docker exec` argument
 * arrays through the injected executor (no shell). A failed or timed-out git command throws, which
 * fails the acquisition closed.
 *
 * Nested npm package: when the root package.json's `scripts.postinstall` is exactly the recognized
 * `npm --prefix <dir> install|ci` (project-detect.parseNestedInstallHook), `<dir>/package.json` and
 * `<dir>/package-lock.json` are listed and read the same way (same caps, raw blobs). The hook is
 * never run; the texts are data for npm-nested-policy.ts. The marker layout from the git tree
 * listing (HandoffInfo.layout) is passed through unchanged when present.
 *
 * Opt-in larger lockfiles (ReadRootFilesOptions.lockfileBytes, 2026-12-04, written by Kiro without
 * running anything): only `package-lock.json` (root and nested) may be larger, up to the npm-modern-v1
 * lock ceiling, and every blob read is then verified against its git blob id. Nothing else changes.
 *
 * @module github-source
 */

import { createHash } from "node:crypto";
import { ACQ_UID_GID, WORK_DIR } from "./acquisition-policy.js";
import type { ProcessExecutor, ProcessResult } from "./docker-sandbox.js";
import type { HandoffInfo } from "./git-acquisition.js";
import { MAX_ROOT_FILE_BYTES, ROOT_FILE_NAMES, type RootFiles } from "./github-analysis.js";
import { MODERN_HARD_LIMITS } from "./npm-modern-lock.js";
import { rootNestedInstallHook } from "./project-detect.js";

const STEP_TIMEOUT_MS = 30_000;
const LISTING_CAP_BYTES = 8 * 1024;
const REGULAR_MODES: readonly string[] = ["100644", "100755"];
const TREE_RECORD_RE = /^([0-7]{6}) ([a-z]{4,6}) ([0-9a-f]{40})\t(package\.json|package-lock\.json|build\.mjs|test\.mjs)$/;
const NESTED_RECORD_RE = /^([0-7]{6}) ([a-z]{4,6}) ([0-9a-f]{40})\t(.+)$/;

function nestedInstallDirectory(manifest: string | undefined): string | null {
  return rootNestedInstallHook(manifest)?.directory ?? null;
}

export interface ReadRootFilesOptions {
  /**
   * Opt-in (npm-modern-v1 planning): byte cap for the root and the nested `package-lock.json`, between
   * MAX_ROOT_FILE_BYTES and MODERN_HARD_LIMITS.maxLockBytes. Every other file keeps MAX_ROOT_FILE_BYTES.
   * When set, EVERY blob that is read is also checked for byte identity: the git blob id recomputed
   * from the received text (UTF-8) must equal the id git listed, so a lossy decode, a truncation or a
   * substituted blob makes the file unusable instead of trusted. Absent: the legacy reader, unchanged.
   */
  lockfileBytes?: number;
}

/** The git object id of a blob: SHA-1 of `blob <size>\0<bytes>`. */
export function gitBlobId(bytes: Uint8Array): string {
  return createHash("sha1").update(`blob ${bytes.length}\0`, "utf8").update(bytes).digest("hex");
}

const LOCK_NAME = "package-lock.json";

export async function readRootFiles(executor: ProcessExecutor, info: HandoffInfo, options: ReadRootFilesOptions = {}): Promise<RootFiles> {
  const lockCap = options.lockfileBytes;
  if (lockCap !== undefined && (!Number.isInteger(lockCap) || lockCap < MAX_ROOT_FILE_BYTES || lockCap > MODERN_HARD_LIMITS.maxLockBytes)) {
    throw new Error("invalid lockfile byte cap");
  }
  const identity = lockCap !== undefined;
  const capFor = (name: string): number => (lockCap !== undefined && (name === LOCK_NAME || name.endsWith(`/${LOCK_NAME}`)) ? lockCap : MAX_ROOT_FILE_BYTES);
  /** Reads one blob; null when it is oversize or (opt-in) not byte-identical to the listed id. */
  const readBlob = async (name: string, id: string): Promise<string | null> => {
    const cap = capFor(name);
    const r = await run(["cat-file", "blob", id], cap + 1);
    if (r.truncated) return null;
    const bytes = Buffer.from(r.stdout, "utf8");
    if (bytes.length > cap) return null;
    if (identity && gitBlobId(bytes) !== id) return null;
    return r.stdout;
  };
  const run = async (gitArgs: readonly string[], cap: number): Promise<ProcessResult> => {
    if (info.signal?.aborted === true) throw new Error("aborted");
    if (info.remainingMs < 1_000) throw new Error("no time left for reading the root files");
    const r = await executor(
      info.dockerBinary,
      ["exec", "--user", ACQ_UID_GID, "--workdir", WORK_DIR, info.containerName, "git", ...gitArgs],
      {
        timeoutMs: Math.min(STEP_TIMEOUT_MS, info.remainingMs),
        maxOutputBytes: cap,
        ...(info.signal === undefined ? {} : { signal: info.signal }),
      },
    );
    if (r.timedOut || r.aborted) throw new Error("a git read timed out or was aborted");
    if (r.exitCode !== 0) throw new Error("a git read failed");
    return r;
  };

  const listing = await run(["ls-tree", "-z", info.commit, "--", ...ROOT_FILE_NAMES], LISTING_CAP_BYTES);
  if (listing.truncated) throw new Error("root listing is larger than expected");

  const blobs = new Map<string, string>();
  const unusable: string[] = [];
  for (const record of listing.stdout.split("\0")) {
    if (record === "") continue;
    const m = TREE_RECORD_RE.exec(record);
    if (m === null) throw new Error("unexpected root tree entry");
    const mode = m[1] as string;
    const id = m[3] as string;
    const name = m[4] as string;
    if (!REGULAR_MODES.includes(mode) || m[2] !== "blob") unusable.push(name);
    else blobs.set(name, id);
  }

  const text = new Map<string, string>();
  for (const [name, id] of blobs) {
    const t = await readBlob(name, id);
    if (t === null) {
      unusable.push(name);
      continue;
    }
    text.set(name, t);
  }

  const directory = nestedInstallDirectory(text.get("package.json"));
  const nested = directory === null ? undefined : await run(
    ["ls-tree", "-z", info.commit, "--", `${directory}/package.json`, `${directory}/package-lock.json`],
    LISTING_CAP_BYTES,
  );
  if (nested?.truncated) throw new Error("nested npm listing is larger than expected");
  // Only the two requested child names are considered; their blobs are read exactly like root files.
  const nestedBlobs = new Map<string, string>();
  const nestedUnusable: string[] = [];
  const wanted = directory === null ? [] : [`${directory}/package.json`, `${directory}/package-lock.json`];
  for (const record of nested?.stdout.split("\0") ?? []) {
    if (record === "") continue;
    const m = NESTED_RECORD_RE.exec(record);
    const name = m?.[4];
    if (m === null || name === undefined || !wanted.includes(name)) continue;
    if (!REGULAR_MODES.includes(m[1] as string) || m[2] !== "blob") nestedUnusable.push(name);
    else nestedBlobs.set(name, m[3] as string);
  }
  const nestedText = new Map<string, string>();
  for (const [name, id] of nestedBlobs) {
    const t = await readBlob(name, id);
    if (t === null) {
      nestedUnusable.push(name);
      continue;
    }
    nestedText.set(name, t);
  }
  const hook = rootNestedInstallHook(text.get("package.json"));

  return {
    packageJson: text.get("package.json") ?? null,
    packageLock: text.get("package-lock.json") ?? null,
    buildMjs: text.get("build.mjs") ?? null,
    testMjs: text.get("test.mjs") ?? null,
    unusable: unusable.sort(),
    ...(info.layout === undefined ? {} : { layout: info.layout }),
    ...(directory === null ? {} : { nestedNpm: {
      directory,
      ...(hook === null ? {} : { command: hook.command }),
      hasManifest: nestedBlobs.has(`${directory}/package.json`),
      hasLockfile: nestedBlobs.has(`${directory}/package-lock.json`),
      packageJson: nestedText.get(`${directory}/package.json`) ?? null,
      packageLock: nestedText.get(`${directory}/package-lock.json`) ?? null,
      unusable: nestedUnusable.sort(),
    } }),
  };
}
