type Ctx = CanvasRenderingContext2D;
type Cv = HTMLCanvasElement | OffscreenCanvas;
const TAU = Math.PI * 2;
const MX = 907, MY = 117, MR = 67;

const mk = (w: number, h: number): Cv =>
  typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
const g2 = (c: Cv) => c.getContext('2d') as Ctx;
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const sstep = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const gs = (g: CanvasGradient, s: [number, string][]) => { s.forEach(([o, c]) => g.addColorStop(o, c)); return g; };
const rng = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

// ---- deterministic fractal value noise ----
const hash = (x: number, y: number, s: number) => {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const vn = (x: number, y: number, s: number) => {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy, s), b = hash(ix + 1, iy, s), c = hash(ix, iy + 1, s), d = hash(ix + 1, iy + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
};
const fbm = (x: number, y: number, s: number) => {
  let a = 0.5, f = 1, t = 0, n = 0;
  for (let i = 0; i < 5; i++) { t += a * vn(x * f, y * f, s + i); n += a; f *= 2; a *= 0.5; }
  return t / n;
};

interface Tex { tone: Cv; cloud: Cv }
let T: Tex | null = null;
let lunarSurface: Cv | undefined;

function moonSurface() {
  if (lunarSurface) return lunarSurface;
  const size = 200;
  lunarSurface = mk(size, size);
  const context = g2(lunarSurface);
  const image = context.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const warp = fbm(x * .028, y * .025, 21);
      const maria = sstep(.36, .68, fbm(x * .037 + warp, y * .041, 29));
      const grain = hash(x, y, 3);
      const texture = maria * .77 + warp * .16 + grain * .07;
      const i = (y * size + x) * 4;
      image.data[i] = 255 - 10 * texture;
      image.data[i + 1] = 222 - 65 * texture;
      image.data[i + 2] = 111 - 70 * texture;
      image.data[i + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  return lunarSurface;
}
// The sky and cloud grain are generated once, then shared by each sized banner.
function tex(): Tex {
  if (T) return T;
  const W = 500, H = 168;
  const cs = [0, 1].map(() => mk(W, H)), cx = cs.map(g2), im = cx.map((c) => c.createImageData(W, H));
  const put = (k: number, i: number, r: number, g: number, b: number, a: number) => {
    const d = im[k].data; d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = a;
  };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const nx = x * 0.018, ny = y * 0.018, w = fbm(nx + 5.2, ny + 1.3, 7), v = fbm(nx + w * 1.5, ny + w * 1.2, 3);
    const i = (y * W + x) * 4, t = clamp((v - 0.5) * 2.4 + 0.5) * 255;
    put(0, i, t, t, t, 255);
    put(1, i, 58, 22, 72, sstep(0.48, 0.7, v) * sstep(1, 0.3, y / H) * 235);
  }
  cx.forEach((c, k) => c.putImageData(im[k], 0, 0));
  return (T = { tone: cs[0], cloud: cs[1] });
}

// ---- silhouettes ----
function witch(c: Ctx) {
  c.save();
  c.translate(907, 117);
  c.fillStyle = "#000";
  c.strokeStyle = "#000";
  c.lineCap = "round";
  c.lineJoin = "round";

  // broom: thin angled handle, wispy bristles on the left
  c.lineWidth = 1.8;
  c.stroke(new Path2D("M-24,17 L42,1"));
  c.fill(new Path2D(
    "M-22,15 Q-32,10 -43,8 L-37,13 L-43,16 L-37,19 L-42,23 L-35,24 L-38,29 Q-29,24 -22,19.5 Z"
  ));
  c.lineWidth = 0.9;
  c.stroke(new Path2D("M-24,16 Q-34,14 -43,13 M-24,18 Q-33,20 -41,27 M-23,17 Q-32,17 -42,18"));
  c.lineWidth = 2.2;
  c.stroke(new Path2D("M-23,13.5 L-23,20.5"));

  // legs: bent knee over the handle, other leg hanging
  c.lineWidth = 3.2;
  c.stroke(new Path2D("M3,8 L15,2 L12,13 M3,9 L10,15 L7,25"));
  c.fill(new Path2D("M12,12 L18,13.5 L12.5,16 Z M7,24 L13,27 L6,28 Z"));

  // flowing split dress and torso, fanned left
  c.fill(new Path2D(
    "M8,-11 C11,-5 9,3 5,9 C-5,10 -10,18 -23,19 Q-28,19 -32,24 " +
    "Q-30,17 -24,14 Q-31,16 -38,15 Q-32,12 -26,9 Q-33,10 -39,6 " +
    "C-26,10 -20,-4 -8,-6 Q-1,-12 8,-11 Z"
  ));

  // arms: elbows lead to the handle
  c.lineWidth = 2.4;
  c.stroke(new Path2D("M7,-8 L14,-1 L26,4.8 M5,-7 L12,1 L34,3"));

  // long hair blowing left
  c.fill(new Path2D(
    "M6,-20 C-2,-22 -14,-20 -26,-14 Q-34,-12 -40,-15 Q-30,-8 -22,-8 " +
    "Q-30,-3 -36,-2 Q-22,-3 -12,-7 Q-4,-10 5,-9 Z"
  ));

  // head: crooked nose and pointed chin
  c.fill(new Path2D(
    "M4,-21 L18,-21 C19,-19 19,-18 20.5,-16 L22,-14.5 L25,-12 L21,-12.5 " +
    "C20,-11 21,-10 21,-9 L22.5,-7 L18,-7 C16,-6 13,-5 10,-6 L9,-9 L4,-12 Z"
  ));

  // hat: strong brim, tall cone with the tip curving back
  c.fill(new Path2D("M-8,-20 Q10,-26 30,-21 Q12,-17 -8,-20 Z"));
  c.fill(new Path2D("M0,-22 C1,-27 -1,-32 -10,-35 C-3,-33 14,-31 21,-23 Z"));

  c.restore();
}

function bat(c: Ctx, x: number, y: number, s: number, rot: number, flap: number) {
  c.save(); c.translate(x, y); c.rotate(rot); c.scale(s, s);
  c.beginPath(); c.ellipse(0, 0, 2.2, 3.6, 0, 0, TAU); c.ellipse(0, -3.6, 1.8, 1.7, 0, 0, TAU);
  c.moveTo(-1.8, -4.6); c.lineTo(-2, -7.4); c.lineTo(0, -5.2); c.moveTo(1.8, -4.6); c.lineTo(2, -7.4); c.lineTo(0, -5.2); c.fill();
  for (const sg of [1, -1]) {
    c.save(); c.scale(sg, flap); c.beginPath(); c.moveTo(1, -1); c.quadraticCurveTo(6, -10, 19, -7);
    c.quadraticCurveTo(15, -5, 15.5, -1); c.quadraticCurveTo(11, -3, 10, 2); c.quadraticCurveTo(7, 0, 5, 4);
    c.quadraticCurveTo(3, 2, 1, 3); c.closePath(); c.fill(); c.restore();
  }
  c.restore();
}

export function paintHeadingBats(ctx: Ctx): void {
  ctx.save();
  ctx.fillStyle = '#ba8850';
  bat(ctx, 341, 73, 1.48, .27, 1.19);
  ctx.fillStyle = '#b78248';
  bat(ctx, 404, 226, 1.04, -.16, .93);
  ctx.restore();
}

export function paintOctoberSky(ctx: Ctx): void {
  const t = tex();
  ctx.save();
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = gs(ctx.createLinearGradient(0, 0, 0, 400), [[0, '#1a0a2c'], [0.3, '#4e1c46'], [0.58, '#b4501f'], [0.8, '#e08a28'], [1, '#2c1309']]);
  ctx.fillRect(0, 0, 1200, 400);
  ctx.fillStyle = gs(ctx.createRadialGradient(880, 190, 20, 880, 190, 560), [[0, 'rgba(255,190,70,.7)'], [0.45, 'rgba(255,140,40,.28)'], [1, 'rgba(255,120,40,0)']]);
  ctx.fillRect(0, 0, 1200, 400);
  ctx.globalCompositeOperation = 'overlay'; ctx.globalAlpha = 0.55; ctx.drawImage(t.tone, 0, 0, 1200, 400);   // painted tissue
  ctx.globalCompositeOperation = 'soft-light'; ctx.globalAlpha = 0.5; ctx.drawImage(t.tone, 60, 20, 260, 88, 0, 0, 1200, 400);
  ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 0.85; ctx.drawImage(t.cloud, 0, 0, 1200, 400);  // plum storm clouds
  ctx.save(); ctx.translate(1200, 0); ctx.scale(-1, 1); ctx.globalAlpha = 0.5;
  ctx.drawImage(t.cloud, 120, 0, 380, 168, 0, 0, 1200, 400); ctx.restore();
  ctx.globalAlpha = 1;
  ctx.fillStyle = gs(ctx.createLinearGradient(0, 0, 520, 0), [[0, 'rgba(3,2,6,1)'], [0.69, 'rgba(3,2,6,.97)'], [1, 'rgba(3,2,6,0)']]);
  ctx.fillRect(0, 0, 520, 400);                                                                                // heading void
  ctx.globalCompositeOperation = 'lighter';                                                                    // moon halo
  ctx.fillStyle = gs(ctx.createRadialGradient(MX, MY, MR * 0.8, MX, MY, 340), [[0, 'rgba(255,200,90,.75)'], [0.12, 'rgba(255,160,50,.4)'], [0.4, 'rgba(255,120,40,.12)'], [1, 'rgba(255,100,30,0)']]);
  ctx.fillRect(MX - 340, 0, 680, 400);
  ctx.globalCompositeOperation = 'source-over';
  ctx.save(); ctx.beginPath(); ctx.arc(MX, MY, MR, 0, TAU); ctx.clip();                                       // moon disc
  ctx.drawImage(moonSurface(), MX - MR, MY - MR, MR * 2, MR * 2);
  ctx.fillStyle = gs(ctx.createRadialGradient(MX, MY, MR * 0.75, MX, MY, MR), [[0, 'rgba(255,239,137,0)'], [1, 'rgba(255,235,122,.48)']]);
  ctx.fillRect(MX - MR, MY - MR, MR * 2, MR * 2);
  ctx.restore();
  ctx.save(); ctx.strokeStyle = 'rgba(255,221,133,.9)'; ctx.lineWidth = 1.3; ctx.shadowColor = '#ffb236'; ctx.shadowBlur = 11;
  ctx.beginPath(); ctx.arc(MX, MY, MR, 0, TAU); ctx.stroke(); ctx.restore();
  witch(ctx);
  const r = rng(31), bs: { x: number; y: number; d: number; rot: number; f: number }[] = [];
  for (let i = 0; i < 16; i++) {
    const d = r(), a = r() * TAU, dist = 85 + r() * 230;
    bs.push({ x: clamp(MX + Math.cos(a) * dist * 1.25, 470, 1190), y: clamp(MY + Math.sin(a) * dist * 0.7, 14, 250), d, rot: (r() - 0.5) * 0.8, f: .65 + r() * .6 });
  }
  bs.sort((p, q) => p.d - q.d).forEach((b) => { ctx.fillStyle = `rgba(14,5,18,${0.5 + 0.5 * b.d})`; bat(ctx, b.x, b.y, 0.35 + b.d * .78, b.rot, b.f); });
  ctx.restore();
}

// ---- haze: call between chapel and iron fence ----
let hazeCache: ReturnType<typeof mk> | null = null;
let distantHaze: Cv | undefined;

export function paintOctoberHaze(ctx: Ctx, behind = false) {
  const X0 = 360, Y0 = 168, SW = 840, SH = 232;
  if (!hazeCache) {
    const W = 384, H = 104;
    const cv = mk(W, H);
    const g = g2(cv);
    const img = g.createImageData(W, H);
    const d = img.data;
    distantHaze = mk(W, H);
    const rearContext = g2(distantHaze);
    const rear = rearContext.createImageData(W, H);
    const L = (a: number, b: number, t: number) => a + (b - a) * t;
    for (let j = 0; j < H; j++) {
      for (let i = 0; i < W; i++) {
        const x = X0 + ((i + 0.5) * SW) / W;
        const y = Y0 + ((j + 0.5) * SH) / H;
        // domain warp gives rolling turbulence
        const bx = x + (fbm(x * 0.004, y * 0.009, 11) - 0.5) * 140;
        const by = y + (fbm(x * 0.004 + 9, y * 0.009, 12) - 0.5) * 60;
        const big = fbm(bx * 0.005, by * 0.011, 21);
        const mid = fbm(bx * 0.013, by * 0.026, 22);
        const wisp = fbm(bx * 0.028, by * 0.0035 + 3, 23); // tall vertical streaks
        const tex = big * 0.5 + mid * 0.3 + wisp * 0.2;
        const dens = (0.22 + 0.78 * sstep(0.25, 0.6, tex)) * (0.78 + 0.22 * clamp(wisp * 2));

        const top = 226 + 18 * Math.sin(x * 0.011 + 0.6) + 9 * Math.sin(x * 0.027 + 2) +
          (fbm(x * 0.008, 3, 31) - 0.5) * 44 - sstep(.5,.78,wisp) * 41;
        const vTop = sstep(top - 14, top + 52, y);
        const bot = 1 - sstep(386, 400, y);
        const left = sstep(366, 470, x + (fbm(y * 0.01, 5, 32) - 0.5) * 80);
        const right = 1 - 0.25 * sstep(1150, 1200, x);
        const side = bot * left * right;
        const env = vTop * side;
        const floor = sstep(300, 326, y) * side * 0.78; // continuous bottom bank y320..380

        let a = Math.max(env * dens, floor * (0.7 + 0.3 * dens));
        const dx = (x - 770) / 34;
        a *= 1 - 0.32 * Math.exp(-dx * dx) * sstep(262, 312, y); // thinner over chapel doorway
        const dy = (y - 340) / 20;
        const glow = Math.exp(-dy * dy); // bright behind fence and tombstones
        a *= 1 + 0.22 * glow;
        a = clamp(a) * 0.83;

        const t = clamp(0.35 + (tex - 0.2) * 1.3 + 0.3 * glow);
        const v = sstep(985, 1120, x);
        const o = (j * W + i) * 4;
        d[o] = Math.round(L(46 + 105 * t, 96 + 104 * t, v));
        d[o + 1] = Math.round(L(160 + 89 * t, 50 + 72 * t, v));
        d[o + 2] = Math.round(L(112 + 27 * t, 170 + 69 * t, v));
        const frontVeil = sstep(263, 350, y) * (0.24 + 0.7 * sstep(.37, .62, mid));
        d[o + 3] = Math.round(a * frontVeil * 255);
        rear.data[o] = d[o];
        rear.data[o + 1] = d[o + 1];
        rear.data[o + 2] = d[o + 2];
        rear.data[o + 3] = Math.round(a * (0.52 + 0.44 * sstep(.36,.6,mid)) * 255);
      }
    }
    g.putImageData(img, 0, 0);
    rearContext.putImageData(rear, 0, 0);
    hazeCache = cv;
  }
  ctx.save();
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(behind && distantHaze ? distantHaze : hazeCache, X0, Y0, SW, SH);
  ctx.restore();
}

function pumpkin(c: Ctx, x: number, y: number, r: number, k: number) {
  const q = rng(k * 7919 + 101);
  const w = r * (0.98 + q() * 0.16);
  const h = r * (0.74 + q() * 0.1);
  const tilt = (q() - 0.5) * 0.42;
  const sk = (q() - 0.5) * 0.18 * w;
  const a0 = (q() - 0.5) * 0.14, a1 = (q() - 0.5) * 0.14, a2 = (q() - 0.5) * 0.14, a3 = (q() - 0.5) * 0.14;
  const dir = q() < 0.5 ? -1 : 1;
  const f = (n: number) => n.toFixed(2);

  const body = new Path2D(
    `M${f(sk * 0.3)},${f(-h * 0.8)} ` +
    `C${f(w * 0.35)},${f(-h * (1 + a3))} ${f(w * 1.08)},${f(-h * 0.62)} ${f(w)},${f(h * (0.02 + a0))} ` +
    `C${f(w * 1.04)},${f(h * 0.55)} ${f(w * 0.55)},${f(h * 0.98)} ${f(sk * 0.5)},${f(h * 0.86)} ` +
    `C${f(-w * 0.6)},${f(h * 0.95)} ${f(-w * 1.05)},${f(h * 0.5)} ${f(-w * (1 + a1 * 0.5))},${f(h * a2)} ` +
    `C${f(-w * 1.06)},${f(-h * 0.55)} ${f(-w * 0.4)},${f(-h * 0.98)} ${f(sk * 0.3)},${f(-h * 0.8)} Z`
  );
  const poly = (pts: number[][]) => {
    const p = new Path2D();
    pts.forEach((v, i) => (i ? p.lineTo(v[0], v[1]) : p.moveTo(v[0], v[1])));
    p.closePath();
    return p;
  };

  c.save();
  c.translate(x, y);
  c.rotate(tilt);

  // faint outer luminosity
  c.save();
  c.globalCompositeOperation = "lighter";
  const halo = c.createRadialGradient(0, 0, r * 0.2, 0, 0, r * 1.7);
  halo.addColorStop(0, "rgba(255,140,30,0.22)");
  halo.addColorStop(1, "rgba(255,140,30,0)");
  c.fillStyle = halo;
  c.fillRect(-r * 2, -r * 2, r * 4, r * 4);
  c.restore();

  // flesh
  c.save();
  c.clip(body);
  const base = c.createRadialGradient(0, h * 0.1, w * 0.1, 0, h * 0.1, w * 1.15);
  base.addColorStop(0, "#e8782a");
  base.addColorStop(0.6, "#b8470f");
  base.addColorStop(1, "#5c1f08");
  c.fillStyle = base;
  c.fillRect(-w * 1.3, -h * 1.3, w * 2.6, h * 2.6);
  const lit = c.createLinearGradient(-w * 0.8, -h * 0.8, w * 0.8, h * 0.8);
  lit.addColorStop(0, "rgba(255,190,110,0.35)");
  lit.addColorStop(0.5, "rgba(255,190,110,0)");
  lit.addColorStop(1, "rgba(30,8,0,0.4)");
  c.fillStyle = lit;
  c.fillRect(-w * 1.3, -h * 1.3, w * 2.6, h * 2.6);

  // convex ribs bending around the body
  c.lineCap = "round";
  const fr = [-0.62, -0.22, 0.22, 0.62];
  for (const t of fr) {
    const xi = (t + (q() - 0.5) * 0.08) * w;
    const rib = new Path2D(
      `M${f(xi * 0.3)},${f(-h * 0.78)} C${f(xi * 1.25)},${f(-h * 0.45)} ${f(xi * 1.3)},${f(h * 0.45)} ${f(xi * 0.35)},${f(h * 0.84)}`
    );
    c.strokeStyle = "rgba(60,15,0,0.18)";
    c.lineWidth = r * 0.16;
    c.stroke(rib);
    c.strokeStyle = "rgba(40,8,0,0.3)";
    c.lineWidth = r * 0.06;
    c.stroke(rib);
    c.save();
    c.translate(r * 0.05, 0);
    c.strokeStyle = "rgba(255,170,90,0.25)";
    c.lineWidth = r * 0.04;
    c.stroke(rib);
    c.restore();
  }

  // speckles
  const n = 36;
  for (let i = 0; i < n; i++) {
    const ang = q() * Math.PI * 2, rad = Math.sqrt(q()) * 0.92;
    c.fillStyle = q() < 0.7 ? "rgba(70,25,5,0.35)" : "rgba(255,200,120,0.2)";
    c.beginPath();
    c.arc(Math.cos(ang) * w * rad, Math.sin(ang) * h * rad, r * (0.01 + q() * 0.02), 0, Math.PI * 2);
    c.fill();
  }

  // carved face
  const ex = w * (0.36 + q() * 0.06), ey = -h * (0.18 + q() * 0.1), sz = r * (0.2 + q() * 0.1);
  const shapes = [
    [[-1, 0.8], [1.05, 0.55], [0.1, -0.95]],
    [[-1, 0.2], [1, -0.7], [0.9, 0.5], [-0.6, 0.9]],
    [[-1, 0], [-0.2, -0.9], [0.9, -0.3], [0.5, 0.9], [-0.3, 0.5]],
  ];
  const sh = shapes[k % 3];
  const eye = (side: number, s: number) =>
    poly(sh.map((p) => [
      side * ex + side * (p[0] + (q() - 0.5) * 0.36) * s,
      ey + (p[1] + (q() - 0.5) * 0.36) * s,
    ]));
  const face = new Path2D();
  face.addPath(eye(1, sz * (0.9 + q() * 0.3)));
  face.addPath(eye(-1, sz * (0.9 + q() * 0.3)));

  const mx = w * (0.52 + q() * 0.08), ty = h * (0.2 + q() * 0.06), by = h * (0.58 + q() * 0.06);
  const x0 = -mx * 0.3, x1 = mx * 0.2, tw = w * 0.17, th = h * 0.15, th2 = h * 0.13;
  face.addPath(poly([
    [-mx, ty + h * 0.06 * (q() - 0.3)], [-mx * 0.6, ty - h * 0.05],
    [x0, ty], [x0, ty + th], [x0 + tw, ty + th], [x0 + tw, ty - h * 0.01],
    [mx * 0.75, ty - h * 0.03], [mx, ty + h * 0.1],
    [mx * 0.55, by + h * 0.04], [x1 + tw, by], [x1 + tw, by - th2], [x1, by - th2], [x1, by],
    [-mx * 0.1, by + h * 0.05], [-mx * 0.7, by - h * 0.02],
  ]));

  c.fillStyle = "#2a0900";
  c.fill(face);
  const core = c.createRadialGradient(0, h * 0.1, 0, 0, h * 0.1, w * 0.8);
  core.addColorStop(0, "#fffbe0");
  core.addColorStop(0.3, "#ffd45a");
  core.addColorStop(0.65, "#ff8a1c");
  core.addColorStop(1, "#c93d05");
  c.fillStyle = core;
  c.fill(face);
  // light spilling onto the flesh
  c.save();
  c.globalCompositeOperation = "lighter";
  c.shadowColor = "rgba(255,120,20,0.9)";
  c.shadowBlur = r * 0.6;
  c.fillStyle = "rgba(255,150,40,0.5)";
  c.fill(face);
  c.restore();
  // lit cut edges
  c.lineJoin = "round";
  c.strokeStyle = "rgba(255,120,20,0.35)";
  c.lineWidth = r * 0.07;
  c.stroke(face);
  c.strokeStyle = "rgba(255,217,138,0.8)";
  c.lineWidth = r * 0.035;
  c.stroke(face);
  c.restore();

  // dark organic rim
  c.strokeStyle = "#4a1a08";
  c.lineWidth = r * 0.07;
  c.lineJoin = "round";
  c.stroke(body);

  // squat bent stem
  const stem = new Path2D(
    `M${f(-w * 0.08 * dir)},${f(-h * 0.74)} C${f(-w * 0.1 * dir)},${f(-h)} ${f(w * 0.02 * dir)},${f(-h * 1.1)} ${f(w * 0.2 * dir)},${f(-h * 1.12)} ` +
    `L${f(w * 0.24 * dir)},${f(-h * 0.98)} C${f(w * 0.1 * dir)},${f(-h * 0.98)} ${f(w * 0.1 * dir)},${f(-h * 0.88)} ${f(w * 0.12 * dir)},${f(-h * 0.76)} Z`
  );
  c.fillStyle = "#4a3512";
  c.fill(stem);
  c.strokeStyle = "#1f1205";
  c.lineWidth = r * 0.03;
  c.stroke(stem);
  c.restore();
}

function cat(c: Ctx, x: number, y: number) {
  c.save(); c.translate(x, y); c.fillStyle = c.strokeStyle = '#040204'; c.lineCap = 'round';
  c.lineWidth = 4.2; c.beginPath(); c.moveTo(-12, -1); c.bezierCurveTo(-30, 1, -34, -16, -25, -22); c.stroke();  // long curved tail
  c.lineWidth = 3; c.beginPath(); c.moveTo(-25, -22); c.bezierCurveTo(-19, -27, -23, -35, -17, -38); c.stroke();
  c.beginPath(); c.moveTo(-15, 0); c.bezierCurveTo(-17, -14, -10, -25, -5, -32); c.lineTo(5, -32);
  c.bezierCurveTo(11, -24, 12, -12, 11, 0); c.closePath(); c.fill();
  c.beginPath(); c.ellipse(-9, -8, 8, 9, 0, 0, TAU); c.ellipse(7, -1, 5, 2.4, 0, 0, TAU); c.ellipse(0, -37, 7.2, 6.4, 0, 0, TAU);
  c.moveTo(-6, -40); c.lineTo(-6.5, -50); c.lineTo(-0.5, -43); c.moveTo(7, -41); c.lineTo(7.5, -50); c.lineTo(1.5, -43); c.fill();
  c.strokeStyle = 'rgba(255,170,60,.55)'; c.lineWidth = 0.9; c.beginPath(); c.moveTo(5, -32); c.bezierCurveTo(11, -24, 12, -12, 11, 0);
  c.moveTo(7.2, -37); c.arc(0, -37, 7.2, 0, -1.1, true); c.stroke();                                           // moon rim
  c.save(); c.fillStyle = '#d8ff5a'; c.shadowColor = '#c8ff40'; c.shadowBlur = 6;
  for (const ex of [-2.8, 3.2]) { c.beginPath(); c.ellipse(ex, -38, 1.9, 1.4, 0, 0, TAU); c.fill(); }
  c.restore(); c.fillStyle = '#040204';
  for (const ex of [-2.8, 3.2]) { c.beginPath(); c.ellipse(ex, -38, 0.45, 1.2, 0, 0, TAU); c.fill(); }
  c.restore();
}
function finger(c: Ctx, x: number, y: number, a: number, L: number[], cu: number) {
  const p: [number, number][] = [[x, y]];
  for (const l of L) { x += Math.sin(a) * l; y -= Math.cos(a) * l; p.push([x, y]); a += cu; }
  for (const [w, cl] of [[3.6, '#150d08'], [2.1, '#202020']] as [number, string][]) {
    c.strokeStyle = cl; c.lineWidth = w; c.beginPath(); p.forEach(([px, py], i) => (i ? c.lineTo(px, py) : c.moveTo(px, py))); c.stroke();
  }
  c.fillStyle = '#30312c'; p.slice(1).forEach(([px, py]) => { c.beginPath(); c.arc(px, py, 1.5, 0, TAU); c.fill(); });
}
function hand(c: Ctx, x: number, y: number, f: number, s: number) {
  c.save(); c.translate(x, y); c.scale(f * s, s); c.lineCap = c.lineJoin = 'round';
  c.fillStyle = '#0c0605'; c.beginPath(); c.ellipse(0, 3, 19, 5.5, 0, 0, TAU); c.fill();
  for (const [w, cl] of [[6, '#150d08'], [3.6, '#151816'], [1.2, '#424037']] as [number, string][]) {
    c.strokeStyle = cl; c.lineWidth = w; c.beginPath(); c.moveTo(-1, 2); c.quadraticCurveTo(-7, -16, 1, -34); c.stroke();
  }
  c.fillStyle = '#151816'; c.strokeStyle = '#150d08'; c.lineWidth = 1; c.beginPath(); c.ellipse(1, -37, 4.5, 4, 0, 0, TAU); c.fill(); c.stroke();
  const A = [-0.7, -0.25, 0.2, 0.6], Ls = [[9, 7, 5], [11, 8, 6], [10, 8, 5], [8, 6, 4]], Cu = [0.28, 0.34, 0.34, 0.3];
  A.forEach((a, i) => finger(c, 1, -39, a, Ls[i], Cu[i]));
  finger(c, -2, -35, -1.5, [7, 5], 0.35);
  c.restore();
}

export function paintOctoberForeground(ctx: Ctx): void {
  ctx.save();
  hand(ctx, 693, 370, 1, .67); hand(ctx, 970, 376, -1, .58);
  cat(ctx, 847, 317);
  const P: [number, number, number][] = [[437, 355, 18], [527, 361, 34], [571, 362, 16], [792, 365, 19], [901, 367, 15], [1086, 362, 28], [1048, 373, 14], [1192, 358, 17]];
  P.map((p, i) => ({ p, i })).sort((a, b) => a.p[1] - b.p[1]).forEach(({ p, i }) => pumpkin(ctx, p[0], p[1], p[2], i));
  ctx.restore();
}

type Stops = [number, string][];

export function paintCaseSky(ctx: Ctx, w: number) {
  const H = 230, mx = w * 0.722, my = 57, R = 71, t = tex(), r = rng(11);
  const lin = (y0: number, y1: number, s: Stops) => { const g = ctx.createLinearGradient(0, y0, 0, y1); gs(g, s); return g; };
  const rad = (x: number, y: number, rr: number, s: Stops) => { const g = ctx.createRadialGradient(x, y, 0, x, y, rr); gs(g, s); return g; };
  ctx.save();
  ctx.fillStyle = lin(0, H, [[0, '#0c0922'], [0.3, '#1b1544'], [0.55, '#382566'], [0.72, '#3e3c86'], [0.84, '#2a8c9f'], [0.94, '#62dcc0'], [1, '#8cf0d0']]);
  ctx.fillRect(0, 0, w, H);
  ctx.save();
  ctx.globalCompositeOperation = 'soft-light';
  ctx.globalAlpha = 0.85;
  ctx.drawImage(t.tone, 0, 0, 500, 168, 0, 0, w, 230);
  ctx.globalCompositeOperation = 'screen';
  ctx.globalAlpha = 0.6;
  ctx.drawImage(t.cloud, 0, 0, 500, 168, 0, 0, w, 230);
  ctx.globalAlpha = 0.22;
  ctx.drawImage(t.cloud, 150, 14, 350, 140, 0, 0, w, 230);
  {
    const wr = rng(31);
    const wisp = (cx: number, cy: number, sx: number, r: number, a: number) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(sx, 1);
      ctx.fillStyle = gs(ctx.createRadialGradient(0, 0, 0, 0, 0, r), [
        [0, `rgba(190,245,215,${a})`],
        [0.5, `rgba(150,225,200,${a * 0.4})`],
        [1, 'rgba(140,220,195,0)'],
      ]);
      ctx.fillRect(-r, -r, r * 2, r * 2);
      ctx.restore();
    };
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = 1;
    wisp(w * 0.78, 228, w * 0.0045, 70, 0.3);
    wisp(w * 0.62, 222, w * 0.0035, 55, 0.18);
    for (let i = 0; i < 6; i++) {
      wisp(w * (0.52 + wr() * 0.44), 70 + wr() * 120, 2.2 + wr() * 2.4, 16 + wr() * 14, 0.07 + wr() * 0.07);
    }
  }
  ctx.restore();
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'screen';
  const P: [number, number, number, number, string][] = [
    [0.12, 70, 0.2, 60, '150,90,220'], [0.28, 35, 0.16, 42, '120,70,200'],
    [0.2, 130, 0.22, 50, '90,70,190'], [0.34, 100, 0.1, 45, '170,110,230']];
  for (const [x, y, rx, ry, c] of P) {
    ctx.save(); ctx.translate(w * x, y); ctx.scale(w * rx, ry);
    ctx.fillStyle = rad(0, 0, 1, [[0, `rgba(${c},.34)`], [1, `rgba(${c},0)`]]);
    ctx.beginPath(); ctx.arc(0, 0, 1, 0, TAU); ctx.fill(); ctx.restore();
  }
  ctx.fillStyle = '#e8e4ff';
  for (let i = 0; i < 30; i++) { ctx.globalAlpha = 0.25 + r() * 0.5; ctx.fillRect(w * (0.4 + r() * 0.6), r() * 120, 1, 1); }
  // moon glow
  ctx.globalAlpha = 1; ctx.fillStyle = rad(mx, my, R * 2.7, [[0, 'rgba(255,140,40,.4)'], [0.4, 'rgba(230,100,40,.16)'], [1, 'rgba(230,100,40,0)']]);
  ctx.fillRect(mx - R * 3, 0, R * 6, H);
  // Softly marbled harvest moon.
  ctx.save();
  ctx.beginPath();
  ctx.arc(mx, my, R, 0, TAU);
  ctx.clip();
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.drawImage(moonSurface(), 0, 0, 200, 200, mx - R, my - R, R * 2, R * 2);
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = gs(ctx.createLinearGradient(mx - R, my - R * 0.4, mx + R, my + R * 0.6), [
    [0, '#ff8a1c'],
    [0.45, '#ffae45'],
    [1, '#ffd98a'],
  ]);
  ctx.fillRect(mx - R, my - R, R * 2, R * 2);
  ctx.globalCompositeOperation = 'screen';
  ctx.fillStyle = gs(ctx.createRadialGradient(mx + R * 0.45, my + R * 0.5, 0, mx + R * 0.45, my + R * 0.5, R * 1.25), [
    [0, 'rgba(255,214,130,0.5)'],
    [0.6, 'rgba(255,170,70,0.18)'],
    [1, 'rgba(255,150,50,0.14)'],
  ]);
  ctx.fillRect(mx - R, my - R, R * 2, R * 2);
  ctx.restore();
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  drawCaseWitch(ctx, mx, my);
  // bats
  ctx.fillStyle = '#0a0612';
  const B: [number, number, number, number, number][] = [
    [0.61, 40, 0.9, -0.2, 0.3], [0.65, 80, 0.6, 0.3, 0.8], [0.8, 28, 0.7, 0.1, 0.5],
    [0.86, 88, 0.8, -0.3, 0.2], [0.57, 118, 0.55, 0.2, 0.9], [0.95, 52, 0.6, -0.1, 0.6]];
  for (const [x, y, s, a, f] of B) bat(ctx, w * x, y, s, a, f);
  ctx.restore();
}

export function paintCaseForeground(ctx: Ctx, w: number) {
  ctx.save();
  const g = ctx.createLinearGradient(0, 204, 0, 230);
  gs(g, [[0, '#142021'], [0.5, '#0a0f12'], [1, '#04050a']]);
  ctx.beginPath(); ctx.moveTo(0, 230);
  for (let x = 0; x <= w + 12; x += 12) ctx.lineTo(x, 213 + Math.sin(x * 0.018) * 2.2 + Math.sin(x * 0.047 + 1) * 1.4);
  ctx.lineTo(w, 230); ctx.closePath(); ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = 'rgba(90,150,110,.22)'; ctx.lineWidth = 1; ctx.stroke();
  const lanterns = [[.423, 205, 21, 1], [.521, 209, 15, 2], [.886, 211, 14, 3], [.936, 201, 28, 4]];
  for (const [fx, y, radius, seed] of lanterns) pumpkin(ctx, w * fx, y, radius, seed);
  for (const [fx, y, s] of [[0.47, 219, .83], [0.71, 214, .91]]) {
    ctx.save(); ctx.translate(w * fx, y); ctx.scale(s, s); cat(ctx, 0, 0); ctx.restore();
  }
  const leaf = (x: number, y: number, s: number, a: number, c: string) => {
    ctx.save(); ctx.translate(x, y); ctx.rotate(a); ctx.scale(s, s); ctx.fillStyle = c;
    ctx.beginPath(); ctx.moveTo(-7, 0); ctx.bezierCurveTo(-4, -8, 4, -6, 7, -1); ctx.bezierCurveTo(4, 5, -3, 4, -7, 0); ctx.fill();
    ctx.fillStyle = 'rgba(30,10,2,.28)'; ctx.beginPath(); ctx.moveTo(-7, 0); ctx.bezierCurveTo(-3, 4, 4, 5, 7, -1); ctx.quadraticCurveTo(0, 1, -7, 0); ctx.fill();
    ctx.strokeStyle = 'rgba(40,14,4,.55)'; ctx.lineWidth = 0.6;
    ctx.beginPath(); ctx.moveTo(-8, 1); ctx.quadraticCurveTo(0, -1, 6, -1); ctx.stroke(); ctx.restore();
  };
  leaf(13, 214, 0.9, 0.5, 'rgba(110,56,26,.5)');
  const L: [number, number, number, number, string][] = [
    [0.4, 219, 1, -0.4, '#8a3f17'], [0.6, 221, 0.9, 0.7, '#a24c1a'], [0.74, 96, 0.8, 0.9, '#9a4318'],
    [0.88, 158, 0.9, -0.6, '#b0541d'], [0.965, 218, 1.1, 0.3, '#8a3f17'], [0.99, 205, 0.9, -0.9, '#a24c1a']];
  for (const [x, y, s, a, c] of L) leaf(w * x, y, s, a, c);
  ctx.restore();
}

let witchParts: Path2D[] | undefined;
let witchHair: Path2D | undefined;
function drawCaseWitch(ctx: Ctx, mx: number, my: number) {
  if (!witchParts) {
    witchParts = [
      // bristles
      'M-22 8C-28 4 -34 2 -38 1C-36 5 -39 8 -37 9.5C-39 11 -36 14 -38 17C-32 15 -27 12 -22 10Z',
      // handle
      'M-24 8.2L36 5.2L36 6.8L-24 10Z',
      // gown with three tails
      'M5 -6C9 -4 12 -1 11 2C10 5 8 7 5 9L0 15C-5 20 -11 23 -19 25C-16 22 -12 19 -10 16C-17 17 -22 18 -29 19C-26 17 -20 14 -14 11C-18 10 -24 10 -31 8C-20 5 -10 3 -3 3C0 0 3 -3 5 -6Z',
      // bent leg and boot
      'M-2 6C4 2 9 0 13 1C15 2 15.5 5 15 8L16 15C17 17 22 17 24 19C24 21 21 21 18 21C14 21 12 20 11 19L11 10C8 10 3 12 -2 13Z',
      // arm reaching the handle
      'M6 -4.5C10 -3 14 -1 15 2C17 3 20 4 24 5L24.5 6.8C19 6.5 15 5.5 13.5 3.5C12 0 9 -1 5.5 -2Z',
      // head in profile
      'M6 -8C6 -13 9.5 -15 13 -14C14 -13 15 -12 17.5 -10.2C16 -9.6 15 -9.4 15 -8.6C15.2 -7.8 14.5 -7.2 13.6 -7C13 -6.5 12 -6.3 11 -6.5L9 -4L6 -4Z',
      // crooked drooping hat with brim
      'M3 -14C3.5 -20 2 -26 -4 -27.5C-8 -27.5 -11 -25 -12 -21C-8 -24 -4 -23 -1 -19.5C2 -18 10 -15 14 -14.5L22 -14C17 -12.5 8 -11.5 -1 -12C0 -13 1.5 -13.5 3 -14Z',
    ].map((d) => new Path2D(d));
    witchHair = new Path2D('M7 -9C2 -9 -4 -7 -10 -9M7.5 -7C3 -6 -2 -3 -7 -4');
  }
  ctx.save();
  ctx.translate(mx, my);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#000';
  ctx.strokeStyle = 'rgba(85,42,58,0.4)';
  ctx.lineWidth = 0.6;
  ctx.lineJoin = 'round';
  for (const p of witchParts) {
    ctx.fill(p);
    ctx.stroke(p);
  }
  ctx.strokeStyle = '#000';
  ctx.lineWidth = 0.9;
  ctx.lineCap = 'round';
  ctx.stroke(witchHair!);
  ctx.restore();
}

export function paintCaseAtmosphere(ctx: Ctx, w: number) {
  const H = 230;
  const r = rng(77);
  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  // navy-violet veil
  ctx.fillStyle = gs(ctx.createLinearGradient(0, 0, w * 0.42, 0), [
    [0, 'rgba(14,10,38,0.74)'],
    [0.55, 'rgba(18,12,44,0.4)'],
    [1, 'rgba(20,14,48,0)'],
  ]);
  ctx.fillRect(0, 0, w * 0.42, H);
  const blob = (cx: number, cy: number, sx: number, sy: number, rad: number, c: string) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(sx, sy);
    ctx.fillStyle = gs(ctx.createRadialGradient(0, 0, 0, 0, 0, rad), [
      [0, `rgba(${c},0.2)`],
      [0.55, `rgba(${c},0.08)`],
      [1, `rgba(${c},0)`],
    ]);
    ctx.fillRect(-rad, -rad, rad * 2, rad * 2);
    ctx.restore();
  };
  // mottled ghostly purple clouds
  for (let i = 0; i < 9; i++) {
    blob(w * (0.02 + r() * 0.34), 20 + r() * (H - 40), 2.4 + r() * 2.2, 0.5 + r() * 0.5, 40 + r() * 30, '150,110,205');
  }
  // gentle emerald mist
  for (let i = 0; i < 4; i++) {
    blob(w * (0.04 + i * 0.1), H - 18 - r() * 22, 3.4 + r() * 1.6, 0.4, 50 + r() * 20, '50,200,140');
  }
  // drifting leaves
  const leaf = new Path2D('M0 0C3 -4 8 -4 11 0C8 4 3 4 0 0Z');
  const drop = (x: number, y: number, a: number, s: number) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a);
    ctx.scale(s, s);
    ctx.fillStyle = 'rgba(117,63,36,.78)';
    ctx.fill(leaf);
    ctx.restore();
  };
  drop(w * 0.05, 156, -0.5, 1.1);
  drop(w * 0.08, 207, 0.7, 0.9);
  drop(w * 0.03, 184, 2.4, 0.7);
  ctx.restore();
}
