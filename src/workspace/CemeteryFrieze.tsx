import { useEffect, useRef } from 'react';
import { paintCaseMoss, paintCaseVillage, paintHangingMoss, paintVillage } from './octoberVillage';
import { paintCaseAtmosphere, paintCaseForeground, paintCaseSky, paintHeadingBats, paintOctoberForeground, paintOctoberSky, paintOctoberHaze } from './octoberScenery';

type Ctx = CanvasRenderingContext2D;
type Build = (c: Ctx) => void;

const W = 1200;
const H = 400;
const C = {
  ink: '#06050a',
  night: '#0b0912',
  deep: '#120f1b',
  slate: '#6b7389',
  slateLo: '#3b4155',
  copper: '#c07a43',
  copperHi: '#e0a56c',
  copperLo: '#6e3f22',
};

function mulberry32(a: number) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const poly =
  (p: number[][]): Build =>
  (c) => {
    c.beginPath();
    p.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    c.closePath();
  };
const rect = (x: number, y: number, w: number, h: number): Build =>
  poly([[x, y], [x + w, y], [x + w, y + h], [x, y + h]]);
const arch =
  (x: number, y: number, w: number, h: number): Build =>
  (c) => {
    c.beginPath();
    c.moveTo(x, y + h);
    c.lineTo(x, y + w / 2);
    c.arc(x + w / 2, y + w / 2, w / 2, Math.PI, 0);
    c.lineTo(x + w, y + h);
    c.closePath();
  };
const pointed =
  (x: number, y: number, w: number, h: number): Build =>
  (c) => {
    c.beginPath();
    c.moveTo(x, y + h);
    c.lineTo(x, y + w * 0.9);
    c.quadraticCurveTo(x, y + w * 0.25, x + w / 2, y);
    c.quadraticCurveTo(x + w, y + w * 0.25, x + w, y + w * 0.9);
    c.lineTo(x + w, y + h);
    c.closePath();
  };

function hatch(
  ctx: Ctx, x: number, y: number, w: number, h: number,
  ang: number, gap: number, color: string, alpha: number, width: number,
) {
  const d = Math.hypot(w, h);
  ctx.save();
  ctx.translate(x + w / 2, y + h / 2);
  ctx.rotate(ang);
  ctx.strokeStyle = color;
  ctx.globalAlpha *= alpha;
  ctx.lineWidth = width;
  ctx.beginPath();
  for (let t = -d / 2; t <= d / 2; t += gap) {
    ctx.moveTo(-d / 2, t);
    ctx.lineTo(d / 2, t);
  }
  ctx.stroke();
  ctx.restore();
}

interface SolidOpts {
  w: number;
  fill?: string;
  ang?: number;
  gap?: number;
  a?: number;
  lit?: number;
  edge?: string;
}

function solid(ctx: Ctx, build: Build, bb: number[], o: SolidOpts) {
  const [x, y, w, h] = bb;
  const ang = o.ang ?? Math.PI / 2;
  const gap = o.gap ?? 3;
  ctx.save();
  build(ctx);
  ctx.fillStyle = o.fill ?? C.night;
  ctx.fill();
  ctx.save();
  ctx.clip();
  hatch(ctx, x, y, w, h, ang, gap, C.slate, o.a ?? 0.12, o.w);
  hatch(ctx, x, y, w, h, ang + 0.9, gap * 2.2, C.slateLo, 0.12, o.w);
  const g = ctx.createLinearGradient(x, 0, x + w, 0);
  g.addColorStop(0, 'rgba(192,122,67,0)');
  g.addColorStop(0.6, 'rgba(192,122,67,0)');
  g.addColorStop(1, `rgba(224,165,108,${o.lit ?? 0.35})`);
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
  ctx.restore();
  build(ctx);
  ctx.strokeStyle = o.edge ?? C.slate;
  ctx.globalAlpha *= 0.8;
  ctx.lineWidth = o.w * 1.2;
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.restore();
}

function line(ctx: Ctx, pts: number[][], color: string, alpha: number, width: number) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.globalAlpha *= alpha;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.stroke();
  ctx.restore();
}

function ridge(
  ctx: Ctx, rnd: () => number, hw: (v: number) => number,
  base: number, amp: number, fill: string, a: number, x0: number,
) {
  const p1 = rnd() * 6, p2 = rnd() * 6;
  const pts: number[][] = [];
  for (let x = x0; x <= W + 8; x += 6) {
    const y = base - amp * (0.5 + 0.5 * Math.sin(x * 0.011 + p1)) - amp * 0.4 * Math.sin(x * 0.037 + p2) - rnd() * amp * 0.35;
    pts.push([x, y]);
  }
  pts.push([W + 8, H], [x0, H]);
  ctx.save();
  poly(pts)(ctx);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.clip();
  hatch(ctx, x0, base - amp * 2, W, H, Math.PI / 2, 4, C.slate, a, hw(0.55));
  ctx.restore();
}

function mausoleum(ctx: Ctx, hw: (v: number) => number) {
  const o = { w: hw(0.7) };
  solid(ctx, rect(670, 322, 200, 10), [670, 322, 200, 10], { ...o, fill: C.deep, ang: 0, gap: 2.5 });
  solid(ctx, rect(680, 314, 180, 9), [680, 314, 180, 9], { ...o, fill: C.deep, ang: 0, gap: 2.5 });
  solid(ctx, rect(628, 268, 84, 48), [628, 268, 84, 48], o);
  solid(ctx, poly([[620, 270], [670, 236], [720, 270]]), [620, 236, 100, 34], { ...o, ang: 0.5, gap: 2.6 });
  solid(ctx, rect(828, 268, 84, 48), [828, 268, 84, 48], o);
  solid(ctx, poly([[820, 270], [870, 238], [920, 270]]), [820, 238, 100, 32], { ...o, ang: -0.5, gap: 2.6 });
  [[646, 280], [682, 280]].forEach(([x, y]) => pane(ctx, x, y, 14, 30, hw));
  [[846, 280], [882, 280]].forEach(([x, y]) => pane(ctx, x, y, 14, 30, hw));
  solid(ctx, rect(712, 226, 116, 90), [712, 226, 116, 90], { ...o, fill: '#100d18' });
  solid(ctx, poly([[702, 230], [770, 188], [838, 230]]), [702, 188, 136, 42], { ...o, ang: 0.6, gap: 2.4, fill: '#0d0a14' });
  line(ctx, [[716, 226], [770, 194], [824, 226]], C.copperHi, 0.4, hw(0.7));
  solid(ctx, rect(702, 226, 136, 6), [702, 226, 136, 6], { ...o, fill: C.deep, ang: 0, gap: 2 });
  [722, 744, 790, 812].forEach((x) => {
    solid(ctx, rect(x, 238, 8, 78), [x, 238, 8, 78], { ...o, fill: '#151220', gap: 2.2, lit: 0.5 });
    solid(ctx, rect(x - 2, 233, 12, 5), [x - 2, 233, 12, 5], { ...o, fill: C.deep, ang: 0, gap: 2 });
    solid(ctx, rect(x - 2, 314, 12, 4), [x - 2, 314, 12, 4], { ...o, fill: C.deep, ang: 0, gap: 2 });
  });
  solid(ctx, arch(756, 266, 28, 50), [756, 266, 28, 50], { ...o, fill: C.ink, a: 0.1 });
  for (let x = 761; x < 784; x += 5) line(ctx, [[x, 282], [x, 316]], C.slate, 0.55, hw(0.7));
  line(ctx, [[756, 292], [784, 292]], C.copper, 0.45, hw(0.7));
  solid(ctx, rect(752, 128, 36, 62), [752, 128, 36, 62], { ...o, fill: '#100d18' });
  solid(ctx, rect(748, 186, 44, 6), [748, 186, 44, 6], { ...o, fill: C.deep, ang: 0, gap: 2 });
  solid(ctx, poly([[748, 130], [770, 40], [792, 130]]), [748, 40, 44, 90], { ...o, ang: 1.1, gap: 2.2, lit: 0.5 });
  for (let i = 0; i < 6; i++) {
    const t = 0.12 + i * 0.15;
    const yy = 40 + (130 - 40) * t;
    const hx = 22 * t;
    line(ctx, [[770 - hx, yy], [770 - hx - 4, yy + 2]], C.slate, 0.7, hw(0.9));
    line(ctx, [[770 + hx, yy], [770 + hx + 4, yy + 2]], C.copperHi, 0.7, hw(0.9));
  }
  line(ctx, [[770, 40], [770, 20]], C.slate, 0.9, hw(1));
  line(ctx, [[764, 27], [776, 27]], C.slate, 0.9, hw(1));
  pane(ctx, 762, 142, 16, 36, hw);
  [[702, 226], [838, 226]].forEach(([x]) => {
    solid(ctx, poly([[x - 4, 228], [x, 172], [x + 4, 228]]), [x - 4, 172, 8, 56], { ...o, ang: 1.2, gap: 2 });
    line(ctx, [[x, 172], [x, 164]], C.slate, 0.8, hw(0.9));
  });
  line(ctx, [[752, 150], [708, 214]], C.slate, 0.5, hw(0.8));
  line(ctx, [[788, 150], [832, 214]], C.copper, 0.5, hw(0.8));
}

function pane(ctx: Ctx, x: number, y: number, w: number, h: number, hw: (v: number) => number) {
  solid(ctx, pointed(x, y, w, h), [x, y, w, h], { w: hw(0.6), fill: '#1a1119', a: 0.1, lit: 0.1 });
  ctx.save();
  const light = ctx.createLinearGradient(x, y, x + w, y + h);
  light.addColorStop(0, '#f39c37');
  light.addColorStop(.55, '#ffd67d');
  light.addColorStop(1, '#bd681b');
  pointed(x + 2, y + 3, w - 4, h - 3)(ctx);
  ctx.shadowBlur = 8;
  ctx.shadowColor = '#f0a143';
  ctx.fillStyle = light;
  ctx.fill();
  ctx.restore();
  line(ctx, [[x + w / 2, y + 2], [x + w / 2, y + h]], C.ink, 0.94, hw(1.8));
  line(ctx, [[x, y + h * 0.5], [x + w, y + h * 0.5]], C.ink, 0.88, hw(1.4));
}

function tree(
  ctx: Ctx, seed: number, hw: (v: number) => number,
  x: number, y: number, len: number, wd: number, lean: number, alpha: number,
) {
  const branch = (pass: number, rnd: () => number, bx: number, by: number, ang: number, l: number, w: number, d: number) => {
    if (d <= 0 || l < 4) return;
    const bend = (rnd() - 0.5) * 0.9;
    const x2 = bx + Math.cos(ang) * l;
    const y2 = by + Math.sin(ang) * l;
    const cx = bx + Math.cos(ang + bend) * l * 0.55;
    const cy = by + Math.sin(ang + bend) * l * 0.55;
    ctx.lineCap = 'round';
    if (pass === 0) {
      ctx.strokeStyle = C.slate;
      ctx.globalAlpha = 0.16 * alpha;
      ctx.lineWidth = w + hw(1.4);
    } else if (pass === 1) {
      ctx.strokeStyle = C.ink;
      ctx.globalAlpha = alpha;
      ctx.lineWidth = w;
    } else {
      ctx.strokeStyle = C.copperHi;
      ctx.globalAlpha = 0.24 * alpha;
      ctx.lineWidth = Math.max(w * 0.16, hw(0.5));
    }
    ctx.beginPath();
    const off = pass === 2 ? w * 0.28 : 0;
    ctx.moveTo(bx + off, by);
    ctx.quadraticCurveTo(cx + off, cy, x2 + off * 0.6, y2);
    if (pass === 1) {
      const nx = -Math.sin(ang) * w / 2;
      const ny = Math.cos(ang) * w / 2;
      ctx.beginPath();
      ctx.moveTo(bx + nx, by + ny);
      ctx.quadraticCurveTo(cx + nx * .77, cy + ny * .77, x2 + nx * .48, y2 + ny * .48);
      ctx.lineTo(x2 - nx * .48, y2 - ny * .48);
      ctx.quadraticCurveTo(cx - nx * .76, cy - ny * .76, bx - nx, by - ny);
      ctx.fillStyle = C.ink;
      ctx.fill();
    } else if ((pass === 0 && w > 2) || (pass === 2 && w > 1.6)) {
      ctx.stroke();
    }
    const n = d > 2 && rnd() < 0.35 ? 3 : 2;
    for (let i = 0; i < n; i++) {
      const na = ang + (rnd() - 0.5) * 1.1 + (i - (n - 1) / 2) * 0.6 + lean * 0.05;
      branch(pass, rnd, x2, y2, na, l * (0.68 + rnd() * 0.16), w * 0.68, d - 1);
    }
  };
  ctx.save();
  for (let pass = 0; pass < 3; pass++) {
    const rnd = mulberry32(seed);
    branch(pass, rnd, x, y, -Math.PI / 2 + lean, len, wd, 7);
    for (let r = 0; r < 4; r++) {
      const ra = Math.PI / 2 + (r - 1.5) * 0.7;
      branch(pass, rnd, x, y, ra, len * 0.3, wd * 0.6, 3);
    }
  }
  ctx.restore();
}

function stone(
  ctx: Ctx, rnd: () => number, hw: (v: number) => number,
  x: number, by: number, w: number, h: number, kind: string, tilt: number, alpha: number,
) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, by);
  ctx.rotate(tilt);
  ctx.strokeStyle = C.ink;
  ctx.lineWidth = hw(0.7);
  ctx.globalAlpha = alpha * 0.8;
  ctx.beginPath();
  for (let i = 0; i < 7; i++) {
    const sx = -w / 2 + (i * w) / 6;
    ctx.moveTo(sx, 0);
    ctx.lineTo(sx - h * 0.5, 3 + i * 0.3);
  }
  ctx.stroke();
  ctx.globalAlpha = alpha;
  const o = { w: hw(0.6), fill: '#1e1c29', gap: 3.2, edge: '#695c57', a: 0.09 };
  let cy = -h * 0.55;
  if (kind === 'arch') {
    solid(ctx, arch(-w / 2, -h, w, h), [-w / 2, -h, w, h], o);
    cy = -h * 0.6;
  } else if (kind === 'cross') {
    const t = w * 0.3;
    solid(ctx, poly([
      [-t / 2, 0], [-t / 2, -h * 0.58], [-w / 2, -h * 0.58], [-w / 2, -h * 0.74],
      [-t / 2, -h * 0.74], [-t / 2, -h], [t / 2, -h], [t / 2, -h * 0.74],
      [w / 2, -h * 0.74], [w / 2, -h * 0.58], [t / 2, -h * 0.58], [t / 2, 0],
    ]), [-w / 2, -h, w, h], o);
    cy = -h * 0.35;
  } else if (kind === 'obelisk') {
    solid(ctx, poly([[-w / 2, 0], [-w * 0.32, -h * 0.85], [0, -h], [w * 0.32, -h * 0.85], [w / 2, 0]]), [-w / 2, -h, w, h], o);
    cy = -h * 0.45;
  } else {
    solid(ctx, poly([[-w / 2, 0], [-w / 2, -h * 0.88], [-w * 0.36, -h], [w * 0.36, -h], [w / 2, -h * 0.88], [w / 2, 0]]), [-w / 2, -h, w, h], o);
    cy = -h * 0.62;
  }
  const iw = kind === 'cross' ? w * 0.18 : w * 0.55;
  if (h > 80 && kind !== 'cross') {
    ctx.textAlign = 'center';
    ctx.font = `600 ${w * 0.22}px Georgia, serif`;
    ctx.fillStyle = '#0b0b0d';
    ctx.fillText('R.I.P.', 0, cy - 3);
  }
  for (let i = 0; i < 3; i++) {
    const lw = iw * (1 - i * 0.2 - rnd() * 0.1);
    line(ctx, [[-lw / 2, cy + i * 5], [lw / 2, cy + i * 5]], C.copper, 0.4, hw(0.6));
  }
  solid(ctx, rect(-w * 0.6, -4, w * 1.2, 4), [-w * 0.6, -4, w * 1.2, 4], { w: hw(0.5), fill: C.deep, ang: 0, gap: 2 });
  for (let i = 0; i < 9; i++) {
    const gx = -w * 0.7 + rnd() * w * 1.4;
    line(ctx, [[gx, 0], [gx + (rnd() - 0.5) * 3, -3 - rnd() * 6]], C.slate, 0.5, hw(0.6));
  }
  ctx.restore();
}

function fence(ctx: Ctx, hw: (v: number) => number) {
  const top = 316, bot = 366, gap = 11;
  for (let x = 380, i = 0; x < W + gap; x += gap, i++) {
    const f = Math.min(1, Math.max(0, (x - 380) / 260));
    if (f <= 0.02) continue;
    ctx.save();
    ctx.globalAlpha = f;
    const post = i % 6 === 0;
    const bw = post ? 3.6 : 2.2;
    ctx.fillStyle = C.ink;
    ctx.fillRect(x - bw / 2, top + 6, bw, bot - top);
    ctx.beginPath();
    ctx.moveTo(x - bw * 0.9, top + 8);
    ctx.lineTo(x, top - (post ? 6 : 2));
    ctx.lineTo(x + bw * 0.9, top + 8);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = C.slate;
    ctx.lineWidth = hw(0.5);
    ctx.globalAlpha = f * 0.5;
    ctx.stroke();
    ctx.strokeStyle = C.copperHi;
    ctx.globalAlpha = f * 0.6;
    ctx.beginPath();
    ctx.moveTo(x + bw / 2 - hw(0.3), top + 8);
    ctx.lineTo(x + bw / 2 - hw(0.3), bot);
    ctx.stroke();
    if (post) {
      ctx.beginPath();
      ctx.arc(x, top - 10, 3, 0, Math.PI * 2);
      ctx.fillStyle = C.ink;
      ctx.globalAlpha = f;
      ctx.fill();
      ctx.strokeStyle = C.copper;
      ctx.globalAlpha = f * 0.6;
      ctx.stroke();
    } else {
      ctx.strokeStyle = C.ink;
      ctx.globalAlpha = f;
      ctx.lineWidth = hw(1);
      ctx.beginPath();
      ctx.moveTo(x - 3, top + 14);
      ctx.lineTo(x, top + 8);
      ctx.lineTo(x + 3, top + 14);
      ctx.stroke();
    }
    ctx.restore();
  }
  [332, 354].forEach((y) => {
    const g = ctx.createLinearGradient(380, 0, W, 0);
    g.addColorStop(0, 'rgba(6,5,10,0)');
    g.addColorStop(0.3, 'rgba(6,5,10,1)');
    g.addColorStop(1, 'rgba(6,5,10,1)');
    ctx.fillStyle = g;
    ctx.fillRect(380, y - 1.3, W - 380, 2.6);
    line(ctx, [[560, y - 1.3], [W, y - 1.3]], C.slate, 0.35, hw(0.5));
  });
}

function ground(ctx: Ctx, rnd: () => number, hw: (v: number) => number) {
  const g = ctx.createLinearGradient(0, 328, 0, H);
  g.addColorStop(0, '#100d17');
  g.addColorStop(1, '#040308');
  ctx.fillStyle = g;
  ctx.fillRect(0, 330, W, H - 330);
  const lg = ctx.createLinearGradient(0, 0, W, 0);
  lg.addColorStop(0.1, 'rgba(107,115,137,0.03)');
  lg.addColorStop(1, 'rgba(107,115,137,0.24)');
  ctx.save();
  ctx.strokeStyle = lg;
  ctx.lineWidth = hw(0.55);
  for (let row = 0, y = 332; y < H; row++, y += 3.4) {
    ctx.setLineDash([rnd() * 120 + 30, rnd() * 30 + 6]);
    ctx.lineDashOffset = rnd() * 200;
    ctx.beginPath();
    for (let x = 0; x <= W; x += 14) {
      const yy = y + Math.sin(x * 0.02 + row * 1.3) * 1.6;
      if (x) ctx.lineTo(x, yy);
      else ctx.moveTo(x, yy);
    }
    ctx.stroke();
  }
  ctx.restore();
  for (let i = 0; i < 280; i++) {
    const x = 330 + rnd() * 870;
    const y = 331 + rnd() * 62;
    const l = 4 + rnd() * 6;
    line(ctx, [[x, y], [x + (rnd() - 0.5) * 4, y - l]], rnd() < 0.15 ? C.copper : C.slate, 0.4, hw(0.6));
  }
}

function foregroundBank(ctx: Ctx, rnd: () => number) {
  const edge = (x: number) => 377 + 4 * Math.sin(x / 63) + 2.4 * Math.sin(x / 13);
  ctx.fillStyle = '#08090c';
  ctx.beginPath();
  ctx.moveTo(318, H);
  for (let x = 318; x <= W + 6; x += 4) {
    ctx.lineTo(x, edge(x) + rnd() * 3);
  }
  ctx.lineTo(W, H);
  ctx.fill();
  for (let i = 0; i < 230; i++) {
    const x = 338 + rnd() * (W - 338);
    const y = edge(x) + 3;
    const height = 2 + rnd() * 9;
    ctx.fillStyle = rnd() > .86 ? '#24231d' : '#0a0c0c';
    ctx.beginPath();
    ctx.moveTo(x - 2, y);
    ctx.quadraticCurveTo(x - 1, y - height / 2, x + height * .4, y - height);
    ctx.lineTo(x + 1.2, y);
    ctx.fill();
  }
}

function paint(ctx: Ctx, scale: number, headingBats = true) {
  const rnd = mulberry32(0x6a3d1f);
  const hw = (v: number) => Math.max(v, 0.75 / scale);
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.fillStyle = C.ink;
  ctx.fillRect(0, 0, W, H);

  paintOctoberSky(ctx);

  ridge(ctx, rnd, hw, 318, 30, '#0c0a13', 0.14, 300);
  tree(ctx, 41, hw, 440, 330, 40, 5, 0.1, 0.55);
  ridge(ctx, rnd, hw, 330, 20, '#0a0810', 0.2, 420);

  paintOctoberHaze(ctx, true);
  paintVillage(ctx);
  mausoleum(ctx, hw);

  tree(ctx, 7, hw, 585, 346, 88, 17, -0.12, 1);
  tree(ctx, 19, hw, 1118, 352, 96, 20, 0.12, 1);
  tree(ctx, 83, hw, 990, 336, 44, 6, 0.2, 0.9);

  paintHangingMoss(ctx);
  ground(ctx, rnd, hw);

  const stones: [number, number, number, number, string, number, number][] = [
    [470, 346, 20, 30, 'arch', -0.04, 0.5],
    [520, 350, 16, 36, 'cross', 0.05, 0.6],
    [640, 346, 22, 34, 'slab', 0.03, 0.8],
    [930, 342, 20, 44, 'obelisk', 0, 0.9],
    [960, 352, 24, 34, 'arch', -0.06, 0.95],
    [1060, 346, 22, 46, 'cross', 0.04, 1],
    [1170, 350, 26, 38, 'slab', -0.03, 1],
    [610, 358, 24, 30, 'arch', 0.06, 0.8],
  ];
  stones.forEach((s) => stone(ctx, rnd, hw, ...s));

  paintOctoberHaze(ctx);
  fence(ctx, hw);

  const fg: [number, number, number, number, string, number, number][] = [
    [850, 412, 62, 96, 'arch', -0.03, 1],
    [1010, 414, 70, 112, 'cross', 0.02, 1],
    [1140, 412, 66, 90, 'slab', 0.05, 1],
  ];
  fg.forEach((s) => stone(ctx, rnd, hw, ...s));

  foregroundBank(ctx, rnd);
  paintOctoberForeground(ctx);

  const left = ctx.createLinearGradient(0, 0, W * 0.46, 0);
  left.addColorStop(0, 'rgba(6,5,10,0.99)');
  left.addColorStop(0.45, 'rgba(6,5,10,0.86)');
  left.addColorStop(1, 'rgba(6,5,10,0)');
  ctx.fillStyle = left;
  ctx.fillRect(0, 0, W, H);
  if (headingBats) paintHeadingBats(ctx);
}

function paintInvestigation(ctx: Ctx, width: number, height: number) {
  const s = height / 230, vw = width / s, w = Math.max(760, vw), tx = (vw - w) * 0.79;
  ctx.save();
  const hw = (v: number) => Math.max(v, 0.75 / s);
  ctx.setTransform(s, 0, 0, s, tx * s, 0);
  paintCaseSky(ctx, w);
  const haze = (behind: boolean) => { ctx.save(); ctx.scale(w / 1200, 0.575); paintOctoberHaze(ctx, behind); ctx.restore(); };
  haze(true);
  tree(ctx, 5, hw, w * 0.405, 208, 30, 1.3, 0.1, 0.5);
  tree(ctx, 9, hw, w * 0.765, 207, 30, 1.2, -0.1, 0.5);
  // low picket fence, tapering into the ground at both ends
  const x0 = w * 0.38, x1 = w * 0.95, p = new Path2D();
  for (let x = x0; x < x1; x += 6) {
    const f = Math.min(1, (x - x0) / 70, (x1 - x) / 70), h = 2 + 8 * f, b = 207 + Math.sin(x * 0.03) * 1.2;
    p.moveTo(x, b); p.lineTo(x, b - h + 1.5); p.lineTo(x + 0.9, b - h); p.lineTo(x + 1.8, b - h + 1.5); p.lineTo(x + 1.8, b);
  }
  ctx.fillStyle = 'rgba(8,10,18,.8)'; ctx.fill(p);
  ctx.fillRect(x0 + 40, 201, x1 - x0 - 80, 0.9); ctx.fillRect(x0 + 40, 204.5, x1 - x0 - 80, 0.9);
  paintCaseVillage(ctx, w);
  ctx.save(); ctx.translate(w * 0.646, 218); ctx.scale(0.85, 0.85); ctx.translate(-770, -324); mausoleum(ctx, hw); ctx.restore();
  // small rounded gravestones at varied distances
  const S: [number, number, number, number, number][] = [
    [0.44, 210, 7, 11, 0.55], [0.53, 211, 6, 10, 0.7], [0.585, 214, 7, 9, 0.8],
    [0.715, 214, 8, 11, 0.8], [0.79, 209, 6, 9, 0.6], [0.965, 212, 8, 12, 0.85]];
  ctx.fillStyle = '#080b12'; ctx.strokeStyle = 'rgba(140,200,190,.18)'; ctx.lineWidth = 0.6;
  for (const [fx, y, sw, sh, a] of S) {
    const x = w * fx; ctx.globalAlpha = a; ctx.beginPath();
    ctx.moveTo(x - sw / 2, y); ctx.lineTo(x - sw / 2, y - sh + sw / 2); ctx.arc(x, y - sh + sw / 2, sw / 2, Math.PI, 0);
    ctx.lineTo(x + sw / 2, y); ctx.closePath(); ctx.fill(); ctx.stroke();
  }
  ctx.globalAlpha = 1;
  tree(ctx, 21, hw, w * 0.49, 214, 70, 13.5, -0.08, 1);
  tree(ctx, 34, hw, w * 0.91, 214, 69, 15, 0.1, 1);
  paintCaseMoss(ctx, w);
  haze(false);
  paintCaseForeground(ctx, w);
  paintCaseAtmosphere(ctx, w);
  ctx.restore();
}

export default function CemeteryFrieze({ className, variant = 'intake' }: { className?: string; variant?: 'intake' | 'investigation' }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    const ctx = cv?.getContext('2d');
    if (!cv || !ctx) return;
    let raf = 0, last = '';
    const render = () => {
      raf = 0;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const key = `${cv.clientWidth}x${cv.clientHeight}@${dpr}`;
      if (key === last || !cv.clientWidth || !cv.clientHeight) return;
      last = key;
      if (variant === 'investigation') {
        cv.width = Math.max(1, Math.round(cv.clientWidth * dpr));
        cv.height = Math.max(1, Math.round(cv.clientHeight * dpr));
        paintInvestigation(ctx, cv.width, cv.height);
      } else {
        const cssW = Math.max(cv.clientWidth, cv.clientHeight * W / H);
        const pw = Math.round(cssW * dpr);
        cv.width = pw;
        cv.height = Math.round(pw / 3);
        paint(ctx, pw / W, cv.clientWidth > 820 && !!cv.closest('.sanctum-content'));
      }
    };
    const schedule = () => { if (!raf) raf = requestAnimationFrame(render); };
    const ro = new ResizeObserver(schedule);
    ro.observe(cv);
    schedule();
    return () => { ro.disconnect(); if (raf) cancelAnimationFrame(raf); };
  }, [variant]);
  return <canvas ref={ref} className={className} aria-hidden="true" role="presentation" />;
}
