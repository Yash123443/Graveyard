import type { ReactElement } from "react";

export type HalloweenMarkKind = "skull" | "pumpkin" | "analyst" | "fixer" | "tester";

interface HalloweenMarkProps {
  kind: HalloweenMarkKind;
  className?: string;
}

/* ---------- skull (also reused, scaled, by the fixer mark) ---------- */
const SKULL_D = [
  // cranium, cheekbones, jaw
  "M24 3C13 3 7 11 7 20c0 6 3 10 7 12v6c0 2 1.5 3.5 3.5 3.5h13c2 0 3.500-1.500 3.500-3.500v-6c4-2 7-6 7-12C41 11 35 3 24 3Z",
  // eye sockets
  "M17 19c-3.500 0-5 3-4 6 .8 2.500 4 3 6.500 1.500 2-1.500 1.500-6.500-2.500-7.500Z",
  "M31 19c3.500 0 5 3 4 6-.8 2.500-4 3-6.500 1.500-2-1.500-1.500-6.500 2.500-7.500Z",
  // nasal cavity
  "M24 28l-2.500 5h5Z",
  // tooth gaps
  "M20.200 36h1.200v4.500h-1.200Z",
  "M23.400 36h1.200v4.500h-1.200Z",
  "M26.600 36h1.200v4.500h-1.200Z",
].join("");

/* ---------- pumpkin ---------- */
const PUMPKIN_BODY_D = [
  // lobed body
  "M24 11c4-2 9-1.500 13 2 5 2 8 8 8 14 0 9-7 15-15 15-3 0-4.500-.5-6-1.500-1.500 1-3 1.500-6 1.500-8 0-15-6-15-15 0-6 3-12 8-14 4-3.500 9-4 13-2Z",
  // carved eyes
  "M12 22l7-2-2 7Z",
  "M36 22l-7-2 2 7Z",
  // nose
  "M24 26l-2.500 4h5Z",
  // jagged grin
  "M13 32l4 2 3-2 4 3 4-3 3 2 4-2-2 5-5 1-4-1.500-4 1.500-5-1Z",
  // carved rib grooves
  "M11 14C6.500 21 6.500 33 12 39.500 9.500 33 9.500 21 11 14Z",
  "M37 14c4.500 7 4.500 19-1 25.500 2.500-6.500 2.500-18.500 1-25.500Z",
].join("");
const PUMPKIN_STEM_D =
  "M21.500 12C21 8 22.500 5 26.500 3.500L30 5.500C27.500 6.500 27 9 28 12.500c-2-1-4.500-1.200-6.500-.5Z";

/* ---------- analyst vortex: parametric multi-arm swirl ---------- */
function spiral(arm: number, arms: number, r0: number, r1: number, turn: number, phase: number): string {
  const steps = 30;
  let d = "";
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const r = r0 + (r1 - r0) * Math.pow(t, 0.85);
    const a = phase + (arm * 2 * Math.PI) / arms + turn * t;
    const x = (24 + r * Math.cos(a)).toFixed(2);
    const y = (24 + r * Math.sin(a)).toFixed(2);
    d += `${i === 0 ? "M" : "L"}${x} ${y}`;
  }
  return d;
}
const ANALYST_PRIMARY = Array.from({ length: 6 }, (_, k) => spiral(k, 6, 2.800, 19.500, Math.PI * 1.25, 0));
const ANALYST_FINE = Array.from({ length: 6 }, (_, k) => spiral(k, 6, 8, 21, Math.PI * 1.1, Math.PI / 6));

/* ---------- spider ---------- */
const SPIDER_LEGS_LEFT = [
  "M22.500 12Q17 5 10 5.500Q6 6 4.500 11",
  "M21.500 14Q15 10 8.500 13Q5 14.500 4 20",
  "M21 17Q14 17.500 8.500 22Q5.500 24.500 5 31",
  "M21.500 19.500Q17 25 13.500 33Q12 36 11.500 41",
];
const SPIDER_LEGS_RIGHT = [
  "M25.500 12Q31 5 38 5.500Q42 6 43.500 11",
  "M26.500 14Q33 10 39.500 13Q43 14.500 44 20",
  "M27 17Q34 17.500 39.500 22Q42.500 24.500 43 31",
  "M26.500 19.500Q31 25 34.500 33Q36 36 36.500 41",
];
const SPIDER_ABDOMEN_D =
  "M24 16c5.500 0 7 5 6 9.500-1 4-3.500 5.500-6 5.500s-5-1.500-6-5.500C17 21 18.500 16 24 16Z" +
  "M24 20l1.800 3-1.800 3-1.800-3Z";
const SPIDER_HEAD_D = "M24 9.800a3.200 3 0 1 1 0 6a3.200 3 0 1 1 0-6Z";

export default function HalloweenMark({ kind, className }: HalloweenMarkProps): ReactElement {
  const cls = className ? `halloween-mark ${className}` : "halloween-mark";
  const svg = {
    className: cls,
    viewBox: "0 0 48 48",
    width: "1em",
    height: "1em",
    xmlns: "http://www.w3.org/2000/svg",
    "aria-hidden": true as const,
    focusable: "false" as const,
    "data-kind": kind,
  };

  switch (kind) {
    case "skull":
      return (
        <svg {...svg}>
          <path d={SKULL_D} fill="currentColor" fillRule="evenodd" />
        </svg>
      );

    case "pumpkin":
      return (
        <svg {...svg}>
          <path d={PUMPKIN_BODY_D} fill="currentColor" fillRule="evenodd" />
          <path d={PUMPKIN_STEM_D} fill="currentColor" />
          <path d="M30 7.500C34 5.500 37.500 7 36.500 10" fill="none" stroke="currentColor" strokeWidth="1.300" strokeLinecap="round" />
        </svg>
      );

    case "analyst":
      return (
        <svg {...svg} fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="24" cy="24" r="22.500" strokeWidth="1.300" />
          {ANALYST_FINE.map((d, i) => (
            <path key={`f${i}`} d={d} strokeWidth="1" />
          ))}
          {ANALYST_PRIMARY.map((d, i) => (
            <path key={`p${i}`} d={d} strokeWidth="2.600" />
          ))}
          <circle cx="24" cy="24" r="1.700" fill="currentColor" stroke="none" />
        </svg>
      );

    case "fixer":
      return (
        <svg {...svg}>
          {[25, -25].map((deg) => (
            <g key={deg} transform={`rotate(${deg} 24 36)`} fill="currentColor">
              <rect x="6" y="34.200" width="36" height="3.600" rx="1.800" />
              <circle cx="6.500" cy="34" r="2.700" />
              <circle cx="6.500" cy="38" r="2.700" />
              <circle cx="41.500" cy="34" r="2.700" />
              <circle cx="41.500" cy="38" r="2.700" />
            </g>
          ))}
          <g transform="translate(9.100 0.500) scale(0.62)">
            <path d={SKULL_D} fill="currentColor" fillRule="evenodd" />
          </g>
        </svg>
      );

    case "tester":
      return (
        <svg {...svg}>
          <path d="M24 0V10" fill="none" stroke="currentColor" strokeWidth="1" strokeLinecap="round" />
          <g fill="none" stroke="currentColor" strokeWidth="1.400" strokeLinecap="round" strokeLinejoin="round">
            {SPIDER_LEGS_LEFT.concat(SPIDER_LEGS_RIGHT).map((d) => (
              <path key={d} d={d} />
            ))}
          </g>
          <path d={SPIDER_HEAD_D} fill="currentColor" />
          <path d={SPIDER_ABDOMEN_D} fill="currentColor" fillRule="evenodd" />
        </svg>
      );

    default:
      return <svg {...svg} />;
  }
}
