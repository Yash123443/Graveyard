/**
 * dependency-diagnostics.ts — pure grouping of dependency-policy violation messages into a few
 * readable findings.
 *
 * The policy modules (npm-lock-policy.ts, npm-operator-fixture.ts) report one message per lock entry.
 * A project with many platform-specific packages produced several near-identical lines and the
 * caller's small finding limit then hid every other reason. This module only re-presents those
 * messages: it never decides acceptance, never changes a finding code, and never drops a distinct
 * kind of block. A group of exactly one message is passed through unchanged.
 *
 * Groups:
 *  - platform restrictions: lock entries with os, cpu or libc filters;
 *  - install hooks: lock entries with hasInstallScript and install-time scripts in package.json;
 *  - optional/peer flags: lock flags rejected when dev dependencies are enabled.
 * Every other message is kept (deduplicated) after the groups.
 *
 * @module dependency-diagnostics
 */

const SHOWN_NAMES = 2;
const MAX_NAME_CHARS = 30;

/** `lock <key>: field <f> is not allowed` or `lock <key>: <flag> is not allowed when dev dependencies are enabled`. */
const ENTRY_RE =
  /^lock (node_modules\/\S+): (?:field (os|cpu|libc|hasInstallScript) is not allowed|(optional|peer|devOptional) is not allowed when dev dependencies are enabled)$/;
/** The count line the policy adds for entries beyond the individually listed ones. */
const MORE_RE =
  /^lock: (?:field (os|cpu|libc|hasInstallScript) is not allowed|(optional|peer|devOptional) is not allowed when dev dependencies are enabled) in ([0-9]{1,6}) more entries$/;
const ROOT_SCRIPT_RE = /^package\.json: install-time script ([A-Za-z]{1,30}) is not allowed$/;

function packageName(key: string): string {
  const at = key.lastIndexOf("node_modules/");
  const name = at === -1 ? key : key.slice(at + "node_modules/".length);
  return name.length > MAX_NAME_CHARS ? `${name.slice(0, MAX_NAME_CHARS)}...` : name;
}

interface Bucket {
  /** Distinct lock keys listed individually. */
  keys: Set<string>;
  fields: Set<string>;
  raw: string[];
}

const newBucket = (): Bucket => ({ keys: new Set(), fields: new Set(), raw: [] });

function names(keys: Set<string>): string {
  const list = [...keys].map(packageName);
  const shown = list.slice(0, SHOWN_NAMES).join(", ");
  return list.length > SHOWN_NAMES ? `${shown}, ...` : shown;
}

function examples(b: Bucket): string {
  const shown = names(b.keys);
  return shown === "" ? "" : ` Examples: ${shown}.`;
}

/**
 * Returns at most `max` messages. Grouped messages come first so platform and hook blocks stay
 * visible when a lock repeats the same restriction on many packages.
 */
export function summarizePolicyViolations(violations: readonly string[], max: number): string[] {
  const platform = newBucket();
  const hooks = newBucket();
  const flags = newBucket();
  const rootScripts: string[] = [];
  const rootScriptRaw: string[] = [];
  const others: string[] = [];
  const seen = new Set<string>();

  for (const original of violations) {
    const m = original.startsWith("policy: ") ? original.slice("policy: ".length) : original;
    const entry = ENTRY_RE.exec(m);
    const more = MORE_RE.exec(m);
    const script = ROOT_SCRIPT_RE.exec(m);
    if (entry !== null) {
      const key = entry[1] as string;
      const field = (entry[2] ?? entry[3]) as string;
      const b = field === "hasInstallScript" ? hooks : field === "os" || field === "cpu" || field === "libc" ? platform : flags;
      b.keys.add(key);
      b.fields.add(field);
      b.raw.push(original);
    } else if (more !== null) {
      const field = (more[1] ?? more[2]) as string;
      const b = field === "hasInstallScript" ? hooks : field === "os" || field === "cpu" || field === "libc" ? platform : flags;
      b.fields.add(field);
      b.raw.push(original);
    } else if (script !== null) {
      rootScripts.push(script[1] as string);
      rootScriptRaw.push(original);
    } else if (!seen.has(m)) {
      seen.add(m);
      others.push(original);
    }
  }

  const out: string[] = [];
  const single = (raw: readonly string[]): boolean => raw.length === 1;

  if (platform.raw.length > 0) {
    out.push(
      single(platform.raw)
        ? (platform.raw[0] as string)
        : `Platform restrictions: the worker blocks packages with ${[...platform.fields].sort().join("/")} filters.${examples(platform)}`,
    );
  }
  if (hooks.raw.length + rootScriptRaw.length > 0) {
    if (hooks.raw.length + rootScriptRaw.length === 1) {
      out.push((hooks.raw[0] ?? rootScriptRaw[0]) as string);
    } else {
      const parts: string[] = [];
      if (hooks.raw.length > 0) parts.push(`the lockfile lists packages with install scripts${names(hooks.keys) ? ` (${names(hooks.keys)})` : ""}`);
      if (rootScripts.length > 0) parts.push(`package.json has install-time script(s) ${rootScripts.join(", ")}`);
      out.push(`Install hooks: ${parts.join("; ")}. Install scripts are never run here.`);
    }
  }
  if (flags.raw.length > 0) {
    out.push(
      single(flags.raw)
        ? (flags.raw[0] as string)
        : `Optional or peer dependencies: the worker blocks lock entries marked ${[...flags.fields].sort().join("/")}.${examples(flags)}`,
    );
  }
  out.push(...others);
  return out.slice(0, Math.max(0, max));
}
