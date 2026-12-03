import { memo, useId } from 'react';
import './haunted-trim.css';

type Kind = 'intake' | 'keepers' | 'input' | 'action' | 'inscription' | 'header' | 'hero';
type Pos = 'tl' | 'tr' | 'bl' | 'br';
const POS: Pos[] = ['tl', 'tr', 'bl', 'br'];

const rnd = (s: number) => () => {
  s = (s + 0x6d2b79f5) | 0;
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const f = (n: number) => n.toFixed(1);

/** Anchored radial fan: spokes + one continuous sagging spiral, dropped chords, glints. */
function Web({ pos, seed }: { pos: Pos; seed: number }) {
  const r = rnd(seed);
  const spokesCount = 8;
  const angles = Array.from({ length: spokesCount }, (_, i) =>
    (((i * 90) / (spokesCount - 1) + (i && i < spokesCount - 1 ? (r() - 0.5) * 7 : 0)) * Math.PI) / 180);
  const anchors = angles.map(angle => (94 + 5 * r()) / (Math.cos(angle) + Math.sin(angle)));
  const silk = Array.from({ length: 8 }, (_, k) => angles.map((a, i) => {
    const d = anchors[i] * (k + 1 + .35 * i / (spokesCount - 1)) / 8.5 * (.97 + r() * .06);
    return [d * Math.cos(a), d * Math.sin(a)];
  }));
  const spokes = angles.map((a, i) => {
    const o = (r() - 0.5) * 0.08, l = anchors[i];
    return `M0 0Q${f(l * 0.5 * Math.cos(a + o))} ${f(l * 0.5 * Math.sin(a + o))} ${f(l * Math.cos(a))} ${f(l * Math.sin(a))}`;
  }).join('');
  const rings = silk.map((row) => row.slice(1).map((p, j) => {
    const q = row[j];
    if (r() < 0.1) return '';
    const s = 0.76 + r() * 0.1;
    return `M${f(q[0])} ${f(q[1])}Q${f(((q[0] + p[0]) / 2) * s)} ${f(((q[1] + p[1]) / 2) * s)} ${f(p[0])} ${f(p[1])}`;
  }).join(''));
  const glints = Array.from({ length: 4 }, () => silk[(r() * 8) | 0][(r() * spokesCount) | 0]);
  return (
    <svg className={`ht-web ht-${pos}`} viewBox="0 0 100 100">
      <path className="sp" d={spokes} />
      {rings.map((d, k) => <path key={k} d={d} strokeOpacity={0.28 + r() * 0.47} />)}
      {glints.map((g, i) => <circle key={i} cx={f(g[0])} cy={f(g[1])} r={0.5 + (i % 2) * 0.4} />)}
    </svg>
  );
}

const LEGS = 'M10.4 41Q4 36 1 40M10.6 43Q3 41 .6 47M10.6 45Q3 46 2 54M11 47Q6 51 5 58';
/** Hanging spider: thread is 36 of 60 units (about 22-30px at CSS sizes). */
function Spider() {
  return (
    <svg className="ht-spider" viewBox="0 0 24 60">
      <path className="th" d="M12 0V40" />
      <path d={LEGS} fill="none" />
      <path d={LEGS} fill="none" transform="matrix(-1 0 0 1 24 0)" />
      <ellipse cx="12" cy="50" rx="5.2" ry="6.8" />
      <ellipse cx="12" cy="41.5" rx="3.1" ry="3.2" />
      <path d="M10.6 49h2.8l-1.4 3zM10.6 55h2.8l-1.4-3z" fill="#c8641e" stroke="none" opacity=".75" />
      <circle cx="10.9" cy="40.6" r=".55" fill="#e8c050" stroke="none" />
      <circle cx="13.1" cy="40.6" r=".55" fill="#e8c050" stroke="none" />
    </svg>
  );
}

/** Tapered apparition: eye voids, ribbon tails, vertical fade. */
function Ghost({ id, c, cls }: { id: string; c: string; cls: string }) {
  return (
    <svg className={`ht-ghost ${cls}`} viewBox="0 0 40 90">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={c} stopOpacity=".62" />
          <stop offset=".7" stopColor={c} stopOpacity=".2" />
          <stop offset="1" stopColor={c} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path fill={`url(#${id})`} d="M21 4C31 3 35 11 33 22C32 33 36 34 39 31Q38 42 31 41C28 54 32 64 39 65C33 70 25 60 25 53C28 74 21 72 26 82C18 80 19 72 18 68C18 80 7 87 0 84C13 78 11 68 11 62C8 50 15 43 10 37Q7 46 1 45C9 39 6 27 10 18Q12 5 21 4Z" />
      <path fill="none" stroke={c} strokeOpacity=".27" strokeWidth=".55" d="M26 38C23 55 33 69 37 67M17 43C20 56 9 65 14 75" />
      <ellipse cx="15" cy="19" rx="2.6" ry="4.2" fill="#050407" />
      <ellipse cx="25" cy="19" rx="2.6" ry="4.2" fill="#050407" />
      <ellipse cx="20" cy="29" rx="1.6" ry="2.7" fill="#050407" />
    </svg>
  );
}

function Sparks() {
  return (
    <svg className="ht-sparks" viewBox="0 0 60 80">
      <g className="sa"><path d="M8 70l1.1-1.8M30 52l.9-1.5M46 30l1.4-1.6M9 13l1.4-1.7M22 34l1.1-1.6M14 53l.9-1.3M41 74l1-1.5M36 16l.7-1.9" /></g>
      <g className="sb"><path d="M18 40l1.2-1.5M40 66l1.2-1.8M52 14l1.4-1.8M10 61l.7-1M36 41l1.2-1.6M23 20l.9-1.7M54 60l1.1-1.5" /></g>
    </svg>
  );
}

/** A weathered brass edge around the keeper's written finding. */
function engravedInscriptionEdge() {
  const r = rnd(9), X = .8, Y = 6;
  const C = [[X, Y], [100 - X, Y], [100 - X, 100 - Y], [X, 100 - Y]];
  let d = '';
  const p = (x: number, y: number) => { d += `${d ? 'L' : 'M'}${f(x)} ${f(y)}`; };
  C.forEach(([x0, y0], c) => {
    const [x1, y1] = C[(c + 1) % 4], cnt = c % 2 ? 6 : 18;
    const ox = Math.sign(y1 - y0), oy = -Math.sign(x1 - x0);
    const pt = (t: number, h = 0, j = 0) => [
      x0 + (x1 - x0) * t + ox * (.65 * h + 0.3 * j),
      y0 + (y1 - y0) * t + oy * (4.4 * h + 1.2 * j),
    ];
    for (let i = 0; i < cnt; i++) {
      const j = r() - 0.5, a = pt((i + 0.3) / cnt, 0, j), b = pt((i + 0.7) / cnt, 0, j);
      p(a[0], a[1]);
      if (r() > 0.2) {
        const m = .9 * (0.6 + r() * 0.8) * (i % 2 ? 1 : -0.6);
        const t = pt((i + 0.5 + (r() - 0.5) * .3) / cnt, m, j);
        p(t[0], t[1]);
      }
      p(b[0], b[1]);
    }
  });
  return d + 'Z';
}

const inscriptionEdge = engravedInscriptionEdge();

function InscriptionFrame({ id }: { id: string }) {
  const d = inscriptionEdge, g = `${id}t`;
  return (
    <svg className="ht-frame ht-inscription" viewBox="0 0 100 100" preserveAspectRatio="none">
      <defs>
        <linearGradient id={g} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#7a5a22" />
          <stop offset="1" stopColor="#b8903c" />
        </linearGradient>
      </defs>
      <path className="ht-glow" d={d} stroke={`url(#${g})`} />
      <path className="ht-line" d={d} stroke={`url(#${g})`} />
      <path className="ht-in" d="M1.5 10H98.5V90H1.5Z" stroke="#b8903c" />
    </svg>
  );
}

function LivingRim({ id, kind }: { id: string; kind: 'action' | 'input' }) {
  const fire = `${id}-fire`;
  const vine = `${id}-vine`;

  if (kind === 'action') {
    const tongues = [
      'M2 10C0 7 1 5 0 2C3 3 4 5 4 7Z',
      'M10 3C11 -1 16 -1 15 -6C19 -3 22 0 21 3Z',
      'M20 3C22 0 27 0 29 -3C30 0 33 1 35 3Z',
      'M52 3C53 0 56 -1 57 -4C60 -1 61 1 62 3Z',
      'M60 3C62 -2 67 -3 66 -8C71 -4 73 0 72 3Z',
      'M71 3C74 1 77 1 79 -2C79 1 81 2 82 3Z',
      'M108 3C112 0 112 -3 116 -6C116 -2 120 0 119 3Z',
      'M118 3C121 1 125 0 126 -5C129 -1 128 1 132 3Z',
      'M160 3C161 1 164 0 163 -3C167 -1 168 1 169 3Z',
      'M168 3C171 -1 172 -4 177 -7C176 -3 180 -1 179 3Z',
      'M178 3C182 2 185 0 187 -3C188 0 190 2 191 3Z',
      'M206 3C208 0 210 -1 210 -5C214 -2 215 0 216 3Z',
      'M214 3C219 1 221 -2 225 -4C225 -1 228 1 227 3Z',
      'M228 3C231 2 233 -1 234 -3C236 0 237 1 238 3L238 9C237 6 236 5 235 4Z',
    ];
    const cores = [
      'M15 2C15 0 16 -1 16 -3C18 -1 18 1 17 2Z',
      'M66 2C65 0 66 -2 67 -4C68 -2 68 0 67 2Z',
      'M116 2C115 0 117 -2 118 -3C119 -1 118 1 117 2Z',
      'M177 2C176 -1 177 -3 178 -5C179 -3 179 0 178 2Z',
      'M210 2C210 0 211 -2 211 -3C213 -1 213 1 212 2Z',
    ];
    return (
      <svg className="ht-frame ht-action" viewBox="0 0 240 48" preserveAspectRatio="none"
        aria-hidden="true" focusable="false" style={{ overflow: 'visible' }}>
        <defs>
          <linearGradient id={fire} gradientUnits="userSpaceOnUse" x1="0" y1="3" x2="0" y2="-8">
            <stop offset="0" stopColor="#f4a23b" />
            <stop offset="0.45" stopColor="#fa781a" />
            <stop offset="1" stopColor="#fc9b26" />
          </linearGradient>
        </defs>
        <path d="M6 3H234Q238 3 238 7V42Q238 46 234 46H6Q2 46 2 42V7Q2 3 6 3Z"
          fill="none" stroke="#e17e24" strokeWidth="2.3" />
        <path d="M7 4H233" fill="none" stroke="#ff9a3c" strokeWidth="0.6" opacity="0.6" />
        <path d="M84 3.2H104" fill="none" stroke="#ffc24a" strokeWidth="1.2" strokeLinecap="round" />
        <path d="M132 46H190" fill="none" stroke="#8f1d0c" strokeWidth="1.2" strokeLinecap="round" />
        {tongues.map((d, i) => (
          <path key={i} d={d} fill={`url(#${fire})`} stroke="#ff7a1a" strokeWidth="0.5" strokeLinejoin="round" />
        ))}
        <g className="ht-fire-cores">
          {cores.map((d, i) => <path key={i} d={d} fill="#ffdf82" />)}
        </g>
      </svg>
    );
  }

  const n = (v: number) => +v.toFixed(1);
  // x: start, d: direction along edge, l: run length, h: tip height; y: edge, s: -1 up / +1 down
  const thorn = (x: number, d: number, l: number, h: number, y: number, s: number) =>
    `M${n(x)} ${y}C${n(x + d * l * 0.6)} ${y} ${n(x + d * l)} ${n(y + s * h * 0.25)} ${n(x + d * l * 0.8)} ${n(y + s * h * 0.7)}` +
    `Q${n(x + d * l * 0.65)} ${n(y + s * h * 1.05)} ${n(x + d * l * 0.4)} ${n(y + s * h)}` +
    `C${n(x + d * l * 0.65)} ${n(y + s * h * 0.75)} ${n(x + d * l * 0.55)} ${n(y + s * h * 0.35)} ${n(x + d * l * 0.1)} ${n(y + s * 1.2)}` +
    `L${n(x - d * 2.5)} ${y}Z`;

  const top = [[24, 1, 16, 5], [71, -1, 13, 4], [118, 1, 19, 6], [176, 1, 12, 4], [231, -1, 17, 5],
    [290, 1, 15, 6], [352, -1, 14, 4], [409, 1, 18, 5], [472, -1, 13, 5]];
  const bottom = [[45, -1, 15, 5], [102, 1, 17, 4], [163, -1, 13, 6], [247, 1, 19, 5],
    [318, -1, 14, 4], [388, 1, 16, 6], [463, 1, 13, 4]];

  const bark =
    'M10 5C60 3 100 7 160 4S260 6 320 4 430 7 480 4 506 4 515 10C517 20 513 30 516 42' +
    'C514 49 508 50 500 49C440 52 400 48 340 50S230 48 170 50 90 48 40 50 8 49 5 42' +
    'C3 32 7 20 4 12C4 8 7 6 10 5Z';

  return (
    <svg className="ht-frame ht-input" viewBox="0 0 520 54" preserveAspectRatio="none"
      aria-hidden="true" focusable="false" style={{ overflow: 'visible' }}>
      <defs>
        <linearGradient id={vine} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="520" y2="0">
          <stop offset="0" stopColor="#e8781c" />
          <stop offset="0.5" stopColor="#7d8a2c" />
          <stop offset="1" stopColor="#a6e22e" />
        </linearGradient>
      </defs>
      <path d={bark} fill="none" stroke="#1d130a" strokeWidth="3.4" strokeLinejoin="round" />
      <path d={bark} fill="none" stroke={`url(#${vine})`} strokeWidth="1.8" strokeLinejoin="round" />
      <path d={bark} fill="none" stroke="#3b2a12" strokeWidth="0.9" opacity="0.7"
        strokeDasharray="9 5 3 7 14 4" transform="translate(0 0.8)" />
      {top.map(([x, d, l, h], i) => (
        <path key={`t${i}`} d={thorn(x, d, l, h, 5, -1)} fill={`url(#${vine})`} />
      ))}
      {bottom.map(([x, d, l, h], i) => (
        <path key={`b${i}`} d={thorn(x, d, l, h, 49, 1)} fill={`url(#${vine})`} />
      ))}
      <path d="M130 5C138 1 146 0 148 -3C149 -5 146 -5 146 -3" fill="none"
        stroke={`url(#${vine})`} strokeWidth="0.7" strokeLinecap="round" />
      <path d="M210 49C220 53 228 54 230 52C231 50 228 50 228 52" fill="none"
        stroke={`url(#${vine})`} strokeWidth="0.7" strokeLinecap="round" />
      <path d="M338 5C346 1 352 1 357 -2C359 -4 355 -4 356 -2" fill="none"
        stroke={`url(#${vine})`} strokeWidth="0.7" strokeLinecap="round" />
      <ellipse cx="130" cy="5" rx="2.2" ry="1.6" fill="#3b2a12" />
      <ellipse cx="210" cy="49" rx="2.2" ry="1.6" fill="#3b2a12" />
      <ellipse cx="338" cy="5" rx="2" ry="1.5" fill="#3b2a12" />
    </svg>
  );
}

function Notch({ pos }: { pos: Pos }) {
  return (
    <svg className={`ht-c ht-${pos}`} viewBox="0 0 20 20">
      <path d="M1 13V3Q1 1 3 1H13M5 10V5H10" />
      <circle cx="3.6" cy="3.6" r="1" />
    </svg>
  );
}

function HauntedTrim({ kind }: { kind: Kind }) {
  const id = useId().replace(/:/g, '');
  const webs: Pos[] = kind === 'intake' ? POS : kind === 'keepers' ? ['tr','tl']
    : kind === 'input' ? ['tr'] : kind === 'hero' ? ['tl', 'bl']
    : kind === 'header' ? ['tl'] : [];
  const ghosts = kind === 'intake'
    ? [['#8cf09a', 'g1'], ['#6fd18f', 'g2'], ['#b2e86a', 'g3']]
    : kind === 'keepers' ? [['#9a6be0', 'g1'], ['#7a4fc0', 'g2']] : [];
  return (
    <span className="haunted-trim" data-kind={kind} aria-hidden="true">
      {kind === 'intake' && (
        <svg className="ht-frame ht-intake" viewBox="0 0 100 100" preserveAspectRatio="none">
          <defs>
            <linearGradient id={`${id}i`} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor="#d98a2b" />
              <stop offset="1" stopColor="#6f9a3a" />
            </linearGradient>
          </defs>
          <path className="ht-line" stroke={`url(#${id}i)`} d="M2 .5H98L99.5 3V97L98 99.5H2L.5 97V3Z" />
          <path className="ht-in" stroke={`url(#${id}i)`} d="M3 2H97L98 4V96L97 98H3L2 96V4Z" />
        </svg>
      )}
      {(kind === 'input' || kind === 'action') && <LivingRim id={id} kind={kind} />}
      {kind === 'inscription' && <InscriptionFrame id={id} />}
      {kind === 'inscription' && POS.map((p) => <Notch key={p} pos={p} />)}
      {webs.map((p, i) => <Web key={p} pos={p} seed={17 * (i + 1) + kind.length * 5} />)}
      {kind === 'intake' && <Spider />}
      {ghosts.length > 0 && (
        <span className="ht-ghosts">
          {ghosts.map(([c, cls]) => <Ghost key={cls} id={`${id}${cls}`} c={c} cls={cls} />)}
        </span>
      )}
      {kind === 'keepers' && <Sparks />}
    </span>
  );
}

export default memo(HauntedTrim);
