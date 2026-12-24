/**
 * What is seen of a building that is put up, grows or is pulled down: it rises out of a little dust, or leaves some.
 *
 * Only for the eye. Core, the save and picking have the finished building from the first moment, so nothing waits for this.
 * It runs by the frame clock, also while the game is paused. Pure: whoever draws a building gives a function that sizes it.
 */

import type { Rect } from '../../core/buildingFootprint';
import type { TileCoord, ScreenCoord } from '../../types/coordinates';
import { hash01 } from '../visuals/polygon/buildingKit';
import { fracToLocal } from '../visuals/polygon/massingGeometry';
import type { PickTarget } from '../buildingPick';
import type { DepthOrder } from '../depthOrder';
import type { Puff } from './chimneySmoke';
import { clamp01 } from './quadWriter';

/** Its light side and its shaded one. */
export const DUST_SWATCHES: readonly number[] = [0xe3d5b8, 0xb8a67f];

export const RISE_SECONDS = 0.34;
/** One building starts so long after the one before it, but a crowded pass as a whole takes no longer than the second number. */
const WAVE = [0.05, 0.45] as const;
/** Of that wait, for a building that already stood there: it shows its new drawing at the old height, and must not stay flat for long. */
const STANDING_WAIT = 0.4;
/** The part of its height that a building that grew begins at is at most this, or growing deeper would not be seen. */
const HIGHEST_START = 0.8;
/** Smoke comes in over so long once a new building stands. */
const FIRST_SMOKE_SECONDS = 0.8;

const DUST_SECONDS = { built: 0.6, demolished: 0.75 } as const;

/** Where a building stands, and how high its drawing reaches above the middle of its ground, in px. */
export interface Site {
  rect: Rect;
  /** Where the drawing is placed, in world px. */
  at: ScreenCoord;
  top: number;
}

/** Sizes a drawing round the middle of its ground: 1 and 1 when it stands. */
export type Resize = (width: number, height: number) => void;

export interface Dust {
  site: Site;
  kind: keyof typeof DUST_SECONDS;
  start: number;
}

/** Middle of the ground of a building, from where its drawing is placed. */
export function groundMiddle({ w, h }: Pick<Rect, 'w' | 'h'>): ScreenCoord {
  return fracToLocal(w / 2, h / 2, 0);
}

/** `from` is the part of its height that already stood there. */
export function sizeAt(age: number, from: number): { width: number; height: number } {
  if (age >= RISE_SECONDS) return { width: 1, height: 1 };
  const t = Math.max(0, age) / RISE_SECONDS - 1;
  // A little too high, and back: it lands instead of stopping.
  const height = 1 + 2.4 * t ** 3 + 1.4 * t ** 2;
  // What stood there before keeps its width.
  const narrow = 0.2 * (1 - from);
  return { width: 1 - narrow * t ** 2, height: from + (1 - from) * height };
}

/** The puffs of a cloud of dust, back to front, or none once it has settled. */
export function dustPuffs({ site: { rect, at, top }, kind }: Dust, age: number): Puff[] {
  const life = age / DUST_SECONDS[kind];
  if (life < 0 || life >= 1) return [];
  const { w, h } = rect;
  const middle = groundMiddle(rect);
  // It bursts out, hangs, and thins from its rims.
  const out = 1 - (1 - life) ** 4;
  const swell = (kind === 'built' ? 0.45 + 0.55 * out : 0.8 + 0.2 * out) * (1 - 0.45 * life ** 3);
  const opacity = 0.9 * (1 - life ** 2);
  const size = Math.sqrt(w * h);
  const random = (i: number, k: number) => hash01(rect.x, rect.y, i, k);
  /** A puff whose foot lies `spread` times as far from the middle as `foot`, and whose middle is `high` px above it. */
  const puff = (foot: ScreenCoord, spread: number, high: number, radius: number): Puff => ({
    x: at.x + middle.x + (foot.x - middle.x) * spread,
    y: at.y + middle.y + (foot.y - middle.y) * spread - high,
    radius: radius * swell,
    opacity,
    soft: false,
  });

  if (kind === 'built') {
    // Pressed out from under the two walls that face the viewer.
    const count = 2 + 3 * (w + h);
    return Array.from({ length: count }, (_, i) => {
      const along = ((i + random(i, 0)) / count) * (w + h);
      const foot = along < w ? fracToLocal(along, h, 0) : fracToLocal(w, h - (along - w), 0);
      return puff(foot, 0.7 + (0.2 + 0.25 * random(i, 1)) * out, 3 * random(i, 2) * out, (2.2 + 4.6 * random(i, 3) ** 2) * (0.6 + 0.4 * size));
    }).sort((a, b) => a.y - b.y);
  }
  // A heap where the building was, thick at once, because the building is gone at once.
  const count = 6 + 5 * w * h;
  return Array.from({ length: count }, (_, i) => {
    const angle = i * 2.4;
    const far = Math.sqrt((i + 0.5) / count);
    const foot = fracToLocal((w / 2) * (1 + 1.1 * far * Math.cos(angle)), (h / 2) * (1 + 1.1 * far * Math.sin(angle)), 0);
    const high = random(i, 0) ** 2 * Math.min(0.6 * top, 26 * size) * (1 - far ** 2);
    return puff(foot, 0.6 + 0.45 * out, high * (0.8 + 0.3 * out), (6.5 + 4.5 * random(i, 1)) * (0.4 + 0.6 * size) * (1.15 - 0.45 * far));
  }).sort((a, b) => a.y - b.y);
}

export class Construction {
  private readonly rises = new Map<Resize, { site: Site; from: number; start: number }>();
  private dusts: Dust[] = [];
  private clock = 0;
  private shown = false;

  /** Start a frame, `seconds` after the last one, before anything is built in it. If not `shown`, all of it is over at once. */
  step(seconds: number, shown: boolean): void {
    this.clock += seconds;
    this.shown = shown;
    this.dusts = shown ? this.dusts.filter(({ kind, start }) => this.clock - start < DUST_SECONDS[kind]) : [];
    for (const [resize, { from, start }] of this.rises) {
      const { width, height } = sizeAt(shown ? this.clock - start : Infinity, from);
      resize(width, height);
      if (!shown || this.clock - start >= RISE_SECONDS + FIRST_SMOKE_SECONDS) this.rises.delete(resize);
    }
  }

  /** These were built or grew. They rise one after the other, from the back of the map to the front. `before`: the `top` of what stood there. */
  build(sites: ReadonlyArray<{ site: Site; before: number; resize: Resize }>): void {
    if (!this.shown) return;
    const wait = Math.min(WAVE[0], WAVE[1] / sites.length);
    const order = [...sites].sort(({ site: { rect: a } }, { site: { rect: b } }) => a.x + a.y - b.x - b.y || a.x - b.x);
    order.forEach(({ site, before, resize }, i) => {
      const from = Math.min(HIGHEST_START, before / site.top);
      const start = this.clock + i * wait * (before > 0 ? STANDING_WAIT : 1);
      this.rises.set(resize, { site, from, start });
      const { width, height } = sizeAt(0, from);
      resize(width, height);
      this.dusts.push({ site, kind: 'built', start });
    });
  }

  demolish(site: Site): void {
    if (this.shown) this.dusts.push({ site, kind: 'demolished', start: this.clock });
  }

  /** The drawing is gone, for example because it left the view. If its turn had not come yet, no dust may rise from the empty ground. */
  forget(resize: Resize): void {
    const rise = this.rises.get(resize);
    this.rises.delete(resize);
    if (rise && rise.start > this.clock) this.dusts = this.dusts.filter(({ site, kind }) => kind !== 'built' || site !== rise.site);
  }

  /** How far the building with its corner on `tile` is in use, 0..1: 0 while a new one still rises, and what lies on its roof must wait. */
  inUse({ x, y }: TileCoord): number {
    for (const { site: { rect }, from, start } of this.rises.values()) {
      if (from === 0 && rect.x === x && rect.y === y) return clamp01((this.clock - start - RISE_SECONDS) / FIRST_SMOKE_SECONDS);
    }
    return 1;
  }

  isActive(): boolean {
    return this.rises.size > 0 || this.dusts.length > 0;
  }

  /** The dust in the air. */
  clouds(): readonly Dust[] {
    return this.dusts;
  }

  puffsOf(dust: Dust): Puff[] {
    return dustPuffs(dust, this.clock - dust.start);
  }
}

/**
 * The z-index that each cloud needs: just in front of its own building. Those that nothing in `buildings` comes between
 * share one, because every z-index costs a mesh and a whole quarter can be pulled down at once.
 */
export function dustZIndices(dusts: readonly Dust[], depth: DepthOrder, buildings: readonly PickTarget[]): Map<Dust, number> {
  const own = ({ site: { rect: { x, y, w, h } } }: Dust) => depth.zIndexAt(x + w - 1, y + h - 1) + 0.5;
  const found = new Map<Dust, number>();
  let shared = Infinity;
  for (const dust of [...dusts].sort((a, b) => own(b) - own(a))) {
    const { rect, at } = dust.site;
    const z = own(dust);
    const middle = groundMiddle(rect);
    const [wide, high] = [middle.y * 2.4 + 12, middle.y + 45 * Math.sqrt(rect.w * rect.h)];
    const covers = ({ z: front, at: place, silhouette: s }: PickTarget) =>
      front > z && front < shared
      && Math.abs(place.x + (s.minX + s.maxX) / 2 - at.x - middle.x) < wide + (s.maxX - s.minX) / 2
      && place.y + s.maxY > at.y + middle.y - high && place.y + s.minY < at.y + middle.y * 2.4 + 12;
    if (shared === Infinity || buildings.some(covers)) shared = z;
    found.set(dust, shared);
  }
  return found;
}
