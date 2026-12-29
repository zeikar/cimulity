import type { TickUpdate } from '@/game/engine';
import type { DataView } from '@/game/render/dataView';
import { formatNumber, percentDown } from '@/app/hooks/toolInfo';
import { DATA_VIEW_LABELS } from './DataViewPanel';
import { Glyph } from './icons';
import type { GlyphName } from './icons';
import { BUTTON, GO, ON } from './ui';

const BAR_BUTTON = `${BUTTON} flex h-11 min-w-11 items-center justify-center gap-1.5 max-[21.25rem]:min-w-10 sm:max-[48rem]:min-w-10 lg:h-9`;
const SPEEDS = [1, 2, 3] as const;
type Speed = (typeof SPEEDS)[number];

const percent = (share: number) => `${Math.round(share * 100)}%`;

/** On a phone the bar has two rows: `order` moves the clock into the first and the rest into the second, and Tab keeps the order of the page. */
function Figure({ label, glyph, value, below, className, button }: { label: string; glyph?: GlyphName; value: string; below: React.ReactNode; className: string; button?: React.ComponentProps<'button'> }) {
  const look = `items-center gap-1.5 whitespace-nowrap min-[55rem]:gap-2 ${className}`;
  const content = (
    <>
      {glyph && <span className={`text-dim ${button ? 'max-[24.375rem]:hidden' : 'max-[25rem]:hidden'}`}><Glyph name={glyph} /></span>}
      <span>
        <strong className="block">{value}</strong>
        <span className="block text-[12px] text-dim">{below}</span>
      </span>
    </>
  );
  // The name of a button replaces its text for a screen reader, so it holds the value too.
  if (button) return <button {...button} aria-label={`${label} ${value}`} className={`-mx-1 h-11 min-w-11 cursor-pointer rounded-lg px-1 text-left hover:bg-button-hover ${look}`}>{content}</button>;
  return <div role="group" aria-label={label} className={look}>{content}</div>;
}

function Meter({ letter, value, color }: { letter: string; value: number; color: string }) {
  return (
    <span className="flex items-end gap-1 text-[12px] leading-none">
      {letter}
      <span className="flex h-6 w-3 items-end overflow-hidden rounded-[3px] border-[1.5px] border-edge bg-well">
        <span className={`box-content w-full border-t-[1.5px] border-edge ${color}`} style={{ height: `${value * 100}%` }} />
      </span>
    </span>
  );
}

export interface TopBarProps {
  sim: TickUpdate;
  tier: string;
  netFlow: number;
  paused: boolean;
  speedMultiplier: Speed;
  muted: boolean;
  /** The panel that is showing; tile info, the sights and new land have no button here. */
  panel: 'tile' | 'data' | 'stats' | 'sights' | 'land' | null;
  dataView: DataView;
  onPauseToggle: () => void;
  onSpeedChange: (speed: Speed) => void;
  onMuteToggle: () => void;
  onPanel: (panel: 'data' | 'stats') => void;
  onMenu: () => void;
}

export function TopBar({ sim, tier, netFlow, paused, speedMultiplier, muted, panel, dataView, onPauseToggle, onSpeedChange, onMuteToggle, onPanel, onMenu }: TopBarProps) {
  const { residential, commercial, industrial } = sim.demand;
  // Paused, no speed is running: the frame marks the one that Play goes on with.
  const chosenSpeed = paused ? 'border-on! font-bold' : ON;
  const overlay = dataView === 'none' ? '' : `: ${DATA_VIEW_LABELS[dataView]}`;
  const panelButton = (name: string, glyph: GlyphName, on: boolean, title: string, onClick: () => void, aria: React.AriaAttributes = {}, suffix = '', width = '') => (
    <button className={`${BAR_BUTTON} xl:px-2.5 ${width} ${on ? ON : ''}`} title={title} aria-label={name + suffix} onClick={onClick} {...aria}>
      <Glyph name={glyph} />
      <span className="max-xl:hidden">{name}{suffix}</span>
    </button>
  );
  return (
    <header className="pointer-events-auto flex min-h-24 shrink-0 flex-wrap content-center items-center justify-between sheet gap-x-2.5 px-1.5 max-[21.25rem]:gap-x-2 max-[18rem]:gap-x-1 sm:h-12 sm:min-h-0 sm:flex-nowrap sm:gap-x-1.5 min-[48rem]:gap-x-2.5 min-[48rem]:px-2 min-[55rem]:gap-x-5">
      <Figure label="Population" glyph="people" value={formatNumber(sim.population)} below={tier} className="order-1 flex" />
      <Figure
        label="Money"
        glyph="money"
        value={formatNumber(sim.money)}
        below={<span className={netFlow < 0 ? 'font-medium text-bad' : ''}>{netFlow > 0 && '+'}{formatNumber(netFlow)}/mo</span>}
        className="order-1 flex"
      />
      <div role="img" aria-label={`Demand: residential ${percent(residential)}, commercial ${percent(commercial)}, industrial ${percent(industrial)}`} className="order-3 flex gap-1.5 sm:order-1">
        <Meter letter="R" value={residential} color="bg-zone-r" />
        <Meter letter="C" value={commercial} color="bg-zone-c" />
        <Meter letter="I" value={industrial} color="bg-zone-i" />
      </div>
      <Figure
        label="Happiness"
        glyph={sim.happiness < 0.5 ? 'unhappy' : 'happy'}
        value={percentDown(sim.happiness)}
        below="happy"
        className="order-3 flex sm:order-1"
        button={{ title: 'Happiness: what it is made of', 'aria-expanded': panel === 'stats', onClick: () => onPanel('stats') }}
      />
      {/* On a phone it takes only what the others leave: if all of them asked for their width, a rich Metropolis would wrap the row out of the bar. */}
      <Figure label="Date" value={`Year ${sim.date.year}`} below={`Month ${sim.date.month}`} className="order-1 flex max-sm:min-w-0 max-sm:flex-1 max-sm:justify-center max-sm:overflow-hidden sm:ml-auto sm:hidden min-[45rem]:flex" />
      <div className="order-1 flex gap-1 sm:max-[45rem]:ml-auto">
        <button className={`${BAR_BUTTON} ${paused ? GO : ''}`} title={paused ? 'Play (Space)' : 'Pause (Space)'} aria-label={paused ? 'Play' : 'Pause'} onClick={onPauseToggle}>
          <Glyph name={paused ? 'play' : 'pause'} />
        </button>
        {/* While paused it starts time at the speed it shows; the next speed would be one that the player cannot see. */}
        <button className={`${BAR_BUTTON} ${chosenSpeed} lg:hidden`} title="Speed (1, 2, 3)" aria-label={`Speed ${speedMultiplier}x`} onClick={() => onSpeedChange(paused ? speedMultiplier : (((speedMultiplier % 3) + 1) as Speed))}>
          {speedMultiplier}x
        </button>
        {SPEEDS.map((speed) => (
          <button
            key={speed}
            className={`${BAR_BUTTON} max-lg:hidden ${speed === speedMultiplier ? chosenSpeed : ''}`}
            title={`${speed}x (${speed})`}
            aria-label={`Speed ${speed}x`}
            aria-pressed={speed === speedMultiplier && !paused}
            onClick={() => onSpeedChange(speed)}
          >
            {speed}x
          </button>
        ))}
      </div>
      <i className="order-2 h-1 basis-full sm:hidden" />
      <div className="order-4 flex gap-1">
        {/* Always as wide as "Data: Land value", so that choosing a view pushes nothing. */}
        {panelButton('Data', 'data', panel === 'data' || dataView !== 'none', 'Data: colour the map, hold a season', () => onPanel('data'), { 'aria-expanded': panel === 'data' }, overlay, 'xl:min-w-39')}
        {panelButton('Stats', 'stats', panel === 'stats', 'Stats: numbers and charts', () => onPanel('stats'), { 'aria-expanded': panel === 'stats' })}
        {/* The label stays "Mute" in both states: with "Unmute", a screen reader would say "Unmute, pressed". */}
        {panelButton('Mute', muted ? 'muted' : 'sound', muted, muted ? 'Turn sound on (M)' : 'Turn sound off (M)', onMuteToggle, { 'aria-pressed': muted })}
        {panelButton('Menu', 'menu', false, 'Save and go to the menu', onMenu)}
      </div>
    </header>
  );
}
