/**
 * inspection-review.test.ts — the optional Kiro review of an unpinned source inspection: the strict
 * output parser, the adapter call (fake process executor, no kiro-cli, no network) and the pure facts
 * and summary builders. The runner path through JobWorker is covered in github-runner.test.ts.
 *
 * Written by Kiro without a shell; not run when written. Nothing here shows that live Kiro answers.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { INSPECTION_REVIEW_LIMITS, validateInspectionReview } from "../agent-contract.js";
import { KiroAgentAdapter, type AgentProcessOptions, type AgentProcessResult, type WorkDirProvider } from "../kiro-agent.js";
import { buildInspectionEvidence, buildInspectionFacts, buildProjectSummary } from "../inspection-review.js";
import type { RootFiles } from "../github-analysis.js";
import { emptyFacts } from "../github-analysis.js";

const NONCE = "n0nce0123456789abcdef";
const review = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  schemaVersion: 1,
  role: "inspector",
  verdict: "overview",
  overview: "A small npm project that declares build and test scripts.",
  nextChecks: ["Read the declared postinstall command before installing.", "Pin the commit and run the pinned checks."],
  ...over,
});

describe("validateInspectionReview", () => {
  it("accepts a bounded overview with next checks", () => {
    const v = validateInspectionReview(review());
    assert.ok(v.ok);
    if (v.ok) {
      assert.equal(v.value.nextChecks.length, 2);
      assert.match(v.value.overview, /npm project/);
    }
  });

  it("accepts an empty nextChecks list", () => {
    assert.equal(validateInspectionReview(review({ nextChecks: [] })).ok, true);
  });

  it("reports an unknown verdict as no-review, never as an overview", () => {
    const v = validateInspectionReview({ schemaVersion: 1, role: "inspector", verdict: "unknown" });
    assert.ok(!v.ok);
    if (!v.ok) assert.equal(v.code, "no-review");
  });

  it("rejects wrong role, version, verdict, extra keys and non-objects", () => {
    for (const bad of [
      null, [], "text", 5,
      review({ role: "analyst" }),
      review({ schemaVersion: 2 }),
      review({ verdict: "diagnosis" }),
      review({ extra: "x" }),
      (() => { const r = review(); delete r["nextChecks"]; return r; })(),
    ]) {
      const v = validateInspectionReview(bad);
      assert.ok(!v.ok, JSON.stringify(bad));
    }
  });

  it("enforces the size and count limits and unique items", () => {
    assert.ok(!validateInspectionReview(review({ overview: "x".repeat(INSPECTION_REVIEW_LIMITS.maxOverviewChars + 1) })).ok);
    assert.ok(!validateInspectionReview(review({ overview: "   " })).ok);
    assert.ok(!validateInspectionReview(review({ nextChecks: ["a", "b", "c", "d", "e", "f"] })).ok);
    assert.ok(!validateInspectionReview(review({ nextChecks: ["same", "same"] })).ok);
    assert.ok(!validateInspectionReview(review({ nextChecks: ["x".repeat(INSPECTION_REVIEW_LIMITS.maxNextCheckChars + 1)] })).ok);
    assert.ok(!validateInspectionReview(review({ nextChecks: [5] })).ok);
    assert.ok(!validateInspectionReview(review({ overview: "bad \u0000 control" })).ok);
  });

  it("rejects claims of an observed run, since nothing was run", () => {
    for (const claim of [
      "The build failed because of a missing dependency.",
      "The tests passed on the latest commit.",
      "We ran the install step and it worked.",
      "The install was executed without errors.",
    ]) {
      assert.ok(!validateInspectionReview(review({ overview: claim })).ok, claim);
      assert.ok(!validateInspectionReview(review({ nextChecks: [claim] })).ok, claim);
    }
    // Suggestions about what to run are fine.
    assert.ok(validateInspectionReview(review({ nextChecks: ["Run the tests after pinning to see whether they pass."] })).ok);
  });
});

// ---------------------------------------------------------------------------
// Adapter
// ---------------------------------------------------------------------------

interface Rig {
  adapter: KiroAgentAdapter;
  calls: Array<{ file: string; args: readonly string[]; options: AgentProcessOptions }>;
  removed: string[];
}

function rig(reply: (o: AgentProcessOptions) => AgentProcessResult | Promise<AgentProcessResult>, leftovers: string[] = []): Rig {
  const calls: Rig["calls"] = [];
  const removed: string[] = [];
  const workDirs: WorkDirProvider = { create: () => "/tmp/graveyard-agent-fake", entries: () => leftovers, remove: (d) => { removed.push(d); } };
  const adapter = new KiroAgentAdapter({
    executor: async (file, args, options) => {
      calls.push({ file, args, options });
      return reply(options);
    },
    cliGeneration: "v2",
    nonce: () => NONCE,
    workDirs,
    baseEnv: { PATH: "/bin", KIRO_API_KEY: "must-not-be-forwarded" },
  });
  return { adapter, calls, removed };
}

const marked = (json: unknown): AgentProcessResult => ({
  exitCode: 0,
  stdout: `chatter\nGRAVEYARD_JSON_BEGIN_${NONCE}\n${JSON.stringify(json)}\nGRAVEYARD_JSON_END_${NONCE}\n`,
  stderr: "",
  timedOut: false,
  aborted: false,
  truncated: false,
});
const plainResult = (over: Partial<AgentProcessResult>): AgentProcessResult => ({ exitCode: 0, stdout: "", stderr: "", timedOut: false, aborted: false, truncated: false, ...over });
const evidence = [{ id: "inspection-facts", kind: "manifest" as const, text: '{"facts":{"kind":"npm-project"},"token":"GITHUB_TOKEN=abcdef123456"}' }];

describe("KiroAgentAdapter.describeInspection", () => {
  it("sends facts and fixed rules on stdin only, trusts no tools, and returns the validated review", async () => {
    const r = rig(() => marked(review()));
    const out = await r.adapter.describeInspection({ evidence });
    assert.equal(out.status, "ok");
    if (out.status === "ok") assert.equal(out.role, "inspector");

    assert.equal(r.calls.length, 1);
    const call = r.calls[0] as Rig["calls"][number];
    assert.ok(call.args.includes("--trust-tools="));
    assert.ok(!call.args.includes("--trust-all-tools"));
    assert.ok(call.args.every((a) => !a.includes("inspection-facts") && !a.includes("npm-project")), "no evidence in argv");
    assert.equal(call.options.cwd, "/tmp/graveyard-agent-fake");
    assert.equal(call.options.env["KIRO_API_KEY"], undefined);
    assert.match(call.options.stdin, /GRAVEYARD Inspector/);
    assert.match(call.options.stdin, /Never claim that commands ran or tests passed/);
    assert.match(call.options.stdin, /npm-project/);
    assert.ok(!call.options.stdin.includes("abcdef123456"), "secret shapes are redacted before sending");
    assert.match(call.options.stdin, /\[REDACTED\]/);
    assert.deepEqual(r.removed, ["/tmp/graveyard-agent-fake"]);
  });

  it("maps an unknown verdict to no-result", async () => {
    const out = await rig(() => marked({ schemaVersion: 1, role: "inspector", verdict: "unknown" })).adapter.describeInspection({ evidence });
    assert.equal(out.status, "no-result");
  });

  it("rejects invalid output: bad schema, observed-run claim, missing markers, bad JSON", async () => {
    const cases: AgentProcessResult[] = [
      marked(review({ extra: 1 })),
      marked(review({ overview: "The build failed in CI." })),
      plainResult({ stdout: "no markers here" }),
      plainResult({ stdout: `GRAVEYARD_JSON_BEGIN_${NONCE}\nnot json\nGRAVEYARD_JSON_END_${NONCE}` }),
    ];
    for (const c of cases) {
      const out = await rig(() => c).adapter.describeInspection({ evidence });
      assert.equal(out.status, "rejected", JSON.stringify(c.stdout).slice(0, 60));
    }
  });

  it("reports timeouts, nonzero exits, spawn failures and abort without a value", async () => {
    assert.equal((await rig(() => plainResult({ timedOut: true })).adapter.describeInspection({ evidence })).status, "timed-out");
    assert.equal((await rig(() => plainResult({ exitCode: 2 })).adapter.describeInspection({ evidence })).status, "failed");
    assert.equal((await rig(() => Promise.reject(new Error("ENOENT"))).adapter.describeInspection({ evidence })).status, "unavailable");
    assert.equal((await rig(() => plainResult({ aborted: true })).adapter.describeInspection({ evidence })).status, "aborted");
    const controller = new AbortController();
    controller.abort();
    const pre = rig(() => marked(review()));
    assert.equal((await pre.adapter.describeInspection({ evidence, signal: controller.signal })).status, "aborted");
    assert.equal(pre.calls.length, 0);
  });

  it("discards the answer when the process left files in the working directory", async () => {
    const out = await rig(() => marked(review()), ["written.txt"]).adapter.describeInspection({ evidence });
    assert.equal(out.status, "rejected");
    assert.equal(out.code, "workspace-modified");
  });

  it("rejects empty evidence before any process is started", async () => {
    const r = rig(() => marked(review()));
    const out = await r.adapter.describeInspection({ evidence: [] });
    assert.equal(out.status, "rejected");
    assert.equal(r.calls.length, 0);
  });
});

// ---------------------------------------------------------------------------
// Facts and deterministic summary
// ---------------------------------------------------------------------------

const files = (packageJson: string | null, extra: Partial<RootFiles> = {}): RootFiles => ({
  packageJson,
  packageLock: null,
  buildMjs: null,
  testMjs: null,
  unusable: [],
  ...extra,
});
const MANIFEST = { files: 12, totalBytes: 3456 };
const SHA = "b".repeat(40);

describe("buildInspectionFacts and buildProjectSummary", () => {
  it("bounds, sanitizes and redacts declared commands and findings, and keeps raw files out of the evidence", () => {
    const longTail = "y".repeat(400);
    const pj = JSON.stringify({
      scripts: {
        build: `node build.js --key=GITHUB_TOKEN=ghp_abcdefghijklmnopqrstuvwxyz0123 ${longTail}`,
        test: "vitest run \u0001",
        postinstall: "node setup.js",
        prepare: "husky",
        lint: "eslint .",
      },
      dependencies: { a: "1" },
    });
    const facts = buildInspectionFacts({
      files: files(pj, { buildMjs: "RAW_BUILD_FILE_TEXT" }),
      manifest: MANIFEST,
      analysis: {
        findings: Array.from({ length: 9 }, (_, i) => ({ code: `code-${i}`, detail: `detail ${i} ${"z".repeat(300)}` })),
        facts: { ...emptyFacts(), packageJson: { parsed: true, scriptCount: 5, dependencyCount: 1, devDependencyCount: 0, hasWorkspaces: false } },
      },
    });
    assert.equal(facts.kind, "npm-project");
    assert.ok((facts.npm?.build ?? "").length <= 121);
    assert.ok(!(facts.npm?.build ?? "").includes("ghp_abcdefghijklmnopqrstuvwxyz0123"));
    assert.deepEqual(facts.npm?.installHooks.map((h) => h.name), ["postinstall", "prepare"]);
    assert.equal(facts.npm?.test, "vitest run ?");
    assert.equal(facts.policyFindings.length, 6);
    assert.ok(facts.policyFindings.every((f) => f.detail.length <= 161));
    assert.equal(facts.npmProfile, "not-checked");

    const text = (buildInspectionEvidence(facts)[0] as { text: string }).text;
    assert.ok(!text.includes("RAW_BUILD_FILE_TEXT"));
    assert.ok(!text.includes("eslint"), "only build, test and install hooks are declared evidence");
    assert.ok(text.length < 4096, `evidence is ${text.length} bytes, within the per-item cap`);
  });

  it("summarizes an unrecognized root and a rejected source with a reason for every check", () => {
    const none = buildInspectionFacts({ files: files(null, { buildMjs: "x" }), manifest: MANIFEST, analysis: { findings: [], facts: emptyFacts() } });
    assert.equal(none.kind, "unrecognized");
    const s = buildProjectSummary(none, SHA);
    for (const name of ["install", "build", "test"] as const) {
      assert.equal(s.checks[name].status, "skipped");
      assert.match(s.checks[name].reason, /Only the root was checked/);
    }
    assert.equal(s.checks.browser, null);
    assert.ok(s.details.some((d) => /build\.mjs/.test(d)));

    const rejected = buildInspectionFacts({ files: null, manifest: null, analysis: { findings: [], facts: emptyFacts() } });
    assert.equal(rejected.kind, "source-rejected");
    assert.equal(rejected.fileCount, null);
    const r = buildProjectSummary(rejected, null);
    assert.match(r.checks.install.reason, /source policy rejected/);
    assert.match(r.details.join(" "), /No commit was approved/);
  });

  it("states the preliminary npm-scripts profile result without calling it a build or test result", () => {
    const pj = JSON.stringify({ scripts: { build: "tsc", test: "node --test" } });
    const passed = buildProjectSummary(
      buildInspectionFacts({ files: files(pj), manifest: MANIFEST, analysis: { findings: [], facts: emptyFacts() }, scriptsPassed: true }),
      SHA,
    );
    assert.match(passed.checks.install.reason, /preliminary check of two root files/);
    assert.match(passed.checks.install.reason, /bbbbbbbbbbbb is not approved/);
    assert.equal(passed.checks.build.status, "skipped");
    const failed = buildProjectSummary(
      buildInspectionFacts({
        files: files(pj),
        manifest: MANIFEST,
        analysis: { findings: [{ code: "lifecycle-hook-script", detail: "scripts.prebuild exists." }], facts: emptyFacts() },
        scriptsPassed: false,
      }),
      SHA,
    );
    assert.match(failed.checks.install.reason, /lifecycle-hook-script/);
  });
});
