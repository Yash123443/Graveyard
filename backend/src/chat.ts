/**
 * chat.ts — helpers for POST /api/jobs/:id/chat (typed repair-result Q&A).
 *
 * `buildChatFacts` turns a presented result into a small whitelist of measured facts. It copies
 * only booleans, numbers, short enum-like strings and the (redacted, capped) diagnosis summary. It
 * never copies source files, logs, diff text, tokens, credentials or infrastructure messages.
 *
 * `createChatResponder` wires the existing KiroAgentAdapter (no trusted tools, empty temp cwd).
 * A visitor initiates each call. The default CLI is v2; configure v3 or off with
 * GRAVEYARD_KIRO_CLI_GENERATION. GRAVEYARD_KIRO_MODEL is optional.
 *
 * @module chat
 */

import { redactSecrets, sanitizeText } from "./agent-contract.js";
import { CHAT_LIMITS, KiroAgentAdapter, spawnAgentProcess, type AgentOutcome, type ChatAnswer, type ChatRequest } from "./kiro-agent.js";
import type { ResultView } from "./result-view.js";

export type ChatResponder = (req: ChatRequest) => Promise<AgentOutcome<ChatAnswer>>;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown, max: number): string | null =>
  typeof v === "string" ? redactSecrets(sanitizeText(v), []).replace(/\s+/g, " ").trim().slice(0, max) : null;
const token = (v: unknown): string | null =>
  typeof v === "string" && /^[A-Za-z0-9._:-]{1,64}$/.test(v) ? v : null;
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const bool = (v: unknown): boolean | null => (typeof v === "boolean" ? v : null);

function stageList(v: unknown): Array<Record<string, unknown>> | null {
  if (!Array.isArray(v)) return null;
  return v.slice(0, 12).flatMap((s) => {
    if (!isObj(s)) return [];
    return [{
      stage: token(s["stage"]),
      status: token(s["status"]),
      durationMs: num(s["durationMs"]) ?? num(s["ms"]),
    }];
  });
}

function runSummary(v: unknown): Record<string, unknown> | null {
  if (!isObj(v)) return null;
  return { status: token(v["status"]), failedStage: token(v["failedStage"]), stages: stageList(v["stages"]) };
}

function findingCodes(analysis: unknown): string[] {
  if (!isObj(analysis) || !Array.isArray(analysis["findings"])) return [];
  const codes = new Set<string>();
  for (const finding of analysis["findings"]) {
    const code = isObj(finding) ? finding["code"] : undefined;
    if (typeof code === "string" && code.length <= 48 && /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(code) && code !== "static-site-scope") {
      codes.add(code);
      if (codes.size === 8) break;
    }
  }
  return [...codes];
}

/** Whitelisted, bounded facts about one job. Pure. */
export function buildChatFacts(view: ResultView): string {
  const r = view.result;
  const facts: Record<string, unknown> = {
    status: token(view.status),
    stage: token(view.stage),
    outcome: view.outcome,
    outcomeSummary: str(view.summary, 600),
    repair: {
      verified: view.repair.verified,
      patchApplied: false,
      patchProposed: view.repair.patchProposed,
      diagnosed: view.repair.diagnosed,
    },
    patchAvailable: view.verifiedDiff !== null,
    infrastructure: view.infrastructure === null ? null : {
      kind: token(view.infrastructure.kind),
      attemptCount: view.infrastructure.attemptCount,
      maxAttempts: view.infrastructure.maxAttempts,
    },
  };
  if (r !== null) {
    const src = isObj(r["source"]) ? r["source"] : null;
    const commit = src !== null && typeof src["commit"] === "string" && /^[0-9a-f]{40}$/.test(src["commit"]) ? src["commit"] : null;
    facts["verdict"] = token(r["verdict"]);
    facts["runMode"] = token(r["runMode"]);
    facts["sourceKind"] = token(r["sourceKind"]);
    facts["commit"] = commit;
    facts["testsPassed"] = num(r["testsPassed"]);
    facts["pipeline"] = runSummary(r["pipeline"]);
    facts["tester"] = isObj(r["tester"]) ? { status: token(r["tester"]["status"]) } : null;

    const analyst = isObj(r["analyst"]) ? r["analyst"] : null;
    const d = analyst !== null && isObj(analyst["diagnosis"]) ? analyst["diagnosis"] : analyst;
    facts["diagnosis"] = view.repair.diagnosed && d !== null
      ? { modelAuthored: true, category: token(d["category"]), confidence: token(d["confidence"]), summary: str(d["summary"], 400) }
      : null;

    const fixer = r["fixer"];
    if (isObj(fixer) && fixer["modelAuthored"] === true) {
      facts["proposal"] = { modelAuthored: true, summary: str(fixer["summary"], 400) };
    }
    const codes = findingCodes(r["analysis"]);
    if (codes.length > 0) facts["findingCodes"] = codes;
    const inspection = r["projectSummary"];
    if (isObj(inspection)) {
      facts["inspection"] = {
        headline: str(inspection["headline"], 200),
        details: Array.isArray(inspection["details"]) ? inspection["details"].slice(0, 4).map(item => str(item, 250)) : [],
      };
    }
    if (view.verifiedDiff !== null) facts["applyInstructions"] = "Save the verified diff from the result. On a clean checkout of the inspected commit, run git apply --check <patch-file>, then git apply <patch-file>, and rerun the project's tests.";
    const v = isObj(r["verification"]) ? r["verification"] : null;
    facts["verification"] = v === null ? null : {
      status: token(v["status"]),
      patchClass: token(v["patchClass"]),
      originalModified: bool(v["originalModified"]),
      baseline: runSummary(v["baseline"]),
      patched: runSummary(v["patched"]),
      testerStatus: isObj(v["tester"]) ? token(v["tester"]["status"]) : null,
      testCounts: isObj(v["testCounts"])
        ? { passed: num(v["testCounts"]["pass"]), failed: num(v["testCounts"]["fail"]), total: num(v["testCounts"]["tests"]) }
        : null,
      cleanupConfirmed: isObj(v["cleanup"]) ? bool(v["cleanup"]["confirmed"]) : null,
      measuredMs: num(v["measuredMs"]),
    };
  }
  return JSON.stringify(facts);
}

/** Cleans untrusted user text: control characters removed, secrets masked, length capped. */
export function cleanChatText(s: string, max: number): string {
  return redactSecrets(sanitizeText(s)).trim().slice(0, max);
}

/** Build the live responder unless disabled by configuration. */
export function createChatResponder(env: NodeJS.ProcessEnv = process.env): ChatResponder | null {
  const gen = env["GRAVEYARD_KIRO_CLI_GENERATION"] ?? "v2";
  if (gen !== "v2" && gen !== "v3") return null;
  const model = env["GRAVEYARD_KIRO_MODEL"];
  try {
    const adapter = new KiroAgentAdapter({
      executor: spawnAgentProcess,
      cliGeneration: gen,
      timeoutMs: 45_000,
      maxOutputBytes: 16 * 1024,
      ...(model !== undefined && model !== "" ? { model } : {}),
    });
    return (req) => adapter.answerQuestion(req);
  } catch {
    return null;
  }
}

export { CHAT_LIMITS };
