/**
 * DataViewPanel: a button for each data view, and the legend of the chosen one.
 *
 * Closing the panel does NOT reset the view: panel visibility and the active overlay are
 * independent, and only clicking a button changes the view.
 *
 * Legend colors are derived from the dataViewColors consts so the legend can
 * never drift from the actual ramp values used in the render overlay.
 */

import { LEVEL_THRESHOLDS } from '@/game/core/growthConstants';
import type { DataView } from '@/game/render/dataView';
import { JOBS_RAMP, LAND_RAMP, SERVICE_COLORS, TRAFFIC_RAMP, UTILITY_COLORS } from '@/game/render/dataViewColors';
import { BUTTON, ON, Panel } from './ui';

export const DATA_VIEW_LABELS: Record<DataView, string> = {
  none: 'None', traffic: 'Traffic', jobs: 'Jobs', utilities: 'Utilities', services: 'Services', land: 'Land value',
};

// Convert a packed 0xRRGGBB integer to a CSS hex string.
const css = (color: number) => '#' + color.toString(16).padStart(6, '0');

/** Evenly spaced stops, as in rampColor. */
function Ramp({ stops, from, to }: { stops: readonly number[]; from: string; to: string }) {
  return (
    <>
      <div className="h-3 rounded-[3px]" style={{ background: `linear-gradient(to right, ${stops.map(css).join(', ')})` }} />
      <div className="mt-1 flex justify-between"><span>{from}</span><span>{to}</span></div>
    </>
  );
}

const UTILITIES = [
  [UTILITY_COLORS.both, 'Both'],
  [UTILITY_COLORS.power, 'Only power'],
  [UTILITY_COLORS.water, 'Only water'],
  [UTILITY_COLORS.neither, 'Neither'],
] as const;

const LEGENDS: Record<Exclude<DataView, 'none'>, { legend: React.ReactNode; note: string }> = {
  traffic: { legend: <Ramp stops={TRAFFIC_RAMP} from="Free" to="Jammed" />, note: 'Grey: a road that nobody takes to work.' },
  jobs: {
    legend: <Ramp stops={JOBS_RAMP} from="No jobs filled" to="All filled" />,
    note: 'Homes: residents with a job. Shops and industry: jobs taken. Grey: nobody there.',
  },
  utilities: {
    legend: (
      <ul className="grid grid-cols-2 gap-x-2 gap-y-1">
        {UTILITIES.map(([color, label]) => (
          <li key={label} className="flex items-center gap-1.5"><i className="size-3 shrink-0 rounded-[3px]" style={{ background: css(color) }} />{label}</li>
        ))}
      </ul>
    ),
    note: 'Power and water come along the roads from the power plants and water towers, which keep their own colours.',
  },
  services: {
    legend: (
      <ol className="flex gap-0.5 text-center">
        {SERVICE_COLORS.map((color, count) => (
          <li key={color} className="flex-1"><i className="mb-1 block h-3 rounded-[3px]" style={{ background: css(color) }} />{count === 4 ? 'All 4' : count}</li>
        ))}
      </ol>
    ),
    note: 'How many of police, fire, hospital and school, which keep their own colours, reach each building.',
  },
  land: {
    legend: <Ramp stops={LAND_RAMP} from="0%" to="100%" />,
    note: `Buildings need ${Math.round(LEVEL_THRESHOLDS[4] * 100)}% for level 4 and ${Math.round(LEVEL_THRESHOLDS[5] * 100)}% for level 5.`,
  },
};

interface DataViewPanelProps {
  active: DataView;
  onSelect: (v: DataView) => void;
  className: string;
  onClose: () => void;
}

export function DataViewPanel({ active, onSelect, className, onClose }: DataViewPanelProps) {
  return (
    <Panel title="Data" className={className} onClose={onClose}>
      <div className="grid grid-cols-2 gap-1 sm:grid-cols-1">
        {(Object.keys(DATA_VIEW_LABELS) as DataView[]).map((view) => (
          <button key={view} aria-pressed={active === view} onClick={() => onSelect(view)} className={`${BUTTON} h-11 px-3 text-left text-[14px] lg:h-9 ${active === view ? ON : ''}`}>
            {DATA_VIEW_LABELS[view]}
          </button>
        ))}
      </div>
      {active !== 'none' && (
        <div className="mt-3 text-[12px]">
          {LEGENDS[active].legend}
          <p className="mt-2 text-dim">{LEGENDS[active].note}</p>
        </div>
      )}
    </Panel>
  );
}
