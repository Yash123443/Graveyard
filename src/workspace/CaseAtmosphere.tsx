import { memo, useEffect, useRef } from 'react';

const LEAVES: Array<{ k: "maple" | "willow"; x: number; y: number; r: number; s: number; f: string; d: string }> = [
  { k: "maple", x: 26, y: 250, r: -24, s: 1.05, f: "cw-leaf-ochre", d: "a" },
  { k: "willow", x: 1412, y: 170, r: 38, s: 1.1, f: "cw-leaf-brown", d: "b" },
  { k: "maple", x: 74, y: 600, r: 112, s: 0.9, f: "cw-leaf-brown", d: "c" },
  { k: "willow", x: 1356, y: 520, r: -64, s: 1, f: "cw-leaf-ochre", d: "a" },
  { k: "maple", x: 1330, y: 340, r: 156, s: 0.8, f: "cw-leaf-ochre", d: "c" },
  { k: "willow", x: 34, y: 830, r: 14, s: 1.15, f: "cw-leaf-ochre", d: "b" },
  { k: "maple", x: 1402, y: 810, r: -102, s: 1.1, f: "cw-leaf-brown", d: "a" },
  { k: "willow", x: 252, y: 878, r: 72, s: 0.95, f: "cw-leaf-brown", d: "c" },
  { k: "maple", x: 1168, y: 884, r: 28, s: 0.85, f: "cw-leaf-ochre", d: "b" },
];

function CaseAtmosphere() {
  return (
    <div className="case-weather" aria-hidden="true" role="presentation">
      <GroundMist />
      <svg
        className="case-weather-svg"
        viewBox="0 0 1440 900"
        preserveAspectRatio="none"
        focusable="false"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="cw-leaf-brown" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#8a5a34" />
            <stop offset="0.6" stopColor="#6a3f22" />
            <stop offset="1" stopColor="#4a2a16" />
          </linearGradient>
          <linearGradient id="cw-leaf-ochre" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#d6a24a" />
            <stop offset="0.55" stopColor="#b57a2a" />
            <stop offset="1" stopColor="#82501c" />
          </linearGradient>

          <g id="cw-maple">
            <path
              d="M0,-10 L2.3,-6.1 L5.6,-7.6 L4.5,-3.1 L9.1,-2.7 L6.1,0.5 L9.3,3.5 L4.9,3.7 L5.3,7.1 L1.3,5.7 L0.6,10.2 L-0.5,10 L-1.1,5.9 L-5.1,7.2 L-4.9,3.9 L-9.5,3.3 L-6.3,0.2 L-8.8,-3.1 L-4.7,-3.3 L-5.4,-7.6 L-2.1,-6 Z"
            />
            <path d="M0,10 L0,-6 M0,2 L-5,-2 M0,2 L5,-2" fill="none" stroke="#2a160a" strokeOpacity="0.45" strokeWidth="0.6" />
          </g>
          <g id="cw-willow">
            <path d="M-13,0.4 C-7,-3.4 4,-3.6 13,0 C4,3.3 -7,3.6 -13,0.4 Z" />
            <path d="M-12,0.3 L12,0" fill="none" stroke="#2a160a" strokeOpacity="0.4" strokeWidth="0.5" />
          </g>
        </defs>

        {/* nine windblown leaves */}
        <g>
          {LEAVES.map((l, i) => (
            <g key={i} transform={`translate(${l.x} ${l.y}) rotate(${l.r}) scale(${l.s})`}>
              <g className={`cw-leaf cw-leaf-${l.d}`}>
                <use href={l.k === "maple" ? "#cw-maple" : "#cw-willow"} fill={`url(#${l.f})`} fillOpacity="0.86" />
              </g>
            </g>
          ))}
        </g>
      </svg>
    </div>
  );
}

const W = 384;
const H = 164;

let cache: ImageData | null = null;

const hash = (x: number, y: number) => {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
};

const smooth = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

const valueNoise = (x: number, y: number) => {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const u = smooth(x - xi);
  const v = smooth(y - yi);
  const a = hash(xi, yi);
  const b = hash(xi + 1, yi);
  const c = hash(xi, yi + 1);
  const d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
};

const fbm = (x: number, y: number) => {
  let sum = 0;
  let amp = 0.55;
  let freq = 1;
  for (let i = 0; i < 3; i++) {
    sum += amp * valueNoise(x * freq + i * 17.3, y * freq - i * 9.1);
    freq *= 2.05;
    amp *= 0.5;
  }
  return sum / 0.8575;
};

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number) => Math.min(1, Math.max(0, v));
const band = (x: number, c: number, w: number) => Math.exp(-(((x - c) / w) ** 2));

function render(): ImageData {
  const img = new ImageData(W, H);
  const d = img.data;

  for (let py = 0; py < H; py++) {
    const y = py / (H - 1);
    for (let px = 0; px < W; px++) {
      const x = px / (W - 1);

      // Domain warp makes curling, non-straight wisps.
      const wx = fbm(x * 2.2 + 3.1, y * 3.0 + 1.7) - 0.5;
      const wy = fbm(x * 2.6 + 8.4, y * 3.4 + 5.2) - 0.5;
      const sx = x * 3.4 + wx * 1.9;
      const sy = y * 4.2 + wy * 2.4;
      const n = fbm(sx, sy);
      const detail = fbm(sx * 1.7 + 11, sy * 1.7 - 4);

      // Broad envelopes with different peak positions and heights.
      const bottomLeft = band(x, 0.16, 0.22) * mix(0.55, 1, y) * 1.15;
      const middle = band(x, 0.5, 0.18) * band(y, 0.62, 0.2) * 0.85;
      const midRight = band(x, 0.68, 0.12) * band(y, 0.76, 0.14) * 0.5;
      const swirlA = band(x, 0.84, 0.06) * band(y, 0.5, 0.1) * 0.6;
      const swirlB = band(x, 0.93, 0.05) * band(y, 0.78, 0.09) * 0.5;
      const envelope = bottomLeft + middle + midRight + swirlA + swirlB + 0.12 * y;

      // Soft threshold carves deep black pores between wisps.
      const body = clamp((n - 0.36) * 2.6);
      const pores = clamp((detail - 0.3) * 3);
      const fadeTop = clamp(y * 1.6) * clamp((1 - x * 0.15));
      const density = clamp(body * mix(0.35, 1, pores) * envelope * fadeTop);

      // Colour: forest green lit areas, blue-violet shadows, copper in the middle.
      const lit = clamp(density * 1.4 * (0.6 + detail * 0.7));
      const shadow = clamp((1 - n) * density * 1.2);
      const copper = band(x, 0.5, 0.2) * band(y, 0.62, 0.1) * density * 0.8;

      let r = mix(14, 62, lit) + shadow * 20 + copper * 105;
      const g = mix(34, 128, lit) + copper * 52;
      let b = mix(28, 78, lit) + shadow * 62 + copper * 12;

      // Violet shadow tint away from lit cores.
      r = mix(r, 44, shadow * 0.25);
      b = mix(b, 118, shadow * 0.2);

      const i = (py * W + px) * 4;
      d[i] = Math.min(255, r);
      d[i + 1] = Math.min(255, g);
      d[i + 2] = Math.min(255, b);
      d[i + 3] = Math.round(clamp(density * 0.85) * 255);
    }
  }
  return img;
}

export function GroundMist() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx) return;
    cache ??= render();
    ctx.putImageData(cache, 0, 0);
  }, []);

  return (
    <canvas
      ref={ref}
      className="case-ground-mist"
      width={W}
      height={H}
      aria-hidden="true"
    />
  );
}

export default memo(CaseAtmosphere);
