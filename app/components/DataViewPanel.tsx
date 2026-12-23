/**
 * DataViewPanel: None/Traffic/Jobs selector buttons and a context-sensitive legend.
 *
 * Closing the panel does NOT reset the view: panel visibility and the active overlay are
 * independent, and only clicking a button changes the view.
 *
 * Legend colors are derived from the dataViewColors consts so the legend can
 * never drift from the actual ramp values used in the render overlay.
 */

import type { DataView } from '@/game/render/dataView';
import { RAMP_GREEN, RAMP_YELLOW, RAMP_RED } from '@/game/render/dataViewColors';
import { BUTTON, ON, Panel } from './ui';

export const DATA_VIEW_LABELS: Record<DataView, string> = { none: 'None', traffic: 'Traffic', jobs: 'Jobs' };

// Convert a packed 0xRRGGBB integer to a CSS hex string.
const css = (color: number) => '#' + color.toString(16).padStart(6, '0');

/** Three stops, as in congestionColor and employmentColor. */
function Legend({ stops, from, to }: { stops: number[]; from: string; to: string }) {
  return (
    <div className="mt-3 text-[12px]">
      <div className="h-3 rounded-[3px]" style={{ background: `linear-gradient(to right, ${stops.map(css).join(', ')})` }} />
      <div className="mt-1 flex justify-between"><span>{from}</span><span>{to}</span></div>
    </div>
  );
}

interface DataViewPanelProps {
  active: DataView;
  onSelect: (v: DataView) => void;
  className: string;
  onClose: () => void;
}

export function DataViewPanel({ active, onSelect, className, onClose }: DataViewPanelProps) {
  return (
    <Panel title="Data" className={className} onClose={onClose}>
      <div className="flex flex-col gap-1">
        {(Object.keys(DATA_VIEW_LABELS) as DataView[]).map((view) => (
          <button key={view} aria-pressed={active === view} onClick={() => onSelect(view)} className={`${BUTTON} h-11 px-3 text-left text-[14px] lg:h-9 ${active === view ? ON : ''}`}>
            {DATA_VIEW_LABELS[view]}
          </button>
        ))}
      </div>
      {active === 'traffic' && <Legend stops={[RAMP_GREEN, RAMP_YELLOW, RAMP_RED]} from="Free" to="Jammed" />}
      {active === 'jobs' && (
        <>
          <Legend stops={[RAMP_RED, RAMP_YELLOW, RAMP_GREEN]} from="No jobs filled" to="All filled" />
          <p className="mt-2 text-[12px] text-dim">Homes: residents with a job. Shops and industry: jobs taken. Grey: nobody there.</p>
        </>
      )}
    </Panel>
  );
}
