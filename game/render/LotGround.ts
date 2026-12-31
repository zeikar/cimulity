/**
 * The ground of lots on slopes: the walls and banks round their level floors, see lotRelief.ts and retainingWall.ts.
 *
 * Nearly all of it lies in the layer of the ground. Only a floor with lower land behind it is drawn among the buildings, once
 * more over its yard, because it hides the houses, cars and people that stand there; it takes the light of the ground as a tint.
 * A lot is drawn again when its key changes, and one that leaves the view keeps its drawing for a while.
 */

import { Container, Graphics } from 'pixi.js';
import { ELEVATION_HEIGHT } from '../core/Terrain';
import { TileType, isZoneType } from '../core/Tile';
import type { TileCoord } from '../types/coordinates';
import { silhouetteOf, type PickTarget } from './buildingPick';
import { coreOf, padOf, turnOf, type BuildingView, type CityView } from './cityView';
import { NO_DATA_COLOR, greyGround, landColor } from './dataViewColors';
import type { DataView } from './dataView';
import type { DepthOrder } from './depthOrder';
import { cutPolygon } from './horizon';
import { projectTileCornerScreen } from './IsoTransform';
import type { Site } from './life/construction';
import { lotRelief, type LotRelief } from './lotRelief';
import { LAND_ALPHA, LOT_ALPHA } from './overlays/DataViewOverlay';
import { endlessHeights } from './terrain/tileCornerHeights';
import { clipToConvex, footprints, shadowPolygons } from './visuals/polygon/cubeDropShadow';
import { shadowOffsetScreen } from './visuals/lighting';
import type { Mass } from './visuals/polygon/buildingKit';
import { drawYardProp } from './visuals/polygon/faceTexture';
import { groundPaint } from './visuals/polygon/lightPicture';
import type { Point } from './visuals/polygon/massingGeometry';
import { lotWalls, type LotWalls, type WallShape } from './visuals/polygon/retainingWall';
import { fillYard } from './visuals/polygon/YardVisual';
import { CONTACT, SHADOW_ALPHA, SHADOW_COLOR, SHADOW_LAYERS } from './visuals/style/tone';
import { YARD_GROUND } from './visuals/style/yardColors';

/** From the rank of its tile: below all that stands on it, above all behind it. */
export const FLOOR_DEPTH = -0.4;
const RIM_DEPTH = 0.45;
/** Above every tile and yard, below what stands in yards. */
const WALLS_Z = 1e9, PLANTS_Z = 2e9;
/** Among the buildings, below their shadows. */
const GREY_Z = -2e6;
/** Drawings of lots out of view that may come back. */
const MAX_KEPT = 400;
/** How far from a change a lot can look other than before: a rise hides floors behind it, and a floor lies over what stands before the next one. */
const BEHIND = 4, BEFORE = 5;

/** On a tile of a raised lot. `shaded`: by what its shadows were made. */
interface Floor { tile: TileCoord; gfx: Graphics; shade: Graphics | null; shaded: string }
interface Entry {
  key: string;
  relief: LotRelief;
  walls: LotWalls;
  /** In the layer of the ground, the bushes above the walls of the next lots. */
  ground: Graphics[];
  floors: Floor[];
  /** The walls once more over the colours of a data view, which would cover their tops and feet. */
  grey: Graphics | null;
  /** Over the houses: the rise that hides their feet, and the bushes of a raised lot. */
  rim: Graphics | null;
  /** As a data view colours the floors. */
  painted: string;
}

const flat = (points: readonly Point[]): number[] => points.flatMap(({ x, y }) => [x, y]);
const diamond = (tile: TileCoord, height: number): Point[] => (['top', 'right', 'bottom', 'left'] as const).map((corner) => projectTileCornerScreen(tile, corner, height));

/** Shapes of one colour that follow each other share a fill: every fill keeps more than a kilobyte in memory. */
function paint(gfx: Graphics, shapes: readonly WallShape[], isGrey: boolean): void {
  const style = ({ color, alpha = 1 }: WallShape) => ({ ...(isGrey ? { color: greyGround(color) } : groundPaint(color)), alpha });
  shapes.forEach((shape, i) => {
    const next = shapes[i + 1];
    gfx.poly(flat(shape.points), shape.line === undefined);
    if (next && next.color === shape.color && next.line === shape.line && next.alpha === shape.alpha) return;
    if (shape.line === undefined) gfx.fill(style(shape));
    else gfx.stroke({ ...style(shape), width: shape.line });
  });
}

function paintPlants(gfx: Graphics, plants: LotWalls['rim']['plants']): void {
  for (const { prop, at } of plants) drawYardProp(gfx.context, prop, at);
}

function drawing(zIndex = 0): Graphics {
  const gfx = new Graphics({ zIndex });
  // Pixi stops batching a context at 200 vertices.
  gfx.context.batchMode = 'batch';
  return gfx;
}

export class LotGround {
  private readonly reliefs = new Map<number, LotRelief>();
  private readonly shown = new Map<number, Entry>();
  /** Out of view, the longest first. */
  private readonly kept = new Map<number, Entry>();
  private readonly shadows = new WeakMap<readonly Mass[], { layers: Point[][][]; contact: Point[][] }>();
  private tintAt: (tile: TileCoord) => number = () => 0xffffff;

  /** `siteOf`: a building as it is drawn, null if it is not. */
  constructor(private readonly siteOf: (id: number) => Pick<Site, 'masses' | 'at'> | null) {}

  reliefOf(building: Pick<BuildingView, 'id' | 'footprint' | 'frontage'>, city: CityView): LotRelief {
    let relief = this.reliefs.get(building.id);
    if (relief === undefined) this.reliefs.set(building.id, (relief = lotRelief(city, building)));
    return relief;
  }

  /** Whether a floor among the buildings is so near behind this lot that what stands on it must be there, too. */
  isBeforeRaised({ footprint }: BuildingView, city: CityView): boolean {
    const buildings = city.getMap().getBuildings();
    const [x, y] = [Math.min(...footprint.map((cell) => cell.x)), Math.min(...footprint.map((cell) => cell.y))];
    return footprint.some((cell) => (cell.x === x || cell.y === y) && [[-1, 0], [0, -1], [-1, -1], [1, -1], [-1, 1]].some(([dx, dy]) => {
      const other = buildings.getBuildingAt(cell.x + dx, cell.y + dy);
      return other !== null && this.reliefOf(other, city).isRaised;
    }));
  }

  /** The ground changed, or the side from which it is seen. */
  forgetAll(): void {
    this.reliefs.clear();
  }

  /** Something else stands or lies on these tiles. Returns the lots that may look other now, with the keys that they had. */
  forgetNear(tiles: Iterable<TileCoord>, city: CityView): Map<number, string | undefined> {
    const buildings = city.getMap().getBuildings();
    const near = new Map<number, string | undefined>();
    const looked = new Set<string>();
    for (const { x, y } of tiles) for (let dy = -BEHIND; dy <= BEFORE; dy++) for (let dx = -BEHIND; dx <= BEFORE; dx++) {
      const key = `${x + dx},${y + dy}`;
      if (looked.has(key)) continue;
      looked.add(key);
      const building = buildings.getBuildingAt(x + dx, y + dy);
      if (building && !near.has(building.id)) near.set(building.id, this.reliefs.get(building.id)?.key);
    }
    for (const id of near.keys()) this.reliefs.delete(id);
    return near;
  }

  /** A building came into view or changed. */
  sync(building: BuildingView, city: CityView, into: { ground: Container; buildings: Container }): void {
    const relief = this.reliefOf(building, city);
    const { id, footprint: [first], type } = building;
    if (relief.edges.length === 0 && relief.horizon === null) {
      this.drop(id);
      return;
    }
    const key = [turnOf(city).direction, city.getTerrainRevision(), type, first.x, first.y, relief.key].join();
    let entry = this.shown.get(id) ?? this.kept.get(id);
    if (entry?.key !== key) {
      this.drop(id);
      entry = this.draw(building, relief, key, city);
    }
    this.kept.delete(id);
    if (this.shown.has(id)) return;
    this.shown.set(id, entry);
    if (entry.ground.length > 0) into.ground.addChild(...entry.ground);
    for (const { gfx, shade } of entry.floors) into.buildings.addChild(gfx, ...(shade ? [shade] : []));
    if (entry.grey) into.buildings.addChild(entry.grey);
    if (entry.rim) into.buildings.addChild(entry.rim);
  }

  private draw(building: BuildingView, relief: LotRelief, key: string, city: CityView): Entry {
    const { type, footprint } = building;
    const [map, turn] = [city.getMap(), turnOf(city)];
    const isOpen = (x: number, y: number) => {
      const there = map.getTile(x, y)?.type;
      return there !== undefined && (there === TileType.GRASS || isZoneType(there)) && map.getBuildings().getBuildingAt(x, y) === null && !city.isWater(x, y);
    };
    const walls = lotWalls(relief, type, endlessHeights(city.getTerrain()), isOpen, (tile) => turn.place(turn.coreTile(tile)));
    const last = Math.max(...footprint.map(({ x, y }) => x + y));
    const entry: Entry = { key, relief, walls, ground: [], floors: [], grey: null, rim: null, painted: '' };
    if (relief.isRaised) entry.floors = footprint.map((tile) => ({ tile, gfx: drawing(), shade: null, shaded: '' }));
    if (walls.shadows.length > 0 || !relief.isRaised) {
      const ground = drawing(WALLS_Z + last);
      entry.ground.push(ground);
      for (const points of walls.shadows) ground.poly(flat(points));
      if (walls.shadows.length > 0) ground.fill({ color: SHADOW_COLOR, alpha: SHADOW_ALPHA * 0.8 });
      if (!relief.isRaised) for (const { shapes } of walls.parts) paint(ground, shapes, false);
    }
    const plants = walls.parts.flatMap((part) => part.plants);
    if (!relief.isRaised && plants.length > 0) {
      const above = drawing(PLANTS_Z + last);
      entry.ground.push(above);
      paintPlants(above, plants);
    }
    const over = relief.isRaised ? [...plants, ...walls.rim.plants] : walls.rim.plants;
    if (walls.rim.shapes.length + over.length > 0) {
      entry.rim = drawing();
      paint(entry.rim, walls.rim.shapes, false);
      paintPlants(entry.rim, over);
    }
    this.paintFloors(entry, building, city, 'none', null);
    return entry;
  }

  private paintFloors(entry: Entry, building: BuildingView, city: CityView, view: DataView, color: number | null): void {
    const { floors, relief: { pad, horizon }, walls } = entry;
    if (floors.length === 0) return;
    const { type } = building;
    if (color === NO_DATA_COLOR) color = null;
    const colors = floors.map(({ tile }) => (view === 'land' ? landColor(city, tile.x, tile.y) : color));
    const painted = view === 'none' ? view : [view, ...colors].join();
    if (painted === entry.painted) return;
    entry.painted = painted;
    floors.forEach(({ tile, gfx }, i) => {
      gfx.clear();
      const shape = horizon ? cutPolygon(diamond(tile, pad), horizon) : diamond(tile, pad);
      if (shape.length > 2) {
        if (view === 'none') fillYard(gfx, tile, type, pad, turnOf(city).began, shape);
        else {
          gfx.poly(flat(shape)).fill({ color: greyGround(YARD_GROUND[type]) });
          const data = colors[i];
          if (data !== null) gfx.poly(flat(shape)).fill({ color: data, alpha: view === 'land' ? LAND_ALPHA : LOT_ALPHA });
        }
      }
      const part = walls.parts.find((one) => one.tile.x === tile.x && one.tile.y === tile.y);
      if (part) paint(gfx, part.shapes, view !== 'none');
    });
  }

  /** Once all in view is drawn. `colorOf`: that of a building in a data view. `isOther`: some house came, went or looks other than before. */
  finish(city: CityView, depth: DepthOrder, view: DataView, colorOf: ((building: BuildingView) => number | null) | null, isOther: boolean, buildings: Container): void {
    for (const [id, entry] of this.shown) {
      const { floors, rim, relief } = entry;
      const building = city.getMap().getBuildings().getBuilding(id)!;
      if (rim) {
        rim.zIndex = Math.max(...building.footprint.map(({ x, y }) => depth.zIndexAt(x, y))) + RIM_DEPTH;
        rim.tint = this.tintAt(building.footprint[0]);
        // Bushes in full colour would look like data.
        rim.visible = view === 'none';
      }
      if (floors.length === 0) {
        if (view === 'none') {
          entry.grey?.destroy();
          entry.grey = null;
        } else if (entry.grey === null) {
          entry.grey = buildings.addChild(drawing(GREY_Z + Math.max(...building.footprint.map(({ x, y }) => x + y))));
          for (const { shapes } of entry.walls.parts) paint(entry.grey, shapes, true);
        }
        continue;
      }
      this.paintFloors(entry, building, city, view, colorOf?.(building) ?? null);
      for (const floor of floors) {
        floor.gfx.zIndex = depth.zIndexAt(floor.tile.x, floor.tile.y) + FLOOR_DEPTH;
        if (isOther) this.shade(floor, relief, city);
        if (floor.shade) floor.shade.zIndex = floor.gfx.zIndex + 0.01;
        floor.gfx.tint = view === 'none' ? this.tintAt(floor.tile) : 0xffffff;
      }
    }
  }

  /** The shadows of the houses round a floor, which lie on the ground below it. */
  private shade(floor: Floor, { pad, horizon }: LotRelief, city: CityView): void {
    const { x, y } = floor.tile;
    const core = coreOf(city);
    const buildings = city.getMap().getBuildings();
    const casters = new Map<number, { at: Point; from: number; masses: readonly Mass[] }>();
    // A shadow falls to the left and a little down, and has the length of a tile and a half at most.
    for (let cy = y - 3; cy <= y + 1; cy++) for (let cx = x - 1; cx <= x + 3; cx++) {
      const building = buildings.getBuildingAt(cx, cy);
      if (building === null || casters.has(building.id)) continue;
      const site = this.siteOf(building.id);
      const from = padOf(core, core.getMap().getBuildings().getBuilding(building.id)!);
      if (site !== null && from >= pad) casters.set(building.id, { at: site.at, from, masses: site.masses });
    }
    const shaded = [...casters].map(([id, { from, masses }]) => `${id}:${from}:${idOf(masses)}`).join();
    if (shaded === floor.shaded) return;
    floor.shaded = shaded;
    floor.shade?.clear();
    const whole = diamond(floor.tile, pad);
    const shape = horizon ? cutPolygon(whole, horizon) : whole;
    const lay = (polygons: readonly Point[][], by: Point, alpha: number) => {
      const parts = polygons.map((polygon) => clipToConvex(polygon.map((p) => ({ x: p.x + by.x, y: p.y + by.y })), whole))
        .map((part) => (horizon ? cutPolygon(part, horizon) : part)).filter((part) => part.length > 2);
      if (parts.length === 0) return;
      if (floor.shade === null) {
        floor.shade = drawing();
        floor.gfx.parent?.addChild(floor.shade);
      }
      for (const part of parts) floor.shade.poly(flat(part));
      floor.shade.fill({ color: SHADOW_COLOR, alpha });
    };
    if (shape.length < 3) return;
    for (const { at, from, masses } of casters.values()) {
      const { layers, contact } = this.shadowsOf(masses);
      // It goes on falling down to a lower floor.
      const { dx, dy } = shadowOffsetScreen(from - pad);
      const by = { x: at.x + dx, y: at.y + dy + (from - pad) * ELEVATION_HEIGHT };
      SHADOW_LAYERS.forEach(({ alpha }, i) => lay(layers[i], by, alpha));
      if (from === pad) lay(contact, by, CONTACT.alpha);
    }
  }

  private shadowsOf(masses: readonly Mass[]) {
    let found = this.shadows.get(masses);
    if (found === undefined) this.shadows.set(masses, (found = { layers: SHADOW_LAYERS.map(({ grow }) => shadowPolygons(masses, grow)), contact: footprints(masses, CONTACT.grow) }));
    return found;
  }

  /** `tintAt`: the light of the ground on a tile, with that of the streets at night. */
  showLight(tintAt: (tile: TileCoord) => number): void {
    this.tintAt = tintAt;
    for (const { floors, rim } of this.shown.values()) {
      for (const { tile, gfx } of floors) gfx.tint = tintAt(tile);
      if (rim && floors[0]) rim.tint = tintAt(floors[0].tile);
    }
  }

  /** The floors among the buildings, with their walls. */
  *pickTargets(): Generator<PickTarget> {
    for (const { floors, relief: { pad }, walls } of this.shown.values()) for (const { tile, gfx } of floors) {
      const faces = walls.parts.find((part) => part.tile.x === tile.x && part.tile.y === tile.y)?.shapes ?? [];
      yield { silhouette: silhouetteOf([{ points: diamond(tile, pad) }, ...faces.filter(({ line }) => line === undefined)]), at: { x: 0, y: 0 }, z: gfx.zIndex, tile };
    }
  }

  /** Out of view, and maybe back soon. */
  hide(id: number): void {
    const entry = this.shown.get(id);
    if (entry === undefined) return;
    this.shown.delete(id);
    this.kept.set(id, entry);
    for (const gfx of drawingsOf(entry)) gfx.removeFromParent();
    for (const oldest of this.kept.keys()) {
      if (this.kept.size <= MAX_KEPT) break;
      this.drop(oldest);
    }
  }

  remove(id: number): void {
    this.drop(id);
    this.reliefs.delete(id);
  }

  private drop(id: number): void {
    const entry = this.shown.get(id) ?? this.kept.get(id);
    if (entry === undefined) return;
    for (const gfx of drawingsOf(entry)) gfx.destroy();
    this.shown.delete(id);
    this.kept.delete(id);
  }

  destroy(): void {
    for (const id of [...this.shown.keys(), ...this.kept.keys()]) this.drop(id);
  }
}

const drawingsOf = ({ ground, floors, grey, rim }: Entry): Graphics[] => [...ground, grey, rim, ...floors.flatMap(({ gfx, shade }) => [gfx, shade])].filter((gfx) => gfx !== null);

const ids = new WeakMap<object, number>();
let lastId = 0;
/** The same number for the same drawing. */
function idOf(masses: object): number {
  let id = ids.get(masses);
  if (id === undefined) ids.set(masses, (id = ++lastId));
  return id;
}
