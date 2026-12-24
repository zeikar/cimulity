/**
 * Draws what stands in the yards, see yardPlan.ts, in the container of the ground: below every building, car and shadow. Paving
 * and beds lie on their tiles, one Graphics per lot. The things stand above all ground, because they rise over land behind them
 * that can be higher, and over the paving of the next lot: one Graphics per tile. They come from one picture and cost four points each.
 */

import { Container, Graphics } from 'pixi.js';
import type { Building } from '../core/Building';
import { contains } from '../core/buildingFootprint';
import { TileType } from '../core/Tile';
import type { World } from '../core/World';
import type { TileCoord } from '../types/coordinates';
import { coreOf, turnOf, type CityView } from './cityView';
import { tileToScreenWithHeight } from './IsoTransform';
import { clamp01 } from './life/quadWriter';
import { computeTerrainZIndex } from './terrain/terrainZIndex';
import type { Turn } from './turn';
import { isBuildingVisible, type VisibleTileBounds } from './viewportCulling';
import { drawYardProp } from './visuals/polygon/faceTexture';
import { planYard, yardSeen, type Beyond, type YardPlan } from './visuals/polygon/yardPlan';

/** Still a shape and not grit when the city is small. */
const STAYS = /^(hedge|wire|tree|pool|beds|car|container|lorry|silo|tank|crates|pipes|dead-tree)/;
/** The rest comes in between these zooms, in steps, because every step draws all yards in view again. */
const SMALL_FADE = { from: 0.5, to: 0.75, steps: 3 } as const;

/** `standing`: the things of each tile of the yard. */
interface Entry { flats: Graphics; standing: Graphics[]; plan: YardPlan; planned: string; drawn: string }

const beyondIn = (core: World) => (x: number, y: number): Beyond => {
  const building = core.getMap().getBuildings().getBuildingAt(x, y);
  if (building !== null) return contains(building.structureRect, { x, y }) ? 'built' : building.type;
  if (core.getStructureMap().getStructureAt(x, y) !== null) return 'built';
  return core.getMap().getTile(x, y)?.type === TileType.ROAD ? 'road' : 'open';
};

export class YardFurniture {
  /** By building id. */
  private readonly entries = new Map<number, Entry>();
  private readonly things = new Container({ sortableChildren: true, zIndex: Infinity });
  private last = '';

  constructor(private readonly ground: Container) {
    ground.addChild(this.things);
  }

  /** `revision` counts the changes of the city. `hidden`: a data view colours the ground. */
  render(city: CityView, revision: number, bounds: VisibleTileBounds | undefined, zoom: number, hidden: boolean): void {
    const { from, to, steps } = SMALL_FADE;
    const smallAlpha = Math.round(clamp01((zoom - from) / (to - from)) * steps) / steps;
    const area = bounds?.terrain;
    const now = [revision, city.getTerrainRevision(), area?.minX, area?.maxX, area?.minY, area?.maxY, smallAlpha, hidden].join();
    if (now === this.last) return;
    this.last = now;

    const core = coreOf(city);
    const turn = turnOf(city);
    const beyondAt = beyondIn(core);
    const seen = new Set<number>();
    for (const { id, footprint, structureRect } of city.getMap().getBuildings().iterBuildings()) {
      if (hidden || footprint.length === structureRect.w * structureRect.h || (area && !isBuildingVisible(footprint, area))) continue;
      seen.add(id);
      this.sync(core.getMap().getBuildings().getBuilding(id)!, core, turn, beyondAt, smallAlpha);
    }
    for (const [id, entry] of this.entries) {
      if (seen.has(id)) continue;
      destroyEntry(entry);
      this.entries.delete(id);
    }
  }

  private sync(building: Building, core: World, turn: Turn, beyondAt: ReturnType<typeof beyondIn>, smallAlpha: number): void {
    const { type, level, abandoned, structureRect } = building;
    const cells = building.footprint.filter((cell) => !contains(structureRect, cell));
    const round = cells.flatMap(({ x, y }) => [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => beyondAt(x + dx, y + dy))));
    const planned = [type, level, abandoned, ...cells.map(({ x, y }) => `${x}:${y}`), ...round].join();
    let entry = this.entries.get(building.id);
    if (entry?.planned !== planned) {
      if (entry) destroyEntry(entry);
      entry = {
        flats: this.ground.addChild(new Graphics()), standing: cells.map(() => this.things.addChild(new Graphics())),
        plan: planYard({ type, level, abandoned }, cells, beyondAt), planned, drawn: '',
      };
      this.entries.set(building.id, entry);
    }
    const height = core.getTerrain().getRenderHeight(cells[0].x, cells[0].y);
    const drawn = [turn.direction, height, smallAlpha].join();
    if (entry.drawn === drawn) return;
    entry.drawn = drawn;
    this.draw(entry, cells.map((cell) => turn.tile(cell)), turn, height, smallAlpha);
  }

  private draw({ flats: ground, standing, plan }: Entry, tiles: TileCoord[], turn: Turn, height: number, smallAlpha: number): void {
    const { flats, things } = yardSeen(plan, turn);
    const at = (x: number, y: number) => tileToScreenWithHeight({ x, y }, height);
    for (const gfx of [ground, ...standing]) {
      gfx.clear();
      // Pixi stops batching a context at 200 points.
      gfx.context.batchMode = 'batch';
    }
    for (const { points, color, alpha } of flats) ground.poly(points.flatMap(([x, y]) => { const p = at(x, y); return [p.x, p.y]; })).fill({ color, alpha });
    for (const { prop, x, y, cell } of things) {
      const alpha = STAYS.test(prop) ? 1 : smallAlpha;
      if (alpha === 0) continue;
      const { context } = standing[cell];
      context.setFillStyle({ alpha });
      drawYardProp(context, prop, at(x, y));
    }
    ground.zIndex = Math.max(...tiles.map(({ x, y }) => computeTerrainZIndex(height, x, y))) + 0.6;
    for (const [i, { x, y }] of tiles.entries()) standing[i].zIndex = x + y;
  }

  destroy(): void {
    for (const entry of this.entries.values()) destroyEntry(entry);
    this.entries.clear();
    this.things.destroy();
  }
}

function destroyEntry({ flats, standing }: Entry): void {
  for (const gfx of [flats, ...standing]) gfx.destroy();
}
