// LandPanel: the city with the land on its four sides, one of which the player can open.

import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { landBeside, newLandIn, TRACT_DEPTH } from '@/game/core/openLand';
import type { Side } from '@/game/core/openLand';
import type { World } from '@/game/core/World';
import { currentLand } from '@/game/core/worldStore';
import { cityPicture, landPicture } from '@/game/render/mapPicture';
import type { Direction } from '@/game/render/turn';
import { chooseText, cornerOf, tractText } from '@/app/hooks/landText';
import { TileCanvas } from './TileCanvas';
import { BUTTON, GO, Panel } from './ui';

/** Tiles between the city and the land beside it. */
const GAP = 2;
/** So that the button can say that it was pressed: making the larger city holds up the page for a moment. */
const BEFORE_OPENING_MS = 50;

/** Not at every tick: the land around has to be made from the seed each time. */
const look = (world: World) => landBeside(world, currentLand()).map((tract) => ({ ...tract, picture: landPicture(tract.heights) }));

export function LandPanel({ world, direction, failed, className, onOpen, onClose }: {
  world: World;
  /** The picture is seen from the same side as the map, so left is left on both. */
  direction: Direction;
  /** The larger city did not fit into the storage a moment ago. */
  failed: boolean;
  className: string;
  onOpen: (side: Side) => void;
  onClose: () => void;
}) {
  const [tracts, setTracts] = useState(() => look(world));
  const [city] = useState(() => cityPicture(world));
  const [side, setSide] = useState<Side | null>(null);
  const [opening, setOpening] = useState(false);
  const ref = useRef<HTMLElement>(null);
  // The button that led here is gone.
  useEffect(() => ref.current?.focus(), []);

  const size = world.getMap().getWidth();
  const chosen = tracts.find((tract) => tract.side === side);
  const canOpen = chosen?.closed === null;
  const openNow = useEffectEvent(() => {
    // A harbour can have been built since.
    if (side !== null && landBeside(world, currentLand(), [side])[0]?.closed === null) return onOpen(side);
    setTracts(look(world));
    setOpening(false);
  });
  useEffect(() => {
    if (!opening) return;
    const timer = setTimeout(openNow, BEFORE_OPENING_MS);
    return () => clearTimeout(timer);
  }, [opening]);

  /** All around, with room for the outlines. */
  const whole = size + 2 * (TRACT_DEPTH + GAP);
  const share = (tiles: number) => `${(100 * tiles) / whole}%`;
  /** Where a rectangle of tiles lies on the picture, counted from the first tile of the city. */
  const place = ({ x, y, w, h }: { x: number; y: number; w: number; h: number }) => ({ left: share(x + TRACT_DEPTH + GAP), top: share(y + TRACT_DEPTH + GAP), width: share(w), height: share(h) });
  const beside = (tract: Side) => {
    const { x, y, w, h } = newLandIn(tract, tract === 'east' || tract === 'west' ? size + TRACT_DEPTH : size, tract === 'north' || tract === 'south' ? size + TRACT_DEPTH : size);
    return place({ x: tract === 'west' ? -w - GAP : tract === 'east' ? x + GAP : x, y: tract === 'north' ? -h - GAP : tract === 'south' ? y + GAP : y, w, h });
  };

  return (
    <Panel
      ref={ref}
      title="New land"
      note="You can open one side only. It is free."
      className={className}
      foot={
        <>
          <p role="status" className="text-center text-[14px] font-medium">{chosen ? tractText(chosen) : chooseText(tracts)}</p>
          {failed && <p role="alert" className="mt-1 text-center font-medium text-bad">The larger city does not fit into the storage of this browser, so your city is as it was. Delete another city, then try again.</p>}
          <div className="mt-2 grid grid-cols-2 gap-2">
            <button className={`${BUTTON} ${GO} h-11 aria-disabled:cursor-default aria-disabled:opacity-50`} aria-disabled={!canOpen} onClick={() => setOpening(canOpen)}>{opening ? 'Opening...' : 'Open'}</button>
            <button className={`${BUTTON} h-11`} onClick={onClose}>Back</button>
          </div>
        </>
      }
    >
      {/* The corners of the square inside are empty, and would be room to scroll to. */}
      <div className="relative mx-auto aspect-[2/1] w-full overflow-clip low-beside:w-3/5 drop-shadow-[0_3px_0_var(--color-rim)]">
        <div
          role="group"
          aria-label="Sides"
          className="absolute top-1/2 left-1/2 aspect-square"
          // As MapPicture, and as wide as the four outer ends of the land together: a cross, not the whole diamond.
          style={{ width: `${(100 * Math.SQRT2 * whole) / (2 * (size + TRACT_DEPTH + 2 * GAP))}%`, transform: `translate(-50%, -50%) scaleY(0.5) rotate(${45 + 90 * direction}deg)` }}
        >
          <TileCanvas aria-hidden rgba={city} width={size} className="absolute" style={place({ x: 0, y: 0, w: size, h: size })} />
          {tracts.map((tract) => (
            <button
              key={tract.side}
              aria-pressed={tract.side === side}
              aria-label={`${cornerOf(tract.side, direction)}: ${tractText(tract)}`}
              // The paper below, or the shadow would show through pale land. A choice has a ring, because the outline is that of the focus.
              className={`group absolute cursor-pointer touch-manipulation bg-panel aria-pressed:z-1 aria-pressed:ring-4 ${tract.closed === null ? 'ring-on' : 'ring-warn'}`}
              style={beside(tract.side)}
              onClick={() => setSide(tract.side)}
            >
              <TileCanvas
                aria-hidden
                rgba={tract.picture}
                width={tract.heights[0].length - 1}
                className={`size-full ${tract.closed === null ? 'opacity-45 group-hover:opacity-70 group-aria-pressed:opacity-100' : 'opacity-30 grayscale'}`}
              />
            </button>
          ))}
        </div>
      </div>
    </Panel>
  );
}
