/**
 * DataViewPanel: a button for each data view, and the legend of the chosen one, or without one the season to hold.
 *
 * Closing the panel does NOT reset the view: panel visibility and the active overlay are
 * independent, and only clicking a button changes the view.
 *
 * Legend colors are derived from the dataViewColors consts so the legend can
 * never drift from the actual ramp values used in the render overlay.
 */

import type { BuildingType } from '@/game/core/Building';
import { landValueNeeded } from '@/game/core/growthConstants';
import { CHANGE_WALK } from '@/game/core/changes';
import { SUBWAY_WALK } from '@/game/core/subway';
import type { DataView } from '@/game/render/dataView';
import { COMMUTER_COLORS, LAND_RAMP, STEP_COLORS, TRAFFIC_RAMP, UTILITY_COLORS, WORKPLACE_COLORS } from '@/game/render/dataViewColors';
import { SUBWAY } from '@/game/render/visuals/style/buildingColors';
import type { SeasonChoice } from '@/game/storedChoice';
import { offersView } from '@/app/hooks/dataViews';
import { BUTTON, ON, Panel } from './ui';

export const DATA_VIEW_LABELS: Record<DataView, string> = {
  none: 'None', traffic: 'Traffic', jobs: 'Jobs', utilities: 'Utilities', services: 'Services', land: 'Land value', subway: 'Subway',
};

const SEASON_LABELS: Record<SeasonChoice, string> = {
  passes: 'Take turns', spring: 'Spring', summer: 'Summer', autumn: 'Autumn', winter: 'Winter',
};

// Convert a packed 0xRRGGBB integer to a CSS hex string.
const css = (color: number) => '#' + color.toString(16).padStart(6, '0');

/** With an edge: the palest colours are as light as the panel. */
const SWATCH = 'rounded-[4px] inset-ring-[1.5px] inset-ring-edge';

/** STEP_COLORS, each over its label. */
function Steps({ labels }: { labels: readonly string[] }) {
  return (
    <ol className="flex gap-0.5 text-center">
      {STEP_COLORS.map((color, i) => (
        <li key={color} className="flex-1"><i className={`mb-1 block h-3 ${SWATCH}`} style={{ background: css(color) }} />{labels[i]}</li>
      ))}
    </ol>
  );
}

/** A coloured square before its label. */
function Swatch({ color, label }: { color: number; label: string }) {
  return <span className="flex items-center gap-1.5"><i className={`size-3 shrink-0 ${SWATCH}`} style={{ background: css(color) }} />{label}</span>;
}

/**
 * Evenly spaced stops, as in rampColor. `ticks` are marked at their share of the way, with their label above.
 * `children`, colours beside the ramp, stand between its ends: a row of their own would make a phone scroll the note.
 */
function Ramp({ stops, from, to, ticks = [], children }: { stops: readonly number[]; from: string; to: string; ticks?: readonly { at: number; label: string }[]; children?: React.ReactNode }) {
  return (
    <div className={`relative ${ticks.length > 0 ? 'pt-6' : ''}`}>
      <div className={`h-3 ${SWATCH}`} style={{ background: `linear-gradient(to right, ${stops.map(css).join(', ')})` }} />
      {ticks.map(({ at, label }) => (
        <span key={label} className="absolute top-0 flex -translate-x-1/2 flex-col items-center" style={{ left: `${at * 100}%` }}>
          {label}
          <i className="h-5 w-0.5 bg-ink outline outline-panel" />
        </span>
      ))}
      <div className="mt-1 flex justify-between"><span>{from}</span>{children}<span>{to}</span></div>
    </div>
  );
}

const UTILITIES = [
  [UTILITY_COLORS.both, 'Both'],
  [UTILITY_COLORS.power, 'Only power'],
  [UTILITY_COLORS.water, 'Only water'],
  [UTILITY_COLORS.neither, 'Neither'],
] as const;

const percent = (type: BuildingType, level: number) => `${Math.round(landValueNeeded(type, level) * 100)}%`;

const LEGENDS: Record<Exclude<DataView, 'none'>, { legend: React.ReactNode; note: string }> = {
  traffic: { legend: <Ramp stops={TRAFFIC_RAMP} from="Free" to="Jammed" />, note: 'Grey: a road that nobody drives to work.' },
  jobs: {
    legend: <Steps labels={['<25%', '25%+', '50%+', '75%+', 'All']} />,
    note: 'Homes: residents with a job. Shops and industry: jobs taken. Grey: nobody there.',
  },
  utilities: {
    legend: (
      <ul className="grid grid-cols-2 gap-x-2 gap-y-1">
        {UTILITIES.map(([color, label]) => <li key={label}><Swatch color={color} label={label} /></li>)}
      </ul>
    ),
    note: 'Power and water come along the roads from the power plants and water towers, which keep their own colours.',
  },
  services: {
    legend: <Steps labels={['0', '1', '2', '3', 'All 4']} />,
    note: 'How many of police, fire, hospital and school, which keep their own colours, reach each building.',
  },
  land: {
    // A second "Level" would touch the first. The marks are those of homes; the note has the others too.
    legend: (
      <Ramp stops={LAND_RAMP} from="1%" to="100%" ticks={[{ at: landValueNeeded('residential', 4), label: 'Level 4' }, { at: landValueNeeded('residential', 5), label: '5' }]}>
        <Swatch color={WORKPLACE_COLORS.commercial} label="Shops" />
        <Swatch color={WORKPLACE_COLORS.industrial} label="Industry" />
      </Ramp>
    ),
    note: `Homes have the colour of their land, or grey if abandoned. Grey land: worth nothing yet, build a road near it. Land gains near parks, water and services; homes also gain near shops and lose near industry. Level 4 needs ${percent('residential', 4)}, level 5 needs ${percent('residential', 5)}, shops ${percent('commercial', 5)}; industry ${percent('industrial', 4)} and ${percent('industrial', 5)}.`,
  },
  subway: {
    legend: (
      <div className="flex justify-between gap-2">
        <Swatch color={COMMUTER_COLORS.homes} label="Homes" />
        <Swatch color={COMMUTER_COLORS.jobs} label="Jobs" />
        <Swatch color={SUBWAY.line} label="Subway" />
      </div>
    ),
    note: `Tunnels join all entrances by the shortest way. A Central Station within ${SUBWAY_WALK} tiles of one belongs to the subway, and so do those that tracks join to it. People change at a bus stop within ${CHANGE_WALK} tiles.`,
  },
};

interface DataViewPanelProps {
  active: DataView;
  milestone: number;
  season: SeasonChoice;
  onSelect: (v: DataView) => void;
  onSeason: (season: SeasonChoice) => void;
  className: string;
  onClose: () => void;
}

export function DataViewPanel({ active, milestone, season, onSelect, onSeason, className, onClose }: DataViewPanelProps) {
  return (
    <Panel title="Data" className={className} onClose={onClose}>
      {/* On a phone and in a low window beside the map more rows would push the legend and the seasons out of sight. */}
      <div className="grid grid-cols-3 gap-1 sm:grid-cols-1 low-beside:grid-cols-3">
        {(Object.keys(DATA_VIEW_LABELS) as DataView[]).filter((view) => offersView(view, milestone)).map((view) => (
          <button key={view} aria-pressed={active === view} onClick={() => onSelect(view)} className={`${BUTTON} h-11 px-1 text-center text-[14px] sm:px-3 sm:text-left lg:h-9 low-beside:px-1 low-beside:text-center ${active === view ? ON : ''}`}>
            {DATA_VIEW_LABELS[view]}
          </button>
        ))}
      </div>
      {active !== 'none' ? (
        <div className="mt-3 text-[12px]">
          {LEGENDS[active].legend}
          <p className="mt-2 text-dim">{LEGENDS[active].note} R, C, I: zones still empty.</p>
        </div>
      ) : (
        // Only here: a data view is drawn in summer.
        <>
          <p className="mt-2 text-[12px] text-dim">Season</p>
          {/* One row on a phone, where the strip about a tool in hand would cut off a second one. */}
          <div role="group" aria-label="Season" className="mt-1 flex flex-wrap gap-1 sm:grid sm:grid-cols-2">
            {(Object.keys(SEASON_LABELS) as SeasonChoice[]).map((choice) => (
              <button key={choice} aria-pressed={season === choice} onClick={() => onSeason(choice)} className={`${BUTTON} h-11 flex-auto lg:h-9 ${choice === 'passes' ? 'col-span-full' : ''} ${season === choice ? ON : ''}`}>
                {SEASON_LABELS[choice]}
              </button>
            ))}
            <p className="col-span-full row-start-2 text-[12px] text-balance text-dim max-sm:basis-full">At their own pace, apart from the date</p>
          </div>
        </>
      )}
    </Panel>
  );
}
