// StatChart: hand-rolled SVG sparkline for a single numeric series.
// WHY inline SVG instead of a chart library: zero additional deps; this is
// the only chart in the codebase and the design is deliberately minimal.

import { chartScale } from '@/app/hooks/chartScale';

// The viewBox; the drawing is stretched to the panel's width.
const W = 220;
const H = 26;

interface StatChartProps {
  label: string;
  color: string;
  values: number[];
  kind: 'share' | 'amount';
  format: (n: number) => string;
  /** For the lowest and highest value, which must fit between the label and the present value. */
  formatRange?: (n: number) => string;
}

export function StatChart({ label, color, values, kind, format, formatRange = format }: StatChartProps) {
  const scale = chartScale(values, kind);
  const [low, high] = scale ? [formatRange(scale.low), formatRange(scale.high)] : [];
  // One value makes no line. A greater height is further up, where y is smaller.
  const points = scale && values.length >= 2 && scale.heights.map((height, i) => `${((i / (values.length - 1)) * W).toFixed(1)},${(H - height * H).toFixed(1)}`).join(' ');

  return (
    <div className="mt-1 text-[12px]">
      <div className="flex justify-between gap-2">
        <span>{label}</span>
        {low !== high && <span className="ml-auto text-dim">{low} to {high}</span>}
        <strong>{scale && format(values[values.length - 1])}</strong>
      </div>
      {/* One unit of room above and below, so the line is not cut at its extremes. */}
      <svg aria-hidden viewBox={`0 -1 ${W} ${H + 2}`} preserveAspectRatio="none" className="block h-7 w-full rounded-[4px] bg-well">
        {points && <polyline points={points} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />}
      </svg>
    </div>
  );
}
