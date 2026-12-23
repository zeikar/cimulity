// StatChart: hand-rolled SVG sparkline for a single numeric series.
// WHY inline SVG instead of a chart library: zero additional deps; this is
// the only chart in the codebase and the design is deliberately minimal.

// The viewBox; the drawing is stretched to the panel's width.
const W = 220;
const H = 26;

interface StatChartProps {
  label: string;
  color: string;
  values: number[];
  format: (n: number) => string;
}

export function StatChart({ label, color, values, format }: StatChartProps) {
  const n = values.length;

  // Build the polyline points string only when we have ≥2 points.
  // n<2: i/(n-1) is either NaN (n=1) or undefined (n=0), so skip the polyline.
  let pointsStr = '';
  if (n >= 2) {
    const min = Math.min(...values);
    const max = Math.max(...values);
    // When all values are equal, max===min → division by zero → NaN.
    // Use mid-height (y=H/2) to render a visible flat line instead.
    const range = max - min;
    const points: string[] = [];
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * W;
      const normalized = range === 0 ? 0.5 : (values[i] - min) / range;
      // y is inverted: higher normalized value → lower y (up on screen)
      const y = H - normalized * H;
      points.push(`${x.toFixed(1)},${y.toFixed(1)}`);
    }
    pointsStr = points.join(' ');
  }

  return (
    <div className="mt-1 text-[12px]">
      <div className="flex justify-between gap-2">
        <span>{label}</span>
        <strong>{n > 0 && format(values[n - 1])}</strong>
      </div>
      {/* One unit of room above and below, so the line is not cut at its extremes. */}
      <svg aria-hidden viewBox={`0 -1 ${W} ${H + 2}`} preserveAspectRatio="none" className="block h-7 w-full rounded-[2px] bg-well">
        {pointsStr && <polyline points={pointsStr} fill="none" stroke={color} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />}
      </svg>
    </div>
  );
}
