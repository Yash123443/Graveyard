export type KeeperRole = 'analyst' | 'fixer' | 'tester';

interface KeeperSealProps {
  role: KeeperRole;
  size?: number;
  className?: string;
}

const polar = (r: number, deg: number): [number, number] => {
  const a = (deg * Math.PI) / 180;
  return [24 + r * Math.cos(a), 24 + r * Math.sin(a)];
};

const f = (n: number) => n.toFixed(2);

const TICKS = Array.from({ length: 24 }, (_, i) => {
  const [x1, y1] = polar(21, i * 15);
  const [x2, y2] = polar(i % 6 === 0 ? 18.2 : 19.4, i * 15);
  return `M${f(x1)} ${f(y1)}L${f(x2)} ${f(y2)}`;
}).join('');

const ROSETTE =
  Array.from({ length: 24 }, (_, i) => {
    const [x, y] = polar(i % 2 === 0 ? 16.5 : 14, i * 15 - 90);
    return `${i ? 'L' : 'M'}${f(x)} ${f(y)}`;
  }).join('') + 'Z';

export default function KeeperSeal({ role, size = 40, className }: KeeperSealProps) {
  return (
    <svg
      className={className}
      data-role={role}
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.1"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="24" cy="24" r="22" strokeWidth="1.4" />
      <path d={TICKS} strokeWidth="0.8" opacity="0.75" />

      {role === 'analyst' && (
        <g>
          {/* brow */}
          <path d="M14 13 Q24 6.5 34 13" opacity="0.8" />
          {/* lids */}
          <path d="M9 24 C14 16 19 14 24 14 C29 14 34 16 39 24 C34 32 29 34 24 34 C19 34 14 32 9 24Z" />
          <path d="M12 24 C16.5 18.5 20 17 24 17 C28 17 31.5 18.5 36 24" strokeWidth="0.7" opacity="0.7" />
          {/* iris and pupil */}
          <circle cx="24" cy="24" r="6.5" />
          <circle cx="24" cy="24" r="3.2" fill="currentColor" stroke="none" />
          <path d="M24 17.5v2M24 28.5v2M17.5 24h2M28.5 24h2M19.4 19.4l1.4 1.4M27.2 27.2l1.4 1.4M28.6 19.4l-1.4 1.4M20.8 27.2l-1.4 1.4" strokeWidth="0.7" opacity="0.7" />
          <circle cx="25.6" cy="22.4" r="0.9" fill="#07060b" stroke="none" />
          {/* lashes */}
          <path d="M17 37.5l-1 2M24 38.5v2.5M31 37.5l1 2" opacity="0.8" />
        </g>
      )}

      {role === 'fixer' && (
        <g>
          {/* two torn halves */}
          <path d="M10 13H21L18.5 19L22.5 24L18.5 30L21 35H10Z" />
          <path d="M38 13H27L24.5 19L28.5 24L24.5 30L27 35H38Z" />
          {/* grain hatching */}
          <path d="M12.5 17H16M12.5 21H15M12.5 27H15M12.5 31H16" strokeWidth="0.7" opacity="0.7" />
          <path d="M31.5 17H35.5M32.5 21H35.5M32.5 27H35.5M31.5 31H35.5" strokeWidth="0.7" opacity="0.7" />
          {/* cross stitches over the seam */}
          <path d="M17 16.8L29 19.2M17 19.2L29 16.8" />
          <path d="M17 22.8L29 25.2M17 25.2L29 22.8" />
          <path d="M17 28.8L29 31.2M17 31.2L29 28.8" />
          {/* thread end */}
          <path d="M29 31.2Q33 38 38.5 38.5" strokeWidth="0.8" opacity="0.8" />
          <circle cx="39.4" cy="38.4" r="1" strokeWidth="0.8" />
        </g>
      )}

      {role === 'tester' && (
        <g>
          {/* scalloped seal */}
          <path d={ROSETTE} />
          <circle cx="24" cy="24" r="10.5" />
          <circle cx="24" cy="24" r="8.8" strokeWidth="0.6" opacity="0.7" strokeDasharray="1.2 1.6" />
          {/* check */}
          <path d="M18.5 24.5L22.5 28.5L30 19.5" strokeWidth="2" />
          {/* ribbons */}
          <path d="M19 38.5L17.5 44.5L21.5 42.5L24 45L24 39" strokeWidth="0.9" opacity="0.8" />
          <path d="M29 38.5L30.5 44.5L26.5 42.5L24 45" strokeWidth="0.9" opacity="0.8" />
        </g>
      )}
    </svg>
  );
}
