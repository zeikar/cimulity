/**
 * What is seen of a building that is put up, grows or is pulled down: scaffolding goes up out of a little dust, the building
 * rises in it, and it comes down again; or a cloud of dust is left.
 *
 * Only for the eye. Core, the save and picking have the finished building from the first moment, so nothing waits for this.
 * It runs by the frame clock, also while the game is paused. Pure: whoever draws a building gives a function that sizes it.
 */

import type { GraphicsContext } from 'pixi.js';
import type { Rect } from '../../core/buildingFootprint';
import type { TileCoord, ScreenCoord } from '../../types/coordinates';
import { hash01, type Mass } from '../visuals/polygon/buildingKit';
import { fracToLocal } from '../visuals/polygon/massingGeometry';
import { silhouetteOf, type PickTarget, type Silhouette } from '../buildingPick';
import type { DepthOrder } from '../depthOrder';
import type { Puff } from './chimneySmoke';
import { clamp01 } from './quadWriter';
import { SCAFFOLD_DOWN, SCAFFOLD_UP, liftsRound, type Lift } from './scaffold';

/** Its light side and its shaded one. */
export const DUST_SWATCHES: readonly number[] = [0xeadbc2, 0xc9b394];

/** [height in px, seconds]: a small home, and a tower; higher ones take no longer. */
const SMALLEST = [19, 0.8] as const;
const TALLEST = [162, 2] as const;
/** A landmark is built once in the life of a city, and to be looked at. */
const LANDMARK_SECONDS = 4.5;
/**
 * One building starts so long after the one before it, but a crowded pass as a whole takes no longer than the second number.
 * With the time of the tallest that must stay below the 2.7 s from one growth pass to the next at three times the speed.
 */
const WAVE = [0.05, 0.45] as const;
/** The part of its height at which a new building comes into sight. */
const NEW_HEIGHT = 0.4;
/** Smoke comes in over this time once the building stands. */
const FIRST_SMOKE_SECONDS = 0.8;

const DUST_SECONDS = { built: 0.6, demolished: 0.75 } as const;

/** Where a building stands, how it is drawn, and how high the drawing reaches above the middle of its ground, in px. */
export interface Site {
  rect: Rect;
  /** Where the drawing is placed, in world px. */
  at: ScreenCoord;
  top: number;
  masses: readonly Mass[];
  /** The lowest first. */
  drawings: readonly GraphicsContext[];
  silhouette: Silhouette;
  isLandmark?: boolean;
}

/** Gives a drawing a part of its height, and an opacity. */
export type Resize = (height: number, opacity: number) => void;

/** One building under construction. */
export interface Work {
  site: Site;
  /** What stood there: seen until the scaffolding is up. Their drawings belong to this work, and `ScaffoldRenderer` destroys them. */
  before: readonly Site[];
  /** The shape of all that together, or of the bare ground, from where the new drawing is placed. */
  standIn: Silhouette;
  /** None round what lies flat, like a park. */
  lifts: readonly Lift[];
  start: number;
  seconds: number;
}

export interface Dust {
  site: Site;
  kind: keyof typeof DUST_SECONDS;
  start: number;
}

/** Middle of the ground of a building, from where its drawing is placed. */
export function groundMiddle({ w, h }: Pick<Rect, 'w' | 'h'>): ScreenCoord {
  return fracToLocal(w / 2, h / 2, 0);
}

export function buildSeconds(top: number): number {
  return SMALLEST[1] + (TALLEST[1] - SMALLEST[1]) * clamp01((top - SMALLEST[0]) / (TALLEST[0] - SMALLEST[0]));
}

/**
 * How a building is drawn after the part `t` of its time: not at all until the scaffolding is up, and then from the height of
 * what stood there before. A new one fades in, because any flatter than `NEW_HEIGHT` its walls would lie on the ground.
 */
export function lookAt(t: number, { site, before }: Pick<Work, 'site' | 'before'>): { height: number; opacity: number } {
  const isNew = before.length === 0;
  const from = isNew ? NEW_HEIGHT : Math.min(1, Math.max(...before.map(({ top }) => top)) / site.top);
  const x = clamp01((t - SCAFFOLD_UP) / (SCAFFOLD_DOWN - SCAFFOLD_UP));
  return {
    height: isNew && x === 0 ? 0 : from + (1 - from) * x * x * (3 - 2 * x),
    opacity: isNew ? clamp01(4 * x) : t < SCAFFOLD_UP ? 0 : 1,
  };
}

function standInFor({ rect: { w, h }, at }: Site, before: readonly Site[]): Silhouette {
  if (before.length === 0) return silhouetteOf([{ points: [fracToLocal(0, 0, 0), fracToLocal(w, 0, 0), fracToLocal(w, h, 0), fracToLocal(0, h, 0)] }]);
  return silhouetteOf(before.flatMap(({ silhouette, at: old }) => silhouette.shapes.map((shape) => (
    { ...shape, points: shape.points.map(({ x, y }) => ({ x: x + old.x - at.x, y: y + old.y - at.y })) }
  ))));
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
  const opacity = (kind === 'built' ? 0.75 : 0.9) * (1 - life ** 2);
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
  private readonly works = new Map<Resize, Work>();
  private dusts: Dust[] = [];
  private clock = 0;
  private shown = false;

  /** Start a frame, `seconds` after the last one, before anything is built in it. If not `shown`, all of it is over at once. */
  step(seconds: number, shown: boolean): void {
    this.clock += seconds;
    this.shown = shown;
    this.dusts = shown ? this.dusts.filter(({ kind, start }) => this.clock - start < DUST_SECONDS[kind]) : [];
    for (const [resize, work] of this.works) {
      if (shown) this.size(resize, work);
      else resize(1, 1);
    }
    // Not one after the other: whenever a drawing is taken away, Pixi collects the whole stage again.
    if (!shown || [...this.works.values()].every((work) => this.isOver(work))) this.works.clear();
  }

  private size(resize: Resize, work: Work): void {
    const { height, opacity } = lookAt(this.progress(work), work);
    resize(height, opacity);
  }

  private isOver({ start, seconds }: Work): boolean {
    return this.clock - start >= seconds + FIRST_SMOKE_SECONDS;
  }

  /** These were built or grew. Work begins on one after the other, from the back of the map to the front. `before`: what stood there. */
  build(sites: ReadonlyArray<{ site: Site; before: readonly Site[]; resize: Resize }>): void {
    if (!this.shown || sites.length === 0) return;
    // Pixi collects the stage again now anyway.
    for (const [resize, work] of this.works) if (this.isOver(work)) this.works.delete(resize);
    const wait = Math.min(WAVE[0], WAVE[1] / sites.length);
    const order = [...sites].sort(({ site: { rect: a } }, { site: { rect: b } }) => a.x + a.y - b.x - b.y || a.x - b.x);
    order.forEach(({ site, before, resize }, i) => {
      const work = {
        site, before, standIn: standInFor(site, before), lifts: liftsRound(site.masses), start: this.clock + i * wait, seconds: site.isLandmark ? LANDMARK_SECONDS : buildSeconds(site.top),
      };
      this.works.set(resize, work);
      this.size(resize, work);
      this.dusts.push({ site, kind: 'built', start: work.start });
    });
  }

  demolish(site: Site): void {
    if (this.shown) this.dusts.push({ site, kind: 'demolished', start: this.clock });
  }

  /** The drawing is gone, for example because it left the view. If its turn had not come yet, no dust may rise from the empty ground. */
  forget(resize: Resize): void {
    const work = this.works.get(resize);
    this.works.delete(resize);
    if (work && work.start > this.clock) this.dusts = this.dusts.filter(({ site, kind }) => kind !== 'built' || site !== work.site);
  }

  /** Whether this sets the height and opacity of the drawing in every frame. */
  isBuilding(resize: Resize): boolean {
    return this.works.has(resize);
  }

  /** What to outline instead of a drawing as long as one can see through it, or null. */
  standIn(resize: Resize): Silhouette | null {
    const work = this.works.get(resize);
    return work !== undefined && lookAt(this.progress(work), work).opacity < 1 ? work.standIn : null;
  }

  /** How far the building with its corner on `tile` is in use, 0..1: 0 while work goes on there, and what lies on its roof must wait. */
  inUse({ x, y }: TileCoord): number {
    for (const { site: { rect }, start, seconds } of this.works.values()) {
      if (rect.x === x && rect.y === y) return clamp01((this.clock - start - seconds) / FIRST_SMOKE_SECONDS);
    }
    return 1;
  }

  isActive(): boolean {
    return this.works.size > 0 || this.dusts.length > 0;
  }

  /** What is being built, or was a moment ago. */
  underWay(): Iterable<Work> {
    return this.works.values();
  }

  /** The part of its time that has gone: below 0 before its turn, above 1 once it is done. */
  progress({ start, seconds }: Work): number {
    return (this.clock - start) / seconds;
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
