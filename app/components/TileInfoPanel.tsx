// Side panel for the tile that Select clicked. CityScreen reads the tile again at every tick.

import type { TileInfo } from '@/game/engine';
import type { Direction } from '@/game/render/turn';
import { tileText } from '@/app/hooks/tileText';
import type { TileCheck } from '@/app/hooks/tileText';
import { Glyph } from './icons';
import { Panel, Row } from './ui';

const TONES = { good: 'text-good', warn: 'text-warn', plain: '' };

function Check({ label, value, passed }: TileCheck) {
  return (
    <div className="flex items-center gap-2 py-[2px]">
      {passed !== null && <Glyph name={passed ? 'yes' : 'close'} className={`size-4 ${passed ? 'text-good' : 'text-warn'}`} />}
      <span>{label}</span>
      <span className={`ml-auto ${passed === false ? 'text-warn' : ''}`}>{value}</span>
    </div>
  );
}

export function TileInfoPanel({ info, milestone, direction, className, onClose }: { info: TileInfo; milestone: number; direction: Direction; className: string; onClose: () => void }) {
  const { title, note, lines, checks, facts } = tileText(info, milestone, direction);
  return (
    <Panel title={title} note={note} className={className} onClose={onClose}>
      {lines.map(({ tone, text }) => <p key={text} className={`mb-1.5 ${TONES[tone]}`}>{text}</p>)}
      {checks && (
        <div className="mb-1.5 border-y border-line py-1.5">
          {checks.utilities.map((check) => <Check key={check.label} {...check} />)}
          <p className="mt-1.5 text-[12px] text-dim">{checks.servicesHeading}</p>
          {checks.services.map((check) => <Check key={check.label} {...check} />)}
          <div className="mt-1.5"><Check {...checks.landValue} /></div>
        </div>
      )}
      {facts.map(({ label, value }) => <Row key={label} label={label}>{value}</Row>)}
    </Panel>
  );
}
