// SightsPanel: what is worth seeing in this city, and in grey what it could still have.

import { useState } from 'react';
import type { World } from '@/game/core/World';
import { SIGHTS, sightsOf } from '@/game/render/sights';
import type { TileCoord } from '@/game/types/coordinates';
import { SIGHT_GROUPS, SIGHT_TEXT } from '@/app/hooks/sightText';
import { SightPicture } from './SightPicture';
import { BUTTON, Panel } from './ui';

export function SightsPanel({ world, className, onShow, onClose }: { world: World; className: string; onShow: (tile: TileCoord) => void; onClose: () => void }) {
  // Of the moment it opens: a list that changes under the pointer would be of no more use.
  const [found] = useState(() => sightsOf(world));
  return (
    <Panel title="Sights" note={`${found.size} of ${SIGHTS.length} in this city`} className={className} onClose={onClose}>
      {SIGHT_GROUPS.map(({ name, note, height, sights }) => (
        <section key={name} aria-label={name} className="mt-3 first:mt-0">
          <h3 className="font-bold">{name}</h3>
          {note && <p className="text-[12px] text-dim">{note}</p>}
          <ul className="mt-1.5 grid grid-cols-[repeat(auto-fill,minmax(96px,1fr))] items-start gap-1.5 text-center text-[12px]">
            {sights.map((sight) => {
              const tile = found.get(sight);
              const text = SIGHT_TEXT[sight];
              return (
                <li key={sight}>
                  {tile ? (
                    <button className={`${BUTTON} flex w-full flex-col items-center p-1`} title="Show it on the map" onClick={() => onShow(tile)}>
                      <SightPicture sight={sight} isThere height={height} />
                      <span className="font-medium">{text.name}</span>
                    </button>
                  ) : (
                    <div className="w-full p-1 pt-[5.5px]">
                      <SightPicture sight={sight} isThere={false} height={height} />
                      <span className="block font-medium">{text.name}<span className="sr-only">, not yet:</span></span>
                      <span className="block text-dim">{text.how}</span>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </Panel>
  );
}
