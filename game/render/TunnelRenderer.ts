/**
 * The subway as a map of its network, over everything built: the tunnels, the entrances, its central stations, and the
 * tunnel that a click would dig. The tunnels follow from the entrances (`tunnels` in core), so nothing here is remembered.
 */

import { Container, Graphics, GraphicsContext } from 'pixi.js';
import { centralStations } from '../core/downtown';
import type { Structure } from '../core/StructureMap';
import { entranceNear, subwayStations, tunnelCells, tunnels } from '../core/subway';
import type { ScreenCoord, TileCoord } from '../types/coordinates';
import { coreOf, turnOf, type CityView } from './cityView';
import { tileToScreen } from './IsoTransform';
import { groundLift } from './life/carTraffic';
import { dashes, trainAt } from './subwayShapes';
import { LOW_BLOCK_PX } from './visuals/polygon/lowBlock';
import { SUBWAY } from './visuals/style/buildingColors';

/** Px on a map that is not zoomed out. `edge` is dark and lies under what is drawn on it, so that a line shows on every roof. */
const EDGE_COLOR = 0x24323a;
const TUNNEL = { edge: 9, width: 6 } as const;
/** The walk between a station and its entrance. */
const WALK = { edge: 5, width: 2 } as const;
const PLAN = { edge: 6, width: 3, dash: 9 } as const;
/** Radii. Tracks can join a station to the subway without a line of it, so all have its colour in their `core`. */
const STOP = { entrance: 5, station: 8, core: 4, ring: 2.5 } as const;
const TRAIN = { length: 12, height: 5 } as const;
const STOP_COLOR = 0xffffff;

/** The entrance that a click would build, and the one its tunnel would lead to. In tiles of core. */
export interface TunnelPlan {
  at: TileCoord;
  to: TileCoord | null;
}

export class TunnelRenderer {
  private readonly lines = new Graphics();
  /** Below the stops, so that a train goes into its station. */
  private readonly trains = new Container();
  private readonly train = new GraphicsContext().roundRect(-TRAIN.length / 2, -TRAIN.height / 2, TRAIN.length, TRAIN.height, 2.5).fill(STOP_COLOR);
  private readonly stops = new Graphics();
  private readonly planned = new Graphics();
  /** The tunnels on the screen, a point for every cell. */
  private ways: ScreenCoord[][] = [];
  /** Everything that the lines depend on. */
  private key = '';
  private plan: TunnelPlan | null = null;
  private planChanged = false;
  private seconds = 0;

  constructor(private readonly container: Container) {
    container.addChild(this.lines, this.trains, this.stops, this.planned);
  }

  setPlan(plan: TunnelPlan | null): void {
    this.plan = plan;
    this.planChanged = true;
  }

  /** `isShown`: in the view of the subway; a plan shows all in any view. `lineScale` widens all on a map zoomed out. `seconds` since the last frame, 0 while the trains stand. */
  render(world: CityView, isShown: boolean, lineScale: number, seconds: number): void {
    this.container.visible = isShown || this.plan !== null;
    if (!this.container.visible) return;
    const core = coreOf(world);
    const [entrances, rails, stations] = [core.getEntrances(), core.getRails(), centralStations(core.getStructureMap().iterStructures())];
    const key = [entrances.revision, rails.revision, world.getTerrainRevision(), lineScale, ...stations.map(({ id }) => id)].join();
    const changed = key !== this.key;
    this.key = key;
    const { width } = entrances;
    /** Where the ground above the middle of a tunnel is, by a point of core in tiles. */
    const place = (x: number, y: number): ScreenCoord => {
      const point = turnOf(world).point({ x, y });
      const at = tileToScreen(point);
      return { x: at.x, y: at.y - groundLift(world.getTerrain(), point) };
    };
    const middle = (cell: number) => place((cell % width) + 0.5, Math.floor(cell / width) + 0.5);
    const stroke = (graphics: Graphics, lines: readonly ScreenCoord[][], { edge, width: line }: { edge: number; width: number }, color: number) => {
      // All edges first, or one would cut through the line that it meets.
      for (const style of [{ color: EDGE_COLOR, width: edge }, { color, width: line }]) {
        for (const points of lines) graphics.poly(points, false).stroke({ ...style, width: style.width * lineScale, cap: 'round', join: 'round' });
      }
    };
    const stop = (graphics: Graphics, { x, y }: ScreenCoord, radius: number) =>
      graphics.circle(x, y, (radius + STOP.ring) * lineScale).fill(EDGE_COLOR).circle(x, y, radius * lineScale).fill(STOP_COLOR);

    if (changed) {
      const cells = entrances.cells();
      const between = (from: number, to: number) => tunnelCells(from, to, width).map(middle);
      this.ways = tunnels(cells, width).map(({ from, to }) => between(from, to));
      this.lines.clear();
      stroke(this.lines, this.ways, TUNNEL, SUBWAY.line);
      this.stops.clear();
      const ownStations = subwayStations(cells, stations, rails).map((station) => ({ at: middleOf(station, place), entrance: entranceNear(station, cells, width) }));
      stroke(this.stops, ownStations.flatMap(({ at, entrance }) => (entrance === null ? [] : [[at, middle(entrance)]])), WALK, STOP_COLOR);
      for (const cell of cells) stop(this.stops, middle(cell), STOP.entrance);
      for (const { at: { x, y } } of ownStations) stop(this.stops, { x, y }, STOP.station).circle(x, y, STOP.core * lineScale).fill(SUBWAY.line);
      for (const old of this.trains.removeChildren()) old.destroy();
      for (let i = 0; i < this.ways.length; i++) this.trains.addChild(new Graphics(this.train)).scale.set(lineScale);
    }
    if (changed || this.planChanged) {
      this.planChanged = false;
      this.planned.clear();
      if (this.plan !== null) {
        const [at, to] = [this.plan.at, this.plan.to].map((tile) => (tile === null ? null : tile.y * width + tile.x));
        if (to !== null) stroke(this.planned, dashes(tunnelCells(at!, to, width).map(middle), PLAN.dash * lineScale), PLAN, STOP_COLOR);
        stop(this.planned, middle(at!), STOP.entrance);
      }
    }
    this.seconds += seconds;
    this.trains.visible = core.getSubwayRiders().riders > 0;
    this.ways.forEach((way, i) => {
      const along = trainAt(way.length - 1, this.seconds);
      const cell = Math.min(Math.floor(along), way.length - 2);
      const [from, to] = [way[cell], way[cell + 1]];
      const part = along - cell;
      const train = this.trains.children[i];
      train.position.set(from.x + (to.x - from.x) * part, from.y + (to.y - from.y) * part);
      train.rotation = Math.atan2(to.y - from.y, to.x - from.x);
    });
  }

  destroy(): void {
    this.container.destroy({ children: true });
    this.train.destroy();
  }
}

/** On the sign of its low block. */
function middleOf({ footprint }: Structure, place: (x: number, y: number) => ScreenCoord): ScreenCoord {
  const [first, last] = [footprint[0], footprint[footprint.length - 1]];
  const { x, y } = place((first.x + last.x + 1) / 2, (first.y + last.y + 1) / 2);
  return { x, y: y - LOW_BLOCK_PX };
}
