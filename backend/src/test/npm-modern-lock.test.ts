/**
 * npm-modern-lock.test.ts — focused tests for the opt-in npm-modern-v1 lock profile (npm-modern-lock.ts),
 * the opt-in larger, byte-identity-checked root/nested file reads (github-source.ts) and the advisory
 * modern assessment of a refused npm-scripts plan (npm-nested-policy.ts).
 *
 * Synthetic lockfiles only: names mimic a Vite frontend (TRACEWISE shape) but every integrity is the
 * SHA-512 of invented bytes. No Docker, no network, no git, no npm. Written by Kiro without running the
 * compiler or this file.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import type { ProcessExecutor, ProcessOptions, ProcessResult } from "../docker-sandbox.js";
import type { HandoffInfo } from "../git-acquisition.js";
import type { RootFiles } from "../github-analysis.js";
import { MAX_ROOT_FILE_BYTES } from "../github-analysis.js";
import { gitBlobId, readRootFiles } from "../github-source.js";
import {
  MAX_FINDINGS,
  MODERN_HARD_LIMITS,
  NODE_ALPINE_X64,
  PER_CODE_LISTED,
  canonicalSha512Hex,
  canonicalTarballUrl,
  parseTargetPlatform,
  planModernLock,
  platformMatches,
  verifyPlannedTarball,
  type ModernLockPlan,
  type ModernLockResult,
  type TargetPlatform,
} from "../npm-modern-lock.js";
import { assessModernProject, planScriptsProject } from "../npm-nested-policy.js";
import { lockEntry, operatorDoc, textsOf, type Json, type OperatorDoc } from "./operator-fixture-helpers.js";

// ---------------------------------------------------------------------------
// Builders
// ---------------------------------------------------------------------------

const integ = (name: string, version: string): string =>
  `sha512-${createHash("sha512").update(`synthetic ${name}@${version}`).digest("base64")}`;

function entry(name: string, version: string, extra: Json = {}): Json {
  return { version, resolved: canonicalTarballUrl(name, version), integrity: integ(name, version), ...extra };
}

interface Doc {
  pkg: Json;
  lock: Json;
}

const texts = (d: Doc): { pkg: string; lock: string } => ({
  pkg: `${JSON.stringify(d.pkg, null, 2)}\n`,
  lock: `${JSON.stringify(d.lock, null, 2)}\n`,
});

/**
 * A Vite-like frontend: react (prod), vite + @vitejs/plugin-react (dev), esbuild and rollup with
 * platform packages, the fsevents install marker, and one nested duplicate name (semver 6 under @babel/core).
 */
function frontendDoc(): Doc {
  const name = "frontend";
  const version = "0.0.0";
  const dependencies = { react: "^18.2.0" };
  const devDependencies = { "@vitejs/plugin-react": "^4.2.0", vite: "^5.0.0" };
  return {
    pkg: { name, version, private: true, type: "module", scripts: { build: "vite build" }, dependencies, devDependencies },
    lock: {
      name,
      version,
      lockfileVersion: 3,
      requires: true,
      packages: {
        "": { name, version, dependencies: { ...dependencies }, devDependencies: { ...devDependencies } },
        "node_modules/react": entry("react", "18.2.0", { dependencies: { "loose-envify": "^1.1.0" }, engines: { node: ">=0.10.0" } }),
        "node_modules/loose-envify": entry("loose-envify", "1.4.0", { bin: { "loose-envify": "cli.js" }, license: "MIT" }),
        "node_modules/vite": entry("vite", "5.0.0", {
          dev: true,
          dependencies: { esbuild: "^0.19.3", rollup: "^4.2.0", semver: "^7.5.0" },
          optionalDependencies: { fsevents: "~2.3.3" },
          peerDependencies: { less: "*" },
          peerDependenciesMeta: { less: { optional: true } },
        }),
        "node_modules/fsevents": entry("fsevents", "2.3.3", { dev: true, optional: true, hasInstallScript: true, os: ["darwin"] }),
        "node_modules/esbuild": entry("esbuild", "0.19.0", {
          dev: true,
          hasInstallScript: true,
          optionalDependencies: { "@esbuild/darwin-arm64": "0.19.0", "@esbuild/linux-x64": "0.19.0" },
        }),
        "node_modules/@esbuild/linux-x64": entry("@esbuild/linux-x64", "0.19.0", { dev: true, optional: true, os: ["linux"], cpu: ["x64"] }),
        "node_modules/@esbuild/darwin-arm64": entry("@esbuild/darwin-arm64", "0.19.0", {
          dev: true, optional: true, os: ["darwin"], cpu: ["arm64"], dependencies: { "darwin-helper": "1.0.0" },
        }),
        "node_modules/darwin-helper": entry("darwin-helper", "1.0.0", { dev: true, optional: true }),
        "node_modules/rollup": entry("rollup", "4.9.0", {
          dev: true,
          optionalDependencies: { "@rollup/rollup-linux-x64-gnu": "4.9.0", "@rollup/rollup-linux-x64-musl": "4.9.0" },
        }),
        "node_modules/@rollup/rollup-linux-x64-musl": entry("@rollup/rollup-linux-x64-musl", "4.9.0", {
          dev: true, optional: true, os: ["linux"], cpu: ["x64"], libc: ["musl"],
        }),
        "node_modules/@rollup/rollup-linux-x64-gnu": entry("@rollup/rollup-linux-x64-gnu", "4.9.0", {
          dev: true, optional: true, os: ["linux"], cpu: ["x64"], libc: ["glibc"],
        }),
        "node_modules/@vitejs/plugin-react": entry("@vitejs/plugin-react", "4.2.0", { dev: true, dependencies: { "@babel/core": "^7.23.0" } }),
        "node_modules/@babel/core": entry("@babel/core", "7.23.0", { dev: true, dependencies: { semver: "^6.3.1" } }),
        "node_modules/@babel/core/node_modules/semver": entry("semver", "6.3.1", { dev: true, bin: { semver: "bin/semver.js" } }),
        "node_modules/semver": entry("semver", "7.5.4", { dev: true }),
      },
    },
  };
}

/** A minimal doc whose root depends on `deps` and whose lock has exactly `packages`. */
function smallDoc(deps: Record<string, string>, packages: Json): Doc {
  const name = "small";
  const version = "1.0.0";
  return {
    pkg: { name, version, dependencies: { ...deps } },
    lock: { name, version, lockfileVersion: 3, requires: true, packages: { "": { name, version, dependencies: { ...deps } }, ...packages } },
  };
}

const plan = (d: Doc, target: TargetPlatform = NODE_ALPINE_X64, includeDev = true): ModernLockResult => {
  const t = texts(d);
  return planModernLock(t.pkg, t.lock, { target, includeDev });
};

function accepted(r: ModernLockResult): ModernLockPlan {
  if (!r.ok) return assert.fail(`expected a plan: ${JSON.stringify(r.findings)}`);
  return r;
}

function codes(r: ModernLockResult): string[] {
  if (r.ok) return assert.fail("expected a refusal");
  return Object.keys(r.counts);
}

const paths = (xs: ReadonlyArray<{ path: string }>): string[] => xs.map((x) => x.path);

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

describe("npm-modern-v1 helpers", () => {
  it("builds canonical scoped and unscoped registry URLs", () => {
    assert.equal(canonicalTarballUrl("react", "18.2.0"), "https://registry.npmjs.org/react/-/react-18.2.0.tgz");
    assert.equal(canonicalTarballUrl("@esbuild/linux-x64", "0.19.0"), "https://registry.npmjs.org/@esbuild/linux-x64/-/linux-x64-0.19.0.tgz");
    assert.equal(canonicalTarballUrl("x", "1.0.0-beta.1"), "https://registry.npmjs.org/x/-/x-1.0.0-beta.1.tgz");
  });

  it("accepts only one canonical sha512 integrity", () => {
    const good = integ("a", "1.0.0");
    assert.equal(canonicalSha512Hex(good), createHash("sha512").update("synthetic a@1.0.0").digest("hex"));
    assert.equal(canonicalSha512Hex(`${good} sha1-AAAAAAAAAAAAAAAAAAAAAAAAAAA=`), null);
    assert.equal(canonicalSha512Hex("sha1-AAAAAAAAAAAAAAAAAAAAAAAAAAA="), null);
    // The last base64 digit of 64 bytes carries 4 unused bits; 'B' sets one, so the text is not canonical.
    assert.equal(canonicalSha512Hex(`${good.slice(0, 7 + 85)}B==`), null);
  });

  it("evaluates os, cpu and libc like npm-install-checks", () => {
    const musl = NODE_ALPINE_X64;
    const glibc: TargetPlatform = { os: "linux", cpu: "x64", libc: "glibc" };
    assert.equal(platformMatches({}, musl), true);
    assert.equal(platformMatches({ os: ["darwin"] }, musl), false);
    assert.equal(platformMatches({ os: ["!win32"] }, musl), true);
    assert.equal(platformMatches({ os: ["!linux"] }, musl), false);
    assert.equal(platformMatches({ os: ["any"] }, musl), true);
    assert.equal(platformMatches({ os: ["linux"], cpu: ["arm64"] }, musl), false);
    assert.equal(platformMatches({ os: ["linux"], cpu: ["x64"], libc: ["musl"] }, musl), true);
    assert.equal(platformMatches({ os: ["linux"], cpu: ["x64"], libc: ["musl"] }, glibc), false);
    assert.equal(platformMatches({ libc: ["glibc"] }, glibc), true);
  });

  it("validates the target platform strictly", () => {
    assert.deepEqual(parseTargetPlatform({ os: "linux", cpu: "arm64", libc: "glibc" }), { os: "linux", cpu: "arm64", libc: "glibc" });
    for (const bad of [null, {}, { os: "darwin", cpu: "x64", libc: "musl" }, { os: "linux", cpu: "ia32", libc: "musl" }, { os: "linux", cpu: "x64", libc: "musl", extra: 1 }]) {
      assert.equal(parseTargetPlatform(bad), null, JSON.stringify(bad));
    }
  });
});

// ---------------------------------------------------------------------------
// Planner: acceptance
// ---------------------------------------------------------------------------

describe("npm-modern-v1 plan", () => {
  it("plans a Vite-like frontend for linux/x64/musl: scoped and nested paths, musl packages, fsevents skipped", () => {
    const p = accepted(plan(frontendDoc()));
    assert.deepEqual(paths(p.installs), [
      "node_modules/@babel/core",
      "node_modules/@babel/core/node_modules/semver",
      "node_modules/@esbuild/linux-x64",
      "node_modules/@rollup/rollup-linux-x64-musl",
      "node_modules/@vitejs/plugin-react",
      "node_modules/esbuild",
      "node_modules/loose-envify",
      "node_modules/react",
      "node_modules/rollup",
      "node_modules/semver",
      "node_modules/vite",
    ]);
    assert.deepEqual(p.skipped, [
      { path: "node_modules/@esbuild/darwin-arm64", name: "@esbuild/darwin-arm64", version: "0.19.0", reason: "platform" },
      { path: "node_modules/@rollup/rollup-linux-x64-gnu", name: "@rollup/rollup-linux-x64-gnu", version: "4.9.0", reason: "platform" },
      { path: "node_modules/darwin-helper", name: "darwin-helper", version: "1.0.0", reason: "optional-subtree" },
      { path: "node_modules/fsevents", name: "fsevents", version: "2.3.3", reason: "platform" },
    ]);
    assert.deepEqual(p.installScriptsNotRun, ["node_modules/esbuild"], "fsevents' install marker is irrelevant once it is skipped");
    assert.deepEqual(p.unresolvedPeers, [], "an optional peer that is absent is not reported");
    assert.equal(p.downloads.length, 11);
    const nested = p.installs.find((t) => t.path === "node_modules/@babel/core/node_modules/semver");
    assert.equal(nested?.name, "semver");
    assert.equal(nested?.version, "6.3.1");
    assert.equal(nested?.url, "https://registry.npmjs.org/semver/-/semver-6.3.1.tgz");
    const scoped = p.installs.find((t) => t.name === "@esbuild/linux-x64");
    assert.equal(scoped?.url, "https://registry.npmjs.org/@esbuild/linux-x64/-/linux-x64-0.19.0.tgz");
    assert.equal(scoped?.optional, true);
    assert.equal(p.profile, "npm-modern-v1");
    assert.deepEqual(p.target, NODE_ALPINE_X64);
  });

  it("never rewrites the lock: every planned URL and integrity is the lock's own value", () => {
    const d = frontendDoc();
    const p = accepted(plan(d));
    const packages = d.lock["packages"] as Record<string, Json>;
    for (const t of p.installs) {
      assert.equal(t.url, packages[t.path]?.["resolved"]);
      assert.equal(t.integrity, packages[t.path]?.["integrity"]);
      assert.equal(t.sha512Hex, canonicalSha512Hex(t.integrity));
    }
    assert.equal(p.lockSha256, createHash("sha256").update(texts(d).lock).digest("hex"));
  });

  it("selects the glibc package on a glibc target and nothing x64 on arm64", () => {
    const g = accepted(plan(frontendDoc(), { os: "linux", cpu: "x64", libc: "glibc" }));
    assert.ok(paths(g.installs).includes("node_modules/@rollup/rollup-linux-x64-gnu"));
    assert.ok(!paths(g.installs).includes("node_modules/@rollup/rollup-linux-x64-musl"));
    const a = accepted(plan(frontendDoc(), { os: "linux", cpu: "arm64", libc: "musl" }));
    assert.ok(paths(a.installs).every((p) => !p.includes("x64")));
    assert.ok(paths(a.skipped).includes("node_modules/@esbuild/linux-x64"));
  });

  it("omits dev packages when dev is not included", () => {
    const p = accepted(plan(frontendDoc(), NODE_ALPINE_X64, false));
    assert.deepEqual(paths(p.installs), ["node_modules/loose-envify", "node_modules/react"]);
    assert.equal(p.skipped.length, 13);
    assert.ok(p.skipped.every((s) => s.reason === "dev-omitted"));
  });

  it("downloads one tarball for a name@version installed at two paths", () => {
    const c = entry("c", "1.0.0");
    const d = smallDoc({ a: "^1.0.0", b: "^1.0.0", c: "^2.0.0" }, {
      "node_modules/a": entry("a", "1.0.0", { dependencies: { c: "^1.0.0" } }),
      "node_modules/b": entry("b", "1.0.0", { dependencies: { c: "^1.0.0" } }),
      "node_modules/a/node_modules/c": c,
      "node_modules/b/node_modules/c": { ...c },
      "node_modules/c": entry("c", "2.0.0"),
    });
    const p = accepted(plan(d));
    assert.equal(p.installs.length, 5);
    assert.deepEqual(p.downloads.map((x) => `${x.name}@${x.version}`), ["a@1.0.0", "b@1.0.0", "c@1.0.0", "c@2.0.0"]);
  });

  it("reports a required peer missing from the lock without refusing", () => {
    const d = smallDoc({ a: "^1.0.0" }, { "node_modules/a": entry("a", "1.0.0", { peerDependencies: { b: "^1.0.0" } }) });
    assert.deepEqual(accepted(plan(d)).unresolvedPeers, ["node_modules/a -> b"]);
  });
});

// ---------------------------------------------------------------------------
// Planner: refusals with per-package findings
// ---------------------------------------------------------------------------

describe("npm-modern-v1 refusals", () => {
  const one = (extra: Json): Doc => smallDoc({ a: "^1.0.0" }, { "node_modules/a": entry("a", "1.0.0", extra) });

  it("refuses non-registry, non-canonical and aliased entries", () => {
    assert.deepEqual(codes(plan(one({ resolved: "https://example.com/a-1.0.0.tgz" }))), ["non-registry-resolved"]);
    assert.deepEqual(codes(plan(one({ integrity: "sha1-AAAAAAAAAAAAAAAAAAAAAAAAAAA=" }))), ["non-canonical-integrity"]);
    assert.deepEqual(codes(plan(one({ name: "real-a" }))), ["alias-entry"]);
    assert.deepEqual(codes(plan(one({ link: true }))), ["forbidden-entry-field"]);
    assert.deepEqual(codes(plan(one({ inBundle: true }))), ["forbidden-entry-field"]);
    assert.deepEqual(codes(plan(one({ surprise: 1 }))), ["unknown-entry-field"]);
    assert.deepEqual(codes(plan(one({ version: "1.0.0+build.1" }))), ["invalid-version"]);
    assert.deepEqual(codes(plan(one({ dependencies: { b: "github:o/b" } }))), ["invalid-spec"]);
    assert.deepEqual(codes(plan(one({ os: "linux; rm" }))), ["invalid-platform-field"]);
  });

  it("refuses workspace keys, lockfile v2, root drift and unsupported root fields", () => {
    const ws = smallDoc({ a: "^1.0.0" }, { "node_modules/a": entry("a", "1.0.0"), "packages/x": { version: "1.0.0" } });
    assert.deepEqual(codes(plan(ws)), ["invalid-key"]);
    const v2 = one({});
    v2.lock["lockfileVersion"] = 2;
    assert.deepEqual(codes(plan(v2)), ["lockfile-version"]);
    const drift = one({});
    drift.pkg["dependencies"] = { a: "^1.1.0" };
    assert.deepEqual(codes(plan(drift)), ["root-mismatch"]);
    const over = one({});
    over.pkg["overrides"] = { a: "1.0.0" };
    assert.deepEqual(codes(plan(over)), ["forbidden-root-field"]);
  });

  it("ignores the root install marker and bundle metadata only on an optional package skipped by platform", () => {
    const doc = smallDoc({ a: "^1.0.0" }, {
      "node_modules/a": entry("a", "1.0.0", { optionalDependencies: { b: "^1.0.0" } }),
      "node_modules/b": entry("b", "1.0.0", { optional: true, cpu: ["wasm32"], bundleDependencies: ["c"] }),
    });
    (doc.lock["packages"] as Record<string, Json>)[""]!["hasInstallScript"] = true;
    const result = plan(doc);
    assert.ok(result.ok);
    assert.equal(result.skipped[0]?.name, "b");
    (doc.lock["packages"] as Record<string, Json>)["node_modules/b"]!["cpu"] = ["x64"];
    assert.deepEqual(codes(plan(doc)), ["forbidden-entry-field"]);
  });

  it("refuses a required package that does not support the target and a required edge into a skipped one", () => {
    const win = smallDoc({ w: "^1.0.0" }, { "node_modules/w": entry("w", "1.0.0", { os: ["win32"] }) });
    assert.deepEqual(codes(plan(win)), ["platform-mismatch-required"]);
    const req = smallDoc({ x: "^1.0.0" }, {
      "node_modules/x": entry("x", "1.0.0", { dependencies: { fsevents: "^2.3.0" } }),
      "node_modules/fsevents": entry("fsevents", "2.3.3", { optional: true, os: ["darwin"], hasInstallScript: true }),
    });
    assert.deepEqual(codes(plan(req)), ["required-edge-to-skipped"]);
  });

  it("refuses missing dependencies, extraneous entries and dev flags contradicted by production edges", () => {
    const missing = smallDoc({ a: "^1.0.0" }, { "node_modules/a": entry("a", "1.0.0", { dependencies: { gone: "^1.0.0" } }) });
    assert.deepEqual(codes(plan(missing)), ["missing-dependency"]);
    const extra = smallDoc({ a: "^1.0.0" }, { "node_modules/a": entry("a", "1.0.0"), "node_modules/orphan": entry("orphan", "1.0.0") });
    assert.deepEqual(codes(plan(extra)), ["extraneous-entry"]);
    const lie = smallDoc({ a: "^1.0.0" }, { "node_modules/a": entry("a", "1.0.0", { dev: true }) });
    assert.deepEqual(codes(plan(lie, NODE_ALPINE_X64, false)), ["flag-inconsistent"]);
  });

  it("refuses two different tarballs bound to one integrity", () => {
    const d = smallDoc({ a: "^1.0.0", b: "^1.0.0" }, {
      "node_modules/a": entry("a", "1.0.0"),
      "node_modules/b": { ...entry("b", "1.0.0"), integrity: integ("a", "1.0.0") },
    });
    assert.deepEqual(codes(plan(d)), ["integrity-conflict"]);
  });

  it("keeps findings bounded per code and counts the rest", () => {
    const deps: Record<string, string> = {};
    const packages: Json = {};
    for (let i = 0; i < 20; i += 1) {
      deps[`p${i}`] = "^1.0.0";
      packages[`node_modules/p${i}`] = entry(`p${i}`, "1.0.0", { resolved: `https://mirror.example/p${i}.tgz`, name: `q${i}` });
    }
    const r = plan(smallDoc(deps, packages));
    if (r.ok) return assert.fail("expected a refusal");
    assert.equal(r.counts["non-registry-resolved"], 20);
    assert.equal(r.counts["alias-entry"], 20);
    assert.equal(r.findings.filter((f) => f.code === "non-registry-resolved").length, PER_CODE_LISTED);
    assert.equal(r.findings.filter((f) => f.code === "alias-entry").length, PER_CODE_LISTED, "one kind cannot hide another");
    assert.ok(r.findings.length <= MAX_FINDINGS);
    assert.equal(r.truncated, true);
    assert.ok(r.findings.every((f) => /^[\x20-\x7e…]*$/.test(f.detail) && f.path.startsWith("node_modules/p")));
  });

  it("enforces size and count limits and refuses limits looser than the hard ceilings", () => {
    const t = texts(frontendDoc());
    const small = planModernLock(t.pkg, t.lock, { target: NODE_ALPINE_X64, includeDev: true, limits: { maxLockBytes: 1024 } });
    assert.deepEqual(codes(small), ["input-unusable"]);
    const few = planModernLock(t.pkg, t.lock, { target: NODE_ALPINE_X64, includeDev: true, limits: { maxPackages: 3 } });
    assert.deepEqual(codes(few), ["too-many-packages"]);
    const shallow = planModernLock(t.pkg, t.lock, { target: NODE_ALPINE_X64, includeDev: true, limits: { maxDepth: 1 } });
    assert.deepEqual(codes(shallow), ["too-deep"]);
    const loose = planModernLock(t.pkg, t.lock, { target: NODE_ALPINE_X64, includeDev: true, limits: { maxLockBytes: MODERN_HARD_LIMITS.maxLockBytes + 1 } });
    assert.deepEqual(codes(loose), ["invalid-options"]);
    const badTarget = planModernLock(t.pkg, t.lock, { target: { os: "linux", cpu: "x64" } as unknown as TargetPlatform, includeDev: true });
    assert.deepEqual(codes(badTarget), ["invalid-options"]);
  });

  it("accepts a lock larger than the legacy 64 KiB cap within the modern bound", () => {
    const deps: Record<string, string> = {};
    const packages: Json = {};
    for (let i = 0; i < 400; i += 1) {
      deps[`@scope/pkg-${i}`] = "^1.0.0";
      packages[`node_modules/@scope/pkg-${i}`] = entry(`@scope/pkg-${i}`, "1.0.0", { license: "MIT" });
    }
    const d = smallDoc({}, packages);
    // 400 > maxDepsPerMap (200) on one map, so split across dependencies and optionalDependencies.
    const names = Object.keys(deps);
    const prod = Object.fromEntries(names.slice(0, 200).map((n) => [n, "^1.0.0"]));
    const opt = Object.fromEntries(names.slice(200).map((n) => [n, "^1.0.0"]));
    d.pkg["dependencies"] = prod;
    d.pkg["optionalDependencies"] = opt;
    d.lock["packages"][""]["dependencies"] = { ...prod };
    d.lock["packages"][""]["optionalDependencies"] = { ...opt };
    for (const n of names.slice(200)) d.lock["packages"][`node_modules/${n}`]["optional"] = true;
    const t = texts(d);
    assert.ok(Buffer.byteLength(t.lock) > 64 * 1024, "the fixture exceeds the legacy lockfile cap");
    assert.equal(accepted(planModernLock(t.pkg, t.lock, { target: NODE_ALPINE_X64, includeDev: true })).installs.length, 400);
  });
});

// ---------------------------------------------------------------------------
// Downloaded tarball check
// ---------------------------------------------------------------------------

describe("verifyPlannedTarball", () => {
  const bytes = gzipSync(Buffer.from("package/package.json"));
  const planned = { url: canonicalTarballUrl("@s/n", "1.0.0"), sha512Hex: createHash("sha512").update(bytes).digest("hex") };

  it("accepts exactly the locked bytes from exactly the planned URL", () => {
    assert.deepEqual(verifyPlannedTarball(planned, planned.url, bytes), { ok: true, bytes: bytes.length });
  });

  it("refuses another URL, other bytes, non-gzip data and oversize data", () => {
    assert.equal(verifyPlannedTarball(planned, "https://registry.npmjs.org/n/-/n-1.0.0.tgz", bytes).ok, false);
    const other = gzipSync(Buffer.from("other"));
    assert.equal(verifyPlannedTarball(planned, planned.url, other).ok, false);
    const plain = Buffer.from("not gzip");
    assert.equal(verifyPlannedTarball({ ...planned, sha512Hex: createHash("sha512").update(plain).digest("hex") }, planned.url, plain).ok, false);
    assert.equal(verifyPlannedTarball(planned, planned.url, bytes, bytes.length - 1).ok, false);
  });
});

// ---------------------------------------------------------------------------
// Opt-in larger, byte-identical root and nested reads (fake executor; no Docker)
// ---------------------------------------------------------------------------

describe("readRootFiles with lockfileBytes", () => {
  const info = (): HandoffInfo => ({
    containerName: "graveyard-acq-test",
    commit: "a".repeat(40),
    manifest: { files: 3, totalBytes: 100, submodulesSkipped: 0 },
    dockerBinary: "docker",
    remainingMs: 100_000,
  });
  const proc = (extra: Partial<ProcessResult>): ProcessResult => ({
    exitCode: 0, stdout: "", stderr: "", timedOut: false, aborted: false, truncated: false, ...extra,
  });
  const idOf = (s: string): string => gitBlobId(Buffer.from(s, "utf8"));

  /** Serves listings by requested names and blobs by id, honoring the output cap like the real executor. */
  function fake(listings: Array<{ when: string; records: Array<[string, string, string]> }>, blobs: Record<string, string>): { exec: ProcessExecutor; caps: number[] } {
    const caps: number[] = [];
    const exec: ProcessExecutor = (_f: string, args: readonly string[], o: ProcessOptions) => {
      if (args.includes("ls-tree")) {
        const l = listings.find((x) => args.includes(x.when));
        const out = (l?.records ?? []).map(([mode, id, name]) => `${mode} blob ${id}\t${name}\0`).join("");
        return Promise.resolve(proc({ stdout: out }));
      }
      caps.push(o.maxOutputBytes);
      const body = blobs[args[args.length - 1] as string];
      if (body === undefined) return Promise.resolve(proc({ exitCode: 128 }));
      const buf = Buffer.from(body, "utf8");
      if (buf.length > o.maxOutputBytes) return Promise.resolve(proc({ stdout: buf.subarray(0, o.maxOutputBytes).toString("utf8"), truncated: true }));
      return Promise.resolve(proc({ stdout: body }));
    };
    return { exec, caps };
  }

  const bigLock = `{"lockfileVersion":3,"packages":{"":{}},"pad":"${"x".repeat(70 * 1024)}"}\n`;
  const manifest = '{"name":"x","note":"caf\u00e9"}\n';

  it("computes real git blob ids", () => {
    assert.equal(gitBlobId(Buffer.alloc(0)), "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391");
    assert.equal(gitBlobId(Buffer.from("hello\n")), "ce013625030ba8dba906f756967f9e9ca394464a");
  });

  it("legacy reads keep the 64 KiB cap; the opt-in reads a larger lockfile byte-identically", async () => {
    const records: Array<[string, string, string]> = [["100644", idOf(manifest), "package.json"], ["100644", idOf(bigLock), "package-lock.json"]];
    const blobs = { [idOf(manifest)]: manifest, [idOf(bigLock)]: bigLock };
    const legacy = await readRootFiles(fake([{ when: "build.mjs", records }], blobs).exec, info());
    assert.equal(legacy.packageLock, null);
    assert.deepEqual(legacy.unusable, ["package-lock.json"]);

    const f = fake([{ when: "build.mjs", records }], blobs);
    const modern = await readRootFiles(f.exec, info(), { lockfileBytes: MODERN_HARD_LIMITS.maxLockBytes });
    assert.equal(modern.packageLock, bigLock);
    assert.equal(modern.packageJson, manifest, "multi-byte UTF-8 survives and matches its blob id");
    assert.deepEqual(modern.unusable, []);
    assert.deepEqual(f.caps.sort((a, b) => a - b), [MAX_ROOT_FILE_BYTES + 1, MODERN_HARD_LIMITS.maxLockBytes + 1]);
  });

  it("marks a blob whose bytes do not hash to the listed id unusable, and keeps other files at 64 KiB", async () => {
    const bigBuild = `// ${"y".repeat(70 * 1024)}\n`;
    const listedId = idOf('{"name":"original"}');
    const records: Array<[string, string, string]> = [
      ["100644", listedId, "package.json"],
      ["100644", idOf(bigBuild), "build.mjs"],
    ];
    const files = await readRootFiles(
      fake([{ when: "build.mjs", records }], { [listedId]: '{"name":"substituted"}', [idOf(bigBuild)]: bigBuild }).exec,
      info(),
      { lockfileBytes: 256 * 1024 },
    );
    assert.equal(files.packageJson, null);
    assert.equal(files.buildMjs, null);
    assert.deepEqual(files.unusable, ["build.mjs", "package.json"]);
  });

  it("reads a large nested lockfile under the opt-in", async () => {
    const root = '{"scripts":{"postinstall":"npm --prefix Frontend install"}}';
    const child = '{"name":"frontend"}';
    const files = await readRootFiles(
      fake(
        [
          { when: "Frontend/package.json", records: [["100644", idOf(child), "Frontend/package.json"], ["100644", idOf(bigLock), "Frontend/package-lock.json"]] },
          { when: "build.mjs", records: [["100644", idOf(root), "package.json"]] },
        ],
        { [idOf(root)]: root, [idOf(child)]: child, [idOf(bigLock)]: bigLock },
      ).exec,
      info(),
      { lockfileBytes: MODERN_HARD_LIMITS.maxLockBytes },
    );
    assert.equal(files.nestedNpm?.packageLock, bigLock);
    assert.equal(files.nestedNpm?.packageJson, child);
    assert.deepEqual(files.nestedNpm?.unusable, []);
  });

  it("rejects an out-of-range cap before running anything", async () => {
    let calls = 0;
    const exec: ProcessExecutor = () => {
      calls += 1;
      return Promise.resolve(proc({}));
    };
    for (const bad of [100, MODERN_HARD_LIMITS.maxLockBytes + 1, 1.5 * MAX_ROOT_FILE_BYTES + 0.5]) {
      await assert.rejects(readRootFiles(exec, info(), { lockfileBytes: bad }));
    }
    assert.equal(calls, 0);
  });
});

// ---------------------------------------------------------------------------
// Advisory assessment of a refused npm-scripts plan
// ---------------------------------------------------------------------------

describe("planScriptsProject with modernProfile", () => {
  const HOOK = "npm --prefix Frontend install";
  const modern = { target: NODE_ALPINE_X64, includeDev: true };
  const opts = { dependencyAcquisition: true, allowDevDependencies: true };

  function tracewiseFiles(): RootFiles {
    const name = "tracewise-like";
    const version = "1.0.0";
    const root: OperatorDoc = {
      pkg: { name, version, private: true, scripts: { build: "npm --prefix Frontend run build", test: "node --test", postinstall: HOOK } },
      lock: { name, version, lockfileVersion: 3, requires: true, packages: { "": { name, version } } },
    };
    const r = textsOf(root);
    const c = texts(frontendDoc());
    return {
      packageJson: r.packageJson,
      packageLock: r.packageLock,
      buildMjs: null,
      testMjs: null,
      unusable: [],
      nestedNpm: { directory: "Frontend", command: HOOK, hasManifest: true, hasLockfile: true, packageJson: c.pkg, packageLock: c.lock, unusable: [] },
    };
  }

  it("keeps the legacy refusal and adds one advisory finding per npm directory", () => {
    const files = tracewiseFiles();
    const legacy = planScriptsProject(files, opts);
    assert.equal(legacy.ok, false);
    if (legacy.ok) return;
    assert.ok(!legacy.findings.some((f) => f.code === "modern-profile-assessed"));

    const withModern = planScriptsProject(files, { ...opts, modernProfile: modern });
    assert.equal(withModern.ok, false, "an advisory assessment never accepts");
    if (withModern.ok) return;
    const advisory = withModern.findings.filter((f) => f.code === "modern-profile-assessed");
    assert.equal(advisory.length, 2);
    assert.ok(advisory[0]?.detail.startsWith("npm-modern-v1 for linux/x64/musl: 0 packages to install"), advisory[0]?.detail);
    assert.ok(advisory[1]?.detail.startsWith("Frontend/npm-modern-v1 for linux/x64/musl: 11 packages to install (11 distinct tarballs), 4 optional"), advisory[1]?.detail);
    assert.ok(advisory[1]?.detail.includes("not implemented"));
    assert.ok(withModern.findings.length <= 8);
    assert.ok(withModern.findings.some((f) => f.code === "nested-policy-rejected"), "the legacy reasons stay");

    const a = assessModernProject(files, modern);
    assert.deepEqual(a.map((x) => [x.directory, x.result.ok]), [["", true], ["Frontend", true]]);
  });

  it("summarizes a modern refusal by code", () => {
    const files = tracewiseFiles();
    const child = frontendDoc();
    (child.lock["packages"] as Record<string, Json>)["node_modules/react"]!["resolved"] = "git+https://example.com/react.git";
    const c = texts(child);
    const bad: RootFiles = { ...files, nestedNpm: { ...files.nestedNpm!, packageJson: c.pkg, packageLock: c.lock } };
    const p = planScriptsProject(bad, { ...opts, modernProfile: modern });
    if (p.ok) return assert.fail("expected a refusal");
    const advisory = p.findings.filter((f) => f.code === "modern-profile-assessed");
    assert.ok(advisory.some((f) => f.detail.startsWith("Frontend/npm-modern-v1 refused: non-registry-resolved x1")), JSON.stringify(advisory));
  });

  it("leaves an accepted legacy plan untouched", () => {
    const d = operatorDoc();
    d.pkg["scripts"] = { build: "node build.js", test: "node --test", postinstall: HOOK };
    const childName = "frontend";
    const child: OperatorDoc = {
      pkg: { name: childName, version: "0.0.0", private: true, type: "module", scripts: { build: "node build.js" }, dependencies: { delta: "^1.0.0" } },
      lock: {
        name: childName,
        version: "0.0.0",
        lockfileVersion: 3,
        requires: true,
        packages: {
          "": { name: childName, version: "0.0.0", dependencies: { delta: "^1.0.0" } },
          "node_modules/delta": lockEntry("delta", "1.0.0", { dependencies: { epsilon: "^2.0.0" } }),
          "node_modules/epsilon": lockEntry("epsilon", "2.0.0"),
        },
      },
    };
    const r = textsOf(d);
    const c = textsOf(child);
    const files: RootFiles = {
      packageJson: r.packageJson,
      packageLock: r.packageLock,
      buildMjs: null,
      testMjs: null,
      unusable: [],
      nestedNpm: { directory: "Frontend", command: HOOK, hasManifest: true, hasLockfile: true, packageJson: c.packageJson, packageLock: c.packageLock, unusable: [] },
    };
    const base = planScriptsProject(files, { dependencyAcquisition: true });
    assert.equal(base.ok, true, JSON.stringify(base));
    assert.deepEqual(planScriptsProject(files, { dependencyAcquisition: true, modernProfile: modern }), base);
  });
});
