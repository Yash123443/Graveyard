/**
 * Yarn Classic (v1) project intake policy. Pure: no I/O, no subprocess, no
 * dependencies. Written without being compiled or run (unverified).
 *
 * planYarnClassic(packageJson, yarnLock) validates a single-root project that
 * has `scripts.build` and `scripts.test` and returns either
 *  - a sanitized manifest for the network acquisition phase (name, version,
 *    private and the dependency maps only; no scripts, so no install hooks can
 *    run) plus a normalized yarn.lock whose registry.yarnpkg.com URLs are
 *    rewritten to registry.npmjs.org (the existing controlled proxy host), and
 *    the validated original scripts for the later offline `npm run build/test`;
 *  - or a bounded list of precise findings. Nothing is returned on any finding.
 *
 * Known limits: JSON.parse keeps the last of duplicate keys in package.json;
 * the lock is checked structurally, not cryptographically.
 */

export const YARN_POLICY_LIMITS = Object.freeze({
  maxPackageJsonBytes: 256 * 1024,
  maxLockBytes: 4 * 1024 * 1024,
  maxLockLines: 100_000,
  maxLineLength: 8192,
  maxLockEntries: 5000,
  maxLockKeyPatterns: 20_000,
  maxDepsPerMap: 500,
  maxDepsPerLockEntry: 500,
  maxScripts: 50,
  maxScriptLength: 4000,
  maxSpecLength: 200,
  maxFindings: 50,
  maxMessageValueLength: 60,
});

export type YarnClassicFindingCode =
  | 'input-invalid'
  | 'input-too-large'
  | 'manifest-invalid'
  | 'manifest-unsupported-config'
  | 'manifest-limit-exceeded'
  | 'scripts-invalid'
  | 'scripts-hook-forbidden'
  | 'dependency-invalid'
  | 'dependency-spec-unsupported'
  | 'lock-syntax'
  | 'lock-limit-exceeded'
  | 'lock-entry-invalid'
  | 'lock-source-forbidden'
  | 'lock-hash-missing'
  | 'lock-mismatch'
  | 'internal-error';

export interface YarnClassicFinding {
  readonly code: YarnClassicFindingCode;
  /** e.g. `package.json devDependencies.foo` or `yarn.lock:L12`. */
  readonly where: string;
  readonly message: string;
}

export interface YarnClassicStats {
  readonly lockEntries: number;
  readonly lockKeyPatterns: number;
  readonly rewrittenUrls: number;
}

export type YarnClassicPlan =
  | {
      readonly ok: true;
      /** Pass this (not the original) to network acquisition. JSON, trailing newline. */
      readonly sanitizedManifest: string;
      /** yarn.lock with registry.yarnpkg.com URLs rewritten to registry.npmjs.org. */
      readonly normalizedLock: string;
      /** Validated original scripts, for restoring build/test in the offline phase. */
      readonly scripts: Readonly<Record<string, string>>;
      readonly stats: YarnClassicStats;
    }
  | {
      readonly ok: false;
      readonly findings: readonly YarnClassicFinding[];
      /** True when more findings existed than maxFindings. */
      readonly truncated: boolean;
    };

const L = YARN_POLICY_LIMITS;

const ALLOWED_HOSTS = ['registry.yarnpkg.com', 'registry.npmjs.org'] as const;
const PROXY_HOST = 'registry.npmjs.org';

const NAME_RE = /^(?:@[a-z0-9~][a-z0-9._~-]*\/)?[a-z0-9~][a-z0-9._~-]*$/;
const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
// Semver ranges and dist-tags only. Any ':' or '/' (git, file, link, npm: alias,
// workspace:, URLs, user/repo shorthand) is excluded by construction.
const SPEC_RE = /^[A-Za-z0-9._*^~<>=| +-]+$/;
const SHA1_RE = /^[0-9a-f]{40}$/;
const INTEGRITY_RE = /^(?:sha1|sha256|sha384|sha512)-[A-Za-z0-9+/]+={0,2}$/;
const SCRIPT_NAME_RE = /^[A-Za-z0-9:_.-]{1,100}$/;

const ALLOWED_TOP_LEVEL = new Set([
  'name', 'version', 'private', 'description', 'keywords', 'homepage', 'bugs',
  'license', 'licenses', 'author', 'contributors', 'maintainers', 'files',
  'main', 'module', 'browser', 'types', 'typings', 'bin', 'man', 'directories',
  'repository', 'engines', 'os', 'cpu', 'sideEffects', 'exports', 'imports',
  'type', 'funding', 'scripts', 'dependencies', 'devDependencies',
  'optionalDependencies', 'peerDependencies', 'peerDependenciesMeta',
  'jest', 'babel', 'eslintConfig', 'eslintIgnore', 'prettier', 'browserslist',
]);

const FORBIDDEN_TOP_LEVEL = new Set([
  'workspaces', 'resolutions', 'bundledDependencies', 'bundleDependencies',
  'dependenciesMeta', 'publishConfig', 'packageManager', 'installConfig',
  'flat', 'config', 'extensionDependencies',
]);

const FORBIDDEN_HOOKS = new Set([
  'preinstall', 'install', 'postinstall', 'preuninstall', 'uninstall',
  'postuninstall', 'prepublish', 'prepublishOnly', 'postpublish', 'prepare',
  'preprepare', 'postprepare', 'prepack', 'postpack', 'preshrinkwrap',
  'shrinkwrap', 'postshrinkwrap', 'dependencies',
  'prebuild', 'postbuild', 'pretest', 'posttest',
]);

const DEP_MAPS = ['dependencies', 'devDependencies', 'optionalDependencies'] as const;

// ---------------------------------------------------------------- findings

class Stop extends Error {}

class Collector {
  readonly list: YarnClassicFinding[] = [];
  truncated = false;

  add(code: YarnClassicFindingCode, where: string, message: string): void {
    if (this.list.length >= L.maxFindings) {
      this.truncated = true;
      throw new Stop();
    }
    this.list.push({ code, where: clip(where, 120), message: clip(message, 300) });
  }

  /** Record and abort: used when continuing would be unbounded or meaningless. */
  fatal(code: YarnClassicFindingCode, where: string, message: string): never {
    try {
      this.add(code, where, message);
    } catch (e) {
      if (!(e instanceof Stop)) throw e;
    }
    throw new Stop();
  }
}

function clip(s: string, n: number): string {
  return s.length > n ? `${s.slice(0, n)}...` : s;
}

/** Bounded, escaped rendering of untrusted text for messages. */
function show(v: unknown): string {
  const s = typeof v === 'string' ? v : String(typeof v);
  return JSON.stringify(clip(s, L.maxMessageValueLength));
}

// ---------------------------------------------------------------- manifest

interface ManifestResult {
  readonly sanitized: string;
  readonly scripts: Record<string, string>;
  readonly deps: ReadonlyArray<{ map: string; name: string; spec: string }>;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function checkSpec(spec: string): string | null {
  if (spec.length === 0) return 'empty version range';
  if (spec.length > L.maxSpecLength) return 'range too long';
  if (spec !== spec.trim()) return 'range has leading or trailing whitespace';
  if (!SPEC_RE.test(spec)) {
    return 'only semver ranges and dist-tags are allowed (no git, file, link, alias, workspace or URL specs)';
  }
  return null;
}

function checkManifest(text: string, f: Collector): ManifestResult | null {
  if (typeof text !== 'string') f.fatal('input-invalid', 'package.json', 'input must be a string');
  if (Buffer.byteLength(text, 'utf8') > L.maxPackageJsonBytes) {
    f.fatal('input-too-large', 'package.json', `exceeds ${L.maxPackageJsonBytes} bytes`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    f.fatal('manifest-invalid', 'package.json', 'not valid JSON');
  }
  if (!isPlainObject(parsed)) f.fatal('manifest-invalid', 'package.json', 'top level must be an object');

  const keys = Object.keys(parsed);
  if (keys.length > 200) f.fatal('manifest-limit-exceeded', 'package.json', 'too many top-level keys');
  let ok = true;
  for (const k of keys) {
    if (ALLOWED_TOP_LEVEL.has(k)) continue;
    ok = false;
    f.add(
      'manifest-unsupported-config',
      `package.json ${show(k)}`,
      FORBIDDEN_TOP_LEVEL.has(k)
        ? 'field changes installation or layout and is not supported (single-root projects only)'
        : 'unrecognized top-level field',
    );
  }

  const g = parsed;
  const out: Record<string, unknown> = {};

  if (g.name !== undefined) {
    if (typeof g.name !== 'string' || g.name.length > 214 || !NAME_RE.test(g.name)) {
      ok = false;
      f.add('manifest-invalid', 'package.json name', 'invalid package name');
    } else out.name = g.name;
  }
  if (g.version !== undefined) {
    if (typeof g.version !== 'string' || g.version.length > 100 || !SEMVER_RE.test(g.version)) {
      ok = false;
      f.add('manifest-invalid', 'package.json version', 'invalid semver version');
    } else out.version = g.version;
  }
  if (g.private !== undefined) {
    if (typeof g.private !== 'boolean') {
      ok = false;
      f.add('manifest-invalid', 'package.json private', 'must be a boolean');
    } else out.private = g.private;
  }

  // scripts
  const scripts: Record<string, string> = {};
  const rawScripts = g.scripts;
  if (!isPlainObject(rawScripts)) {
    ok = false;
    f.add('scripts-invalid', 'package.json scripts', 'scripts.build and scripts.test are required');
  } else {
    const names = Object.keys(rawScripts);
    if (names.length > L.maxScripts) {
      f.fatal('manifest-limit-exceeded', 'package.json scripts', `more than ${L.maxScripts} scripts`);
    }
    for (const n of names) {
      const v = rawScripts[n];
      if (!SCRIPT_NAME_RE.test(n)) {
        ok = false;
        f.add('scripts-invalid', `package.json scripts ${show(n)}`, 'invalid script name');
      } else if (FORBIDDEN_HOOKS.has(n)) {
        ok = false;
        f.add('scripts-hook-forbidden', `package.json scripts.${n}`, 'install, publish, prepare and build/test pre/post hooks are not allowed');
      } else if (typeof v !== 'string' || v.length > L.maxScriptLength || v.includes('\0')) {
        ok = false;
        f.add('scripts-invalid', `package.json scripts.${n}`, 'must be a string without NUL, within the length limit');
      } else {
        scripts[n] = v;
      }
    }
    for (const req of ['build', 'test'] as const) {
      if (typeof scripts[req] !== 'string' || scripts[req].trim() === '') {
        ok = false;
        f.add('scripts-invalid', `package.json scripts.${req}`, 'required non-empty script is missing');
      }
    }
  }

  // dependency maps
  const deps: Array<{ map: string; name: string; spec: string }> = [];
  for (const mapName of [...DEP_MAPS, 'peerDependencies'] as const) {
    const raw = g[mapName];
    if (raw === undefined) continue;
    if (!isPlainObject(raw)) {
      ok = false;
      f.add('dependency-invalid', `package.json ${mapName}`, 'must be an object');
      continue;
    }
    const names = Object.keys(raw);
    if (names.length > L.maxDepsPerMap) {
      f.fatal('manifest-limit-exceeded', `package.json ${mapName}`, `more than ${L.maxDepsPerMap} entries`);
    }
    const sorted: Record<string, string> = Object.create(null) as Record<string, string>;
    for (const n of names.sort()) {
      const spec = raw[n];
      const where = `package.json ${mapName}.${clip(n, 80)}`;
      if (n.length > 214 || !NAME_RE.test(n)) {
        ok = false;
        f.add('dependency-invalid', where, 'invalid dependency name');
        continue;
      }
      if (typeof spec !== 'string') {
        ok = false;
        f.add('dependency-invalid', where, 'range must be a string');
        continue;
      }
      const why = checkSpec(spec);
      if (why !== null) {
        ok = false;
        f.add('dependency-spec-unsupported', where, `${why}: ${show(spec)}`);
        continue;
      }
      sorted[n] = spec;
      // peerDependencies are validated but not installed by Yarn Classic.
      if (mapName !== 'peerDependencies') deps.push({ map: mapName, name: n, spec });
    }
    if (mapName !== 'peerDependencies') out[mapName] = { ...sorted };
  }

  if (g.peerDependenciesMeta !== undefined && !isPlainObject(g.peerDependenciesMeta)) {
    ok = false;
    f.add('manifest-invalid', 'package.json peerDependenciesMeta', 'must be an object');
  }

  if (!ok) return null;
  return { sanitized: `${JSON.stringify(out, null, 2)}\n`, scripts: sortRecord(scripts), deps };
}

function sortRecord(r: Record<string, string>): Record<string, string> {
  const o: Record<string, string> = {};
  for (const k of Object.keys(r).sort()) o[k] = r[k] as string;
  return o;
}

// ---------------------------------------------------------------- lockfile

interface LockEntry {
  line: number;
  keys: Array<{ name: string; spec: string }>;
  fields: Map<string, string>;
  blocks: Map<string, Array<{ name: string; spec: string; line: number }>>;
}

interface ParsedLock {
  readonly entries: LockEntry[];
  readonly keyIndex: Set<string>;
  readonly keyPatterns: number;
}

function readToken(s: string, i: number, bare: RegExp): { v: string; end: number } | null {
  if (s[i] === '"') {
    const re = /"(?:[^"\\]|\\.)*"/y;
    re.lastIndex = i;
    const m = re.exec(s);
    if (!m) return null;
    try {
      const v: unknown = JSON.parse(m[0]);
      return typeof v === 'string' ? { v, end: i + m[0].length } : null;
    } catch {
      return null;
    }
  }
  const re = new RegExp(bare.source, 'y');
  re.lastIndex = i;
  const m = re.exec(s);
  return m && m[0].length > 0 ? { v: m[0], end: i + m[0].length } : null;
}

function splitPattern(p: string): { name: string; spec: string } | null {
  const at = p.indexOf('@', 1);
  if (at < 1) return null;
  return { name: p.slice(0, at), spec: p.slice(at + 1) };
}

function parseLock(text: string, f: Collector): ParsedLock {
  if (typeof text !== 'string') f.fatal('input-invalid', 'yarn.lock', 'input must be a string');
  if (Buffer.byteLength(text, 'utf8') > L.maxLockBytes) {
    f.fatal('input-too-large', 'yarn.lock', `exceeds ${L.maxLockBytes} bytes`);
  }
  if (/[^\n\r\x20-\x7e]/.test(text)) {
    f.fatal('lock-syntax', 'yarn.lock', 'contains non-printable or non-ASCII characters');
  }
  const lines = text.split('\n');
  if (lines.length > L.maxLockLines) {
    f.fatal('lock-limit-exceeded', 'yarn.lock', `more than ${L.maxLockLines} lines`);
  }

  const entries: LockEntry[] = [];
  const keyIndex = new Set<string>();
  let patterns = 0;
  let cur: LockEntry | null = null;
  let block: string | null = null;
  let sawHeader = false;
  let inHeader = true;
  const BARE_KEY = /[^\s",]+/;
  const BARE_ANY = /[^\s"]+/;

  const finalize = (): void => {
    if (cur) validateEntry(cur, f);
    cur = null;
    block = null;
  };

  for (let idx = 0; idx < lines.length; idx++) {
    let line = lines[idx] as string;
    if (line.endsWith('\r')) line = line.slice(0, -1);
    const no = idx + 1;
    const where = `yarn.lock:L${no}`;
    if (line.length > L.maxLineLength) f.fatal('lock-limit-exceeded', where, 'line too long');

    if (line === '') {
      if (cur) finalize();
      continue;
    }
    if (line.startsWith('#')) {
      if (!inHeader) f.add('lock-syntax', where, 'comments are only allowed before the first entry');
      if (/^# yarn lockfile v1\s*$/.test(line)) sawHeader = true;
      continue;
    }
    if (inHeader) {
      inHeader = false;
      if (!sawHeader) f.fatal('lock-syntax', where, 'missing "# yarn lockfile v1" header (Yarn Classic only)');
    }

    const indent = line.length - line.trimStart().length;
    if (line.includes('\t') || (indent !== 0 && indent !== 2 && indent !== 4)) {
      f.add('lock-syntax', where, 'unexpected indentation');
      continue;
    }

    if (indent === 0) {
      finalize();
      if (!line.endsWith(':')) {
        f.add('lock-syntax', where, 'entry header must end with ":"');
        continue;
      }
      if (entries.length >= L.maxLockEntries) {
        f.fatal('lock-limit-exceeded', where, `more than ${L.maxLockEntries} entries`);
      }
      const s = line.slice(0, -1);
      const keys: Array<{ name: string; spec: string }> = [];
      let i = 0;
      let bad = false;
      for (;;) {
        const t = readToken(s, i, BARE_KEY);
        const pat = t ? splitPattern(t.v) : null;
        if (!t || !pat) { bad = true; break; }
        keys.push(pat);
        i = t.end;
        if (i === s.length) break;
        if (!s.startsWith(', ', i)) { bad = true; break; }
        i += 2;
        if (keys.length > 1000) f.fatal('lock-limit-exceeded', where, 'too many patterns in one entry');
      }
      if (bad) {
        f.add('lock-syntax', where, 'malformed entry header');
        continue;
      }
      patterns += keys.length;
      if (patterns > L.maxLockKeyPatterns) {
        f.fatal('lock-limit-exceeded', where, `more than ${L.maxLockKeyPatterns} key patterns`);
      }
      cur = { line: no, keys, fields: new Map(), blocks: new Map() };
      entries.push(cur);
      continue;
    }

    const entry = cur as LockEntry | null;
    if (!entry) {
      f.add('lock-syntax', where, 'indented line outside an entry');
      continue;
    }

    if (indent === 2) {
      block = null;
      const body = line.slice(2);
      const blockM = /^([A-Za-z]+):$/.exec(body);
      if (blockM) {
        const bn = blockM[1] as string;
        if (bn !== 'dependencies' && bn !== 'optionalDependencies') {
          f.add('lock-entry-invalid', where, `unsupported block ${show(bn)}`);
        } else if (entry.blocks.has(bn)) {
          f.add('lock-entry-invalid', where, `duplicate block ${bn}`);
        } else {
          entry.blocks.set(bn, []);
          block = bn;
        }
        continue;
      }
      const m = /^([A-Za-z]+) (.+)$/.exec(body);
      const tok = m ? readToken(m[2] as string, 0, /\S+/) : null;
      if (!m || !tok || tok.end !== (m[2] as string).length) {
        f.add('lock-syntax', where, 'malformed field');
        continue;
      }
      const fn = m[1] as string;
      if (fn !== 'version' && fn !== 'resolved' && fn !== 'integrity') {
        f.add('lock-entry-invalid', where, `unsupported field ${show(fn)}`);
      } else if (entry.fields.has(fn)) {
        f.add('lock-entry-invalid', where, `duplicate field ${fn}`);
      } else {
        entry.fields.set(fn, tok.v);
      }
      continue;
    }

    // indent === 4: dependency line inside a block
    if (block === null) {
      f.add('lock-syntax', where, 'dependency line outside dependencies block');
      continue;
    }
    const list = entry.blocks.get(block) as Array<{ name: string; spec: string; line: number }>;
    if (list.length >= L.maxDepsPerLockEntry) {
      f.fatal('lock-limit-exceeded', where, `more than ${L.maxDepsPerLockEntry} dependencies in one entry`);
    }
    const body = line.slice(4);
    const t1 = readToken(body, 0, BARE_ANY);
    const t2 = t1 && body[t1.end] === ' ' ? readToken(body, t1.end + 1, BARE_ANY) : null;
    if (!t1 || !t2 || t2.end !== body.length) {
      f.add('lock-syntax', where, 'malformed dependency line');
      continue;
    }
    list.push({ name: t1.v, spec: t2.v, line: no });
  }
  finalize();

  if (inHeader && !sawHeader) f.fatal('lock-syntax', 'yarn.lock', 'missing "# yarn lockfile v1" header (Yarn Classic only)');

  for (const e of entries) {
    for (const k of e.keys) {
      const id = `${k.name}@${k.spec}`;
      if (keyIndex.has(id)) f.add('lock-entry-invalid', `yarn.lock:L${e.line}`, `duplicate pattern ${show(id)}`);
      keyIndex.add(id);
    }
  }
  return { entries, keyIndex, keyPatterns: patterns };
}

function validateEntry(e: LockEntry, f: Collector): void {
  const where = `yarn.lock:L${e.line}`;
  const name = e.keys[0]?.name ?? '';
  for (const k of e.keys) {
    if (k.name.length > 214 || !NAME_RE.test(k.name)) {
      f.add('lock-entry-invalid', where, `invalid package name ${show(k.name)}`);
      return;
    }
    if (k.name !== name) {
      f.add('lock-entry-invalid', where, 'patterns of one entry must name the same package (aliases are not supported)');
      return;
    }
    const why = checkSpec(k.spec);
    if (why !== null) {
      f.add('lock-source-forbidden', where, `${why}: ${show(`${k.name}@${k.spec}`)}`);
      return;
    }
  }

  const version = e.fields.get('version');
  if (version === undefined || version.length > 100 || !SEMVER_RE.test(version)) {
    f.add('lock-entry-invalid', where, 'missing or invalid version');
    return;
  }

  const resolved = e.fields.get('resolved');
  if (resolved === undefined) {
    f.add('lock-source-forbidden', where, 'missing resolved URL (local, workspace and link sources are not supported)');
    return;
  }
  const hash = splitResolved(resolved, name, version);
  if (typeof hash === 'string') {
    f.add('lock-source-forbidden', where, `${hash}: ${show(resolved)}`);
    return;
  }

  const integrity = e.fields.get('integrity');
  if (integrity !== undefined && !INTEGRITY_RE.test(integrity)) {
    f.add('lock-entry-invalid', where, 'invalid integrity value');
    return;
  }
  if (hash.fragment === null && integrity === undefined) {
    f.add('lock-hash-missing', where, 'resolved URL has no sha1 fragment and there is no integrity field');
  }

  for (const [bn, list] of e.blocks) {
    for (const d of list) {
      const dw = `yarn.lock:L${d.line}`;
      if (d.name.length > 214 || !NAME_RE.test(d.name)) {
        f.add('lock-entry-invalid', dw, `invalid dependency name in ${bn}: ${show(d.name)}`);
        continue;
      }
      const why = checkSpec(d.spec);
      if (why !== null) f.add('lock-source-forbidden', dw, `${why}: ${show(`${d.name} ${d.spec}`)}`);
    }
  }
}

/** Returns the parsed URL parts, or a reason string when the URL is not acceptable. */
function splitResolved(
  url: string,
  name: string,
  version: string,
): { host: string; fragment: string | null } | string {
  const host = ALLOWED_HOSTS.find((h) => url.startsWith(`https://${h}/`));
  if (host === undefined) {
    return 'resolved must be an https URL on registry.yarnpkg.com or registry.npmjs.org';
  }
  const rest = url.slice(`https://${host}/`.length);
  const hashAt = rest.indexOf('#');
  const path = hashAt === -1 ? rest : rest.slice(0, hashAt);
  const fragment = hashAt === -1 ? null : rest.slice(hashAt + 1);
  const base = name.slice(name.lastIndexOf('/') + 1);
  if (path !== `${name}/-/${base}-${version}.tgz`) {
    return `resolved path must be exactly "${clip(name, 80)}/-/${clip(base, 80)}-${clip(version, 40)}.tgz" (no query, encoding or other package)`;
  }
  if (fragment !== null && !SHA1_RE.test(fragment)) {
    return 'resolved fragment must be a lowercase 40-hex sha1';
  }
  return { host, fragment };
}

// ------------------------------------------------------------ cross checks

function crossCheck(m: ManifestResult, lock: ParsedLock, f: Collector): void {
  for (const d of m.deps) {
    if (!lock.keyIndex.has(`${d.name}@${d.spec}`)) {
      f.add('lock-mismatch', `package.json ${d.map}.${clip(d.name, 80)}`, `yarn.lock has no entry for ${show(`${d.name}@${d.spec}`)}`);
    }
  }
  for (const e of lock.entries) {
    for (const [bn, list] of e.blocks) {
      for (const d of list) {
        if (!lock.keyIndex.has(`${d.name}@${d.spec}`)) {
          f.add('lock-mismatch', `yarn.lock:L${d.line}`, `${bn} refers to ${show(`${d.name}@${d.spec}`)} which has no entry`);
        }
      }
    }
  }
}

// ----------------------------------------------------------- serialization

function serializeLock(lock: ParsedLock): { text: string; rewritten: number } {
  let rewritten = 0;
  const blocks = lock.entries.map((e) => {
    const keys = e.keys.map((k) => JSON.stringify(`${k.name}@${k.spec}`)).sort();
    const out: string[] = [`${keys.join(', ')}:`];
    out.push(`  version ${JSON.stringify(e.fields.get('version'))}`);
    const resolved = e.fields.get('resolved') as string;
    const normalized = resolved.replace(/^https:\/\/registry\.yarnpkg\.com\//, `https://${PROXY_HOST}/`);
    if (normalized !== resolved) rewritten++;
    out.push(`  resolved ${JSON.stringify(normalized)}`);
    const integrity = e.fields.get('integrity');
    if (integrity !== undefined) out.push(`  integrity ${integrity}`);
    for (const bn of ['dependencies', 'optionalDependencies']) {
      const list = e.blocks.get(bn);
      if (!list || list.length === 0) continue;
      out.push(`  ${bn}:`);
      const rows = list
        .map((d) => `    ${JSON.stringify(d.name)} ${JSON.stringify(d.spec)}`)
        .sort();
      out.push(...rows);
    }
    return { sortKey: keys[0] as string, text: out.join('\n') };
  });
  blocks.sort((a, b) => (a.sortKey < b.sortKey ? -1 : a.sortKey > b.sortKey ? 1 : 0));
  const header = '# THIS IS AN AUTOGENERATED FILE. DO NOT EDIT THIS FILE DIRECTLY.\n# yarn lockfile v1\n\n\n';
  return { text: header + blocks.map((b) => b.text).join('\n\n') + (blocks.length ? '\n' : ''), rewritten };
}

// ------------------------------------------------------------------- API

export function planYarnClassic(packageJson: string, yarnLock: string): YarnClassicPlan {
  const f = new Collector();
  try {
    const manifest = checkManifest(packageJson, f);
    const lock = parseLock(yarnLock, f);
    if (manifest && f.list.length === 0) crossCheck(manifest, lock, f);
    if (!manifest || f.list.length > 0) {
      return { ok: false, findings: f.list, truncated: f.truncated };
    }
    const { text, rewritten } = serializeLock(lock);
    return {
      ok: true,
      sanitizedManifest: manifest.sanitized,
      normalizedLock: text,
      scripts: manifest.scripts,
      stats: { lockEntries: lock.entries.length, lockKeyPatterns: lock.keyPatterns, rewrittenUrls: rewritten },
    };
  } catch (e) {
    if (!(e instanceof Stop)) {
      return {
        ok: false,
        findings: [{ code: 'internal-error', where: 'yarn-classic-policy', message: 'unexpected failure while validating input' }],
        truncated: false,
      };
    }
    return { ok: false, findings: f.list, truncated: f.truncated };
  }
}
