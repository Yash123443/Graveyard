import { memo, useEffect, useId, useRef } from "react";
import "./case-ornament.css";

type Pt = [number, number];
type Stop = [number, string];

const shape = (pts: Pt[]): Path2D => {
  const p = new Path2D(), n = pts.length;
  const mid = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const s = mid(pts[n - 1], pts[0]);
  p.moveTo(s[0], s[1]);
  pts.forEach((q, i) => { const e = mid(q, pts[(i + 1) % n]); p.quadraticCurveTo(q[0], q[1], e[0], e[1]); });
  p.closePath();
  return p;
};

const blob = (c: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, stops: Stop[]): void => {
  const g = c.createRadialGradient(0, 0, 0, 0, 0, rx);
  stops.forEach(([o, col]) => g.addColorStop(o, col));
  c.save(); c.translate(x, y); c.scale(1, ry / rx); c.fillStyle = g; c.fillRect(-rx, -rx, rx * 2, rx * 2); c.restore();
};

function SkullEngraving() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current, c = cv?.getContext("2d");
    if (!cv || !c) return;
    const sx = cv.width / 100, sy = cv.height / 112;
    c.setTransform(sx, 0, 0, sy, 0, 0);
    c.clearRect(0, 0, 100, 112);
    let seed = 1617;
    const rnd = (): number => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    const skull = new Path2D("M5 39C4 19 19 4 40 3C61 1 74 6 84 21Q89 27 90 37Q90 42 88 46L87 54Q88 59 85 63L82 66L84 71L83 77Q80 81 78 81Q81 83 79 88L73 97C70 101 65 103 59 103L43 100Q37 99 34 94L22 78L20 69Q13 66 12 60L13 55C8 53 5 47 5 39Z");
    const dark = (a: number): string => `rgba(34,20,9,${a})`;
    const lit = (a: number): string => `rgba(255,246,220,${a})`;

    c.save(); c.clip(skull);
    const base = c.createLinearGradient(10, 5, 90, 105);
    base.addColorStop(0, "#ebe1cf"); base.addColorStop(0.5, "#bcb09b"); base.addColorStop(1, "#756959");
    c.fillStyle = base; c.fillRect(0, 0, 100, 112);
    blob(c, 30, 22, 40, 26, [[0, lit(0.8)], [1, lit(0)]]);
    blob(c, 92, 52, 26, 52, [[0, dark(0.75)], [1, dark(0)]]);
    blob(c, 50, 114, 52, 24, [[0, dark(0.7)], [1, dark(0)]]);
    blob(c, 8, 40, 14, 40, [[0, dark(0.45)], [1, dark(0)]]);
    blob(c, 40, 35, 18, 4.5, [[0, lit(0.9)], [1, lit(0)]]);
    blob(c, 76, 35, 10, 3.5, [[0, lit(0.6)], [1, lit(0)]]);
    blob(c, 27, 68, 9, 4.5, [[0, lit(0.95)], [1, lit(0)]]);
    blob(c, 52, 95, 17, 5, [[0, lit(0.6)], [1, lit(0)]]);
    blob(c, 15, 60, 8, 11, [[0, dark(0.95)], [0.6, dark(0.5)], [1, dark(0)]]);
    blob(c, 66, 66, 10, 16, [[0, dark(0.35)], [1, dark(0)]]);

    // The temporal hollow and the projecting cheek cast a shadow across the ramus.
    const temporal = new Path2D("M13 44C18 41 24 42 28 47L28 57C25 60 22 62 19 62C16 59 12 52 13 44Z");
    c.save(); c.clip(temporal);
    blob(c, 19, 53, 13, 17, [[0, dark(.94)], [.58, dark(.72)], [1, dark(.08)]]);
    c.restore();
    const cheek = new Path2D("M14 59C19 63 23 65 29 62L34 59L42 61Q40 67 34 69L26 68Q18 65 14 59Z");
    c.save(); c.clip(cheek);
    const cheekLight = c.createLinearGradient(0, 59, 0, 69);
    cheekLight.addColorStop(0, "#aa9882"); cheekLight.addColorStop(.45, "#e2d7c1"); cheekLight.addColorStop(1, "#877665");
    c.fillStyle = cheekLight; c.fill(cheek); c.restore();
    const jawHollow = new Path2D("M26 70C29 72 36 70 41 68Q39 74 36 78L37 83L32 82Q28 75 26 70Z");
    c.fillStyle = dark(.7); c.fill(jawHollow);
    blob(c, 52, 72, 9, 6, [[0, dark(.34)], [1, dark(0)]]);
    blob(c, 60, 91, 15, 4.5, [[0, dark(.47)], [1, dark(0)]]);
    blob(c, 59, 95, 14, 4, [[0, lit(.48)], [1, lit(0)]]);

    const sockets: Path2D[] = [
      new Path2D("M28 48C28 44 36 40 43 39C49 38 54 40 57 42C59 45 57 52 54 55C50 59 40 61 34 57C30 56 27 52 28 48Z"),
      new Path2D("M68 45C69 40 77 38 81 39C85 40 85 46 83 50C82 54 76 57 72 56C69 54 67 49 68 45Z"),
    ];
    sockets.forEach((s, i) => {
      c.save(); c.translate(0.5, 1.4); c.strokeStyle = lit(0.7); c.lineWidth = 1.4; c.lineJoin = "round"; c.stroke(s); c.restore();
      c.save(); c.clip(s);
      blob(c, i ? 76 : 44, 49, i ? 12 : 20, i ? 10 : 14, [[0, "#050302"], [0.65, "#150c07"], [1, "#3a2614"]]);
      blob(c, i ? 82 : 32, 42, 9, 6, [[0, dark(0.8)], [1, dark(0)]]);
      c.restore();
      c.strokeStyle = dark(0.85); c.lineWidth = 0.9; c.lineJoin = "round"; c.stroke(s);
    });

    const nose = new Path2D("M61 56Q63 54 65 57L68 64Q70 69 68 71L64 70L61 73L58 71Q56 69 57 66Z");
    c.save(); c.clip(nose); blob(c, 63, 62, 9, 10, [[0, "#050302"], [1, "#24160b"]]); c.restore();
    c.strokeStyle = dark(0.8); c.lineWidth = 0.7; c.lineJoin = "round"; c.stroke(nose);
    c.strokeStyle = lit(0.52); c.lineWidth = 0.6; c.beginPath(); c.moveTo(63.9, 67); c.lineTo(63.4, 70.5); c.stroke();

    c.strokeStyle = lit(0.6); c.lineWidth = 1.3; c.lineCap = "round";
    c.beginPath(); c.moveTo(17, 64); c.quadraticCurveTo(24, 71, 34, 72); c.stroke();
    c.strokeStyle = dark(0.55); c.lineWidth = 0.7;
    c.beginPath(); c.moveTo(25, 82); c.quadraticCurveTo(28, 90, 36, 96); c.stroke();

    const arc = (t: number): Pt => [33 + t * 44 + Math.sin(t * 5) * 1.2, 79 + 3.4 * Math.sin(Math.PI * t) - 1.8 * t];
    const tooth = (x: number, y: number, w: number, h: number, shade: number): void => {
      const p = new Path2D(), j = rnd() * 0.5;
      p.moveTo(x - w / 2, y - h);
      p.bezierCurveTo(x - w / 2 - 0.6, y - h * 0.4, x - w / 2, y - 0.5, x - w / 2 + 0.4, y);
      p.quadraticCurveTo(x, y + 0.6 + j, x + w / 2 - 0.4, y);
      p.bezierCurveTo(x + w / 2, y - 0.5, x + w / 2 + 0.6, y - h * 0.4, x + w / 2, y - h);
      const g = c.createLinearGradient(0, y - h, 0, y);
      g.addColorStop(0, `rgba(176,150,104,0)`); g.addColorStop(0.35, `rgb(${196 - shade},${172 - shade},${126 - shade})`);
      g.addColorStop(1, `rgb(${244 - shade},${232 - shade},${200 - shade})`);
      c.fillStyle = g; c.fill(p); c.strokeStyle = dark(0.6); c.lineWidth = 0.3; c.stroke(p);
    };
    c.fillStyle = dark(0.9); c.beginPath(); c.moveTo(32, 86);
    for (let i = 0; i <= 12; i++) { const [x, y] = arc(i / 12); c.lineTo(x, y + 4); }
    c.lineTo(78, 84); c.lineTo(46, 88); c.closePath(); c.fill();
    for (let i = 0; i < 10; i++) { const [x, y] = arc((i + 0.5) / 10); tooth(x + 1, y + 5.5, 4 - i * 0.2, 4, 70); }
    for (let i = 0; i < 13; i++) { const [x, y] = arc(i / 12); tooth(x, y, 5.4 - 2.2 * (i / 12) + rnd() * 1.4, 6 + rnd() * 2.5 - (i > 10 ? 1.5 : 0), rnd() * 14); }
    c.strokeStyle = dark(0.95); c.lineWidth = 0.6; c.beginPath();
    for (let i = 0; i <= 24; i++) { const [x, y] = arc(i / 24); i ? c.lineTo(x, y + 0.4) : c.moveTo(x, y + 0.4); }
    c.stroke();

    c.strokeStyle = dark(0.6); c.lineWidth = 0.35;
    ([[26, 14, 1.2], [58, 6, 1.7], [72, 20, 2.3], [14, 40, 0.3], [47, 70, 1.5]] as [number, number, number][]).forEach(([x0, y0, a]) => {
      let x = x0, y = y0, ang = a; c.beginPath(); c.moveTo(x, y);
      for (let k = 0; k < 9; k++) { ang += rnd() - 0.5; x += Math.cos(ang) * 2; y += Math.sin(ang) * 2; c.lineTo(x, y); }
      c.stroke();
    });

    const bands: Path2D[] = [
      shape([[72,30],[94,34],[92,72],[78,82],[74,56]]), shape([[8,66],[30,74],[30,94],[20,82]]),
      shape([[26,58],[62,62],[58,68],[30,67]]), shape([[4,40],[18,30],[20,56],[6,58]]),
    ];
    bands.forEach((b) => {
      c.save(); c.clip(b); c.strokeStyle = dark(0.42); c.lineWidth = 0.2; c.beginPath();
      for (let x = -40; x < 130; x += 1.5) { c.moveTo(x, 0); c.lineTo(x - 46, 112); }
      c.stroke(); c.restore();
    });
    c.restore();

    // Cut the sockets out of the grain mask to preserve the depth of their shadow.
    const boneSurface = new Path2D(skull);
    boneSurface.addPath(nose);
    sockets.forEach(socket => boneSurface.addPath(socket));
    c.save(); c.clip(boneSurface, "evenodd");
    for (let i = 0; i < 1800; i++) {
      const x = rnd() * 100, y = rnd() * 112;
      c.fillStyle = rnd() < 0.7 ? dark(0.10 + rnd() * 0.34) : lit(0.10 + rnd() * 0.34);
      c.beginPath(); c.arc(x, y, 0.10 + rnd() * 0.31, 0, Math.PI * 2); c.fill();
    }
    c.restore();
    c.strokeStyle = dark(0.8); c.lineWidth = 0.8; c.lineJoin = "round"; c.stroke(skull);
  }, []);
  return <canvas className="case-engraved-skull" width={170} height={196} aria-hidden="true" ref={ref} />;
}

type Kind = "evidence" | "history" | "skull";
type Growth = { box: string; vines: string[]; thorns: string; roots: string; leaves: string };

const CORNER_BIG: Growth = {
  box: "0 0 160 90",
  vines: [
    "M0 6C20 2 34 12 54 7S92 1 112 8S140 5 158 10",
    "M3 0C13 14 2 26 9 38S4 62 10 84",
    "M0 11C16 15 28 3 46 10S78 15 96 6",
  ],
  thorns: "M24 5l2-4M40 10l3 4M70 4l2-4M100 6l1 5M122 7l3-4M7 24l-4-2M8 50l5 2M9 70l-4 3",
  roots: "M30 9v10M48 9v15M80 8v9M104 8v12M124 9v7M8 44h10M9 58h7M10 30h6",
  leaves: "M56 7c6-9 14-7 17-4-4 7-11 8-17 4zM112 8c5-8 12-6 15-3-3 6-9 7-15 3zM10 84c-7-4-8-11-6-14 6 1 9 7 6 14z",
};

const CORNER_SMALL: Growth = {
  box: "0 0 80 50",
  vines: ["M0 5C12 1 22 10 36 6S60 2 78 8", "M2 0C8 12 1 22 6 34S3 44 6 50", "M0 9C10 12 18 3 30 8"],
  thorns: "M14 4l2-4M30 8l2 4M54 4l2-4M4 22l-3 2M5 38l3 2",
  roots: "M18 8v8M40 7v11M62 6v7M5 26h7M5 40h5",
  leaves: "M44 6c4-6 10-5 12-3-3 5-8 6-12 3z",
};

const EDGE_STRIP: Growth = {
  box: "0 0 240 22",
  vines: ["M0 8C26 3 50 13 84 7S150 2 188 9S224 6 240 8", "M30 6C60 12 78 4 108 10S170 11 210 5", "M0 12C40 16 90 9 130 14"],
  thorns: "M20 6l2-4M62 11l2 4M120 8l3-4M166 7l1 4M206 8l3-4",
  roots: "M44 10v8M96 9v10M148 7v7M190 8v11",
  leaves: "M104 10c5-8 12-6 15-3-3 6-10 7-15 3z",
};

const coordinates = (p: number[]) => p.map((v) => v.toFixed(1)).join(' ');
const seededRandom = (s: number) => () => { // mulberry32: same seed, same pad
  s = (s + 0x6d2b79f5) | 0;
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

// [x, baseline y, width] as fractions of the piece box, seed, optional tall tuft
const PADS: Record<string, [number, number, number, number, boolean?][]> = {
  tl: [[.12, .08, .19, 7], [.32, .095, .09, 19, true], [.05, .54, .065, 31]],
  edge: [[.16, .39, .1, 2], [.56, .30, .13, 17], [.65, .33, .055, 37, true]],
  tr: [[.7, .09, .19, 5], [.54, .07, .08, 23, true], [.045, .5, .07, 41]],
  br: [[.2, .12, .23, 13], [.48, .16, .16, 29], [.065, .55, .13, 47, true]],
};

function MossPad({ x, y, w, seed, tall }: { x: number; y: number; w: number; seed: number; tall?: boolean }) {
  const r = seededRandom(seed);
  const h = w * (tall ? 0.44 : 0.21);
  const n = 9;
  // Mound contour: a sine envelope with random lumps; tall pads get every other point pushed up into tufts.
  const pts = Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    const lift = i && i < n ? h * Math.sin(Math.PI * t) ** 0.8 * (0.55 + 0.45 * r()) * (tall && i % 2 ? 1.6 : 1) : 0;
    return [x - w / 2 + w * t, y - lift];
  });
  let d = `M${coordinates(pts[0])}`;
  for (let i = 1; i < n; i++) {
    const p = pts[i], q = pts[i + 1];
    d += `Q${coordinates(p)} ${coordinates([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2])}`;
  }
  d += `L${coordinates(pts[n])}`;
  // Underside, right to left: each tooth is a hanging frond or a forked rootlet that tapers to a point.
  const m = Math.round(w / 3.2), step = w / m;
  for (let j = 0; j < m; j++) {
    const ax = x + w / 2 - j * step, bx = ax - step;
    const len = 2 + r() * 8, tx = ax - step * (0.3 + 0.4 * r()), ty = y + len;
    d += `Q${coordinates([ax - step * 0.1, y + len * 0.6])} ${coordinates([tx, ty])}`;
    if (r() < 0.4) d += `L${coordinates([tx - step * 0.15, y + len * 0.4])}L${coordinates([tx - step * 0.4, ty + len * 0.5])}`;
    d += `Q${coordinates([bx + step * 0.1, y + len * 0.3])} ${coordinates([bx, y])}`;
  }
  // Lighter inner clumps, one compound path
  let clumps = '';
  for (let c = 0; c < 3; c++) {
    const cx = x + (r() - 0.5) * w * 0.6, cy = y - h * 0.15, k = w * (0.08 + 0.06 * r());
    clumps += `M${coordinates([cx - k, cy])}Q${coordinates([cx - k * 0.7, cy - k])} ${coordinates([cx, cy - k * 0.9])}T${coordinates([cx + k, cy])}Z`;
  }
  // Stipple glints: zero-length round-capped dashes
  let dots = '';
  for (let s = 0; s < 14; s++) dots += `M${coordinates([x + (r() - 0.5) * w * 0.8, y - r() * h * 0.7])}h.01`;
  return (
    <g>
      <path d={d + 'Z'} transform="translate(.6 .8)" fill="#05060a" opacity=".5" />
      <path d={d + 'Z'} fill="#667545" stroke="#2c3322" strokeWidth=".3" />
      <path d={clumps} fill="#8d9c62" opacity=".85" />
      <path d={dots} stroke="#d2dca4" strokeWidth=".8" strokeLinecap="round" opacity=".8" />
    </g>
  );
}

function Vines({ name, piece }: { name: string; piece: Growth }) {
  const [W, H] = piece.box.split(' ').slice(2).map(Number);
  const vines = piece.vines.join('');
  return (
    <svg className={`case-ornament__piece case-ornament__piece--${name}`} viewBox={piece.box} fill="none"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <g transform="translate(1.2 1.6)" opacity=".55"> {/* ebony offset shadow */}
        <path d={vines} stroke="#05060a" strokeWidth="3.4" />
        <path d={piece.thorns} fill="#05060a" />
      </g>
      <path d={piece.roots} stroke="#3b3f2a" strokeWidth=".8" opacity=".7" />
      <path d={vines} stroke="#3a3e2a" strokeWidth="2.6" />
      <path d={vines} stroke="#5d6040" strokeWidth=".9" opacity=".55" />
      <path d={piece.thorns} fill="#2a2d1f" stroke="#3a3e2a" strokeWidth=".3" />
      <path d={piece.leaves} fill="#4a5230" opacity=".8" />
      <path d={vines} transform="translate(-.5 -.6)" stroke="#c58a4e" strokeWidth=".45"
        strokeDasharray="2 9 .6 14 4 11" opacity=".75" /> {/* copper rim glints */}
      {(PADS[name] ?? []).map(([fx, fy, fw, seed, tall]) => (
        <MossPad key={seed} x={fx * W} y={fy * H} w={fw * W} seed={seed} tall={!!tall} />
      ))}
    </svg>
  );
}

// Hub at the upper-right corner. Rays fan from straight down (95°) to nearly left (175°).
const RINGS = [12, 24, 37, 50, 64, 78, 86]; // last entry is only the ray tip
const webPoint = (i: number, k: number) => {
  const a = ((95 + i * 13.3) * Math.PI) / 180;
  const r = RINGS[k] * (1 + 0.035 * Math.sin(i * 2.3 + k * 1.7)); // radial jitter keeps points on their ray
  return [120 + 1.4 * r * Math.cos(a), r * Math.sin(a)];
};

function SilkWeb({ bright }: { bright?: boolean }) {
  const rays = Array.from({ length: 7 }, (_, i) => `M120 0L${coordinates(webPoint(i, 6))}`).join('');
  const loops = RINGS.slice(0, 6).flatMap((r, k) =>
    Array.from({ length: 6 }, (_, i) => {
      const a = webPoint(i, k), b = webPoint(i + 1, k);
      const c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + r * 0.14]; // control pulled down by gravity
      if (k === 3 && i === 2) { // snapped thread: two stubs, gap in the middle
        const at = (t: number) => [0, 1].map((j) => (1 - t) ** 2 * a[j] + 2 * t * (1 - t) * c[j] + t * t * b[j]);
        const mix = (u: number[], v: number[], t: number) => [u[0] + (v[0] - u[0]) * t, u[1] + (v[1] - u[1]) * t];
        return `M${coordinates(a)}Q${coordinates(mix(a, c, 0.5))} ${coordinates(at(0.5))}M${coordinates(b)}Q${coordinates(mix(b, c, 0.2))} ${coordinates(at(0.8))}`;
      }
      return `M${coordinates(a)}Q${coordinates(c)} ${coordinates(b)}`;
    })
  ).join('');
  return (
    <svg className={`case-ornament__piece case-ornament__web${bright ? ' case-ornament__web--bright' : ''}`}
      viewBox="0 0 120 80" fill="none" strokeLinecap="round" aria-hidden="true">
      <path d={rays} stroke="#d9dde6" strokeWidth=".55" opacity={bright ? 0.85 : 0.5} />
      <path d={loops} stroke="#d9dde6" strokeWidth=".55" opacity={bright ? 0.8 : 0.45} />
      {[[3, 2], [1, 4]].map(([i, k]) => (
        <circle key={`${i}${k}`} cx={webPoint(i, k)[0]} cy={webPoint(i, k)[1]} r=".9" fill="#d9dde6" opacity={bright ? 0.9 : 0.55} />
      ))}
    </svg>
  );
}

function SkullWeb({ id }: { id: string }) {
  const grad = `${id}-wisp`;
  return (
    <svg className="case-ornament__skullweb" viewBox="0 0 110 160" focusable="false">
      <defs>
        <linearGradient id={grad} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="140">
          <stop offset="0" stopColor="#d5dde4" stopOpacity="0.75" />
          <stop offset="1" stopColor="#d5dde4" stopOpacity="0.15" />
        </linearGradient>
      </defs>
      <g fill="none" stroke={`url(#${grad})`} strokeWidth="0.7" strokeLinecap="round">
        <path d="M0 0Q30 40 20 90Q14 110 30 138" strokeDasharray="14 3 6 5" />
        <path d="M10 0Q58 30 70 70Q80 100 62 130" strokeDasharray="18 2 9 4" />
        <path d="M0 20Q40 60 44 100" />
        <path d="M60 30Q57 80 62 128" strokeWidth="0.9" />
        <path d="M6 40Q30 52 52 46Q70 52 86 66M14 80Q34 92 50 86Q66 92 74 104M26 112Q40 118 52 114" strokeDasharray="10 3 4 3" />
      </g>
      <g className="case-ornament__spider">
        <circle cx="62" cy="134" r="2.4" />
        <circle cx="62" cy="130.5" r="1.4" />
        <path d="M62 134l-5-3l-3 3M62 134l5-3l3 3M62 135l-5 2l-2 5M62 135l5 2l2 5" />
      </g>
    </svg>
  );
}

function CaseOrnament({ kind }: { kind: Kind }) {
  const id = useId().replace(/:/g, "");
  if (kind === "skull") {
    return (
      <div className="case-ornament case-ornament--skull" aria-hidden="true">
        <SkullWeb id={id} />
        <span className="case-ornament__skull">
          <SkullEngraving />
        </span>
      </div>
    );
  }
  const evidence = kind === "evidence";
  return (
    <div className={`case-ornament case-ornament--${kind}`} aria-hidden="true">
      <i className="case-ornament__frame" />
      {evidence && <Vines name="edge" piece={EDGE_STRIP} />}
      <Vines name="tl" piece={CORNER_BIG} />
      <Vines name="tr" piece={CORNER_BIG} />
      <Vines name="br" piece={CORNER_SMALL} />
      <SilkWeb bright={!evidence} />
    </div>
  );
}

export default memo(CaseOrnament);


