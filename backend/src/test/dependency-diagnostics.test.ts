/**
 * dependency-diagnostics.test.ts — pure tests for the grouping of dependency-policy violations.
 * No process, no Docker, no network, no filesystem. They show how messages are presented; acceptance
 * itself is still decided by checkNpmFixture (see npm-lock-policy.test.ts).
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { summarizePolicyViolations } from "../dependency-diagnostics.js";
import { checkNpmFixture } from "../npm-lock-policy.js";

const INTEG = `sha512-${"A".repeat(86)}==`;
const entry = (name: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  version: "1.0.0",
  resolved: `https://registry.npmjs.org/${name}/-/${name}-1.0.0.tgz`,
  integrity: INTEG,
  ...extra,
});

function lockOf(packages: Record<string, unknown>): string {
  return JSON.stringify({
    name: "fx",
    version: "1.0.0",
    lockfileVersion: 3,
    packages: { "": { name: "fx", version: "1.0.0", dependencies: { p0: "^1.0.0" } }, ...packages },
  });
}
const pkgJson = JSON.stringify({ name: "fx", version: "1.0.0", private: true, dependencies: { p0: "^1.0.0" } });

function platformHeavyLock(): string {
  const packages: Record<string, unknown> = {};
  for (let i = 0; i < 10; i += 1) packages[`node_modules/p${i}`] = entry(`p${i}`, { os: ["linux"], cpu: ["x64"] });
  packages["node_modules/hook1"] = entry("hook1", { hasInstallScript: true });
  return lockOf(packages);
}

describe("repeated per-entry policy violations", () => {
  it("keeps the first entries, counts the rest and stays within 20 lines", () => {
    const r = checkNpmFixture(pkgJson, platformHeavyLock());
    assert.equal(r.ok, false);
    if (r.ok) return;
    assert.ok(r.violations.length <= 20);
    const text = r.violations.join("\n");
    assert.match(text, /lock node_modules\/p0: field os is not allowed/);
    assert.doesNotMatch(text, /lock node_modules\/p3: field os is not allowed/);
    assert.match(text, /lock: field os is not allowed in 7 more entries/);
    assert.match(text, /lock: field cpu is not allowed in 7 more entries/);
    assert.match(text, /lock node_modules\/hook1: field hasInstallScript is not allowed/);
  });

  it("does not add count lines when a kind occurs only a few times", () => {
    const r = checkNpmFixture(pkgJson, lockOf({ "node_modules/p0": entry("p0", { os: ["linux"] }), "node_modules/p1": entry("p1", { os: ["win32"] }) }));
    assert.equal(r.ok, false);
    if (r.ok) return;
    assert.deepEqual(r.violations, ["lock node_modules/p0: field os is not allowed", "lock node_modules/p1: field os is not allowed"]);
  });
});

describe("summarizePolicyViolations", () => {
  it("shows platform restrictions and install hooks as separate groups within the limit", () => {
    const r = checkNpmFixture(pkgJson, platformHeavyLock());
    assert.equal(r.ok, false);
    if (r.ok) return;
    const out = summarizePolicyViolations(r.violations, 5);
    assert.ok(out.length <= 5);
    assert.match(out[0] as string, /^Platform restrictions: the worker blocks packages with cpu\/os filters\. Examples: p0, p1/);
    assert.equal(out[1], "lock node_modules/hook1: field hasInstallScript is not allowed");
  });

  it("passes a single message through unchanged, with or without the policy prefix", () => {
    assert.deepEqual(summarizePolicyViolations(["lock node_modules/a: field os is not allowed"], 5), ["lock node_modules/a: field os is not allowed"]);
    assert.deepEqual(summarizePolicyViolations(["policy: lock node_modules/a: field cpu is not allowed"], 5), ["policy: lock node_modules/a: field cpu is not allowed"]);
  });

  it("groups several install-time scripts of package.json and lists other messages after the groups", () => {
    const out = summarizePolicyViolations(
      [
        "package.json: install-time script preinstall is not allowed",
        "lock node_modules/x: version is missing or not a plain semver version",
        "package.json: install-time script postinstall is not allowed",
        "lock node_modules/x: version is missing or not a plain semver version",
      ],
      5,
    );
    assert.equal(out.length, 2);
    assert.match(out[0] as string, /^Install hooks: package\.json has install-time script\(s\) preinstall, postinstall\./);
    assert.equal(out[1], "lock node_modules/x: version is missing or not a plain semver version");
  });

  it("groups optional and peer flags and never exceeds the limit", () => {
    const out = summarizePolicyViolations(
      [
        "lock node_modules/a: optional is not allowed when dev dependencies are enabled",
        "lock node_modules/b: peer is not allowed when dev dependencies are enabled",
        "lock: field os is not allowed in 4 more entries",
        "lock node_modules/c: field os is not allowed",
      ],
      2,
    );
    assert.equal(out.length, 2);
    assert.match(out[0] as string, /^Platform restrictions: the worker blocks packages with os filters/);
    assert.match(out[1] as string, /^Optional or peer dependencies: the worker blocks lock entries marked optional\/peer\. Examples: a, b/);
  });

  it("returns nothing for an empty list or a zero limit", () => {
    assert.deepEqual(summarizePolicyViolations([], 5), []);
    assert.deepEqual(summarizePolicyViolations(["lock node_modules/a: field os is not allowed"], 0), []);
  });
});
