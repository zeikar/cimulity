/**
 * Tile rendering system — per-tile DisplayObject lifecycle via VisualRegistry.
 *
 * Two parallel lifecycle maps:
 *   - `tiles` (terrain)  keyed by tileIndex  (y * width + x)
 *   - `buildingById`     keyed by building id
 *
 * Terrain visual is NOT unmounted when a building is created on that tile —
 * both layers coexist. As the building levels up, its graphics context is swapped
 * in place via update().
 *
 * When render() receives visibleBounds, only tiles inside visibleBounds.terrain
 * and buildings inside visibleBounds.buildings are kept mounted. Without
 * visibleBounds, mounts every in-bounds tile (fallback).
 *
 * What a frame draws:
 *   - the view changed: only what came into view; what left is unmounted.
 *   - tiles or buildings were marked as changed: those, the roads near them, and the
 *     buildings that gained or lost power, wherever they stand.
 *   - markDirty() or a terrain edit: everything in view.
 */

import { Container, Graphics } from 'pixi.js';
import { GroundDetails } from './GroundDetails';
import { LotGround } from './LotGround';
import { YardFurniture } from './YardFurniture';
import { mountYardCell, updateYardCell } from './visuals/polygon/YardVisual';
import { VisualRegistry } from './visuals/visualRegistry';
import { DiamondTileVisual } from './visuals/polygon/DiamondTileVisual';
import { ZoneBuildingVisual } from './visuals/polygon/ZoneBuildingVisual';
import { coreOf, surfaceOf, turnOf, type BuildingView, type CityView } from './cityView';
import type { DataView } from './dataView';
import { DepthOrder } from './depthOrder';
import type { Drawn } from './BuildingOutline';
import type { PickTarget } from './buildingPick';
import type { Horizon } from './horizon';
import type { FadeTarget } from './seeThrough';
import { Construction, groundMiddle, type Resize, type Site } from './life/construction';
import { bridgeSpans, type BridgeSpan } from '../core/bridgeSpans';
import { isBuildingPowered } from '../core/PowerMap';
import { TileType, isZoneType } from '../core/Tile';
import type { BuildingType } from '../core/Building';
import { contains, lotBboxOf, type Rect } from '../core/buildingFootprint';
import type { GameMap } from '../core/Map';
import type { World } from '../core/World';
import type { TileCoord } from '../types/coordinates';
import type { BuildingVisual, TileVisualInput } from './visuals/TileVisual';
import { isAmongPlants, isDevelopedLand, type Front } from './visuals/polygon/roadDrawing';
import { LOT_MAX_DEPTH, classifyEmptyZoneSpawnBlock } from '../core/zoneGrowth';
import { hasSlopeMark } from './visuals/polygon/zoneMarks';
import type { View } from './life/carTraffic';
import type { VisibleTileBounds } from './viewportCulling';
import { boundsKey, farFromMiddle, isInWindow, iterateVisibleTiles, isBuildingVisible, isTileVisible } from './viewportCulling';
import { endlessHeights, tileCornerHeights } from './terrain/tileCornerHeights';
import { streetOf, type Street } from './streetSides';
import { towerForms } from './towerForms';
import type { Turn } from './turn';

/** What a tile of core shows to a street beside it. */
export function frontAt(map: GameMap, { x, y }: TileCoord): Front | null {
  const type = map.getTile(x, y)?.type;
  if (type === undefined) return null;
  if (type === TileType.WATER_TOWER) return 'home';
  // The others need their way out for engines and lorries, a station for its crowd, and a park has hedges of its own.
  if (type === TileType.POLICE_STATION || type === TileType.HOSPITAL || type === TileType.SCHOOL) return 'open';
  const building = isZoneType(type) ? map.getBuildings().getBuildingAt(x, y) : null;
  if (building === null || building.abandoned || building.type === 'industrial') return null;
  if (building.type === 'commercial') return contains(building.structureRect, { x, y }) ? 'shop' : null;
  // The door of a tower is in the middle of it, wherever two tiles meet.
  return !contains(building.structureRect, { x, y }) ? 'home' : building.density === 2 && building.structureRect.w * building.structureRect.h > 1 ? 'open' : 'door';
}

/** Does the mark for zoned ground too steep to build on from its road lie on this tile? In core. */
export function slopeMarkAt(core: World, { x, y }: TileCoord): boolean {
  const map = core.getMap();
  const type = map.getTile(x, y)?.type;
  return type !== undefined && isZoneType(type) && hasSlopeMark((dx, dy) => map.getTile(x + dx, y + dy)?.type === type
    && classifyEmptyZoneSpawnBlock({ x: x + dx, y: y + dy }, core, () => true) === 'slope', turnOf(core).place({ x, y }));
}

/** All of a building that the ground of its lot and the roads beside it depend on: hedges, doors and flower boxes. */
const groundLook = ({ type, density, abandoned, frontage, structureRect: { x, y, w, h }, footprint }: BuildingView): string => {
  const lot = lotBboxOf(footprint);
  return [type, density, abandoned, frontage, x, y, w, h, lot.x, lot.y, lot.w, lot.h].join();
};

const BUILDING_TYPES: readonly BuildingType[] = ['residential', 'commercial', 'industrial'];

/**
 * Build the visual registry: terrain visuals per TileType and the single
 * shared ZoneBuildingVisual instance for all building types.
 */
export function buildPixiAppRegistry(): VisualRegistry {
  const registry = new VisualRegistry();
  for (const type of Object.values(TileType)) {
    registry.registerTerrain(type, DiamondTileVisual);
  }

  // One instance for all building types: its cache is keyed by type.
  const zoneBuilding = new ZoneBuildingVisual();
  for (const type of BUILDING_TYPES) {
    registry.registerBuilding(type, zoneBuilding);
  }

  return registry;
}

/** So many portions come into the picture together: whatever comes has all of it packed for the card again, which takes longer than a portion. */
const PORTIONS_AT_ONCE = 3;

const buildRegistry = buildPixiAppRegistry;

/** Without a portion all of them come in one frame, and behind an old picture nobody sees them come: in any order. */
function fromMiddle<T>(all: T[], placeOf: (one: T) => TileCoord, portion: Portion | null): T[] {
  if (portion === null || portion.isHidden) return all;
  const far = new Map(all.map((one) => [one, farFromMiddle(placeOf(one), portion.window)]));
  return all.sort((a, b) => far.get(a)! - far.get(b)!);
}

interface TileEntry {
  type: TileType;
  /** Drawn with the mark of slopeMarkAt(). */
  slopeMark: boolean;
  displayObject: Container;
}

interface BuildingEntry {
  displayObject: Container;
  // Tracked so unmount routes through the visual's lifecycle (cleans up shadow sibling Graphics).
  visual: BuildingVisual;
  /** Drawn with power. */
  powered: boolean;
  /** The walls drawn as fronts. */
  street: Street;
  /** As given to setTint(). */
  tint: number | null;
  /** Where it stands and what it has grown to, so that growth can be told from a loss of power or of tenants. */
  rect: Rect;
  grown: string;
  lot: Rect;
  /** Its groundLook() when it was drawn. */
  ground: string;
  resize: Resize;
}

/** How much a frame may draw of what came into view. */
export interface Portion {
  /** Time of `performance.now()` after which nothing more is begun. */
  until: number;
  /** What the window shows: from its middle outwards, and the ground in it at once, however long that takes. */
  window: View;
  /** Nobody sees the picture before it is complete: a redraw of everything can come in portions too, and all of them arrive at the end. */
  isHidden: boolean;
}

export class TileRenderer {
  private terrainContainer: Container;
  private buildingContainer: Container;
  private registry: VisualRegistry;
  /** tileIndex → mounted terrain entry */
  private tiles: Map<number, TileEntry> = new Map();
  /** building id → mounted building entry */
  private buildingById: Map<number, BuildingEntry> = new Map();
  /** `${buildingId}:${index in footprint}` → yard Graphics for ALL lot (footprint) cells of a building */
  private yardByKey: Map<string, { gfx: Graphics; type: BuildingType }> = new Map();
  /** Set by markDirty() — redraws everything in view on the next render(). */
  private fullDirty: boolean = true;
  /** Incremental queue populated by markTilesChanged(); drained when fullDirty is false. */
  private pendingTileChanges: { x: number; y: number }[] = [];
  /** Incremental queue populated by markBuildingsChanged(); drained when fullDirty is false. */
  private pendingBuildingChanges: number[] = [];
  /** In view but not drawn yet, or after a turn not from this side: tile indices and building ids in the order in which they are drawn. */
  private waitingTiles = new Set<number>();
  private waitingBuildings = new Set<number>();
  /** Portions since something began to wait or, after that, since the last arrival; 0 once all is there. */
  private portions = 0;
  /** Nobody sees what is in here, so nothing is packed for the card when more of it comes. */
  private readonly unseen = { ground: new Container(), buildings: new Container() };
  /** Where new drawings go. */
  private into: { ground: Container; buildings: Container };
  /** Ids of the buildings out of view that prepare() has not looked at yet; null after a change of the city or the view. */
  private unprepared: number[] | null = null;
  /** That of the last portion. */
  private lastWindow: string | null = null;
  /** The last visibleBounds passed to render(); undefined means no-bounds (full-map) mode. */
  private lastBounds: VisibleTileBounds | undefined;
  /** Last observed terrain revision; everything in view is redrawn when it changes. */
  private lastTerrainRev: number = -1;
  private readonly depth = new DepthOrder();
  /** In core. */
  private spans: BridgeSpan[] = [];
  /** Index of every tile of them in the picture. */
  private slimDecks: ReadonlySet<number> = new Set();
  private readonly groundDetails: GroundDetails;
  private readonly yardFurniture: YardFurniture;
  private readonly lots: LotGround;
  /** Some building has a tint. */
  private tinted = false;
  /** Drawn as low blocks. */
  private low = false;
  /** As drawn: only without a data view do the streets have hedges. */
  private view: DataView = 'none';
  /** Of the towers, by building id. */
  private forms: ReadonlyMap<number, number> = new Map();
  /** Counts the changes of the ground, which most changes of the city are not. */
  private groundRevision = 0;

  constructor(
    terrainContainer: Container,
    buildingContainer: Container,
    registry?: VisualRegistry,
    private readonly construction = new Construction(),
    /** Called with each drawing that comes into view, so that what is left to do for the card is part of its portion. */
    private readonly makeReady: (drawing: Container) => void = () => {},
  ) {
    this.terrainContainer = terrainContainer;
    this.buildingContainer = buildingContainer;
    this.into = { ground: terrainContainer, buildings: buildingContainer };
    this.registry = registry ?? buildRegistry();
    this.groundDetails = new GroundDetails(terrainContainer);
    this.lots = new LotGround((id) => {
      const entry = this.buildingById.get(id);
      return entry ? { at: entry.displayObject.position, masses: entry.visual.getDrawings(entry.displayObject).masses } : null;
    });
    this.yardFurniture = new YardFurniture(terrainContainer, buildingContainer, this.lots);
  }

  /**
   * `tintOf`: the colour of each building while a data view is on, or of those that the building in hand reaches; null leaves a building as it is.
   * `portion`: leaves what comes into view waiting for the next frames once the time is up; without it all of it is drawn now.
   */
  render(
    world: CityView, visibleBounds?: VisibleTileBounds, tintOf: ((building: BuildingView) => number | null) | null = null, low = false, zoom = 1,
    view: DataView = 'none', portion: Portion | null = null,
  ): void {
    const map = world.getMap();
    const mapWidth = map.getWidth();

    const viewChanged = boundsKey(visibleBounds?.terrain) !== boundsKey(this.lastBounds?.terrain) || boundsKey(visibleBounds?.buildings) !== boundsKey(this.lastBounds?.buildings);
    const currentRev = world.getTerrainRevision();
    const redrawAll = this.fullDirty || currentRev !== this.lastTerrainRev;
    this.lastTerrainRev = currentRev;
    // An old and a new picture side by side would not fit together.
    if (redrawAll && !portion?.isHidden) portion = null;
    const lookChanged = low !== this.low;
    if (lookChanged) {
      this.low = low;
      for (const type of BUILDING_TYPES) this.registry.getBuilding(type).low = low;
    }
    const viewStarted = view !== this.view;
    const greenChanged = (view === 'none') !== (this.view === 'none');
    this.view = view;
    const cityChanged = redrawAll || this.pendingTileChanges.length > 0 || this.pendingBuildingChanges.length > 0;
    if (cityChanged) this.depth.update(world);
    if (cityChanged || viewChanged || lookChanged) [this.forms, this.unprepared] = [towerForms(world), null];
    const recut = redrawAll || this.pendingTileChanges.length > 0 ? this.updateSpans(world) : [];

    // Changes first, in the view of the last frame: what is built or pulled down there must be seen, also if the view moves now.
    if (redrawAll) {
      this.groundRevision++;
      this.lots.forgetAll();
      this.fullDirty = false;
      this.pendingTileChanges = [];
      this.pendingBuildingChanges = [];
    } else {
      const changed = this.changedGround(world);
      const near = this.lots.forgetNear(changed, world);
      // ---- Incremental tile pass ----
      if (this.pendingTileChanges.length > 0) {
        // One tile more makes another kind of a bridge, from end to end.
        const stale = new Set<number>(recut);
        for (const { x, y } of this.pendingTileChanges) {
          const index = y * mapWidth + x;
          // Growth changes only what stands on its tiles, on which nothing beside them depends. Out of view nobody knows what was there.
          if (this.tiles.has(index) && this.tiles.get(index)!.type === map.getTile(x, y)?.type) {
            stale.add(index);
            continue;
          }
          this.groundRevision++;
          for (const near of iterateVisibleTiles({ minX: x - 3, maxX: x + 4, minY: y - 3, maxY: y + 4 })) {
            // A road is drawn by what lies around it and around the next roads, for its pavement; a zone has a line where it ends.
            const type = map.getTile(near.x, near.y)?.type;
            const far = Math.max(Math.abs(near.x - x), Math.abs(near.y - y));
            if (far === 0 || type === TileType.ROAD || (far === 1 && type !== undefined && isZoneType(type))) stale.add(near.y * mapWidth + near.x);
          }
        }
        this.syncStale(stale, world);
        this.pendingTileChanges = [];
      }

      // ---- Incremental building pass ----
      if (this.pendingBuildingChanges.length > 0) {
        const buildings = map.getBuildings();
        /** Those that grew, by id, with what stood there before. */
        const grown = new Map<number, Site[]>();
        const gone: Site[] = [];
        // Behind an old picture nobody sees them come and go, and `gone` could be where it stood before the turn.
        const isSeen = !portion?.isHidden;
        /** Their lots, which show the sign of the zone only while they are empty, and roads beside them, which have a green edge or none. */
        const stale = new Set<number>();
        const addGround = (lot: Rect) => {
          for (const near of iterateVisibleTiles({ minX: lot.x - 1, maxX: lot.x + lot.w + 1, minY: lot.y - 1, maxY: lot.y + lot.h + 1 })) {
            const type = map.getTile(near.x, near.y)?.type;
            if (type === TileType.ROAD || (type !== undefined && isZoneType(type) && contains(lot, near))) stale.add(near.y * mapWidth + near.x);
          }
        };
        for (const id of this.pendingBuildingChanges) {
          const building = buildings.getBuilding(id);
          const entry = this.buildingById.get(id);
          if (!entry || building === null || entry.ground !== groundLook(building)) {
            if (entry) addGround(entry.lot);
            if (building !== null) addGround(lotBboxOf(building.footprint));
          }
          // Nobody has seen it yet, so nobody sees it change.
          if (building !== null && this.waitingBuildings.has(id)) continue;
          if (building !== null && (!this.lastBounds || isBuildingVisible(building.footprint, this.lastBounds.buildings))) {
            const before = entry && { grown: entry.grown, site: this.oldSiteOf(entry) };
            this.syncBuilding(building, world);
            if (isSeen && this.buildingById.get(id)!.grown !== before?.grown) grown.set(id, before ? [before.site] : []);
          } else if (entry) {
            if (isSeen && building === null) gone.push(this.oldSiteOf(entry));
            this.unmountBuilding(id, entry);
          }
          if (building === null) this.lots.remove(id);
        }
        this.pendingBuildingChanges = [];
        this.syncStale(stale, world);
        for (const site of gone) {
          // Those that became one stand on until the new one rises from their height.
          const heir = buildings.getBuildingAt(site.rect.x, site.rect.y);
          const before = heir === null ? undefined : grown.get(heir.id);
          if (before === undefined) this.construction.demolish(site);
          else before.push(site);
        }
        this.construction.build([...grown].map(([id, before]) => {
          const entry = this.buildingById.get(id)!;
          return { site: this.siteOf(entry), before, resize: entry.resize };
        }));
      }
      for (const [id, key] of near) {
        const building = map.getBuildings().getBuilding(id);
        if (building === null || !this.buildingById.has(id) || this.waitingBuildings.has(id) || this.lots.reliefOf(building, world).key === key) continue;
        this.syncBuilding(building, world);
      }
      this.syncStale(this.wrongMarks(changed, world), world);
    }

    if (greenChanged && !redrawAll) this.syncStale([...this.tiles].flatMap(([index, { type }]) => (type === TileType.ROAD ? [index] : [])), world);

    if (redrawAll || viewChanged) {
      // ---- Terrain ----
      const bounds = visibleBounds?.terrain ?? { minX: 0, maxX: mapWidth, minY: 0, maxY: map.getHeight() };
      const tiles = [...iterateVisibleTiles(bounds)].filter(({ x, y }) => redrawAll || !this.tiles.has(y * mapWidth + x) || this.waitingTiles.has(y * mapWidth + x));
      this.waitingTiles = new Set(fromMiddle(tiles, (tile) => tile, portion).map(({ x, y }) => y * mapWidth + x));
      for (const [idx, entry] of this.tiles) {
        if (!isTileVisible({ x: idx % mapWidth, y: Math.floor(idx / mapWidth) }, bounds)) this.unmountTile(idx, entry);
      }

      // ---- Buildings — single visibleIds set ----
      const visibleIds = new Set<number>();
      const buildings: BuildingView[] = [];
      for (const b of map.getBuildings().iterBuildings()) {
        if (visibleBounds && !isBuildingVisible(b.footprint, visibleBounds.buildings)) continue;
        visibleIds.add(b.id);
        if (redrawAll || !this.buildingById.has(b.id) || this.waitingBuildings.has(b.id)) buildings.push(b);
      }
      this.waitingBuildings = new Set(fromMiddle(buildings, ({ structureRect }) => structureRect, portion).map(({ id }) => id));
      for (const [id, entry] of this.buildingById) {
        if (!visibleIds.has(id)) this.unmountBuilding(id, entry);
      }
    }

    const hasNew = this.isWaiting();
    if (hasNew) this.drawPortion(world, portion);

    // One new building can move the rank of every other, and one cut road can take the power of a
    // whole district, so all of them are looked at. A road that comes or goes beside one makes a wall a front or a side.
    if (cityChanged || viewChanged || lookChanged || hasNew) {
      for (const [id, { displayObject, powered, street }] of this.buildingById) {
        const building = map.getBuildings().getBuilding(id);
        if (building === null || this.waitingBuildings.has(id)) continue;
        displayObject.zIndex = this.depth.zIndexAt(building.structureRect.x, building.structureRect.y);
        const isStale = isBuildingPowered(building, world.getPowerMap()) !== powered || streetOf(world, building.structureRect, building.frontage) !== street;
        if (lookChanged || isStale) this.syncBuilding(building, world);
      }
    }

    if (tintOf !== null || this.tinted) {
      for (const [id, entry] of this.buildingById) {
        const building = map.getBuildings().getBuilding(id);
        const tint = building === null || tintOf === null ? null : tintOf(building);
        if (tint === entry.tint) continue;
        entry.visual.setTint(entry.displayObject, tint);
        entry.tint = tint;
      }
      this.tinted = tintOf !== null;
    }

    this.lastBounds = visibleBounds;
    // Small things on the ground, which come when it is all there.
    if (this.isWaiting()) return;
    const isOther = cityChanged || viewChanged || lookChanged || hasNew;
    if (isOther || tintOf !== null || viewStarted) this.lots.finish(world, this.depth, view, tintOf, isOther, this.into.buildings);
    this.yardFurniture.render(world, this.depth.revision, visibleBounds, zoom, view !== 'none', this.depth);
    this.groundDetails.render(world, this.groundRevision, visibleBounds?.terrain ?? { minX: 0, maxX: mapWidth, minY: 0, maxY: map.getHeight() }, zoom, view !== 'none');
  }

  /** Paints the buildings out of view until the time is up, for a frame that has nothing else to do. True once there is nothing left to do. */
  prepare(world: CityView, until: number): boolean {
    const buildings = world.getMap().getBuildings();
    this.unprepared ??= Array.from(buildings.iterBuildings(), ({ id }) => id).filter((id) => !this.buildingById.has(id));
    while (performance.now() < until) {
      const id = this.unprepared.pop();
      if (id === undefined) return true;
      const building = buildings.getBuilding(id);
      if (building !== null && !this.registry.getBuilding(building.type).prepare(this.inputOf(building, world))) return true;
    }
    return false;
  }

  /** True while something in view is not in the picture yet, as before the first render() after markDirty(). */
  isWaiting(): boolean {
    return this.fullDirty || this.isDrawing() || this.portions > 0;
  }

  private isDrawing(): boolean {
    return this.waitingTiles.size + this.waitingBuildings.size > 0;
  }

  private drawPortion(world: CityView, portion: Portion | null): void {
    const [seen, { unseen }] = [this.into, this];
    const window = portion && Object.values(portion.window).join();
    const isGround = this.waitingTiles.size > 0;
    // What has not arrived yet can be in the window now.
    const isUrgent = isGround && window !== this.lastWindow;
    this.lastWindow = window;
    // The frame in which they arrive draws no more: to pack them for the card is work enough.
    const arrives = portion !== null && !isUrgent && ((this.portions > PORTIONS_AT_ONCE && !portion.isHidden) || (this.portions > 0 && !this.isDrawing()));
    if (!arrives) {
      if (portion !== null) this.into = unseen;
      this.drawWaiting(world, portion);
      this.into = seen;
    }
    // The first portion does not wait for others, so a short way is seen at once. Nor does ground when the window moves, and it never waits for buildings: where it is missing one sees the sky.
    const hasArrived = arrives || portion === null || ((this.portions === 0 || isUrgent || (isGround && this.waitingTiles.size === 0)) && !portion.isHidden);
    if (hasArrived) {
      for (const layer of ['ground', 'buildings'] as const) for (const child of unseen[layer].removeChildren().reverse()) seen[layer].addChild(child);
      this.portions = this.isDrawing() ? 1 : 0;
    } else this.portions++;
  }

  /** The ground first, and all of it that is in the window, so that no hole shows the sky. */
  private drawWaiting(world: CityView, portion: Portion | null): void {
    const map = world.getMap();
    const until = portion?.until ?? Infinity;
    let isLate = false;
    const draw = (sync: () => Container) => {
      const layers = Object.values(this.unseen).map(({ children }) => ({ children, before: children.length }));
      // The shadow and the yard of a building are children of their own.
      for (const drawing of new Set([sync(), ...layers.flatMap(({ children, before }) => children.slice(before))])) this.makeReady(drawing);
    };
    for (const index of this.waitingTiles) {
      const [x, y] = [index % map.getWidth(), Math.floor(index / map.getWidth())];
      isLate ||= performance.now() >= until;
      // The window may have moved since they were put in order.
      if (isLate && (portion!.isHidden || !isInWindow({ x, y }, portion!.window))) continue;
      this.waitingTiles.delete(index);
      const tile = map.getTile(x, y);
      if (tile) draw(() => this.syncTile(index, x, y, tile.type, world));
    }
    if (isLate) return;
    for (const id of this.waitingBuildings) {
      if (performance.now() >= until) return;
      this.waitingBuildings.delete(id);
      const building = map.getBuildings().getBuilding(id);
      if (building !== null) draw(() => this.syncBuilding(building, world));
    }
  }

  /** What lies among the buildings and yet is ground takes its light as a tint, by its tile in the picture. */
  showGroundLight(tintAt: (tile: TileCoord) => number): void {
    this.lots.showLight(tintAt);
    this.yardFurniture.showLight(tintAt);
  }

  /** Draw order shared by everything in the building container. Valid after render(). */
  getDepthOrder(): DepthOrder {
    return this.depth;
  }

  /** The long bridges, in core. Valid after render(). */
  getSpans(): readonly BridgeSpan[] {
    return this.spans;
  }

  /** Returns the tiles that are part of a long bridge now and were not before, or the other way. */
  private updateSpans(world: CityView): number[] {
    this.spans = bridgeSpans(coreOf(world));
    const [turn, before] = [turnOf(world), this.slimDecks];
    this.slimDecks = new Set(this.spans.flatMap(({ tiles }) => tiles.map((tile) => { const { x, y } = turn.tile(tile); return y * world.getMap().getWidth() + x; })));
    return [...before, ...this.slimDecks].filter((index) => before.has(index) !== this.slimDecks.has(index));
  }

  /** The zone buildings as they are drawn now, for picking and for seeing through. */
  *pickTargets(world: CityView): Generator<FadeTarget> {
    const buildings = world.getMap().getBuildings();
    for (const [id, { displayObject, visual, resize }] of this.buildingById) {
      // Null for one demolished since the last frame: still drawn, but gone.
      const building = buildings.getBuilding(id);
      if (building === null) continue;
      // Not the lot's corner: a house can stand three tiles in front of it.
      const { x, y } = building.structureRect;
      yield {
        silhouette: visual.getSilhouette(displayObject), at: displayObject.position, z: displayObject.zIndex, tile: { x, y },
        resize: this.construction.isBuilding(resize) ? null : resize,
      };
    }
  }

  /** The floors of lots that hide what is behind them, for picking. */
  floorTargets(): Iterable<PickTarget> {
    return this.lots.pickTargets();
  }

  /** What hides the foot of a building. */
  horizonOf(building: BuildingView, city: CityView): Horizon | null {
    return this.lots.reliefOf(building, city).horizon;
  }

  /** A building as it is drawn now, null if it is not in view. */
  drawn(id: number): Drawn | null {
    const entry = this.buildingById.get(id);
    return entry
      ? { body: entry.displayObject, silhouette: entry.visual.getSilhouette(entry.displayObject), standIn: this.construction.standIn(entry.resize) }
      : null;
  }

  private siteOf({ displayObject, visual, rect }: BuildingEntry): Site {
    const silhouette = visual.getSilhouette(displayObject);
    return {
      rect, at: { x: displayObject.x, y: displayObject.y }, top: groundMiddle(rect).y - silhouette.minY, silhouette, ...visual.getDrawings(displayObject),
    };
  }

  /** For what may go on being seen in the scaffolding: with drawings of its own, because the shared ones can be destroyed once no building has them. */
  private oldSiteOf(entry: BuildingEntry): Site {
    const site = this.siteOf(entry);
    return { ...site, drawings: site.drawings.map((drawing) => drawing.clone()) };
  }

  private unmountTile(index: number, entry: TileEntry): void {
    this.registry.getTerrain(entry.type).unmount(entry.displayObject);
    this.tiles.delete(index);
  }

  /**
   * Enqueue building ids that changed this tick.
   * Drained on the next render() call (incremental path).
   * No-op when fullDirty is pending (everything is redrawn then).
   */
  markBuildingsChanged(ids: ReadonlyArray<number>): void {
    if (ids.length === 0 || this.fullDirty) return;
    for (const id of ids) this.pendingBuildingChanges.push(id);
  }

  /** Tiles on which something else lies than before, as far as the walls of the lots round them care: not where a building only grew. */
  private changedGround(world: CityView): TileCoord[] {
    const map = world.getMap();
    const cells = ({ x, y, w, h }: Rect) => [...iterateVisibleTiles({ minX: x, maxX: x + w, minY: y, maxY: y + h })];
    return [
      ...this.pendingTileChanges.filter(({ x, y }) => this.tiles.get(y * map.getWidth() + x)?.type !== map.getTile(x, y)?.type),
      ...this.pendingBuildingChanges.flatMap((id) => {
        const [building, entry] = [map.getBuildings().getBuilding(id), this.buildingById.get(id)];
        if (building && entry?.ground === groundLook(building)) return [];
        return [...(entry ? cells(entry.lot) : []), ...(building?.footprint ?? [])];
      }),
    ];
  }

  /** Tiles whose mark for steep ground is not right any more. It goes by streets and buildings up to LOT_MAX_DEPTH tiles straight ahead, of the tile or of one beside it. */
  private wrongMarks(changed: readonly TileCoord[], world: CityView): number[] {
    const [width, turn, near] = [world.getMap().getWidth(), turnOf(world), new Set<number>()];
    const far = LOT_MAX_DEPTH + 1;
    for (const { x, y } of changed) {
      for (const [dx, dy] of [[far, 1], [1, far]]) for (const tile of iterateVisibleTiles({ minX: x - dx, maxX: x + dx + 1, minY: y - dy, maxY: y + dy + 1 })) near.add(tile.y * width + tile.x);
    }
    return [...near].filter((index) => {
      const entry = this.tiles.get(index);
      return entry && entry.slopeMark !== slopeMarkAt(coreOf(world), turn.coreTile({ x: index % width, y: Math.floor(index / width) }));
    });
  }

  /** Draws those of the tiles again that are drawn at all. */
  private syncStale(indices: Iterable<number>, world: CityView): void {
    const map = world.getMap();
    for (const index of indices) {
      if (!this.tiles.has(index)) continue;
      const [x, y] = [index % map.getWidth(), Math.floor(index / map.getWidth())];
      const tile = map.getTile(x, y)!;
      this.syncTile(index, x, y, tile.type, world);
    }
  }

  /**
   * Mount, update, or unmount-and-remount a single tile based on current state.
   * Terrain visual is never unmounted when a building is created on that tile —
   * both layers coexist (see file-level comment).
   */
  private syncTile(index: number, x: number, y: number, type: TileType, world: CityView): Container {
    const existing = this.tiles.get(index);
    const visual = this.registry.getTerrain(type);
    const input = this.tileInput(x, y, world);
    const slopeMark = input.slopeMark!;

    if (!existing) {
      const displayObject = visual.mount(input, this.into.ground);
      this.tiles.set(index, { type, slopeMark, displayObject });
    } else if (existing.type !== type) {
      // Type changed: unmount old, mount new
      const oldVisual = this.registry.getTerrain(existing.type);
      oldVisual.unmount(existing.displayObject);
      const displayObject = visual.mount(input, this.terrainContainer);
      this.tiles.set(index, { type, slopeMark, displayObject });
    } else {
      visual.update(input, existing.displayObject);
      existing.slopeMark = slopeMark;
    }
    return this.tiles.get(index)!.displayObject;
  }

  private tileInput(x: number, y: number, world: CityView): TileVisualInput {
    const terrain = world.getTerrain();
    const map = world.getMap();
    const type = map.getTile(x, y)!.type;
    const tileElevation = terrain.getTileElevation(x, y);
    const surface = surfaceOf(world);
    const renderHeight = surface.getRenderHeight(x, y);
    const cornerHeights = tileCornerHeights(surface, x, y);
    // Road auto-tiling reads orthogonal/diagonal neighbour types to pick a band
    // shape; developedNeighbors drives the road-tile sidewalk apron. Both probes
    // are ROAD-tiles-only — avoid closure churn on grass/dirt/park/zone/service.
    const roadNeighbors = type === TileType.ROAD
      ? (dx: number, dy: number) => map.getTile(x + dx, y + dy)?.type === TileType.ROAD
      : undefined;
    const developedNeighbors = type === TileType.ROAD
      ? (dx: number, dy: number) => { const t = map.getTile(x + dx, y + dy)?.type; return t !== undefined && isDevelopedLand(t); }
      : undefined;
    const amongPlants = type === TileType.ROAD && isAmongPlants((dx, dy) => map.getTile(x + dx, y + dy)?.type);
    const heightAt = endlessHeights(terrain);
    const vertexHeight = (dx: number, dy: number) => heightAt(x + dx, y + dy);
    const turn = turnOf(world);
    const fronts = type === TileType.ROAD && this.view === 'none'
      ? (dx: number, dy: number) => frontAt(coreOf(world).getMap(), turn.coreTile({ x: x + dx, y: y + dy }))
      : undefined;
    const sameZone = isZoneType(type) && map.getBuildings().getBuildingAt(x, y) === null
      ? (dx: number, dy: number) => map.getTile(x + dx, y + dy)?.type === type
      : undefined;
    const slopeMark = slopeMarkAt(coreOf(world), turn.coreTile({ x, y }));
    return { x, y, type, tileElevation, renderHeight, cornerHeights, vertexHeight, turn, roadNeighbors, developedNeighbors, amongPlants, fronts, sameZone, slopeMark, slimDeck: this.slimDecks.has(y * map.getWidth() + x) };
  }

  private inputOf(building: BuildingView, world: CityView) {
    return {
      buildingId: building.id,
      type: building.type,
      level: building.level,
      density: building.density,
      structureRect: building.structureRect,
      frontage: building.frontage,
      turn: turnOf(world),
      form: this.forms.get(building.id),
      street: streetOf(world, building.structureRect, building.frontage),
      renderHeight: surfaceOf(world).getRenderHeight(building.structureRect.x, building.structureRect.y),
      horizon: this.horizonOf(building, world),
      abandoned: building.abandoned,
      powered: isBuildingPowered(building, world.getPowerMap()),
    };
  }

  /** Mount or update a building's visual. */
  private syncBuilding(building: BuildingView, world: CityView): Container {
    const visual = this.registry.getBuilding(building.type);
    const input = this.inputOf(building, world);

    const { structureRect: rect, level, density } = building;
    const state = { powered: input.powered, street: input.street, rect, lot: lotBboxOf(building.footprint), ground: groundLook(building), grown: `${level}:${density}:${rect.x},${rect.y}:${rect.w}x${rect.h}` };
    const existing = this.buildingById.get(building.id);
    if (!existing) {
      const displayObject = visual.mount(input, this.into.buildings);
      const resize = (height: number, opacity: number) => visual.setHeight(displayObject, height, opacity);
      this.buildingById.set(building.id, { ...state, displayObject, visual, tint: null, resize });
    } else {
      visual.update(input, existing.displayObject);
      Object.assign(existing, state);
    }
    this.syncYardCellsForBuilding(building, world);
    this.lots.sync(building, world, this.into);
    return this.buildingById.get(building.id)!.displayObject;
  }

  /** Unmount a building by id and remove from the map. */
  private unmountBuilding(id: number, entry: BuildingEntry): void {
    this.construction.forget(entry.resize);
    // Route through visual.unmount so sibling Graphics (e.g. drop-shadow) are cleaned up too.
    entry.visual.unmount(entry.displayObject);
    this.buildingById.delete(id);
    this.unmountYardsForBuilding(id);
    this.lots.hide(id);
  }

  /** Mount or update yard polygons for all lot (footprint) cells of a building.
   * The building (in buildingContainer) draws on top, so its margin reveals the yard underneath. */
  private syncYardCellsForBuilding(building: BuildingView, world: CityView): void {
    const [terrain, { began }] = [surfaceOf(world), turnOf(world)];
    // A lot can give up land while the building stands.
    if (building.footprint.length < this.countYards(building.id)) this.unmountYardsForBuilding(building.id);
    // Mount or update yards for all footprint cells.
    for (const [i, cell] of building.footprint.entries()) {
      const key = `${building.id}:${i}`;
      const existing = this.yardByKey.get(key);
      if (existing) {
        // Update — building may have changed type via merge etc.
        updateYardCell(existing.gfx, cell, building.type, terrain, began);
        existing.type = building.type;
      } else {
        const gfx = mountYardCell(this.into.ground, cell, building.type, terrain, began);
        this.yardByKey.set(key, { gfx, type: building.type });
      }
    }
  }

  private countYards(id: number): number {
    let count = 0;
    while (this.yardByKey.has(`${id}:${count}`)) count++;
    return count;
  }

  /** Remove all yard Graphics for a given building id. */
  private unmountYardsForBuilding(id: number): void {
    const prefix = `${id}:`;
    const toRemove: string[] = [];
    for (const key of this.yardByKey.keys()) {
      if (key.startsWith(prefix)) toRemove.push(key);
    }
    for (const key of toRemove) {
      const entry = this.yardByKey.get(key);
      if (entry) {
        entry.gfx.destroy();
        this.yardByKey.delete(key);
      }
    }
  }

  markDirty(): void {
    this.fullDirty = true;
  }

  /** The city is seen from another side: each piece of ground goes to its new place, where the next render() draws it again. */
  turned(from: Turn, to: Turn): void {
    this.tiles = new Map(Array.from(this.tiles, ([index, entry]) => {
      const { x, y } = to.tile(from.coreTile({ x: index % from.width, y: Math.floor(index / from.width) }));
      return [y * to.width + x, entry];
    }));
    this.markDirty();
  }

  /** Accumulate tiles that a tick or a tool changed for incremental rendering. No-op when coords is empty or fullDirty is already pending. */
  markTilesChanged(coords: ReadonlyArray<{ x: number; y: number }>): void {
    if (coords.length === 0 || this.fullDirty) return;
    for (const c of coords) this.pendingTileChanges.push(c);
  }

  destroy(): void {
    // Through the visual, because drawings shared by streets outlive this city and must not hold on to its tiles.
    for (const [index, entry] of this.tiles) this.unmountTile(index, entry);

    // Route through visual.unmount so sibling Graphics (e.g. drop-shadow) are cleaned up too.
    for (const { displayObject, visual } of this.buildingById.values()) {
      visual.unmount(displayObject);
    }
    this.buildingById.clear();

    for (const entry of this.yardByKey.values()) entry.gfx.destroy();
    this.yardByKey.clear();
    this.groundDetails.destroy();
    this.lots.destroy();
    this.yardFurniture.destroy();

    // Let each registered visual destroy its own internal cache (e.g. shared
    // Graphics objects, texture atlases). TileRenderer must not reach into
    // visual internals — that is the registry contract.
    this.registry.disposeAll();
    for (const container of Object.values(this.unseen)) container.destroy();
    // Containers are owned by PixiApp — destroyed via app.destroy() cascade.
  }
}
