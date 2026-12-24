// chartScale: between which two values a chart of Stats is drawn. Pure.

/** The least height of a chart: 10 points for a share of 1, 10% of the highest value for people and money. */
const LEAST = 0.1;

export type ChartScale = {
  /** The lowest and the highest value shown. */
  low: number;
  high: number;
  /** Where each value lies between the bottom (0) and the top (1) of the chart. */
  heights: number[];
};

/** Automatic, but never so narrow that a change nobody would notice fills the chart. No value may be negative; null without any. */
export function chartScale(values: readonly number[], kind: 'share' | 'amount'): ChartScale | null {
  if (values.length === 0) return null;
  const low = Math.min(...values);
  const high = Math.max(...values);
  const span = Math.max(high - low, kind === 'share' ? LEAST : LEAST * high);
  const middle = (low + high) / 2;
  const highestBottom = kind === 'share' ? 1 - span : Infinity;
  const bottom = Math.max(0, Math.min(highestBottom, middle - span / 2));
  // The span is 0 only for a city that has had nothing at all.
  return { low, high, heights: values.map((value) => (value - bottom) / (span || 1)) };
}
