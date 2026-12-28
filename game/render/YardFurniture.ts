/**
 * Draws what stands in the yards and round towers of homes, see yardPlan.ts and towerLawn.ts, in the container of the ground: below every building, car and shadow. Paving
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
import { streetOf } from './streetSides';
import { towerForms } from './towerForms';
import type { Turn } from './turn';
import { boundsKey, isBuildingVisible, type VisibleTileBounds } from './viewportCulling';
import { drawYardProp } from './visuals/polygon/faceTexture';
import { isHomeFlipped } from './visuals/polygon/homes';
import { groundPaint } from './visuals/polygon/lightPicture';
import { planTowerLawn, towerWays } from './visuals/polygon/towerLawn';
import { planYard, yardSeen, type Beyond, type YardFlat, type YardPlan } from './visuals/polygon/yardPlan';
import { isHomeTower, zoneLookOf } from './visuals/polygon/zoneBuildings';

/** Still a shape and not grit when the city is small. */
const STAYS = /^(hedge|wire|tree|pool|beds|car|container|lorry|silo|tank|crates|pipes|dead-tree)/;
/** The rest comes in between these zooms, in steps, because every step draws all yards in view again. */
const SMALL_FADE = { from: 0.5, to: 0.75, steps: 3 } as const;

/** `standing`: the things of each of the `tiles`, which are those of the yard and what a tower of homes has on its lawn. */
interface Entry { flats: Graphics; standing: Graphics[]; tiles: TileCoord[]; plan: YardPlan; planned: string; drawn: string }

/** A tower of homes stands in a garden, on the tiles that count as built. */
const hasLawn = ({ type, density, structureRect }: Pick<Building, 'type' | 'density' | 'structureRect'>): boolean => isHomeTower({ type, density, ...structureRect });

function waysOf(building: Building, isFlipped: boolean, city: CityView, turn: Turn): YardFlat[] {
  const rect = turn.rect(building.structureRect);
  return towerWays(rect.w, rect.h, isFlipped, streetOf(city, rect, building.frontage))
    .map((way) => ({ ...way, points: way.points.map(([x, y]) => [rect.x + x, rect.y + y]) }));
}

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
    const now = [revision, city.getTerrainRevision(), boundsKey(area), smallAlpha, hidden].join();
    if (now === this.last) return;
    this.last = now;

    const core = coreOf(city);
    const turn = turnOf(city);
    const beyondAt = beyondIn(core);
    const seen = new Set<number>();
    const forms = towerForms(city);
    for (const building of city.getMap().getBuildings().iterBuildings()) {
      const { id, footprint, structureRect } = building;
      if (hidden || (footprint.length === structureRect.w * structureRect.h && !hasLawn(building)) || (area && !isBuildingVisible(footprint, area))) continue;
      seen.add(id);
      this.sync(core.getMap().getBuildings().getBuilding(id)!, forms.get(id), city, core, turn, beyondAt, smallAlpha);
    }
    for (const [id, entry] of this.entries) {
      if (seen.has(id)) continue;
      destroyEntry(entry);
      this.entries.delete(id);
    }
  }

  private sync(building: Building, form: number | undefined, city: CityView, core: World, turn: Turn, beyondAt: ReturnType<typeof beyondIn>, smallAlpha: number): void {
    const { type, level, abandoned, structureRect, footprint, frontage } = building;
    const yard = footprint.filter((cell) => !contains(structureRect, cell));
    const isTower = hasLawn(building);
    const isFlipped = isTower && isHomeFlipped(zoneLookOf({ ...building, form }));
    const cells = isTower ? footprint : yard;
    const round = cells.flatMap(({ x, y }) => [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => beyondAt(x + dx, y + dy))));
    const planned = [type, level, abandoned, isTower, isFlipped, frontage, ...Object.values(structureRect), ...cells.map(({ x, y }) => `${x}:${y}`), ...round].join();
    let entry = this.entries.get(building.id);
    if (entry?.planned !== planned) {
      if (entry) destroyEntry(entry);
      const plan = planYard({ type, level, abandoned }, yard, beyondAt);
      const tiles = [...yard];
      if (isTower) {
        const lawn = planTowerLawn(building, isFlipped, beyondAt);
        plan.flats.push(...lawn.flats);
        plan.things.push(...lawn.things.map((thing) => ({ ...thing, cell: thing.cell + yard.length })));
        tiles.push(...lawn.cells);
      }
      entry = { flats: this.ground.addChild(new Graphics()), standing: tiles.map(() => this.things.addChild(new Graphics())), tiles, plan, planned, drawn: '' };
      this.entries.set(building.id, entry);
    }
    const height = core.getTerrain().getRenderHeight(cells[0].x, cells[0].y);
    const drawn = [turn.direction, height, smallAlpha].join();
    if (entry.drawn === drawn) return;
    entry.drawn = drawn;
    this.draw(entry, isTower ? waysOf(building, isFlipped, city, turn) : [], turn, height, smallAlpha);
    entry.flats.zIndex = Math.max(...cells.map((cell) => { const { x, y } = turn.tile(cell); return computeTerrainZIndex(height, x, y); })) + 0.6;
  }

  /** `ways` are in tiles of the picture already. */
  private draw({ flats: ground, standing, tiles, plan }: Entry, ways: readonly YardFlat[], turn: Turn, height: number, smallAlpha: number): void {
    const { flats, things } = yardSeen(plan, turn);
    const at = (x: number, y: number) => tileToScreenWithHeight({ x, y }, height);
    for (const gfx of [ground, ...standing]) {
      gfx.clear();
      // Pixi stops batching a context at 200 points.
      gfx.context.batchMode = 'batch';
    }
    for (const { points, color, alpha } of [...flats, ...ways]) ground.poly(points.flatMap(([x, y]) => { const p = at(x, y); return [p.x, p.y]; })).fill({ ...groundPaint(color), alpha });
    for (const { prop, x, y, cell } of things) {
      const alpha = STAYS.test(prop) ? 1 : smallAlpha;
      if (alpha === 0) continue;
      const { context } = standing[cell];
      context.setFillStyle({ alpha });
      drawYardProp(context, prop, at(x, y));
    }
    for (const [i, tile] of tiles.entries()) {
      const { x, y } = turn.tile(tile);
      standing[i].zIndex = x + y;
    }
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
