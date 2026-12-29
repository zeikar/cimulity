/**
 * Draws what stands in the yards and round towers of homes, see yardPlan.ts and towerLawn.ts, in the container of the ground: below every building, car and shadow. Paving
 * and beds lie on their tiles, one Graphics per lot. The things stand above all ground, because they rise over land behind them
 * that can be higher, and over the paving of the next lot: one Graphics per tile. They come from one picture and cost four points each.
 */

import { Container, Graphics, type GraphicsContext } from 'pixi.js';
import type { Building } from '../core/Building';
import { contains } from '../core/buildingFootprint';
import { isBuildingPowered } from '../core/PowerMap';
import { TileType } from '../core/Tile';
import type { World } from '../core/World';
import type { ScreenCoord, TileCoord } from '../types/coordinates';
import { coreOf, turnOf, type CityView } from './cityView';
import { tileToScreenWithHeight } from './IsoTransform';
import { clamp01 } from './life/quadWriter';
import { computeTerrainZIndex } from './terrain/terrainZIndex';
import { streetOf } from './streetSides';
import { towerForms } from './towerForms';
import type { Turn } from './turn';
import { boundsKey, isBuildingVisible, type VisibleTileBounds } from './viewportCulling';
import { circle } from './visuals/polygon/buildingKit';
import { drawYardProp, getLampGlowTexture } from './visuals/polygon/faceTexture';
import { isHomeFlipped } from './visuals/polygon/homes';
import { byLamp, groundPaint } from './visuals/polygon/lightPicture';
import { SHADOW_Z } from './visuals/polygon/paintKit';
import { planTowerLawn, towerWays } from './visuals/polygon/towerLawn';
import { planYard, yardSeen, type Beyond, type SeenYard, type YardFlat, type YardPlan } from './visuals/polygon/yardPlan';
import { isHomeTower, zoneLookOf } from './visuals/polygon/zoneBuildings';
import { LAMPLIGHT } from './visuals/style/daylight';
import { LAMP_STRING } from './visuals/style/yardColors';

/** Still a shape and not grit when the city is small. */
const STAYS = /^(hedge|wire|tree|pool|beds|car|container|lorry|silo|tank|crates|pipes|dead-tree|stall|fountain|flowerbed|glasshouse|solar|pond|yew)/;
/** The rest comes in between these zooms, in steps, because every step draws all yards in view again. */
const SMALL_FADE = { from: 0.5, to: 0.75, steps: 3 } as const;

/** The light of a string of lamps in px: on the ground, and round the bulbs so far above it. `share`: of the light of a street lamp, or the bulbs would drown in it. */
const POOL = { w: 92, h: 46, up: 0, share: 0.5 } as const;
const HALO = { w: 36, h: 18, up: 7, share: 0.45 } as const;

type Thing = SeenYard['things'][number];

/** `standing`: the things of each of the `tiles`, which are those of the yard and what a tower of homes has on its lawn. `lights`: for lamps among them. */
interface Entry { flats: Graphics; standing: Graphics[]; lights: Graphics | null; tiles: TileCoord[]; plan: YardPlan; planned: string; drawn: string }

/** A tower of homes stands in a garden, on the tiles that count as built. */
const hasLawn = ({ type, density, structureRect }: Pick<Building, 'type' | 'density' | 'structureRect'>): boolean => isHomeTower({ type, density, ...structureRect });

const hasBulbs = ({ prop }: { prop: string }): boolean => prop.startsWith('lamps');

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

  /** `buildings`: the light of lamps lies there, below all else, because the ground turns blue at night. */
  constructor(private readonly ground: Container, private readonly buildings: Container) {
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
    const isFlipped = isTower && isHomeFlipped(zoneLookOf({ ...building, turn: turnOf(core), form }));
    const cells = isTower ? footprint : yard;
    const round = cells.flatMap(({ x, y }) => [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => beyondAt(x + dx, y + dy))));
    const planned = [type, level, abandoned, isTower, isFlipped, frontage, ...Object.values(structureRect), ...cells.map(({ x, y }) => `${x}:${y}`), ...round].join();
    let entry = this.entries.get(building.id);
    if (entry?.planned !== planned) {
      if (entry) destroyEntry(entry);
      const plan = planYard({ type, level, abandoned }, yard, beyondAt, core.getOrigin());
      const tiles = [...yard];
      if (isTower) {
        const lawn = planTowerLawn(building, isFlipped, beyondAt, core.getOrigin());
        plan.flats.push(...lawn.flats);
        plan.things.push(...lawn.things.map((thing) => ({ ...thing, cell: thing.cell + yard.length })));
        tiles.push(...lawn.cells);
      }
      entry = { flats: this.ground.addChild(new Graphics()), standing: tiles.map(() => this.things.addChild(new Graphics())), lights: plan.things.some(hasBulbs) ? this.buildings.addChild(new Graphics({ zIndex: SHADOW_Z + 2 })) : null, tiles, plan, planned, drawn: '' };
      this.entries.set(building.id, entry);
    }
    const height = core.getTerrain().getRenderHeight(cells[0].x, cells[0].y);
    const isLit = entry.lights !== null && isBuildingPowered(building, core.getPowerMap());
    const drawn = [turn.direction, height, smallAlpha, isLit].join();
    if (entry.drawn === drawn) return;
    entry.drawn = drawn;
    this.draw(entry, isTower ? waysOf(building, isFlipped, city, turn) : [], turn, height, smallAlpha, isLit);
    entry.flats.zIndex = Math.max(...cells.map((cell) => { const { x, y } = turn.tile(cell); return computeTerrainZIndex(height, x, y); })) + 0.6;
  }

  /** `ways` are in tiles of the picture already. */
  private draw({ flats: ground, standing, lights, tiles, plan }: Entry, ways: readonly YardFlat[], turn: Turn, height: number, smallAlpha: number, isLit: boolean): void {
    const { flats, things } = yardSeen(plan, turn);
    const at = (x: number, y: number) => tileToScreenWithHeight({ x, y }, height);
    for (const gfx of [ground, ...(lights ? [lights] : []), ...standing]) {
      gfx.clear();
      // Pixi stops batching a context at 200 points.
      gfx.context.batchMode = 'batch';
    }
    for (const { points, color, alpha } of [...flats, ...ways]) ground.poly(points.flatMap(([x, y]) => { const p = at(x, y); return [p.x, p.y]; })).fill({ ...groundPaint(color), alpha });
    for (const [i, thing] of things.entries()) {
      const { prop, x, y, cell } = thing;
      const alpha = STAYS.test(prop) ? 1 : smallAlpha;
      if (alpha === 0) continue;
      const { context } = standing[cell];
      context.setFillStyle({ alpha });
      drawYardProp(context, prop, at(x, y));
      if (lights && isLit && hasBulbs({ prop })) shine(lights.context, at, thing, things.slice(i + 1), alpha);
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

/** The bulbs of a string that nothing `nearer` hides, there while the first lamps are on, and round them and on the ground the light of a street lamp. */
function shine(gfx: GraphicsContext, at: (x: number, y: number) => ScreenCoord, { prop, x, y }: Thing, nearer: readonly Thing[], alpha: number): void {
  const isOnX = prop.endsWith('x');
  const middle = at(x, y);
  const glow = ({ w, h, up, share }: typeof POOL | typeof HALO, slope: number) => {
    gfx.setTransform(1, slope, 0, 1, middle.x, middle.y - up).setFillStyle({ alpha: share * alpha });
    gfx.texture(getLampGlowTexture(), 0xffffff, -w / 2, -h / 2, w, h);
  };
  glow(POOL, 0);
  glow(HALO, isOnX ? 0.5 : -0.5);
  gfx.resetTransform();
  for (const [along, up] of LAMP_STRING.bulbs) {
    const foot = isOnX ? at(x + along, y) : at(x, y + along);
    const bulb = { x: foot.x, y: foot.y - up };
    if (nearer.some((thing) => { const p = at(thing.x, thing.y); return hides(thing.prop, bulb.x - p.x, bulb.y - p.y); })) continue;
    gfx.poly(circle(bulb, 1.4, 1.4, 8).flatMap((p) => [p.x, p.y])).fill({ ...byLamp(LAMPLIGHT, 0), alpha });
  }
}

/** Whether the canopy or crown of a thing lies over a place so many px from its foot. The sizes are those in scripts/yardProps.mjs. */
function hides(prop: string, dx: number, dy: number): boolean {
  if (prop.startsWith('parasol')) return Math.hypot(dx / 7.6, (dy + 11.5) / 5) < 1;
  if (prop === 'tree-small') return Math.hypot(dx, dy + 8.7) < 5.8;
  if (!prop.startsWith('stall')) return false;
  const along = prop.endsWith('x') ? dx : -dx;
  // Down the awning, from the ridge to the eaves.
  const down = (dy - along / 2 + 13) / 9.8;
  return down > 0 && down < 1 && Math.abs(along + 3.8 * down) < 7;
}

function destroyEntry({ flats, standing, lights }: Entry): void {
  for (const gfx of [flats, lights, ...standing]) gfx?.destroy();
}
