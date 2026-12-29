import { expect, it } from 'vitest';
import { cityStatus, sampleOf } from './cityStatus';
import type { MilestoneStatus } from './milestoneStatus';
import { nextHistory } from './sampleStats';
import type { StatsSample } from './sampleStats';
import { isLandmark, landmarksIn } from '@/game/core/StructureMap';
import { missingServices } from '@/game/core/growthBlockers';
import { World } from '@/game/core/World';
import { executeClick, executeDrag, planAction, tickUpdate } from '@/game/engine';
import { Tool } from '@/game/tools';
import { DEMAND_NOUNS, TOOL_INFO } from './toolInfo';

const { ROAD, BULLDOZE, TERRAIN_LEVEL, POWER_PLANT, WATER_TOWER, PARK, CENTRAL_STATION, ZONE_RESIDENTIAL: HOMES, ZONE_COMMERCIAL: SHOPS, ZONE_INDUSTRIAL: INDUSTRY } = Tool;
const SERVICES: readonly Tool[] = [Tool.POLICE_STATION, Tool.FIRE_STATION, Tool.HOSPITAL, Tool.SCHOOL];

/** A field inside a ring of road, and what it is used for. */
type Lot = { x: number; y: number; use?: Tool; park?: boolean; station?: boolean };
type Action = { tool: Tool; x: number; y: number; toX: number; toY: number };

/**
 * Someone who does only what the goal card says. One action every 4 ticks (seconds at 1x); the last one gets 16 ticks to
 * show before the next look at the card. The player's own part is where to build: on flat land beside the city, and
 * services in the middle of the buildings without one, but only once the card speaks of them.
 */
class CardPlayer {
  readonly world = new World(64, 64, { regenerate: false });
  longestWait = 0;
  /** The tick on which the city became one. */
  megacity = Infinity;
  /** What the card said of the next building, without repeats, until a landmark stood. */
  readonly needsBefore: string[] = [];
  /** Parks built where `Show` leads. */
  parksShown = 0;
  private card!: MilestoneStatus;
  private samples: StatsSample[] = [];
  private readonly lots: Lot[] = [];
  private readonly home: Lot;
  private readonly queue: Action[] = [];
  private turn = 0;

  constructor(seed: number, private readonly w: number, private readonly h: number) {
    this.world.reset({ regenerate: true, seed });
    for (let x = 1; x + w < 64; x += w + 1) for (let y = 1; y + h < 64; y += h + 1) this.lots.push({ x, y });
    const flat = this.lots.filter((lot) => this.isFlat(lot));
    const flatAround = (lot: Lot) => flat.filter((other) => this.distance(lot, other) < 15).length;
    this.home = flat.sort((a, b) => flatAround(b) - flatAround(a))[0];
  }

  private distance(a: Lot, b: Lot): number {
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  private isFlat({ x, y }: Lot): boolean {
    for (let i = -1; i <= this.w; i++) {
      for (let j = -1; j <= this.h; j++) if (!this.world.getTerrain().isFlatTile(x + i, y + j, (a, b) => this.world.isWater(a, b))) return false;
    }
    return true;
  }

  private add(tool: Tool, x: number, y: number, toX = x, toY = y): void {
    this.queue.push({ tool, x, y, toX, toY });
  }

  /** Puts roads around the free lot nearest to `by` that touches the city. Zones look for level ground; services, which must reach someone, make it. */
  private take(use: Tool, by = this.home): Lot {
    const { w, h } = this;
    const used = this.lots.filter((lot) => lot.use !== undefined);
    const touches = (a: Lot, b: Lot) => Math.abs(a.x - b.x) / (w + 1) + Math.abs(a.y - b.y) / (h + 1) === 1;
    const free = used.length === 0 ? [this.home] : this.lots.filter((lot) => lot.use === undefined && used.some((other) => touches(lot, other)));
    const flat = free.filter((lot) => this.isFlat(lot));
    const lot = (flat.length > 0 && by === this.home ? flat : free).sort((a, b) => this.distance(a, by) - this.distance(b, by))[0];
    lot.use = use;
    const [left, top, right, bottom] = [lot.x - 1, lot.y - 1, lot.x + w, lot.y + h];
    if (!this.isFlat(lot)) {
      const onRoad = ([x, y]: number[]) => used.some((other) => x >= other.x - 1 && x <= other.x + w && y >= other.y - 1 && y <= other.y + h);
      const [x, y] = [[left, top], [right, top], [left, bottom], [right, bottom]].find(onRoad)!;
      this.add(TERRAIN_LEVEL, x, y, left + right - x, top + bottom - y);
    }
    this.add(ROAD, left, top, right, top);
    this.add(ROAD, left, bottom, right, bottom);
    this.add(ROAD, left, top, left, bottom);
    this.add(ROAD, right, top, right, bottom);
    return lot;
  }

  /** One lot of one of the `types`, each in its turn. */
  private zone(...types: Tool[]): void {
    const tool = types[this.turn++ % types.length];
    const { x, y } = this.take(tool);
    this.add(tool, x, y, x + this.w - 1, y + this.h - 1);
  }

  private zoned(): Lot[] {
    return this.lots.filter(({ use }) => use === HOMES || use === SHOPS || use === INDUSTRY);
  }

  private buildServices(tools: readonly Tool[], by?: Lot): void {
    const lot = this.take(Tool.SCHOOL, by);
    const inRow = Math.floor(this.w / 2);
    tools.forEach((tool, i) => this.add(tool, lot.x + 2 * (i % inRow), lot.y + 2 * Math.floor(i / inRow)));
  }

  /** Opens Services in Data, as the card says, and builds all four in the middle of the buildings that lack one there. */
  private serve(): void {
    const short = [...this.world.getMap().getBuildings().iterBuildings()].filter((building) => missingServices(this.world, building).length > 0).map(({ anchor }) => anchor);
    if (short.length === 0) return;
    const far = (at: Lot) => short.reduce((sum, other) => sum + this.distance(at, other), 0);
    this.buildServices(SERVICES, short.reduce((best, at) => (far(at) < far(best) ? at : best)));
  }

  /** Among homes if there are any, because the Garden asks for people who live near parks. */
  private buildPark(): void {
    const free = this.zoned().filter((lot) => !lot.park && !this.hasLandmark(lot));
    const lot = free.find(({ use }) => use === HOMES) ?? free[0];
    lot.park = true;
    const [x, y] = [lot.x + this.w - 2, lot.y + this.h - 1];
    this.add(BULLDOZE, x, y);
    this.add(PARK, x, y);
  }

  /** The bulldozer would take it too. */
  private hasLandmark({ x, y }: Lot): boolean {
    return this.world.getStructureMap().getAllStructures().some(({ type, footprint }) => isLandmark(type) && footprint.some((tile) => tile.x >= x && tile.x < x + this.w && tile.y >= y && tile.y < y + this.h));
  }

  /** On the busiest road, away from the other stations. */
  private buildStation(): void {
    const traffic = this.world.getTrafficMap();
    const cars = ({ x, y }: Lot) => {
      let sum = 0;
      for (let i = -1; i <= this.w; i++) sum += traffic.getCongestion(x + i, y - 1) + traffic.getCongestion(x + i, y + this.h);
      return sum;
    };
    const stations = this.lots.filter(({ station }) => station);
    const lot = this.zoned().filter((zone) => !this.hasLandmark(zone) && stations.every((station) => this.distance(zone, station) >= 9)).sort((a, b) => cars(b) - cars(a))[0];
    lot.station = true;
    this.add(BULLDOZE, lot.x, lot.y, lot.x + 1, lot.y + 1);
    this.add(CENTRAL_STATION, lot.x, lot.y);
  }

  /** On a field of its own, or where that is too narrow, on the nearest free land: across the fields it would keep their roads from closing. */
  private buildLandmark(tool: Tool): void {
    if (this.w >= 3 && this.h >= 3) {
      const { x, y } = this.take(tool);
      return this.add(tool, x, y);
    }
    const tiles = Array.from({ length: 62 * 62 }, (_, i) => ({ x: i % 62, y: Math.floor(i / 62) })).sort((a, b) => this.distance(a, this.home) - this.distance(b, this.home));
    const { x, y } = tiles.find((tile) => planAction(tool, tile, tile, this.world).reason === null)!;
    this.add(tool, x, y);
  }

  private build(names: readonly string[]): void {
    const wanted = (tool: Tool) => names.includes(TOOL_INFO[tool].name);
    const services = SERVICES.filter(wanted);
    if (wanted(WATER_TOWER)) {
      const { x, y } = this.lots.find(({ use }) => use === POWER_PLANT)!;
      this.add(WATER_TOWER, x + this.w - 1, y);
    }
    if (services.length > 0) this.buildServices(services);
    if (wanted(PARK)) this.buildPark();
    if (wanted(CENTRAL_STATION)) this.buildStation();
  }

  private obey(text: string): void {
    const buildings = text.match(/ also needs: (.*)\.$/);
    const land = text.match(/zone (?:more )?(.*) (?:beside a road|by a road near services)\.$/);
    const plant = text === 'Homes need power: build a Power Plant beside the road.' || /^Short of power: |^Power is running low: /.test(text);
    if (buildings) this.build(buildings[1].split(', '));
    else if (/^Draw a road, then zone homes beside it\.$|^People need homes: zone Residential beside a road\.$/.test(text)) this.zone(HOMES);
    else if (plant) {
      const { x, y } = this.take(POWER_PLANT);
      this.add(POWER_PLANT, x, y);
    } else if (land) {
      const asked = ([[DEMAND_NOUNS.residential, HOMES], [DEMAND_NOUNS.commercial, SHOPS], [DEMAND_NOUNS.industrial, INDUSTRY]] as const).filter(([noun]) => land[1].includes(noun));
      this.zone(...asked.map(([, tool]) => tool));
    } else if (text.endsWith(' lack a service: see Services in Data.')) this.serve();
    else if (/ A park here helps \d+\.$/.test(text)) {
      this.parksShown++;
      this.add(PARK, this.card.parkAt!.x, this.card.parkAt!.y);
    }
    else if (/: choose the Low tax in Stats /.test(text)) this.world.chooseTaxRate('low');
    else if (/zone more blocks/i.test(text)) this.zone(HOMES, SHOPS, HOMES, INDUSTRY);
    else if (/zone commercial (?:and industrial too|or industrial land beside a road)\.$/i.test(text)) this.zone(SHOPS, INDUSTRY);
    else if (/: add jobs and parks\.$/.test(text)) {
      this.zone(SHOPS, INDUSTRY);
      this.buildPark();
    } else if (text.endsWith(' have no job. Zone shops and industry.')) this.zone(SHOPS, INDUSTRY);
    else if (text.endsWith(' Add services and parks near homes.')) {
      this.serve();
      this.buildPark();
    } else if (text.endsWith(': cut taxes or add parks.')) this.world.chooseTaxRate('low');
    else if (text.endsWith(' See busy roads in Data.')) this.buildStation();
    else if (/: raise the tax in Stats\.$|^High tax .*: lower it in Stats/.test(text)) this.world.chooseTaxRate('normal');
    else if (/ put parks near /.test(text)) this.buildPark();
    else if (/you can build the /i.test(text)) this.buildLandmark(text.includes('Sky Tower') ? Tool.SKY_TOWER : Tool.BOTANICAL_GARDEN);
    // Only what these say to wait for may leave the player without a job.
    else if (!/ The next costs [\d,]+\.$|^Megacity needs a landmark\. The .* costs [\d,]+\.$|^Save [\d,]+ for |^For the Sky Tower, grow skyscrapers with |People are about to move in\.$|More buildings are on the way\.$/.test(text)) throw new Error(`What does the player do now? ${text}`);
  }

  /** Until so many `people` live there, or for `ticks`. */
  play(ticks: number, people: number): this {
    const { world, queue } = this;
    let [lastLook, lastAction] = [-Infinity, 0];
    for (let tick = 0; tick < ticks && world.getPopulation() < people; tick++) {
      if (tick % 8 === 0) {
        const sim = tickUpdate(world);
        this.samples = nextHistory(this.samples, sampleOf(sim, this.samples.at(-1)));
        this.card = cityStatus(sim, this.samples).milestone;
        const { needs } = this.card;
        if (needs !== null && needs !== this.needsBefore.at(-1) && landmarksIn(world.getStructureMap().iterStructures()).length === 0) this.needsBefore.push(needs);
        if (this.card.tier === 'Megacity') this.megacity = Math.min(this.megacity, tick);
      }
      if (tick % 4 === 0) {
        this.longestWait = Math.max(this.longestWait, tick - lastAction);
        // On a tick that has just read the card: an old one asks for what was built since.
        if (queue.length === 0 && tick - lastLook >= 16 && tick % 8 === 0) {
          lastLook = tick;
          for (const text of [this.card.notice?.text, this.card.needs, this.card.advice]) if (text) this.obey(text);
        }
        const next = queue[0];
        const to = next && { x: next.toX, y: next.toY };
        const plan = next && planAction(next.tool, next, to, world);
        if (plan && plan.cost <= world.getMoney() && plan.reason !== 'reserve') {
          queue.shift();
          const { changedTiles } = next.x === to.x && next.y === to.y ? executeClick(next.tool, next, world) : executeDrag(next.tool, next, to, world);
          if (changedTiles.length > 0) lastAction = tick;
        }
      }
      world.tick();
    }
    return this;
  }
}

it.each([
  ['C15A1E11', 'blocks', 4, 4],
  ['8F3A21C0', 'strips', 9, 2],
  ['00C0FFEE', 'blocks', 4, 4],
])('the goal card alone leads to a Megacity and then to 16,000 people on map %s in %s, and never leaves the player idle', (seed, _, w, h) => {
  const { world, longestWait, megacity, needsBefore, parksShown } = new CardPlayer(parseInt(seed, 16), w, h).play(1700, 16_000);
  expect(megacity).toBeLessThanOrEqual(1300);
  expect(world.getPopulation()).toBeGreaterThanOrEqual(16_000);
  expect(longestWait).toBeLessThanOrEqual(60);
  expect(parksShown).toBeGreaterThan(0);
  // A landmark once earned stays earned while the player saves for it.
  const earned = needsBefore.findIndex((text) => /landmark(\. The|: you can)/.test(text));
  expect(earned).toBeGreaterThanOrEqual(0);
  expect(needsBefore.slice(earned).filter((text) => text.includes('put parks'))).toEqual([]);
});
