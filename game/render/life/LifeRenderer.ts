/**
 * Draws what moves in the city, among the buildings.
 *
 * Changing the draw order, or adding and removing objects, makes Pixi collect the whole stage again, about 10 ms in a big
 * city. So a car or a puff is not an object: one mesh per road layer (see depthOrder.ts) holds all cars on it and most smoke
 * of the layer behind it, and only its points change from frame to frame.
 */

import { BufferImageSource, Mesh, MeshGeometry, Texture, type Container } from 'pixi.js';
import type { Rect } from '../../core/buildingFootprint';
import { workingHarbours } from '../../core/harbour';
import { structureFootprintSize } from '../../core/StructureMap';
import { TileType } from '../../core/Tile';
import type { ScreenCoord, TileCoord } from '../../types/coordinates';
import type { PickTarget } from '../buildingPick';
import { footprintCells } from '../../core/zoneGrowth';
import { tileToScreen, tileToScreenWithHeight } from '../IsoTransform';
import { coreOf, surfaceOf, turnOf, type CityView, type TerrainView } from '../cityView';
import type { DepthOrder } from '../depthOrder';
import type { Turn } from '../turn';
import { boundsKey, isBuildingVisible, isTileVisible, iterateVisibleTiles, stepPx, type VisibleTileBounds } from '../viewportCulling';
import { BUS, TRAIN } from '../visuals/style/buildingColors';
import { LAMPLIGHT, lowSun, mixColor, times, type Daylight } from '../visuals/style/daylight';
import { shareOf, type SeasonNow } from '../visuals/style/seasons';
import { CAR_COLORS } from '../visuals/style/sharedColors';
import { fracToLocal } from '../visuals/polygon/massingGeometry';
import type { ParkPlans } from '../visuals/polygon/parkPlan';
import { BIRD_SWATCHES, drawBird } from './birdShape';
import { Birds, flying } from './birds';
import { BOAT_SWATCHES, drawBoat } from './boatShape';
import { BoatTrips, WIND, boatOpacity, boatPlace, watersOf, watersRevision } from './boatTrips';
import { CarTraffic, carOpacity, carPose, groundLift, isInFarLane, seenCar, streetsOf, type View } from './carTraffic';
import { CAR_LAMPS, CAR_SWATCHES, drawCar } from './carShape';
import { DUST_SWATCHES, dustZIndices, type Construction, type Dust } from './construction';
import { SMOKE_SWATCHES, drawPuffs, puffsAbove, smokeZIndex, smokingChimneys, type SmokingChimney } from './chimneySmoke';
import { QuadWriter, clamp01, colorPicture } from './quadWriter';
import { Flights, flightRoutes, planePlace, type Flight } from './flights';
import { PLANE_SWATCHES, drawPlane } from './planeShape';
import { ShipTrips, isAtQuay, shipPlace, shipRoutes, type Ship } from './shipTrips';
import { SHIP_SWATCHES, drawShip } from './shipShape';
import { HERD_SWATCHES, PALE_GOAT, drawAnimal } from './herdShape';
import { Herds, grazers, herdOpacity, type Herd } from './herds';
import { FootTraffic, pavementsOf, peopleOut, walkerOpacity, type Walker } from './footTraffic';
import { ParkLayers, stepsOf, zInPark } from './parkLayers';
import { PARK_TILE, iceOf, isSkating, parkRinksOf, rinksOf, skatersOn, type Ice, type Rink, type Skater } from './skaters';
import { TRAIN_SWATCHES, drawCarriage, trainParts, type TrainRun } from './trainRun';
import { STRIDE, WALKER_SWATCHES, drawDog, drawWalker, facing, forgetStamps, type Wear } from './walkerShape';

const SWATCHES = [...CAR_SWATCHES, ...SMOKE_SWATCHES, ...DUST_SWATCHES, ...TRAIN_SWATCHES, ...WALKER_SWATCHES, ...BOAT_SWATCHES, ...SHIP_SWATCHES, ...PLANE_SWATCHES, ...HERD_SWATCHES, ...BIRD_SWATCHES];
/** White smoke cannot be seen before snow. */
const SMOKE_ON_SNOW = 0xc3cadb;
/**
 * What the light makes of them, in the same order. Cars have their lamps on all day, trains and buses those behind their windows
 * while the streets have. Smoke has the light of its chimney: in that of the ground, white is a bright blue at night. A low sun
 * shines through it: with all of the red of the walls it would look like fire. A white goat has most of the light of the rock that
 * it stands on: with none of it, it is bright blue on a grey hill at night, and with all of it hard to see there. `snow`: how much of it lies, 0..1.
 */
export const swatchesIn = (light: Daylight, snow = 0): number[] => {
  const { ground, built, rock, street } = light;
  const onGoat = times(ground, mixColor(rock, 0xffffff, 0.25));
  const onSmoke = times(mixColor(0xffffff, SMOKE_ON_SNOW, snow), mixColor(built, 0xffffff, 0.5 * lowSun(light)));
  return SWATCHES.map((color) => {
    if (CAR_LAMPS.includes(color)) return color;
    if ((color === TRAIN.window || color === BUS.window) && street > 0.5) return LAMPLIGHT;
    if (PALE_GOAT.includes(color)) return times(color, onGoat);
    return SMOKE_SWATCHES.includes(color) ? times(color, onSmoke) : times(color, ground);
  });
};

/** From the place of the cars of a layer. The pillars and the decks lie between, see RailRenderer. */
const BEHIND_PILLARS = -0.2;
const TRAINS = 0.2;
/** All boats and ships at once, behind everything built: they keep so far from the shores and tracks that they never cover any of it. */
const BOATS = -1;
/** From the place of a harbour: a ship before its quay. */
const BEFORE_QUAY = 0.25;
/** From the place of the front half of its block: a herd before all behind it. */
const ON_BLOCK = 0.3;
/** From the place of the tile that a round in a park is on: the skaters on its ice, and behind the tree on the island. */
const ON_LAKE = 0.3;
/** From the place of an airport: a plane on its ground. In the air it is before everything, or it would fly through houses. */
const ON_TARMAC = 0.25;
const SKY = 1e9;

/** Pace by game speed. A fast game moves a little faster on the map, too: at three times the speed it would be frantic. */
export const PACE = [0, 1, 1.3, 1.6];

/** Cars, trains, boats, planes, birds, smoke and dust are gone below the first zoom and fully there from the second. */
export const FADE_ZOOM = [0.42, 0.5] as const;
/** The same for people and herds, who are only specks before. */
const PEOPLE_FADE = [0.6, 0.8] as const;
const shareOfFade = (zoom: number, [from, to]: readonly [number, number]) => clamp01((zoom - from) / (to - from));

/** Seconds from one step to the next while the view moves, when every frame is dear and nobody watches a car. */
const DRAG_STEP = 0.05;

export function swatchTexture(colors: readonly number[]): Texture {
  const { pixels, width, height } = colorPicture(colors);
  return new Texture({
    source: new BufferImageSource({ resource: pixels, width, height, alphaMode: 'premultiplied-alpha', scaleMode: 'linear' }),
  });
}

/** One mesh of quads in `colors`, whose `texture` has them. */
export class SwatchMesh {
  readonly writer: QuadWriter;
  readonly mesh: Mesh;
  private readonly geometry: MeshGeometry;

  constructor(texture: Texture, colors: readonly number[] = SWATCHES) {
    this.writer = new QuadWriter(colors);
    const { positions, uvs } = this.writer;
    this.geometry = new MeshGeometry({ positions, uvs, indices: this.indices() });
    // A batched one would share a buffer with the buildings, and every step would send all of them to the card again.
    this.geometry.batchMode = 'no-batch';
    this.mesh = new Mesh({ geometry: this.geometry, texture });
  }

  private indices(): Uint32Array {
    const quads = this.writer.positions.length / 8;
    return Uint32Array.from({ length: quads * 6 }, (_, i) => Math.floor(i / 6) * 4 + [0, 1, 2, 0, 2, 3][i % 6]);
  }

  /** Show the quads written since `begin`. */
  upload(): void {
    // Most have nobody. Not `visible`: Pixi would collect everything on the stage again.
    if (this.writer.isEmpty && this.mesh.alpha === 0) return;
    this.mesh.alpha = this.writer.isEmpty ? 0 : 1;
    this.writer.end();
    const { positions, uvs } = this.writer;
    if (positions !== this.geometry.positions) this.geometry.indices = this.indices();
    this.geometry.positions = positions;
    this.geometry.uvs = uvs;
  }

  destroy(): void {
    this.mesh.destroy();
    this.geometry.destroy(true);
  }
}

/** Of a ship at its harbour: over the quay where its water is before it, and else behind all that is built. */
function quayLayer({ route: { anchor, way } }: Ship, turn: Turn, depth: DepthOrder): number {
  const { x, y } = turn.way(way), at = turn.tile(anchor);
  return x + y > 0 ? depth.zIndexAt(at.x, at.y) + BEFORE_QUAY : BOATS;
}

/** The corner of its airport in the picture. */
const airportAt = ({ route: { anchor } }: Flight, turn: Turn): Rect => turn.rect({ ...anchor, ...structureFootprintSize('airport') });

/** The tiles of the picture on which a herd stands. */
function blockOf({ place }: Herd, world: CityView): Rect {
  const origin = coreOf(world).getOrigin();
  return turnOf(world).rect({ x: place.x + origin.x, y: place.y + origin.y, w: 2, h: 2 });
}

/** The tiles of the picture under a great lake. */
const lakeAt = ({ x, y }: TileCoord, turn: Turn): Rect => turn.rect({ x, y, w: 3, h: 3 });
const lakeLayer = ({ x, y }: Rect, depth: DepthOrder): number => depth.zIndexAt(x + PARK_TILE.x, y + PARK_TILE.y) + ON_LAKE;

/** Behind it is all that ends before its two middle tiles, and before it all that begins after them. */
const herdLayer = ({ x, y }: Rect, depth: DepthOrder): number => Math.max(depth.zIndexAt(x + 1, y), depth.zIndexAt(x, y + 1)) + ON_BLOCK;

export class LifeRenderer {
  private readonly traffic = new CarTraffic();
  private readonly people = new FootTraffic();
  private readonly herds = new Herds();
  private readonly birds = new Birds();
  private rinks: Rink[] = [];
  private parkRinks: (Rink & TileCoord)[] = [];
  private ice: Ice | null = null;
  /** The ground and the city that the skaters know, only once there is anybody on the ice. */
  private iceFor = -1;
  private rinksFor = -1;
  /** The city that they know. */
  private plannedFor = -1;
  private readonly boats = new BoatTrips();
  private readonly ships = new ShipTrips();
  private readonly flights = new Flights();
  /** The ground, the tracks, the bridges, the harbours and the airports that they know. */
  private boatsFor = '';
  /** By z-index. */
  private readonly layers = new Map<number, SwatchMesh>();
  private readonly parkLayers = new ParkLayers();
  private readonly texture: Texture;
  /** Per chimney, until the city changes. */
  private readonly smokeZ = new Map<string, number>();
  private dustZ: ReadonlyMap<Dust, number> = new Map();
  private lastBounds = '';
  private lastRevision = -1;
  /** Dust was drawn or smoke held back, so the next frame differs from this one. */
  private building = false;
  /** Every building is a low block: smoke would come out of the air. */
  private low = false;
  /** What the points of the meshes were written for. */
  private drawn: View | null = null;
  /** The time of that frame: a paused game stays as it is unless the player chooses another one. */
  private drawnTime: { hour: number; season: SeasonNow } | null = null;
  /** Seconds since then, by the frame clock and at the pace of the game. */
  private since = 0;
  private waiting = 0;
  /** Seconds the smoke and the trains have moved. */
  private clock = 0;

  constructor(private readonly buildingContainer: Container) {
    this.texture = swatchTexture(SWATCHES);
  }

  showDaylight(light: Daylight, snow = 0): void {
    this.texture.source.resource.set(colorPicture(swatchesIn(light, snow)).pixels);
    this.texture.source.update();
  }

  /**
   * `seconds` since the last frame, and the `speed` of the game: 0 while it is paused. `listBuildings` gives those
   * drawn now, with `depth` as their order.
   */
  render(
    world: CityView,
    depth: DepthOrder,
    listBuildings: () => readonly PickTarget[],
    bounds: VisibleTileBounds,
    view: View,
    seconds: number,
    speed: number,
    construction: Construction,
    trains: readonly TrainRun[],
    low: boolean,
    now: { hour: number; season: SeasonNow },
    parks?: ParkPlans,
  ): void {
    const opacity = shareOfFade(view.zoom, FADE_ZOOM);
    if (opacity === 0) {
      this.hide();
      return;
    }
    if (low !== this.low) {
      this.low = low;
      // The smoke goes and comes back also while the game is paused.
      this.lastBounds = '';
      this.drawn = null;
    }
    let listed: readonly PickTarget[] | undefined;
    const buildings = () => (listed ??= listBuildings());
    const cityChanged = depth.revision !== this.lastRevision;
    const core = coreOf(world);
    if (cityChanged || this.boatsFor === '') {
      const waters = `${watersRevision(core)} ${workingHarbours(core).map(({ id }) => id)}`;
      if (waters !== this.boatsFor) {
        const routes = shipRoutes(core);
        this.ships.plan(routes);
        this.boats.plan(watersOf(core, routes.flatMap(({ tiles }) => tiles)));
      }
      this.boatsFor = waters;
    }
    const turn = turnOf(world);
    if (cityChanged) {
      this.flights.plan(flightRoutes(core));
      this.herds.plan(core);
    }
    const peopleOpacity = shareOfFade(view.zoom, PEOPLE_FADE);
    if (peopleOpacity > 0 && this.plannedFor !== depth.revision) {
      this.people.plan(pavementsOf(core, parks));
      this.plannedFor = depth.revision;
      // In time for the layers.
      this.lastBounds = '';
    }
    const snow = shareOf('winter', now.season);
    const skating = peopleOpacity > 0 && isSkating(snow);
    if (skating && this.rinksFor !== depth.revision) {
      if (this.ice === null || this.iceFor !== core.getTerrainRevision()) this.ice = iceOf(core);
      this.iceFor = core.getTerrainRevision();
      this.rinks = rinksOf(core, this.ice);
      this.parkRinks = parks ? parkRinksOf(parks) : [];
      this.rinksFor = depth.revision;
    }
    this.prepareLayers(world, depth, buildings, bounds, view, construction, trains.length > 0, skating);
    this.since += seconds;
    this.waiting += seconds * PACE[speed];
    const { drawn } = this;
    if (drawn !== null && !cityChanged && !this.building) {
      const viewMoved = drawn.left !== view.left || drawn.top !== view.top || drawn.right !== view.right || drawn.bottom !== view.bottom;
      // The meshes lie on the map, so a drag moves them without new points.
      const isSameTime = this.drawnTime?.hour === now.hour && this.drawnTime.season === now.season;
      if (viewMoved ? this.since < DRAG_STEP : this.waiting === 0 && isSameTime) return;
    }

    this.clock += this.waiting;
    this.traffic.step(this.waiting, streetsOf(coreOf(world)), view, turn, peopleOpacity > 0 ? this.people : undefined, now.hour > 21 || now.hour < 6);
    this.boats.step(this.waiting);
    this.ships.step(this.waiting);
    this.flights.step(this.waiting);
    this.herds.step(this.waiting);
    this.birds.step(this.waiting, view, turn, now);
    if (peopleOpacity > 0) this.people.step(this.waiting, view, turn, peopleOut(now.hour, shareOf('winter', now.season)), (x, y, side) => this.traffic.isClear(x, y, side));
    this.drawn = view;
    this.drawnTime = now;
    this.building = construction.isActive();
    this.since = 0;
    this.waiting = 0;

    for (const { writer } of this.layers.values()) writer.begin();
    const boats = this.boats.boats.map((boat) => ({ boat, at: turn.point(boatPlace(boat)) })).sort((a, b) => a.at.x + a.at.y - b.at.x - b.at.y);
    for (const { boat } of boats) {
      const place = (behind: number) => {
        const at = boatPlace(boat, behind);
        return { ...turn.point(at), dir: turn.way(at.dir) };
      };
      drawBoat(this.layer(BOATS).writer, place, turn.way(WIND), boat.number, opacity * boatOpacity(boat, shareOf('winter', now.season)));
    }
    if (skating) {
      const today = { hour: now.hour, snow };
      this.drawSkaters(BOATS, this.rinks.flatMap((rink) => skatersOn(rink, this.clock, today)).map((skater) => ({ ...skater, at: { ...turn.point(skater.at), dir: turn.way(skater.at.dir) } })), 0, peopleOpacity);
      for (const rink of this.parkRinks) {
        const lake = lakeAt(rink, turn);
        if (!isBuildingVisible(footprintCells(lake), bounds.buildings)) continue;
        const skaters = skatersOn(rink, this.clock, today).map(({ at, ...skater }) => ({ ...skater, at: { ...at, x: lake.x + at.x, y: lake.y + at.y } }));
        this.drawSkaters(lakeLayer(lake, depth), skaters, world.getTerrain().getRenderHeight(lake.x, lake.y), peopleOpacity);
      }
    }
    for (const ship of this.ships.ships) {
      const seen = shipPlace(ship);
      if (seen === null) continue;
      const place = (behind: number) => {
        const at = shipPlace(ship, behind)!;
        return { ...turn.point(at), dir: turn.way(at.dir) };
      };
      drawShip(this.layer(isAtQuay(ship.route, seen) ? quayLayer(ship, turn, depth) : BOATS).writer, place, seen.wake, ship.kind, ship.number, opacity * seen.opacity);
    }
    const surface = surfaceOf(world);
    const planes = low ? [] : this.flights.planes.flatMap((plane) => {
      const seen = planePlace(plane);
      return seen === null ? [] : [{ plane, seen, at: turn.point(seen) }];
    });
    for (const { plane, seen, at } of planes.sort((a, b) => a.at.x + a.at.y - b.at.x - b.at.y)) {
      const corner = airportAt(plane, turn);
      const layer = this.layer(seen.z > 0 ? SKY : depth.zIndexAt(corner.x, corner.y) + ON_TARMAC);
      drawPlane(layer.writer, { ...seen, ...at, dir: turn.way(seen.dir) }, groundLift(surface, { x: corner.x + 0.5, y: corner.y + 0.5 }), plane.number, opacity * seen.opacity * construction.inUse(corner));
    }
    if (peopleOpacity > 0) for (const herd of this.herds.herds) this.drawHerd(herd, world, depth, bounds, peopleOpacity * herdOpacity(herd, shareOf('winter', now.season)));
    const { flock } = this.birds;
    if (flock !== null && !low) {
      const birds = flying(flock).map((bird) => ({ beat: bird.beat, at: tileToScreen(turn.point(bird)) }));
      for (const { beat, at } of birds.sort((a, b) => a.at.y - b.at.y)) drawBird(this.layer(SKY).writer, at, turn.way(flock.dir), beat, flock.kind, opacity);
    }
    // Those on one road can hide each other.
    const onRoad: { depth: number; draw: () => void }[] = [];
    const isRoad = (x: number, y: number) => world.getMap().getTile(x, y)?.type === TileType.ROAD;
    for (const car of this.traffic.cars.map((car) => seenCar(car, turn))) {
      // Between two tiles it counts to the one behind, or its tail would show in front of a building there.
      const [rearX, rearY] = [Math.floor(car.rear.x), Math.floor(car.rear.y)];
      const own = depth.layerAt(car.x, car.y);
      const z = depth.roadZIndex(isRoad(rearX, rearY) ? Math.min(own, depth.layerAt(rearX, rearY)) : own);
      const layer = this.layer(world.getRails().has(car.x, car.y) && isInFarLane(car) ? z + BEHIND_PILLARS : z);
      const pose = carPose(car, surface);
      onRoad.push({ depth: pose.x + pose.y, draw: () => drawCar(layer.writer, car.kind, CAR_COLORS[car.color], pose, opacity * carOpacity(car)) });
    }
    if (peopleOpacity > 0) for (const walker of this.people.walkers) {
      const at = turn.point(walker.at);
      onRoad.push({ depth: at.x + at.y, draw: () => this.drawPeople(walker, at, world, surface, depth, now.season, peopleOpacity * walkerOpacity(walker)) });
    }
    for (const { draw } of onRoad.sort((a, b) => a.depth - b.depth)) draw();
    for (const part of trains.flatMap((run) => trainParts(run, this.clock))) {
      const { x, y } = part.tile;
      if (!isTileVisible(part.tile, bounds.buildings)) continue;
      drawCarriage(this.layer(depth.roadZIndex(depth.layerAt(x, y)) + TRAINS).writer, part, opacity);
    }
    for (const chimney of low ? [] : smokingChimneys(world, depth, view)) {
      drawPuffs(this.layer(this.smokeZIndex(chimney, depth, buildings)).writer, puffsAbove(chimney, this.clock), opacity * construction.inUse(chimney.tile));
    }
    for (const dust of construction.clouds()) {
      drawPuffs(this.layer(this.dustZ.get(dust)!).writer, construction.puffsOf(dust), opacity, DUST_SWATCHES);
    }
    for (const layer of this.layers.values()) layer.upload();
  }

  private drawHerd(herd: Herd, world: CityView, depth: DepthOrder, bounds: VisibleTileBounds, opacity: number): void {
    const block = blockOf(herd, world);
    if (opacity === 0 || !isBuildingVisible(footprintCells(block), bounds.buildings)) return;
    const { writer } = this.layer(herdLayer(block, depth));
    const [turn, origin, lift] = [turnOf(world), coreOf(world).getOrigin(), world.getTerrain().getRenderHeight(block.x, block.y)];
    const animals = grazers(herd, this.clock).map((grazer) => ({ ...grazer, at: turn.point({ x: grazer.at.x + origin.x, y: grazer.at.y + origin.y }) }));
    for (const { animal, at, dir, pose } of animals.sort((a, b) => a.at.x + a.at.y - b.at.x - b.at.y)) drawAnimal(writer, tileToScreenWithHeight(at, lift), turn.way(dir), pose, animal, opacity);
  }

  /** In the picture, on ice at the height `lift`. */
  private drawSkaters(z: number, skaters: readonly Skater[], lift: number, opacity: number): void {
    const { writer } = this.layer(z);
    for (const { at, look, phase, opacity: own } of [...skaters].sort((a, b) => a.at.x + a.at.y - b.at.x - b.at.y)) {
      if (own > 0) drawWalker(writer, tileToScreenWithHeight(at, lift), at.dir, phase, look, 'onIce', opacity * own);
    }
  }

  private drawPeople(walker: Walker, at: ScreenCoord, world: CityView, surface: TerrainView, depth: DepthOrder, season: SeasonNow, opacity: number): void {
    const turn = turnOf(world);
    const { stroll } = walker.piece;
    const inPark = stroll !== null && !stroll.pavement;
    const tile = turn.tile(walker.piece);
    const dir = turn.way(walker.dir);
    // No track runs through a park.
    const z = inPark ? this.parkLayers.layerOf(zInPark(at, walker.piece, turn, depth)) : depth.roadZIndex(depth.layerAt(tile.x, tile.y));
    const isFar = at.x - tile.x + at.y - tile.y < 1;
    const out = this.layer(world.getRails().has(tile.x, tile.y) && isFar ? z + BEHIND_PILLARS : z).writer;
    // One after the other they put on a coat.
    const wear: Wear = shareOf('winter', season) > walker.lane ? 'warm' : shareOf('summer', season) > walker.lane ? 'light' : 'usual';
    const phase = walker.rest > 0 || walker.crossing?.isWalking === false ? null : walker.walked / STRIDE;
    const ground = ({ x, y }: ScreenCoord) => fracToLocal(x, y, groundLift(surface, { x, y }));
    const { led } = walker;
    const drawOwn = () => drawWalker(out, ground(at), dir, phase, walker.look, wear, opacity);
    if (led === null) return drawOwn();
    const ledAt = turn.point(walker.ledAt);
    const isBehind = !facing({ x: ledAt.x - at.x, y: ledAt.y - at.y }).near;
    if (!isBehind) drawOwn();
    if (typeof led === 'number') drawDog(out, ground(ledAt), dir, phase, led, opacity);
    // Not in step.
    else drawWalker(out, ground(ledAt), dir, phase && phase + 0.4, led, wear, opacity);
    if (isBehind) drawOwn();
  }

  private smokeZIndex(chimney: SmokingChimney, depth: DepthOrder, buildings: () => readonly PickTarget[]): number {
    const key = `${chimney.x},${chimney.y},${chimney.seed}`;
    let z = this.smokeZ.get(key);
    if (z === undefined) this.smokeZ.set(key, (z = smokeZIndex(chimney, depth, buildings())));
    return z;
  }

  private layer(z: number): SwatchMesh {
    let layer = this.layers.get(z);
    if (layer === undefined) {
      layer = new SwatchMesh(this.texture);
      layer.mesh.zIndex = z;
      this.buildingContainer.addChild(layer.mesh);
      this.layers.set(z, layer);
    }
    return layer;
  }

  /** Have all layers ready when other tiles come into view or the city changes, because then the stage changes anyway. */
  private prepareLayers(
    world: CityView, depth: DepthOrder, buildings: () => readonly PickTarget[], bounds: VisibleTileBounds, view: View, construction: Construction, hasTrains: boolean, skating: boolean,
  ): void {
    const withPeople = view.zoom > PEOPLE_FADE[0];
    const key = `${boundsKey(bounds.terrain)} ${withPeople} ${skating}`;
    const cityChanged = depth.revision !== this.lastRevision;
    if (cityChanged) this.smokeZ.clear();
    else if (key === this.lastBounds) return;
    this.lastBounds = key;
    this.lastRevision = depth.revision;
    // All that can come into view before the bounds change again.
    const { x: dx, y: dy } = stepPx(view.zoom);
    const reach = { ...view, left: view.left - dx, right: view.right + dx, top: view.top - dy, bottom: view.bottom + dy };
    const used = new Set((this.low ? [] : smokingChimneys(world, depth, reach)).map((chimney) => this.smokeZIndex(chimney, depth, buildings)));
    for (const { x, y } of iterateVisibleTiles(bounds.terrain)) {
      if (world.getMap().getTile(x, y)?.type !== TileType.ROAD) continue;
      const z = depth.roadZIndex(depth.layerAt(x, y));
      used.add(z);
      if (world.getRails().has(x, y)) used.add(z + BEHIND_PILLARS);
    }
    // A train is as high above the ground as a house, so it can be seen from below the edge of the view.
    if (hasTrains) for (const { x, y } of iterateVisibleTiles(bounds.buildings)) {
      if (world.getRails().has(x, y)) used.add(depth.roadZIndex(depth.layerAt(x, y)) + TRAINS);
    }
    if (cityChanged) this.dustZ = dustZIndices(construction.clouds(), depth, buildings());
    for (const dust of construction.clouds()) used.add(this.dustZ.get(dust)!);
    if (this.boats.boats.length + this.ships.ships.length + (skating ? this.rinks.length : 0) > 0) used.add(BOATS);
    for (const ship of this.ships.ships) used.add(quayLayer(ship, turnOf(world), depth));
    if (!this.low) used.add(SKY);
    for (const rink of skating ? this.parkRinks : []) {
      const lake = lakeAt(rink, turnOf(world));
      if (isBuildingVisible(footprintCells(lake), bounds.buildings)) used.add(lakeLayer(lake, depth));
    }
    if (withPeople) for (const herd of this.herds.herds) {
      const block = blockOf(herd, world);
      if (isBuildingVisible(footprintCells(block), bounds.buildings)) used.add(herdLayer(block, depth));
    }
    for (const plane of this.low ? [] : this.flights.planes) {
      const corner = airportAt(plane, turnOf(world));
      used.add(depth.zIndexAt(corner.x, corner.y) + ON_TARMAC);
    }
    const turn = turnOf(world);
    const steps = withPeople ? stepsOf(this.people.parkWays().filter((way) => isTileVisible(turn.tile(way), bounds.buildings)), turn, depth) : [];
    if (steps.length > 0) {
      const things = this.buildingContainer.children.filter(({ zIndex }) => zIndex > BOATS && !this.layers.has(zIndex)).map((child) => ({
        z: child.zIndex,
        sides: () => {
          const { minX, maxX } = child.getLocalBounds();
          return [child.x + minX * Math.abs(child.scale.x), child.x + maxX * Math.abs(child.scale.x)] as const;
        },
      }));
      for (const z of this.parkLayers.plan([...things, ...[...used].map((z) => ({ z }))], steps)) used.add(z);
    }
    for (const z of used) this.layer(z);
    for (const [z, layer] of this.layers) {
      if (used.has(z)) continue;
      layer.destroy();
      this.layers.delete(z);
    }
  }

  /** Nothing moves and nothing is drawn until the next `render`. */
  hide(): void {
    if (this.layers.size === 0) return;
    for (const layer of this.layers.values()) layer.destroy();
    this.layers.clear();
    this.lastBounds = '';
    this.drawn = null;
  }

  destroy(): void {
    this.hide();
    this.texture.destroy(true);
    forgetStamps();
  }
}
