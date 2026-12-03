import { test } from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";
import { openDatabase, closeDatabase } from "../db.js";
import { jobRoutes } from "../routes/jobs.js";
import { createJob, cancelJob } from "../jobs.js";
import { generateRawToken } from "../token.js";
import { KiroAgentAdapter, type AgentProcessExecutor, type AgentProcessOptions, type ChatRequest } from "../kiro-agent.js";
import { beginMarker, endMarker } from "../agent-contract.js";
import { buildChatFacts, type ChatResponder } from "../chat.js";
import { presentResult } from "../result-view.js";

const NONCE = "abcdef0123456789abcdef";

function adapterWith(stdoutFor: (o: AgentProcessOptions) => string, seen: AgentProcessOptions[] = []): KiroAgentAdapter {
  const executor: AgentProcessExecutor = async (_f, _a, o) => {
    seen.push(o);
    return { exitCode: 0, stdout: stdoutFor(o), stderr: "", timedOut: false, aborted: false, truncated: false };
  };
  return new KiroAgentAdapter({
    executor,
    cliGeneration: "v3",
    nonce: () => NONCE,
    baseEnv: { PATH: "x", KIRO_API_KEY: "should-not-pass-123456" },
    workDirs: { create: () => "/tmp/x", entries: () => [], remove: () => undefined },
  });
}
const marked = (json: unknown): string => `${beginMarker(NONCE)}\n${JSON.stringify(json)}\n${endMarker(NONCE)}\n`;
const req = (over: Partial<ChatRequest> = {}): ChatRequest => ({ facts: '{"outcome":"cancelled"}', question: "What happened?", history: [], ...over });

test("adapter: valid answer, stdin carries redacted question, no tool trust, env filtered", async () => {
  const seen: AgentProcessOptions[] = [];
  const a = adapterWith(() => marked({ schemaVersion: 1, role: "chat", verdict: "answer", answer: "It was cancelled." }), seen);
  const out = await a.answerQuestion(req({
    question: "token=abcdefghijklmnop why?",
    history: [{ role: "user", text: "hi" }, { role: "assistant", text: "hello" }],
  }));
  assert.equal(out.status, "ok");
  if (out.status === "ok") assert.deepEqual(out.value, { known: true, answer: "It was cancelled." });
  const o = seen[0]!;
  assert.ok(!o.stdin.includes("abcdefghijklmnop"));
  assert.ok(o.stdin.includes("[REDACTED]"));
  assert.ok(o.stdin.includes("role=assistant"));
  assert.equal(o.env["KIRO_API_KEY"], undefined);
});

test("adapter: unknown verdict gives a fixed sentence", async () => {
  const a = adapterWith(() => marked({ schemaVersion: 1, role: "chat", verdict: "unknown" }));
  const out = await a.answerQuestion(req());
  assert.equal(out.status, "ok");
  if (out.status === "ok") assert.equal(out.value.known, false);
});

test("adapter: rejects extra keys, bad role, too many turns, empty question, delimiter in input", async () => {
  const bad = adapterWith(() => marked({ schemaVersion: 1, role: "chat", verdict: "answer", answer: "x", extra: 1 }));
  assert.equal((await bad.answerQuestion(req())).status, "rejected");
  const ok = adapterWith(() => marked({ schemaVersion: 1, role: "chat", verdict: "answer", answer: "x" }));
  const turn = { role: "user" as const, text: "a" };
  assert.equal((await ok.answerQuestion(req({ history: [turn, turn, turn, turn, turn] }))).status, "rejected");
  assert.equal((await ok.answerQuestion(req({ question: "  " }))).status, "rejected");
  assert.equal((await ok.answerQuestion(req({ question: `has ${NONCE}` }))).status, "rejected");
});

async function setup(chat: ChatResponder | null, max?: number) {
  const db = openDatabase(":memory:");
  const app = Fastify({ bodyLimit: 8192, ajv: { customOptions: { coerceTypes: false, removeAdditional: false } } });
  await app.register(jobRoutes, { db, chat, ...(max !== undefined ? { maxConcurrentChats: max } : {}) });
  const token = generateRawToken();
  const { jobId } = createJob(db, { repoUrl: "https://github.com/octocat/Hello-World", rawToken: token });
  const post = (id: string, body: unknown, auth: string | null = `Bearer ${token}`) =>
    app.inject({ method: "POST", url: `/api/jobs/${id}/chat`, payload: body as object, ...(auth !== null ? { headers: { authorization: auth } } : {}) });
  return { db, app, token, jobId, post, close: async () => { await app.close(); closeDatabase(db); } };
}

test("route: auth, state and validation errors", async () => {
  const s = await setup(async () => ({ status: "ok", role: "chat", value: { known: true, answer: "ok" } }));
  try {
    assert.equal((await s.post(s.jobId, { question: "q" }, null)).statusCode, 401);
    assert.equal((await s.post(s.jobId, { question: "q" }, `Bearer ${"0".repeat(64)}`)).statusCode, 403);
    assert.equal((await s.post("nope", { question: "q" })).statusCode, 403);
    assert.equal((await s.post(s.jobId, { question: "q" })).statusCode, 409); // queued
    cancelJob(s.db, s.jobId);
    assert.equal((await s.post(s.jobId, { question: "" })).statusCode, 400);
    assert.equal((await s.post(s.jobId, { question: "q", history: [1] })).statusCode, 400);
    assert.equal((await s.post(s.jobId, { question: "q", extra: true })).statusCode, 400);
    const five = Array.from({ length: 5 }, () => ({ role: "user", text: "a" }));
    assert.equal((await s.post(s.jobId, { question: "q", history: five })).statusCode, 400);
    assert.equal((await s.post(s.jobId, { question: "   " })).statusCode, 422);
    const ok = await s.post(s.jobId, { question: "q" });
    assert.equal(ok.statusCode, 200);
    assert.deepEqual(ok.json(), { answer: "ok" });
    assert.equal(ok.headers["cache-control"], "no-store");
  } finally {
    await s.close();
  }
});

test("route: accepts a full multilingual conversation within the character limits", async () => {
  const s = await setup(async () => ({ status: "ok", role: "chat", value: { known: true, answer: "ok" } }));
  try {
    cancelJob(s.db, s.jobId);
    const text = "\u732b".repeat(1000);
    const history = Array.from({ length: 4 }, () => ({ role: "user", text }));
    assert.equal((await s.post(s.jobId, { question: text, history })).statusCode, 200);
    assert.equal((await s.post(s.jobId, { question: "x".repeat(33 * 1024) })).statusCode, 413);
  } finally {
    await s.close();
  }
});

test("route: responder receives whitelisted facts only; failures map to HTTP codes", async () => {
  let got: ChatRequest | undefined;
  let result: Awaited<ReturnType<ChatResponder>> = { status: "ok", role: "chat", value: { known: true, answer: "ok" } };
  const s = await setup(async (r) => { got = r; return result; });
  try {
    cancelJob(s.db, s.jobId);
    await s.post(s.jobId, { question: "Bearer abcdefghijklmnopqrstuvwx?", history: [{ role: "user", text: "p" }] });
    assert.ok(got !== undefined);
    assert.ok(!got.question.includes("abcdefghijkl"));
    assert.deepEqual(JSON.parse(got.facts).outcome, "cancelled");
    assert.ok(!got.facts.includes(s.token));
    assert.ok(!got.facts.includes("github.com"));
    for (const [status, code] of [["timed-out", 504], ["unavailable", 503], ["rejected", 502], ["failed", 502]] as const) {
      result = { status, role: "chat", code: "x", detail: "secret detail" };
      const res = await s.post(s.jobId, { question: "q" });
      assert.equal(res.statusCode, code);
      assert.ok(!res.body.includes("secret detail"));
    }
  } finally {
    await s.close();
  }
});

test("route: disabled gives 503 and concurrency limit gives 429", async () => {
  const off = await setup(null);
  try {
    cancelJob(off.db, off.jobId);
    assert.equal((await off.post(off.jobId, { question: "q" })).statusCode, 503);
  } finally {
    await off.close();
  }
  let release: () => void = () => undefined;
  const gate = new Promise<void>((r) => { release = r; });
  const s = await setup(async () => { await gate; return { status: "ok", role: "chat", value: { known: true, answer: "ok" } }; }, 1);
  try {
    cancelJob(s.db, s.jobId);
    const first = s.post(s.jobId, { question: "q" });
    await new Promise((r) => setTimeout(r, 50));
    const second = await s.post(s.jobId, { question: "q" });
    assert.equal(second.statusCode, 429);
    assert.equal(second.headers["retry-after"], "5");
    release();
    assert.equal((await first).statusCode, 200);
  } finally {
    release();
    await s.close();
  }
});

test("facts: explain repository findings without sending their raw details", () => {
  const facts = buildChatFacts(presentResult({
    jobId: "j", status: "completed", stage: "done", attemptCount: 1, maxAttempts: 2, infraError: null,
    result: { verdict: "unsupported-repository", sourceKind: "github-pinned", analysis: { findings: [
      { code: "no-test-script", detail: "PRIVATE DETAIL" }, { code: "Bad_Code" }, { code: "static-site-scope" },
    ] } },
  }));
  assert.deepEqual(JSON.parse(facts).findingCodes, ["no-test-script"]);
  assert.ok(!facts.includes("PRIVATE DETAIL"));
});

test("facts: whitelist excludes diff text, logs and infrastructure messages", () => {
  const view = presentResult({
    jobId: "j", status: "completed", stage: "done", infraError: null,
    result: {
      verdict: "repository-failing", testsPassed: 3, source: { commit: "a".repeat(40) },
      pipeline: { status: "failure", failedStage: "build", stages: [{ stage: "build", status: "failed", durationMs: 12, log: "SECRET LOG" }] },
      tester: { status: "failed", output: "SECRET LOG" },
      analyst: { status: "ok", modelAuthored: true, diagnosis: { category: "build", confidence: "high", summary: "Missing file" } },
      fixer: { status: "ok", modelAuthored: true, proposalOnly: true, applied: false, diff: "--- a/build.mjs SECRETDIFF" },
    },
  } as unknown as Parameters<typeof presentResult>[0]);
  const facts = buildChatFacts(view);
  assert.ok(!facts.includes("SECRET"));
  const f = JSON.parse(facts);
  assert.equal(f.commit, "a".repeat(40));
  assert.equal(f.testsPassed, 3);
  assert.equal(f.diagnosis.summary, "Missing file");
  assert.equal(f.pipeline.stages[0].durationMs, 12);
  assert.equal(f.repair.patchApplied, false);
});
