// Procedural Canvas 2D: haunted mansions, ghosts, hanging moss. Logical 1200x400.

// Deterministic PRNG so the painting is stable between frames.
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

function poly(ctx: CanvasRenderingContext2D, pts: number[][]): void {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
}

// Warm amber window with mullions and optional broken shutters.
function windowAt(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number,
                  heat: number, r: () => number): void {
  const g = ctx.createLinearGradient(x, y, x, y + h);
  g.addColorStop(0, `hsl(${40 + heat * 8},95%,68%)`);
  g.addColorStop(1, `hsl(${22 + heat * 10},90%,45%)`);
  ctx.save();
  ctx.shadowColor = "rgba(255,150,40,0.7)"; ctx.shadowBlur = 8;
  ctx.fillStyle = g; ctx.fillRect(x, y, w, h);
  ctx.restore();
  ctx.strokeStyle = "#0b0508"; ctx.lineWidth = 1.2;
  ctx.strokeRect(x, y, w, h);
  ctx.beginPath();
  ctx.moveTo(x + w / 2, y); ctx.lineTo(x + w / 2, y + h);
  ctx.moveTo(x, y + h / 2); ctx.lineTo(x + w, y + h / 2);
  ctx.stroke();
  ctx.fillStyle = "#0c0609";
  if (r() > 0.35) {
    poly(ctx, [[x - 4, y], [x - 1, y + 1], [x - 2, y + h * 0.6], [x - 5, y + h * 0.9]]);
    ctx.fill();
  }
  if (r() > 0.55) {
    poly(ctx, [[x + w + 1, y + 1], [x + w + 4, y + 3], [x + w + 3, y + h * 0.45], [x + w + 1, y + h * 0.3]]);
    ctx.fill();
  }
}

interface House { cx: number; base: number; w: number; tilt: number; seed: number; }

function house(ctx: CanvasRenderingContext2D, h: House): void {
  const r = rng(h.seed);
  const { cx, base, w } = h;
  const bodyH = w * 0.62, left = -w / 2, top = -bodyH;
  ctx.save();
  ctx.translate(cx, base);
  ctx.rotate(h.tilt);
  // Chimneys with smoke drifting up and sideways.
  const chim = [[left + w * 0.18, top - w * 0.38], [w * 0.28, top - w * 0.3]];
  chim.forEach(([x, y], i) => {
    ctx.fillStyle = "#120a0d";
    ctx.fillRect(x, y, 7 + i * 2, w * 0.4);
    for (let k = 0; k < 4; k++) {
      const g = ctx.createRadialGradient(x + 4 + k * 6, y - k * 12, 1, x + 4 + k * 6, y - k * 12, 10 + k * 4);
      g.addColorStop(0, `rgba(70,50,60,${0.22 - k * 0.04})`); g.addColorStop(1, "rgba(70,50,60,0)");
      ctx.fillStyle = g; ctx.fillRect(x - 20 + k * 6, y - k * 12 - 20, 50, 50);
    }
  });
  // Faded siding: dark plum body with vertical plank lines and moon rim light.
  const body = ctx.createLinearGradient(left, top, -left, 0);
  body.addColorStop(0, "#2a1620"); body.addColorStop(0.6, "#1a0d14"); body.addColorStop(1, "#0f070b");
  ctx.fillStyle = body;
  poly(ctx, [[left, 0], [left + 2, top + 3], [-left - 4, top - 2], [-left, 0]]);
  ctx.fill();
  ctx.strokeStyle = "rgba(10,5,8,0.7)"; ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = left + 5; x < -left; x += 6 + r() * 3) { ctx.moveTo(x, top + 4); ctx.lineTo(x + r() * 2 - 1, -2); }
  ctx.stroke();
  // Steep asymmetric gabled roofs, lit copper along the moon-facing edge.
  const roofs: number[][][] = [
    [[left - 7, top + 4], [left + w * 0.3, top - w * 0.52], [left + w * 0.62, top - 2]],
    [[left + w * 0.38, top], [left + w * 0.72, top - w * 0.4], [-left + 8, top - 2]],
  ];
  roofs.forEach((p) => {
    const roof = ctx.createLinearGradient(0, p[1][1], 0, top);
    roof.addColorStop(0, '#14111d');
    roof.addColorStop(1, '#31242d');
    ctx.fillStyle = roof; poly(ctx, p); ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.strokeStyle = '#4b3540';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    for (let yy = p[1][1] + 4; yy < top; yy += 6) {
      ctx.moveTo(left - 8, yy);
      ctx.lineTo(-left + 8, yy + 1.4);
    }
    ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = "#06060a"; ctx.lineWidth = 2; poly(ctx, p); ctx.stroke();
    ctx.strokeStyle = "rgba(226,163,89,0.65)"; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(p[0][0], p[0][1]); ctx.lineTo(p[1][0], p[1][1]); ctx.stroke();
    const px = p[1][0], py = top - w * .18;
    ctx.fillStyle = '#131018';
    poly(ctx, [[px - 8, top], [px - 7, py], [px, py - 9], [px + 7, py], [px + 7, top]]);
    ctx.fill();
    windowAt(ctx, px - 3.3, py, 6.6, 10, .87, r);
  });
  // Windows in a loose, uneven grid.
  const cols = Math.max(3, Math.round(w / 28));
  for (let c = 0; c < cols; c++) {
    const wx = left + 9 + c * ((w - 18) / cols) + r() * 3;
    if (r() > 0.2) windowAt(ctx, wx, top + 9 + r() * 4, 9, 14, r(), r);
    if (r() > 0.4) windowAt(ctx, wx + 1, top + bodyH * 0.55, 8, 12, r(), r);
  }
  // Porch: sagging roof, posts, dark doorway.
  ctx.fillStyle = "#0a0508";
  ctx.fillRect(left + w * 0.3, -bodyH * 0.45, w * 0.3, bodyH * 0.45);
  poly(ctx, [[left + w * 0.26, -bodyH * 0.45], [left + w * 0.64, -bodyH * 0.5], [left + w * 0.6, -bodyH * 0.4]]);
  ctx.fill();
  ctx.fillStyle = "rgba(255,140,40,0.35)"; ctx.fillRect(left + w * 0.42, -bodyH * 0.25, 4, bodyH * 0.25);
  ctx.strokeStyle = '#4e3631';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  for (const post of [0.26, 0.6]) {
    const xx = left + w * post;
    ctx.moveTo(xx, -bodyH * .4); ctx.lineTo(xx - 1, 0);
  }
  ctx.stroke();
  // Ground shadow melts the base into fog.
  const f = ctx.createLinearGradient(0, -14, 0, 8);
  f.addColorStop(0, "rgba(60,30,70,0)"); f.addColorStop(1, "rgba(40,60,50,0.55)");
  ctx.fillStyle = f; ctx.fillRect(left - 10, -14, w + 20, 22);
  ctx.restore();
}

function ghost(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, tone: string): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  const aura = ctx.createRadialGradient(0, -10, 1, 0, -10, 37);
  aura.addColorStop(0, `rgba(${tone},.46)`);
  aura.addColorStop(1, `rgba(${tone},0)`);
  ctx.fillStyle = aura;
  ctx.fillRect(-37, -47, 74, 74);
  const veil = ctx.createLinearGradient(0, -28, 9, 41);
  veil.addColorStop(0, `rgba(${tone},.74)`);
  veil.addColorStop(.50, `rgba(${tone},.34)`);
  veil.addColorStop(1, `rgba(${tone},0)`);
  ctx.fillStyle = veil;
  ctx.shadowColor = `rgba(${tone},.64)`;
  ctx.shadowBlur = 4;
  ctx.fill(new Path2D('M-10 -7 C-12 -16 -7 -29 3 -27 C14 -26 14 -15 12 -10 Q11 -3 16 2 Q23 8 25 11 Q14 8 11 5 C15 17 5 31 18 39 Q6 35 2 25 Q1 37 -10 47 C-2 28 -12 21 -9 8 L-18 19 Q-18 7 -13 0 Z'));
  ctx.shadowBlur = 0;
  ctx.fillStyle = 'rgba(32,24,42,.72)';
  ctx.beginPath();
  ctx.ellipse(-3, -15, 2.2, 3.7, .36, 0, Math.PI * 2);
  ctx.ellipse(5, -16, 2, 3.1, -.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(1, -7, 1.8, 4, -.15, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function mist(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, a: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(w * 0.5, 24);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  g.addColorStop(0, `rgba(125,156,131,${a * 0.75})`);
  g.addColorStop(1, 'rgba(88,63,101,0)');
  ctx.fillStyle = g;
  ctx.fillRect(-1, -1, 2, 2);
  ctx.restore();
}

export function paintVillage(ctx: CanvasRenderingContext2D): void {
  ctx.save();
  ctx.beginPath(); ctx.rect(390, 0, 810, 400); ctx.clip(); // keep text zone x0..390 clear
  // Ghosts first, so mist and terrain mask them.
  ghost(ctx, 649, 185, 1.0, '167,117,202'); mist(ctx, 649, 214, 150, 0.42);
  ghost(ctx, 1145, 225, 1.1, '137,201,158'); mist(ctx, 1145, 246, 120, 0.4);
  house(ctx, { cx: 502, base: 297, w: 108, tilt: -0.025, seed: 7 });
  house(ctx, { cx: 1063, base: 292, w: 129, tilt: 0.02, seed: 19 });
  // Low ground haze hides foundations and ghost feet.
  mist(ctx, 502, 300, 190, 0.5); mist(ctx, 1063, 296, 220, 0.5);
  ctx.restore();
}

function moss(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, n: number, seed: number): void {
  const r = rng(seed);
  ctx.beginPath();
  for (let i = 0; i <= 18; i++) {
    const t = i / 18;
    const x = x1 + (x2 - x1) * t;
    const y = y1 + (y2 - y1) * t + Math.sin(t * Math.PI) * 6;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = '#182018';
  ctx.stroke();
  for (let i = 0; i < n; i++) {
    const t = (i + r() * 0.7) / n, ax = x1 + (x2 - x1) * t, ay = y1 + (y2 - y1) * t + Math.sin(t * Math.PI) * 6;
    const len = 4 + r() * 25, sway = (r() - 0.5) * 6;
    ctx.beginPath();
    ctx.moveTo(ax - 2, ay);
    ctx.quadraticCurveTo(ax + sway, ay + len * 0.5, ax + sway * 1.6, ay + len);   // narrow ragged tip
    ctx.quadraticCurveTo(ax + sway * 0.4, ay + len * 0.5, ax + 2, ay);
    ctx.fillStyle = `rgba(${50 + r() * 25},${85 + r() * 40},${55 + r() * 20},${0.55 + r() * 0.3})`;
    ctx.fill();
  }
}

export function paintHangingMoss(ctx: CanvasRenderingContext2D): void {
  ctx.save();
  ctx.lineCap = "round";
  ctx.fillStyle = '#0a0c0f';
  ctx.fill(new Path2D('M580 278 Q558 215 543 164 Q521 147 506 144 L479 122 L462 114 L481 126 L502 148 L465 140 L450 126 L462 143 Q516 160 540 172 Q548 204 559 230 Z'));
  ctx.fill(new Path2D('M1119 285 Q1147 214 1121 127 Q1099 104 1080 90 L1073 72 L1077 91 L1107 122 L1052 112 L1026 92 L1013 88 L1036 110 L1010 120 L990 112 L1008 122 Q1067 116 1115 132 Q1131 199 1106 239 Z'));
  moss(ctx, 466, 140, 543, 164, 11, 5);   // left tree fork to fork
  moss(ctx, 1012, 121, 1118, 121, 14, 9); // right tree span
  ctx.restore();
}

export function paintCaseVillage(ctx: CanvasRenderingContext2D, w: number) {
  ctx.save();
  house(ctx, { cx: w * 0.44, base: 211, w: 98, tilt: -0.01, seed: 3 });
  house(ctx, { cx: w * 0.85, base: 209, w: 115, tilt: 0.012, seed: 8 });
  mist(ctx, w * 0.42, 204, 280, 0.16);
  mist(ctx, w * 0.646, 214, 220, 0.06);
  mist(ctx, w * 0.86, 203, 300, 0.15);
  const G: [number, number, number, string][] = [
    [0.385, 135, 0.9, '190,255,230'], [0.56, 81, 0.7, '200,170,255'],
    [0.78, 155, 1, '180,250,225'], [0.93, 105, 0.8, '190,160,250']];
  for (const [x, y, s, tone] of G) ghost(ctx, w * x, y, s, tone);
  ctx.restore();
}

export function paintCaseMoss(ctx: CanvasRenderingContext2D, w: number) {
  ctx.save(); ctx.fillStyle = '#07090d';
  // [anchor fraction, fork y, dx to tip, dy to tip, seed]
  const B: [number, number, number, number, number][] = [[0.49, 132, 38, -20, 3], [0.91, 126, -40, -18, 7]];
  for (const [fx, y, dx, dy, seed] of B) {
    const x = w * fx;
    ctx.beginPath(); ctx.moveTo(x, y - 2.6);
    ctx.quadraticCurveTo(x + dx * 0.5, y + dy * 0.45 - 1.6, x + dx, y + dy);
    ctx.quadraticCurveTo(x + dx * 0.5, y + dy * 0.55 + 2.2, x, y + 2.6);
    ctx.closePath(); ctx.fill();
    moss(ctx, x + dx * 0.15, y + dy * 0.15 + 1, x + dx * 0.95, y + dy * 0.95, 16, seed);
  }
  ctx.restore();
}
