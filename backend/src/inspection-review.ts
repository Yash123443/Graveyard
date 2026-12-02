/**
 * inspection-review.ts — pure helpers for an UNPINNED source inspection (github-runner.ts).
 *
 * Two outputs, kept apart on purpose:
 *   1. buildProjectSummary: a DETERMINISTIC, measured-facts summary with a reason for each of the
 *      install, build and test checks being skipped. Always present in a source-inspected result.
 *   2. buildInspectionEvidence: the only data that may go to the optional LIVE Kiro review. It holds
 *      bounded structured facts (file count, detected kind, audit counts, sanitized policy findings,
 *      and at most the declared build and test scripts and install hooks as untrusted text). It never
 *      holds a raw repository file, a token or any other secret. Script text is passed through
 *      sanitize() (printable ASCII, bounded) and redactSecrets().
 *
 * Nothing here runs a command or touches the file system or the network.
 *
 * @module inspection-review
 */

import { sanitize } from "./acquisition-policy.js";
import { redactSecrets, type EvidenceItem } from "./agent-contract.js";
import type { AnalysisFacts, RootFiles } from "./github-analysis.js";
import type { StaticSiteRead } from "./static-site-audit.js";

const MAX_COMMAND_CHARS = 120;
const MAX_FINDINGS = 6;
const MAX_FINDING_CHARS = 160;
const INSTALL_HOOKS = ["preinstall", "install", "postinstall", "prepare"] as const;

export type InspectionKind = "static-site" | "npm-project" | "unrecognized" | "source-rejected";

export interface InspectionFacts {
  kind: InspectionKind;
  fileCount: number | null;
  totalBytes: number | null;
  rootFiles: { packageJson: boolean; packageLock: boolean; buildMjs: boolean; testMjs: boolean };
  /** Counts of the static HTML/CSS reference audit; null unless the kind is "static-site". */
  staticSite: {
    htmlRead: number;
    htmlDiscovered: number;
    cssRead: number;
    cssDiscovered: number;
    referencesChecked: number;
    referencesFound: number;
    referencesMissing: number;
    caseMismatches: number;
    external: number;
    problemCount: number;
    readComplete: boolean;
  } | null;
  /** Declared package.json facts; null unless the kind is "npm-project". Commands are untrusted repository text. */
  npm: {
    scriptCount: number;
    dependencyCount: number;
    devDependencyCount: number;
    lockfileVersion: number | null;
    build: string | null;
    test: string | null;
    installHooks: Array<{ name: string; command: string }>;
  } | null;
  /** "passed" is preliminary (two root files only). "not-checked" when npm-scripts mode is not configured. */
  npmProfile: "passed" | "not-passed" | "not-checked";
  /** Sanitized worker policy findings (code and bounded detail). */
  policyFindings: Array<{ code: string; detail: string }>;
  /** Sanitized static audit problems (never the scope line). */
  auditFindings: Array<{ code: string; detail: string }>;
}

export interface InspectionFactsInput {
  /** Null when source policy rejected the repository before any root file was read. */
  files: RootFiles | null;
  manifest: { files: number; totalBytes: number } | null;
  analysis: { findings: ReadonlyArray<{ code: string; detail: string }>; facts: AnalysisFacts };
  /** Present only when npm-scripts mode judged the manifest (preliminary root checks). */
  scriptsPassed?: boolean;
  site?: StaticSiteRead | null;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function command(v: unknown): string | null {
  if (typeof v !== "string" || v.trim() === "") return null;
  return redactSecrets(sanitize(v.trim(), MAX_COMMAND_CHARS));
}

function declaredScripts(packageJson: string): { build: string | null; test: string | null; hooks: Array<{ name: string; command: string }> } {
  let doc: unknown;
  try {
    doc = JSON.parse(packageJson);
  } catch {
    return { build: null, test: null, hooks: [] };
  }
  const scripts = isObj(doc) && isObj(doc["scripts"]) ? doc["scripts"] : {};
  const hooks: Array<{ name: string; command: string }> = [];
  for (const name of INSTALL_HOOKS) {
    const c = command(scripts[name]);
    if (c !== null) hooks.push({ name, command: c });
  }
  return { build: command(scripts["build"]), test: command(scripts["test"]), hooks };
}

function clean(list: ReadonlyArray<{ code: string; detail: string }>): Array<{ code: string; detail: string }> {
  return list.slice(0, MAX_FINDINGS).map((f) => ({
    code: sanitize(f.code, 60),
    detail: redactSecrets(sanitize(f.detail, MAX_FINDING_CHARS)),
  }));
}

/** Bounded, structured facts of one unpinned inspection. Pure and total. */
export function buildInspectionFacts(input: InspectionFactsInput): InspectionFacts {
  const { files, manifest, analysis, site } = input;
  const audited = site !== undefined && site !== null && site.kind === "audited" ? site.audit : null;
  const kind: InspectionKind =
    files === null || manifest === null
      ? "source-rejected"
      : audited !== null
        ? "static-site"
        : files.packageJson !== null
          ? "npm-project"
          : "unrecognized";

  let staticSite: InspectionFacts["staticSite"] = null;
  let auditFindings: InspectionFacts["auditFindings"] = [];
  if (audited !== null) {
    const f = audited.facts;
    const listed = audited.findings.filter((x) => x.code !== "static-site-scope");
    staticSite = {
      htmlRead: f.read.html,
      htmlDiscovered: f.discovered.html,
      cssRead: f.read.css,
      cssDiscovered: f.discovered.css,
      referencesChecked: f.references.extracted,
      referencesFound: f.references.found,
      referencesMissing: f.references.missing,
      caseMismatches: f.references.caseMismatch,
      external: f.references.external,
      problemCount: listed.length + f.findingsOmitted,
      readComplete: f.readComplete,
    };
    auditFindings = clean(listed.map((finding) => ({
      ...finding,
      detail: finding.detail.replace(/<([^<>]+)>/g, "$1"),
    })));
  }

  let npm: InspectionFacts["npm"] = null;
  if (kind === "npm-project" && files !== null && files.packageJson !== null) {
    const p = analysis.facts.packageJson;
    const d = declaredScripts(files.packageJson);
    npm = {
      scriptCount: p?.scriptCount ?? 0,
      dependencyCount: p?.dependencyCount ?? 0,
      devDependencyCount: p?.devDependencyCount ?? 0,
      lockfileVersion: analysis.facts.lockfileVersion,
      build: d.build,
      test: d.test,
      installHooks: d.hooks,
    };
  }

  return {
    kind,
    fileCount: manifest === null ? null : manifest.files,
    totalBytes: manifest === null ? null : manifest.totalBytes,
    rootFiles: {
      packageJson: (files?.packageJson ?? null) !== null,
      packageLock: (files?.packageLock ?? null) !== null,
      buildMjs: (files?.buildMjs ?? null) !== null,
      testMjs: (files?.testMjs ?? null) !== null,
    },
    staticSite,
    npm,
    npmProfile: input.scriptsPassed === undefined ? "not-checked" : input.scriptsPassed ? "passed" : "not-passed",
    // The static audit replaces the manifest findings in the stored result, so it does here too.
    policyFindings: audited !== null ? [] : clean(analysis.findings),
    auditFindings,
  };
}

// ---------------------------------------------------------------------------
// Deterministic summary
// ---------------------------------------------------------------------------

export interface CheckState {
  status: "skipped" | "pending";
  reason: string;
}

export interface ProjectSummary {
  kind: InspectionKind;
  headline: string;
  /** Measured facts only, one sentence each. */
  details: string[];
  checks: { install: CheckState; build: CheckState; test: CheckState; browser: CheckState | null };
}

const skipped = (reason: string): CheckState => ({ status: "skipped", reason });

function pinSentence(commit: string | null, hasManifest: boolean): string {
  if (!hasManifest || commit === null) return "No commit was approved, because source policy stopped the inspection.";
  return `Commit ${commit.slice(0, 12)} is not approved: an operator must pin the full commit separately before anything can run.`;
}

/** The deterministic project summary with a reason for each skipped check. `commit` is the resolved SHA, if any. */
export function buildProjectSummary(facts: InspectionFacts, commit: string | null): ProjectSummary {
  const pin = pinSentence(commit, facts.kind !== "source-rejected");
  const counts = facts.fileCount === null ? [] : [`The commit has ${facts.fileCount} file(s), ${facts.totalBytes ?? 0} bytes in total.`];

  if (facts.kind === "static-site" && facts.staticSite !== null) {
    const s = facts.staticSite;
    return {
      kind: facts.kind,
      headline: "Static HTML and CSS site",
      details: [
        ...counts,
        `The audit read ${s.htmlRead} of ${s.htmlDiscovered} HTML files and ${s.cssRead} of ${s.cssDiscovered} CSS files. It found ${s.referencesChecked} references, of which ${s.referencesFound} resolved locally, ${s.referencesMissing} were missing, and ${s.caseMismatches} had a case mismatch. It did not request the ${s.external} external references.`,
        s.problemCount === 0 ? "No missing local references were found within that scope." : `${s.problemCount} problem(s) were found within that scope.`,
      ],
      checks: {
        install: skipped("Skipped: there is no package.json, so there is no npm install to run."),
        build: skipped("Skipped: there is no package.json and no build script, so there is no build command to run."),
        test: skipped("Skipped: there is no package.json and no test script, so there is no test command to run."),
        browser: {
          status: "pending",
          reason: "Not checked: the audit compares local file references only. Page rendering, JavaScript and browser behavior are still pending.",
        },
      },
    };
  }

  if (facts.kind === "npm-project" && facts.npm !== null) {
    const n = facts.npm;
    const policy =
      facts.npmProfile === "passed"
        ? "The npm-scripts profile accepted package.json and package-lock.json on a preliminary check of two root files."
        : facts.policyFindings.length > 0
          ? `npm policy findings: ${facts.policyFindings.map((f) => f.code).join(", ")}.`
          : facts.npmProfile === "not-passed"
            ? "The npm-scripts profile did not accept this commit."
            : "No npm policy finding was reported.";
    const hooks =
      n.installHooks.length === 0
        ? ""
        : ` Declared install hooks: ${n.installHooks.map((h) => `${h.name} = \`${h.command}\``).join("; ")}. They were not run, and an install here would use --ignore-scripts.`;
    const declared = (name: "build" | "test", c: string | null): CheckState =>
      skipped(
        c === null
          ? `Skipped: package.json declares no scripts.${name}.`
          : `Skipped: package.json declares \`npm run ${name}\` = \`${c}\`. It was not run. ${policy} ${pin}`,
      );
    return {
      kind: facts.kind,
      headline: `npm project (${n.scriptCount} script(s), ${n.dependencyCount} dependencies, ${n.devDependencyCount} devDependencies)`,
      details: [...counts, policy],
      checks: {
        install: skipped(`Skipped: an unpinned inspection never installs dependencies. ${policy} ${pin}${hooks}`),
        build: declared("build", n.build),
        test: declared("test", n.test),
        browser: null,
      },
    };
  }

  if (facts.kind === "source-rejected") {
    const why = "Skipped: source policy rejected this repository before any root file was read, so no command applies.";
    return {
      kind: facts.kind,
      headline: "Source policy rejected this repository",
      details: [pin],
      checks: { install: skipped(why), build: skipped(why), test: skipped(why), browser: null },
    };
  }

  const none = (name: string): CheckState =>
    skipped(`Skipped: no ${name} command applies, because no package.json or index.html was found at the repository root. Only the root was checked.`);
  return {
    kind: "unrecognized",
    headline: "No recognized project type at the repository root",
    details: [...counts, ...(facts.rootFiles.buildMjs ? ["A root build.mjs exists, but the unpinned inspection never runs it."] : [])],
    checks: { install: none("install"), build: none("build"), test: none("test"), browser: null },
  };
}

// ---------------------------------------------------------------------------
// Evidence for the optional Kiro review
// ---------------------------------------------------------------------------

/**
 * The one evidence item sent to Kiro: the structured facts as JSON, plus the fixed statement that
 * nothing was run. Contains no raw repository file. Bounded by the facts' own caps.
 */
export function buildInspectionEvidence(facts: InspectionFacts): EvidenceItem[] {
  return [
    {
      id: "inspection-facts",
      kind: "manifest",
      text: JSON.stringify({ nothingWasRun: true, untrustedFields: "npm.build, npm.test, npm.installHooks, policyFindings, auditFindings", facts }, null, 1),
    },
  ];
}
