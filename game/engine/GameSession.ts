/**
 * GameSession: composition root for World/PixiApp/handlers/dispatch
 *
 * Owns execution state (ToolManager, World, Pixi, input handlers). React
 * keeps only mount/unmount + the tool bridge and passes stable forwarder
 * callbacks so the session never holds a stale prop closure.
 */

import { PixiApp, isWebGLSupported } from '../render/PixiApp';
import type { BeachScene } from '../render/beachShapes';
import { LOW_VIEWS, type DataView } from '../render/dataView';
import { distanceToDeck, type DrawnDeck } from '../render/buildingPick';
import type { GridGround } from '../render/gridLines';
import type { Direction } from '../render/turn';
import { DAYTIME, SEASON, type Daytime, type SeasonChoice } from '../storedChoice';
import { DayClock, START_HOUR, type Phase } from '../render/dayClock';
import { SeasonClock } from '../render/seasonClock';
import { feastFor, isNewYearFeast } from '../render/life/feast';
import { sightTiles } from '../render/sights';
import { drawLandmark } from '../render/visuals/polygon/landmarks';
import { topRange } from '../render/visuals/polygon/zoneLooks';
import { SoundPlayer } from '../audio/SoundPlayer';
import type { SoundName } from '../audio/sounds';
import { getWorld, savePicture, saveWorld, clearSave, lastVisit, rememberVisit, type CityVisit } from '../core/worldStore';
import { PointerHandler } from '../input/PointerHandler';
import { CameraController } from '../input/CameraController';
import { ToolManager } from '../input/ToolManager';
import { Tool } from '../tools/Tool';
import { TOOL_KEYS, toolForKey } from '../tools/toolKeys';
import { KeyboardHandler } from '../input/KeyboardHandler';
import { executeClick, executeDrag, lineRidersNow, planAction } from './CommandDispatcher';
import type { ActionPlan } from './CommandDispatcher';
import { plannedReach } from './reach';
import type { Reach } from '../core/reach';
import { plannedBuildings } from './plannedBuildings';
import { inspectTile } from './inspectTile';
import type { TileInfo } from './inspectTile';
import { GameLoop, DEFAULT_SPEED_MULTIPLIER } from '../core/GameLoop';
import type { HappinessParts, World, WorldDate } from '../core/World';
import type { DemandVector } from '../core/Demand';
import { PARK_COST, STARTING_FUNDS, EMPTY_CITY_HAPPINESS, ZONE_GROWTH_INTERVAL } from '../core/World';
import { EMPTY_CITY_DEMAND } from '../core/Demand';
import type { TileCoord, ScreenCoord } from '../types/coordinates';
import type { ToolResult } from '../tools';
import { hasSite } from '../tools/ToolActions';
import type { GameLoopTickInfo, SpeedMultiplier } from '../core/GameLoop';
import { TILE_COLORS } from '../render/visuals/palette';
import { BUS_STOP, SUBWAY } from '../render/visuals/style/buildingColors';
import { installDevApi, uninstallDevApi } from './devApi';
import { FUNDING_FULL_PER_MILLE } from '../core/serviceFunding';
import { isSkyscraper } from '../core/Building';
import { CITY, METROPOLIS, missingForGrowth, missingForNext, offRoad } from '../core/milestones';
import { littleLand, nextSteps, roadsFull, wantedTypes } from '../core/nextStep';
import { remembered } from '../core/remembered';
import { unserved } from '../core/growthBlockers';
import type { Unserved } from '../core/growthBlockers';
import { NONE_HELD, landHeld } from '../core/landHeld';
import type { LandHeld } from '../core/landHeld';
import { newLandIn } from '../core/openLand';
import { reachAt } from '../core/reach';
import { CityNotes } from './cityNotes';
import { PeopleNews } from './peopleNews';
import { blackout } from '../core/blackout';
import { canSparePlant, powerUse, type PowerUse } from '../core/powerPlants';
import type { Blackout } from '../core/blackout';
import type { MapKind } from '../core/mapKinds';
import type { TaxRate } from '../core/taxes';
import type { NextStep } from '../core/nextStep';
import { centralStationCount } from '../core/downtown';
import { NO_LANDMARK_PROGRESS, landmarkProgress } from '../core/landmarks';
import type { LandmarkProgress } from '../core/landmarks';
import { isLandmark, isStructureType, landmarksIn } from '../core/StructureMap';
import type { LandmarkType, StructureType } from '../core/StructureMap';
import { TileType } from '../core/Tile';

// Drag-preview colors sourced from the shared palette so there's one source of truth.
const DRAG_PREVIEW_COLORS: Partial<Record<Tool, number>> = {
  [Tool.ZONE_RESIDENTIAL]: TILE_COLORS['zone_residential'],
  [Tool.ZONE_COMMERCIAL]: TILE_COLORS['zone_commercial'],
  [Tool.ZONE_INDUSTRIAL]: TILE_COLORS['zone_industrial'],
  [Tool.BULLDOZE]: 0xff3b30,
  [Tool.TERRAIN_UP]: 0x6dd06d,
  [Tool.TERRAIN_DOWN]: 0x6db0e0,
  [Tool.POWER_PLANT]: TILE_COLORS['power_plant'],
  [Tool.WIND_TURBINE]: TILE_COLORS['wind_turbine'],
  [Tool.SOLAR_FARM]: TILE_COLORS['solar_farm'],
  [Tool.NUCLEAR_PLANT]: TILE_COLORS['nuclear_plant'],
  [Tool.FUSION_PLANT]: TILE_COLORS['fusion_plant'],
  [Tool.WATER_TOWER]: TILE_COLORS['water_tower'],
  [Tool.POLICE_STATION]: TILE_COLORS['police_station'],
  [Tool.FIRE_STATION]: TILE_COLORS['fire_station'],
  [Tool.HOSPITAL]: TILE_COLORS['hospital'],
  [Tool.SCHOOL]: TILE_COLORS['school'],
  [Tool.PARK]: TILE_COLORS['park'],
  [Tool.CENTRAL_STATION]: TILE_COLORS['central_station'],
  [Tool.HARBOUR]: TILE_COLORS['harbour'],
  [Tool.FERRY_TERMINAL]: TILE_COLORS['ferry_terminal'],
  [Tool.AIRPORT]: TILE_COLORS['airport'],
  [Tool.BOTANICAL_GARDEN]: TILE_COLORS['botanical_garden'],
  [Tool.SKY_TOWER]: TILE_COLORS['sky_tower'],
  [Tool.RAIL]: 0xc9c5ba,
  [Tool.BUS_STOP]: BUS_STOP.sign,
  [Tool.SUBWAY]: SUBWAY.line,
};

function shapesLand(tool: Tool): boolean {
  return tool === Tool.TERRAIN_UP || tool === Tool.TERRAIN_DOWN || tool === Tool.TERRAIN_LEVEL;
}

function findSkyscraper(world: World): TileCoord | null {
  for (const building of world.getMap().getBuildings().iterBuildings()) {
    if (isSkyscraper(building)) return { x: building.structureRect.x, y: building.structureRect.y };
  }
  return null;
}

/** The worst ground whose tiles the grid outlines with `tool` in hand: where it fits without work on the ground. Roads also go on even slopes, and zones on all dry land, where Bulldoze has to follow them; a track goes on any ground, a bus stop or a subway entrance on none but a road. */
function gridFor(tool: Tool): GridGround | null {
  if (tool === Tool.SELECT || tool === Tool.RAIL || tool === Tool.BUS_STOP || tool === Tool.SUBWAY) return null;
  if (tool === Tool.ROAD) return 'slope';
  if (shapesLand(tool)) return 'water';
  return isStructureType(tool) ? 'flat' : 'dry';
}

/**
 * The tile that `tool` acts on when `drawn` is the tile of what is drawn under the pointer; null leaves it to the ground there.
 * A deck is drawn almost one tile above its own, and a shelter over the land behind its road, so for Bulldoze the ground there would be
 * a building that nobody pointed at.
 */
export function meantByDrawn(tool: Tool, drawn: TileCoord | null, world: World): TileCoord | null {
  if (drawn === null || tool === Tool.SELECT) return drawn;
  if (tool !== Tool.RAIL && tool !== Tool.BULLDOZE) return null;
  if (world.getRails().has(drawn.x, drawn.y) || (tool === Tool.BULLDOZE && [world.getBusStops(), world.getEntrances()].some((layer) => layer.has(drawn.x, drawn.y)))) return drawn;
  return tool === Tool.RAIL && world.getMap().getTile(drawn.x, drawn.y)?.type === TileType.CENTRAL_STATION ? drawn : null;
}

/** A second click or tap this near to a deck that went, in screen px, is meant for the same thing; two taps of a finger are easily this far apart. */
const SAME_PLACE_PX = 24;

/**
 * Remembers the decks, bus stops and subway entrances that Bulldoze took. Where one was drawn still means its tile until the pointer has been away from
 * all of them: a double click, or the same drag again, would otherwise also take what is drawn behind it.
 */
export class DeckHold {
  private decks: DrawnDeck[] = [];
  /** The last place that Bulldoze was asked about and the one that was last pressed, with what it meant there. */
  private last: { point: ScreenCoord; tile: TileCoord | null } | null = null;
  private pressed: typeof this.last = null;
  /** Where clicks and drags began and ended on one of the decks: the rim of a platform is far from the middle of its deck. */
  private ends: ScreenCoord[] = [];

  /** The place that was asked about just now is where a click or drag begins. */
  press(): void {
    this.pressed = this.last;
  }

  /** Call it after each action of Bulldoze, before the next frame. */
  keep(gone: ReadonlyArray<DrawnDeck>): void {
    this.decks.push(...gone);
    for (const end of [this.pressed, this.last]) {
      if (gone.some(({ tile }) => tile.x === end?.tile?.x && tile.y === end.tile.y)) this.ends.push(end!.point);
    }
  }

  /** What `tool` means at `point`: for Bulldoze a deck that was drawn there, unless another one still is. */
  pick(tool: Tool, meant: TileCoord | null, point: ScreenCoord, zoom: number): TileCoord | null {
    if (tool !== Tool.BULLDOZE) return meant;
    this.last = { point, tile: meant };
    if (this.decks.length === 0) return meant;
    const near = this.decks
      .map((deck) => ({ tile: deck.tile, distance: distanceToDeck(deck, point) }))
      .reduce((best, deck) => (deck.distance < best.distance ? deck : best));
    const fromEnd = Math.min(...this.ends.map(({ x, y }) => Math.hypot(point.x - x, point.y - y)));
    if (Math.min(near.distance, fromEnd) * zoom < SAME_PLACE_PX) return meant ?? near.tile;
    this.forget();
    return meant;
  }

  /** Another tool is in hand, or the map was turned, so the places are those of the old picture. */
  forget(): void {
    this.decks = [];
    this.ends = [];
  }
}

/** Played once per click or drag that changed tiles. A Record, so a new tool does not compile without a choice. */
const TOOL_SOUNDS: Record<Tool, SoundName | null> = {
  [Tool.SELECT]: null,
  [Tool.ROAD]: 'place',
  [Tool.RAIL]: 'place',
  [Tool.ZONE_RESIDENTIAL]: 'place',
  [Tool.ZONE_COMMERCIAL]: 'place',
  [Tool.ZONE_INDUSTRIAL]: 'place',
  [Tool.TERRAIN_UP]: 'place',
  [Tool.TERRAIN_DOWN]: 'place',
  [Tool.TERRAIN_LEVEL]: 'place',
  [Tool.POWER_PLANT]: 'structure',
  [Tool.WIND_TURBINE]: 'structure',
  [Tool.SOLAR_FARM]: 'structure',
  [Tool.NUCLEAR_PLANT]: 'structure',
  [Tool.FUSION_PLANT]: 'structure',
  [Tool.WATER_TOWER]: 'structure',
  [Tool.POLICE_STATION]: 'structure',
  [Tool.FIRE_STATION]: 'structure',
  [Tool.HOSPITAL]: 'structure',
  [Tool.SCHOOL]: 'structure',
  [Tool.PARK]: 'structure',
  [Tool.CENTRAL_STATION]: 'structure',
  [Tool.HARBOUR]: 'structure',
  [Tool.FERRY_TERMINAL]: 'structure',
  [Tool.AIRPORT]: 'structure',
  [Tool.BUS_STOP]: 'structure',
  [Tool.SUBWAY]: 'structure',
  [Tool.BOTANICAL_GARDEN]: 'milestone',
  [Tool.SKY_TOWER]: 'milestone',
  [Tool.BULLDOZE]: 'demolish',
};

/**
 * Snapshot passed to `onTickUpdate`. Bundled into one object rather than positional
 * args: it is 30 fields fanned out across four engine-internal emit sites plus the
 * hand-written `stableForwarders` wrapper in GameCanvas, and same-typed neighbors
 * (happiness, congestion) would silently swap under a positional list with no compiler
 * error. TypeScript also accepts a SHORTER-arity callback for a longer signature, so a
 * forwarder left un-updated would have dropped the new field at runtime, unflagged.
 */
export interface TickUpdate {
  tick: number;
  dirt: number;
  mapTiles: number;
  population: number;
  money: number;
  date: WorldDate;
  demand: DemandVector;
  happiness: number;
  /** City-wide congestion index in [0, 1]; same value getHappiness() subtracts via HAPPINESS_W_TRAFFIC. */
  congestion: number;
  /** Null in a city without homes and jobs; see World.getHappinessParts. */
  happinessParts: HappinessParts | null;
  employed: number;
  unemployed: number;
  /** Non-abandoned C/I capacity INCLUDING road-less buildings that can never fill (see `LaborResult` in laborMarket.ts). */
  jobsCapacity: number;
  /** Tax income for the next settled month at the current population; see World.monthlyTaxIncome. */
  monthlyIncome: number;
  /** Upkeep due for the next settled month across all structures, roads and buildings; see World.monthlyUpkeep. */
  monthlyUpkeep: number;
  /** Share of last month's upkeep actually paid, as an integer per-mille (1000 = paid in full); see World.getServiceFundingPerMille. */
  serviceFundingPerMille: number;
  /** Highest population tier ever reached, an index into MILESTONES; never drops within a city. */
  milestone: number;
  /** Buildings the next tier still waits for; empty at the last tier. */
  missingForNext: readonly StructureType[];
  /** Buildings without which nothing grows past level 1, as far as none stands; see missingForGrowth in milestones.ts. */
  missingForGrowth: readonly StructureType[];
  /** Buildings that stand but do nothing, because no road touches one of their kind; see offRoad in milestones.ts. */
  offRoad: readonly StructureType[];
  /** Null while every building has power. */
  blackout: Blackout | null;
  /** What the city uses and what its plants make; see powerPlants.ts. */
  power: PowerUse;
  /** The city earns less than its upkeep, and a plant could go; see canSparePlant. */
  plantToSpare: boolean;
  /** The rate `monthlyIncome` is at, and the one that comes into force at the month's end. */
  taxRate: TaxRate;
  nextTaxRate: TaxRate;
  /** Central stations standing; the price of the next one depends on it. */
  centralStations: number;
  /** The landmarks that stand; the price of the next one depends on them. */
  landmarks: readonly LandmarkType[];
  /** How far the city is with what they ask for. Not counted before Metropolis, when none can be built. */
  landmarkProgress: LandmarkProgress;
  /** People who take the train to work. Whoever changes between it, or the subway, and a bus is in the rows of both; see lineRidersNow. */
  railRiders: number;
  /** People who take the subway to work, and the entrances that stand. */
  subwayRiders: number;
  subwayEntrances: number;
  /** People who take the bus to work, and the stops that stand. */
  busRiders: number;
  busStops: number;
  /** What all riders pay, each once, and what visitors spend for the next settled month; `monthlyIncome` is without either. */
  monthlyFares: number;
  monthlyVisitorIncome: number;
  /** Both. */
  monthlyFees: number;
  /** See nextStep.ts. */
  nextSteps: readonly NextStep[];
  littleLand: boolean;
  roadsFull: boolean;
  /** See hasSite in ToolActions.ts. */
  noSite: boolean;
  /** See growthBlockers.ts. */
  unserved: Unserved;
  /** See landHeld.ts. None below City, where the card asks for the first of each building. */
  landHeld: LandHeld;
}

/** Buildings change with each growth pass only, and it takes milliseconds in a large city. An action of the player changes the money too, which a park costs. */
const landHeldNow = remembered<LandHeld>(
  (world) => `${Math.floor(world.getTick() / ZONE_GROWTH_INTERVAL)}/${world.getMoney()}`,
  // Without the money for any, each tile that helps would be planned in vain.
  (world) => landHeld(world, (tile) => world.getMoney() >= PARK_COST && planAction(Tool.PARK, tile, tile, world).reason === null),
);

/** What lies on the map and who has power decide it, and in a Settlement the demand too. How far a building has grown does not. */
const nextStepsNow = remembered<readonly NextStep[]>(
  (world) => [
    world.getLandRevision(), world.getMap().getBuildings().revision, world.getStructureMap().revision, world.getPowerMap().revision,
    world.getMilestone() === 0 && wantedTypes(world.getDemand()),
  ].join(),
  nextSteps,
);

const littleLandNow = remembered((world) => world.getLandRevision(), littleLand);
const roadsFullNow = remembered((world) => world.getLandRevision(), roadsFull);
const hasSiteNow = remembered((world) => world.getLandRevision(), hasSite);

/** What the goal card, Stats and the toolbar need, for every place that emits a TickUpdate. */
function milestoneFields(world: World | null): Pick<TickUpdate, 'happinessParts' | 'milestone' | 'missingForNext' | 'missingForGrowth' | 'offRoad' | 'blackout' | 'power' | 'plantToSpare' | 'taxRate' | 'nextTaxRate' | 'centralStations' | 'landmarks' | 'landmarkProgress' | 'railRiders' | 'subwayRiders' | 'subwayEntrances' | 'busRiders' | 'busStops' | 'monthlyFares' | 'monthlyVisitorIncome' | 'monthlyFees' | 'nextSteps' | 'littleLand' | 'roadsFull' | 'noSite' | 'unserved' | 'landHeld'> {
  const milestone = world?.getMilestone() ?? 0;
  const structures = world?.getStructureMap().getAllStructures() ?? [];
  const lines = world ? lineRidersNow(world) : { train: 0, subway: 0 };
  const monthlyFares = world?.monthlyFares() ?? 0, monthlyVisitorIncome = world?.monthlyVisitorIncome() ?? 0;
  return {
    happinessParts: world?.getHappinessParts() ?? null,
    milestone,
    missingForNext: missingForNext(milestone, structures),
    missingForGrowth: missingForGrowth(structures),
    offRoad: world ? offRoad(world.getMap(), structures) : [],
    blackout: world && blackout(world),
    power: world ? powerUse(world) : { need: 0, supply: 0 },
    plantToSpare: world !== null && world.monthlyTaxIncome() + monthlyFares + monthlyVisitorIncome < world.monthlyUpkeep() && canSparePlant(world),
    taxRate: world?.getTaxRate() ?? 'normal',
    nextTaxRate: world?.getNextTaxRate() ?? 'normal',
    centralStations: centralStationCount(structures),
    landmarks: landmarksIn(structures),
    landmarkProgress: world && milestone >= METROPOLIS ? landmarkProgress(world.getMap(), world.getStructureMap()) : NO_LANDMARK_PROGRESS,
    railRiders: lines.train,
    subwayRiders: lines.subway,
    subwayEntrances: world?.getEntrances().count() ?? 0,
    busRiders: world?.getBuses().riders ?? 0,
    busStops: world?.getBusStops().count() ?? 0,
    monthlyFares,
    monthlyVisitorIncome,
    // Not asked for again, because that would count both twice.
    monthlyFees: monthlyFares + monthlyVisitorIncome,
    nextSteps: world ? nextStepsNow(world) : [],
    littleLand: world !== null && littleLandNow(world),
    roadsFull: world !== null && roadsFullNow(world),
    noSite: world !== null && !hasSiteNow(world),
    unserved: world ? unserved(world) : { lacking: 0, total: 0, empty: 0 },
    landHeld: world && milestone >= CITY ? landHeldNow(world) : NONE_HELD,
  };
}

/** The world as the HUD shows it right now. */
export function tickUpdate(world: World): TickUpdate {
  // Read happiness before congestion: getHappiness() drains traffic dirtiness via its
  // land-value cascade, so the getTrafficMap() read below never forces its own recompute.
  const happiness = world.getHappiness();
  return {
    tick: world.getTick(),
    dirt: world.countDirt(),
    mapTiles: world.getMap().totalTiles,
    population: world.getPopulation(),
    money: world.getMoney(),
    date: world.getDate(),
    // Labor is fresh after this (getDemand counts it unless the traffic just has), so
    // employed/unemployed/jobsCapacity here are always plain reads.
    demand: world.getDemand(),
    happiness,
    congestion: world.getTrafficMap().getCongestionIndex(),
    employed: world.getEmployed(),
    unemployed: world.getUnemployed(),
    jobsCapacity: world.getJobsCapacity(),
    monthlyIncome: world.monthlyTaxIncome(),
    monthlyUpkeep: world.monthlyUpkeep(),
    serviceFundingPerMille: world.getServiceFundingPerMille(),
    ...milestoneFields(world),
  };
}

/** What the held tool would do where the pointer is, and what it would reach from there (see plannedReach). */
export interface PlannedAction {
  plan: ActionPlan;
  reach: Reach | null;
}

export interface GameSessionCallbacks {
  onTileHover?: (tile: TileCoord | null) => void;
  onTileClick: (tile: TileCoord) => void;
  /**
   * Fires on a SELECT-tool click with a snapshot of the inspected tile, or
   * null when a non-SELECT tool clicks (which dismisses the info panel). The
   * session does not send it again: the receiver re-reads the tile after each onTickUpdate.
   * `screen` is the viewport-relative click position, for opening the panel away from it.
   */
  onTileInspect?: (info: TileInfo | null, screen: ScreenCoord) => void;
  onFpsUpdate: (fps: number) => void;
  onCameraUpdate: (x: number, y: number, zoom: number) => void;
  /** What the held tool would do where the pointer is, planned again after every tick; null while no footprint shows. */
  onAction?: (action: PlannedAction | null) => void;
  /** After a click or drag: the plan it had and where the pointer was, or the first tile that refuses a road or track. Null once the map turns. */
  onRefused?: (refused: { plan: ActionPlan; screen: ScreenCoord } | null) => void;
  onToolChange?: (tool: Tool) => void;
  /** Escape while Select is already held: it has no tool to drop, so it closes a panel. */
  onEscape?: () => void;
  onTickUpdate?: (update: TickUpdate) => void;
  /** Fires once when the running simulation reaches a new tier; loading or starting a city never fires it. */
  onMilestone?: (to: number) => void;
  /** The same for a number of people to aim for; see PeopleNews. */
  onPeople?: (people: number) => void;
  /** Fires when a running city without a skyscraper gets one; `tile` is where it stands. */
  onSkyscraper?: (tile: TileCoord) => void;
  /**
   * React-state mirror callbacks. Fire after the session has accepted/applied
   * the authoritative pause/speed value — either via the GameLoop on a
   * Toolbar/keyboard command, or directly from a dev-console reset to push the
   * defaults even when `gameLoop` is still null. React MUST NOT
   * push state back into the engine.
   */
  onSpeedChange?: (multiplier: SpeedMultiplier) => void;
  onPauseChange?: (paused: boolean) => void;
  /** Fires at start with the stored choice, then on every toggle. */
  onMuteChange?: (muted: boolean) => void;
  /** The side the map is seen from: at start for a city left before, then after every turn. */
  onTurn?: (direction: Direction) => void;
  /** Fires when somebody else, or nobody, shows on the tile whose info is open. */
  onBeachScene?: (scene: BeachScene | null) => void;
  /** Fires on every toggle; a session starts with the buildings as they are. */
  onLowChange?: (low: boolean) => void;
  /** Fires with the first picture for the stored choice, then for every other one. */
  onDaytimeChange?: (daytime: Daytime) => void;
  /** Fires with the first picture, then whenever day, dusk, night or dawn begins. */
  onPhaseChange?: (phase: Phase) => void;
  /** Fires with the first picture, then whenever the light on paper changes: signs on the map have it already, panels need it too. */
  onPaperLight?: (light: number) => void;
  /** Fires with the first picture for the stored choice, then for every other one. */
  onSeasonChange?: (season: SeasonChoice) => void;
  /** The map could not be drawn, or no longer can, so there is no game: neither time nor shortcuts run. */
  onMapFailed?: (webGLOff: boolean) => void;
}

/** At most so often a tab that is hidden takes a picture: who goes to and fro between two tabs should not wait for it. */
const PICTURE_MS = 30_000;

/** The time of day when the player left the last city. A city this tab has shown goes on from there; any other begins in the morning. */
let leftAt = START_HOUR;

/** The hour that the first picture of the city worldStore holds will show. */
export function openingHour(): number {
  const clock = new DayClock();
  clock.hour = lastVisit() ? leftAt : START_HOUR;
  clock.choose(DAYTIME.load(), true);
  return clock.hour;
}

/** The time of the year each city was left at: here, as core knows no seasons. One for all cities would open one in the season of another. */
const years = new WeakMap<CityVisit, number>();

export class GameSession {
  private callbacks: GameSessionCallbacks;
  private toolManager = new ToolManager();
  private pixiApp: PixiApp | null = null;
  private world: World | null = null;
  private pointerHandler: PointerHandler | null = null;
  private cameraController: CameraController | null = null;
  private keyboardHandler: KeyboardHandler | null = null;
  private gameLoop: GameLoop | null = null;
  private soundPlayer = new SoundPlayer();
  private readonly deckHold = new DeckHold();
  /** Pause, speed and view the city was left with; a player who paused to think must not come back to a running city. */
  private readonly visit = lastVisit();
  /**
   * Pause/speed commands received before `gameLoop` exists are queued here and
   * replayed when the loop is constructed in `start()`. Speed: last-write-wins
   * (only the most recent tier needs to apply). Pause: parity matters (odd
   * toggles flip state, even toggles are a no-op).
   */
  private pendingSpeedMultiplier: SpeedMultiplier | null = this.visit?.speed ?? null;
  private pendingPauseToggleCount = this.visit?.paused ? 1 : 0;
  // Buffers the requested view so setDataView() calls before pixiApp exists survive.
  private pendingDataView: DataView = 'none';
  private low = false;
  private daytime = DAYTIME.load();
  private disposed = false;
  /** Start and end of the action whose footprint is showing; null while none is. */
  private planned: { start: TileCoord; end: TileCoord } | null = null;
  /** The tile whose info is open. */
  private selected: TileCoord | null = null;
  private hoverFrame = 0;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private pictureTakenAt = -Infinity;
  private lastSyncedMoney: number | null = null;
  private lastSyncedElapsedDays: number | null = null;
  private lastSyncedMilestone: number | null = null;
  /** Not saved: a city that is loaded with one has it, and says nothing. */
  private hasSkyscraper = false;
  private cityNotes: CityNotes | null = null;
  private peopleNews: PeopleNews | null = null;
  /** By the key that several share: the one last in hand. */
  private readonly lastByKey = new Map<string, Tool>();

  constructor(callbacks: GameSessionCallbacks) {
    this.callbacks = callbacks;
  }

  setTool(tool: Tool): void {
    // React hands back a tool chosen by keyboard, and by then a drag with it may have begun.
    if (tool === this.toolManager.getCurrentTool()) return;
    this.toolManager.setTool(tool);
    this.lastByKey.set(TOOL_KEYS[tool], tool);
    this.deckHold.forget();
    this.pixiApp?.setGrid(gridFor(tool));
    this.pixiApp?.setStopMarks(tool === Tool.BUS_STOP);
    this.pixiApp?.setBuilding(tool !== Tool.SELECT);
    this.pointerHandler?.dropAction();
    this.clearPlan();
    // Tools differ in what they take of the drawing under the pointer (meantByDrawn): a still pointer must not keep the old target.
    this.pointerHandler?.refreshHover();
  }

  /** Mark the tile whose info is open, or the building on it. */
  setSelectedTile(tile: TileCoord | null): void {
    this.selected = tile;
    this.pixiApp?.setSelectedTile(tile);
    if (!this.planned) this.showSelectedReach();
  }

  /** Cells of the building on `tile`, if one stands there. */
  private footprintAt({ x, y }: TileCoord): ReadonlyArray<TileCoord> | undefined {
    const owner = this.world?.getMap().getBuildings().getBuildingAt(x, y) ?? this.world?.getStructureMap().getStructureAt(x, y);
    return owner?.footprint;
  }

  setDataView(view: DataView): void {
    // Always record the latest request so start() can flush it once PixiApp is live.
    this.pendingDataView = view;
    // Apply live if PixiApp already exists (post-init subsequent changes).
    this.pixiApp?.setDataView(view);
  }

  // Both are command entry points (Toolbar AND keyboard both reach the engine through here).
  /** Choosing a speed also ends a pause, the speed it already has included. */
  setSpeedMultiplier(multiplier: SpeedMultiplier): void {
    if (!this.gameLoop) {
      // Queue: last-write-wins for speed (a later valid tier overwrites the pending value).
      // We do NOT validate here — GameLoop.setSpeedMultiplier will validate at flush time.
      this.pendingSpeedMultiplier = multiplier;
      this.pendingPauseToggleCount = 0;
      return;
    }
    // Skipped if the engine is already at this tier — avoid a redundant onSpeedChange emit.
    if (this.gameLoop.getSpeedMultiplier() !== multiplier && this.gameLoop.setSpeedMultiplier(multiplier)) {
      this.callbacks.onSpeedChange?.(multiplier);
    }
    if (this.gameLoop.isPaused()) this.togglePaused();
  }

  togglePaused(): void {
    if (!this.gameLoop) {
      // Queue the toggle parity; flush applies the net effect once the loop exists.
      this.pendingPauseToggleCount++;
      return;
    }
    const next = !this.gameLoop.isPaused();
    this.gameLoop.setPaused(next);
    this.callbacks.onPauseChange?.(next);
  }

  toggleMuted(): void {
    const muted = !this.soundPlayer.isMuted();
    this.soundPlayer.setMuted(muted);
    this.callbacks.onMuteChange?.(muted);
  }

  /** Turn the map by quarters, clockwise on the screen. */
  turn(quarters: number): void {
    this.pixiApp?.turnBy(quarters);
  }

  turnBack(): void {
    this.pixiApp?.turnBack();
  }

  /** Draw all buildings low, or as they are. */
  toggleLow(): void {
    // Nobody would see it before they leave that view.
    if (LOW_VIEWS.has(this.pendingDataView)) return;
    this.low = !this.low;
    this.pixiApp?.setLow(this.low);
    this.callbacks.onLowChange?.(this.low);
  }

  /** Hold the day or the night, or let the time of day pass again: the next choice in turn. */
  nextDaytime(): void {
    // As with the low buildings.
    if (this.pendingDataView !== 'none' || this.pixiApp === null) return;
    this.daytime = this.pixiApp.nextDaytime();
    DAYTIME.save(this.daytime);
    this.callbacks.onDaytimeChange?.(this.daytime);
  }

  /** Hold a season, or let them take turns again. */
  chooseSeason(season: SeasonChoice): void {
    // Before there is a map it only has to be stored: start() reads it.
    SEASON.save(season);
    this.pixiApp?.chooseSeason(season);
    this.callbacks.onSeasonChange?.(season);
  }

  /** Choose the tax from next month on. */
  chooseTaxRate(rate: TaxRate): void {
    if (!this.world?.chooseTaxRate(rate)) return;
    this.scheduleSave();
    // While paused no tick would show it.
    this.callbacks.onTickUpdate?.(tickUpdate(this.world));
  }

  /**
   * Move the map to `tile`, or to the gap between it and `to`, and mark what stands there until the next click on the map; every repair starts with one.
   * With `to` only the tiles themselves are marked: the same tile twice is one to build on, even in a garden.
   */
  showTile(tile: TileCoord, to: TileCoord | null = null): void {
    const building = to === null ? this.world?.getMap().getBuildings().getBuildingAt(tile.x, tile.y) : null;
    const tower = building != null && isSkyscraper(building);
    // The mark lies on the ground, but above everything built: for a tower behind other buildings it would seem to mean the one in front.
    if (tower) return this.showSight(tile);
    this.endShow();
    if (to) this.pixiApp?.showGap(tile, to);
    else this.pixiApp?.showPlace(tile, tile);
    this.pixiApp?.getSelectionRenderer()?.setMarked(to === null ? this.footprintAt(tile) ?? [tile] : to.x === tile.x && to.y === tile.y ? [tile] : [tile, to]);
    // Chosen by keyboard, the pointer can rest on the map.
    this.pointerHandler?.followMap();
  }

  /** Move the map to what stands on `tile`, with a line round it and no tower hiding it until the next click on the map. A park or a bridge has no such line, and fills the middle anyway. */
  showSight(tile: TileCoord): void {
    this.endShow();
    const building = this.world?.getMap().getBuildings().getBuildingAt(tile.x, tile.y);
    const structure = this.world?.getStructureMap().getStructureAt(tile.x, tile.y);
    const { x, y, w, h } = building?.structureRect ?? { ...tile, w: 1, h: 1 };
    // The foot of a tower in the middle would leave its top behind the goal card of a phone.
    const top = building ? topRange({ ...building, w, h })[1] : structure?.type === 'sky_tower' ? drawLandmark('sky_tower').top : 0;
    this.pixiApp?.showPlace({ x, y }, { x: x + w - 1, y: y + h - 1 }, top);
    if (building || (structure && structure.type !== 'park')) this.pixiApp?.setSelectedTile(tile);
    if (this.world) this.pixiApp?.setSightTiles(sightTiles(this.world, tile));
    this.pointerHandler?.followMap();
  }

  /** Take back the marks of the last place shown. */
  private endShow(): void {
    this.pixiApp?.getSelectionRenderer()?.setMarked([]);
    this.pixiApp?.setSelectedTile(this.selected);
    this.pixiApp?.setSightTiles([]);
  }

  /** Do what the tool in hand does, for a click (`start` equals `end`) or a drag that ended at `screen`. True if it changed the city and the next plan has to wait for another tile. */
  private act(start: TileCoord, end: TileCoord, screen: ScreenCoord, execute: (tool: Tool) => ToolResult): boolean {
    this.endShow();
    const tool = this.toolManager.getCurrentTool();
    if (tool === Tool.SELECT) return false;
    const plan = planAction(tool, start, end, this.world!);
    const result = execute(tool);
    this.markIfChanged(tool, result);
    const changed = result.changedTiles.length > 0;
    if (tool === Tool.BULLDOZE) this.deckHold.keep(this.pixiApp?.goneDecks() ?? []);
    if (changed) {
      // The next click on the same tile shapes the land again, so it needs its price.
      if (shapesLand(tool)) this.showPlan(end, end);
      // A city has only one, so there is nothing more to build with this tool.
      else if (isLandmark(tool)) {
        this.setTool(Tool.SELECT);
        this.callbacks.onToolChange?.(Tool.SELECT);
      }
      // With any other tool the new plan would at once refuse to build over what now stands there.
      else {
        this.clearPlan();
        // A tower must not cover again what was just done behind it. The next hover or a lifted finger ends it.
        this.pixiApp?.setToolTile(end);
      }
      this.callbacks.onRefused?.({ plan, screen });
    } else {
      this.showPlan(start, end);
      // A few red tiles refuse a whole road. A lifted finger clears them right after this event, just when the bubble appears.
      if (plan.preview.allOrNothingBlocked) queueMicrotask(() => this.showPlan(start, end));
      this.callbacks.onRefused?.({ plan, screen: this.refusingTile(plan) ?? screen });
    }
    return changed && !shapesLand(tool);
  }

  /** Where the tile that the refusal of a whole road or track speaks of is in the window: at the pointer the bubble could hide it. Null for other plans, and out of view. */
  private refusingTile({ preview }: ActionPlan): ScreenCoord | null {
    const at = preview.allOrNothingBlocked && this.pixiApp?.placeOf(preview.rejected[0]);
    if (!at) return null;
    return at.x > 0 && at.x < window.innerWidth && at.y > 0 && at.y < window.innerHeight ? at : null;
  }

  // Redraw tiles and play the tool's sound only if a command actually changed core state,
  // and persist after a short delay so rapid drags coalesce into one write.
  private markIfChanged(tool: Tool, result: ToolResult): void {
    if (result.changedTiles.length === 0) return;
    // A terrain edit redraws more than these: the renderer sees it by the terrain revision.
    this.pixiApp?.markChanged([...result.changedTiles, ...result.affectedTiles], [...result.removedBuildingIds, ...result.cutBuildingIds]);
    this.scheduleSave();
    const sound = TOOL_SOUNDS[tool];
    if (sound) this.soundPlayer.play(sound);
    // Sync HUD immediately so Dirt: jumps on bulldoze without waiting for next tick.
    const update = tickUpdate(this.world!);
    this.callbacks.onTickUpdate?.(update);
    this.playCityNote(update);
    // Keep tracker in sync; tool mutation already scheduled a save via scheduleSave above.
    this.lastSyncedMoney = update.money;
    this.lastSyncedElapsedDays = this.world!.getElapsedDays();
  }

  private playCityNote(update: TickUpdate): void {
    const note = this.cityNotes?.next(update);
    if (note) this.soundPlayer.play(note);
  }

  private scheduleSave(): void {
    // Never restart a pending timer: at 2x and 3x ticks arrive at least every 500 ms, so
    // restarting on each one would hold the save off for as long as the game runs.
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      if (this.world) saveWorld(this.world);
    }, 500);
  }

  /** Bypasses the save delay and writes the world to localStorage immediately. */
  saveNow(): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    if (this.world) saveWorld(this.world);
  }

  /** Keep how the city looks now for the home screen. The city is saved first: a picture must never cost any of it. */
  takePicture(): void {
    // Before the loop exists there is no map yet.
    if (this.gameLoop === null) return;
    this.pictureTakenAt = performance.now();
    savePicture(() => this.pixiApp?.takePicture() ?? null);
  }

  /** Leaving must not lose what the save delay still holds. A page that is reloaded or closed never gets to dispose(). */
  private flushSave = (): void => {
    if (this.saveTimer) this.saveNow();
  };

  private handleVisibility = (): void => {
    // A phone can close a page in the background without another event.
    this.flushSave();
    // Browsers slow a hidden page down or halt it, each in its own way, so nobody could foresee how far the city would get. Not the player's pause: the button and the speed stay.
    if (document.hidden) this.gameLoop?.stop();
    else this.gameLoop?.start();
    if (document.hidden && performance.now() - this.pictureTakenAt > PICTURE_MS) this.takePicture();
  };

  private performDestructiveReset(opts: { seed?: number; kind?: MapKind; clearSaveAfter: boolean; regenerate?: boolean }): void {
    // Step 1: cancel pending save timer.
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    // Step 2: reset world (regenerate defaults to true for existing callers).
    const regenerate = opts.regenerate ?? true;
    this.world?.reset({ regenerate, seed: regenerate ? opts.seed : undefined, kind: opts.kind });
    // Step 3: conditionally clear the persisted save.
    if (opts.clearSaveAfter) {
      clearSave();
    }
    // Step 4: reset loop/pause/speed mirrors.
    this.gameLoop?.reset();
    // Drop any queued pause/speed commands so a dev-console reset during the
    // pre-`gameLoop` window cannot replay stale toggles after defaults are restored.
    this.pendingSpeedMultiplier = null;
    this.pendingPauseToggleCount = 0;
    this.gameLoop?.setPaused(false);
    this.gameLoop?.setSpeedMultiplier(DEFAULT_SPEED_MULTIPLIER);
    // Step 5: emit tick HUD sync.
    // Mirror callbacks fire even when gameLoop is null so React HUD/Toolbar snap back to defaults immediately.
    this.callbacks.onPauseChange?.(false);
    this.callbacks.onSpeedChange?.(DEFAULT_SPEED_MULTIPLIER);
    // Read post-reset money (reset already set STARTING_FUNDS; avoids ordering coupling).
    const m = this.world ? this.world.getMoney() : STARTING_FUNDS;
    this.callbacks.onTickUpdate?.({
      tick: 0,
      dirt: 0,
      mapTiles: this.world?.getMap().totalTiles ?? 0,
      population: 0,
      money: m,
      date: this.world ? this.world.getDate() : { year: 1, month: 1, day: 1 },
      demand: this.world ? this.world.getDemand() : EMPTY_CITY_DEMAND,
      happiness: this.world ? this.world.getHappiness() : EMPTY_CITY_HAPPINESS,
      // reset() already sets trafficDirty = false and clears the map, so this is a plain read.
      congestion: this.world ? this.world.getTrafficMap().getCongestionIndex() : 0,
      employed: this.world ? this.world.getEmployed() : 0,
      unemployed: this.world ? this.world.getUnemployed() : 0,
      jobsCapacity: this.world ? this.world.getJobsCapacity() : 0,
      monthlyIncome: this.world ? this.world.monthlyTaxIncome() : 0,
      monthlyUpkeep: this.world ? this.world.monthlyUpkeep() : 0,
      serviceFundingPerMille: this.world ? this.world.getServiceFundingPerMille() : FUNDING_FULL_PER_MILLE,
      ...milestoneFields(this.world),
    });
    this.lastSyncedMoney = m;
    this.lastSyncedElapsedDays = this.world ? this.world.getElapsedDays() : 0;
    this.lastSyncedMilestone = this.world ? this.world.getMilestone() : 0;
    this.hasSkyscraper = false;
    const opened = this.world && tickUpdate(this.world);
    this.cityNotes = opened && new CityNotes(opened);
    this.peopleNews = opened && new PeopleNews(opened.population, opened.mapTiles);
    // Step 6: clear selected/hover and the footprint.
    this.clearPlan();
    this.setSelectedTile(null);
    this.endShow();
    this.pixiApp?.setHoverTile(null);
    // Step 7: mark renderer dirty.
    this.pixiApp?.getTileRenderer()?.markDirty();
  }

  /**
   * Dev console only: the current city becomes an empty one on the default seed. Players start cities from the home screen.
   */
  resetWorld(): void {
    this.performDestructiveReset({ clearSaveAfter: true });
  }

  /**
   * Reset to an all-MIN_LAND_ELEVATION, all-grass canvas. TEST/DEBUG only —
   * players start cities from the home screen (worldStore.newCity).
   * Water is derived from elevation — no flat canvas contains water by default.
   */
  resetFlat(): void {
    this.performDestructiveReset({ regenerate: false, clearSaveAfter: true });
  }

  /**
   * Destructive reset — terrain is foundational; shares cleanup with resetWorld().
   * Policy diff: regenerated state is saved immediately, not cleared.
   */
  regenerateTerrain(seed?: number, kind?: MapKind): void {
    this.performDestructiveReset({ seed, kind, clearSaveAfter: false });
    this.saveNow();
  }

  /** Show what the current tool would do from `start` to `end`: the hovered or pressed tile, or a drag. */
  private showPlan(start: TileCoord, end: TileCoord): void {
    const tool = this.toolManager.getCurrentTool();
    if (tool === Tool.SELECT) return;
    this.planned = { start, end };
    const plan = planAction(tool, start, end, this.world!);
    this.applyToolPreview(plan);
    this.pixiApp?.setToolTile(end);
    const reach = plannedReach(this.world!, plan, [start, end]);
    this.pixiApp?.setReach(reach);
    const change = plan.bus?.joins?.at;
    this.pixiApp?.setTunnelPlan(plan.subway ? { at: end, to: plan.subway.tunnel?.to ?? null } : change ? { at: end, change } : null);
    this.callbacks.onAction?.({ plan, reach });
  }

  /** Whether the plan of the one tile under the pointer shows, and not that of a drag. */
  private isPointing(): boolean {
    const { start, end } = this.planned ?? {};
    return start !== undefined && end !== undefined && start.x === end.x && start.y === end.y;
  }

  private clearPlan(): void {
    this.planned = null;
    this.pixiApp?.setToolTile(null);
    this.pixiApp?.setTunnelPlan(null);
    this.pixiApp?.getSelectionRenderer()?.clearDragPreview();
    this.showSelectedReach();
    this.callbacks.onAction?.(null);
  }

  /** While no plan shows: what the building whose info is open reaches. */
  private showSelectedReach(): void {
    const selected = this.toolManager.getCurrentTool() === Tool.SELECT ? this.selected : null;
    this.pixiApp?.setReach(selected && this.world && reachAt(this.world, selected));
  }

  /** Translates a plan into a SelectionRenderer setDragPreview call. */
  private applyToolPreview(plan: ActionPlan): void {
    const { preview, tool, ground, toWater, toLand } = plan;
    const selectionRenderer = this.pixiApp?.getSelectionRenderer();
    if (!selectionRenderer) return;
    if (preview.pathTiles.length === 0) {
      selectionRenderer.clearDragPreview();
      return;
    }
    const rejectedKeys = new Set(preview.rejected.map((t) => `${t.x},${t.y}`));
    const standardTiles = preview.pathTiles.filter(
      (t) => !rejectedKeys.has(`${t.x},${t.y}`)
    );
    const isRoad = tool === Tool.ROAD;
    const buildings = this.world!.getMap().getBuildings();
    const affectedFootprintTiles: TileCoord[] = [];
    for (const id of preview.affectedBuildingIds) {
      const b = buildings.getBuilding(id);
      if (b !== null) affectedFootprintTiles.push(...b.footprint);
    }
    selectionRenderer.setDragPreview({
      standardTiles,
      rejectedTiles: [...preview.rejected],
      affectedFootprintTiles,
      ground,
      // A beach is drawn on the edge of a water tile, so without the blue no one could tell which tiles cost a bridge.
      toWater: isRoad ? standardTiles.filter(({ x, y }) => !preview.allOrNothingBlocked && this.world!.isWater(x, y) && !this.world!.isBridge(x, y)) : toWater,
      toLand,
      isRoad,
      muted: preview.allOrNothingBlocked,
      standardColor: DRAG_PREVIEW_COLORS[tool] ?? 0x4a4a4a,
      buildings: plannedBuildings(plan),
    });
  }

  async start(container: HTMLElement, width: number, height: number): Promise<void> {
    console.log('GameCanvas: Initializing world...');
    // Attach keyboard FIRST so early key presses during async Pixi init are captured.
    // GameSession.setSpeedMultiplier/togglePaused queue when gameLoop is still null.
    const keyboardHandler = new KeyboardHandler({
      onToolChange: (key) => {
        const tool = toolForKey(this.toolManager.getCurrentTool(), this.lastByKey.get(TOOL_KEYS[key]) ?? key, this.world?.getMilestone() ?? 0);
        this.setTool(tool);
        this.callbacks.onToolChange?.(tool);
      },
      onEscape: () => {
        if (this.toolManager.getCurrentTool() === Tool.SELECT) this.callbacks.onEscape?.();
      },
      onSpeedChange: (tier) => this.setSpeedMultiplier(tier),
      onPauseToggle: () => this.togglePaused(),
      onMuteToggle: () => this.toggleMuted(),
      onTurn: (quarters) => this.turn(quarters),
      onLowToggle: () => this.toggleLow(),
      onDaytimeNext: () => this.nextDaytime(),
    });
    this.keyboardHandler = keyboardHandler;
    this.callbacks.onMuteChange?.(this.soundPlayer.isMuted());
    // The bar must not show a running city until the map is there.
    if (this.visit) {
      this.callbacks.onSpeedChange?.(this.visit.speed);
      this.callbacks.onPauseChange?.(this.visit.paused);
    }
    // Reuse the process-wide World so HMR/Fast Refresh keeps placed tiles
    const world = getWorld();
    this.world = world;
    console.log('GameCanvas: World created');
    window.addEventListener('pagehide', this.flushSave);
    document.addEventListener('visibilitychange', this.handleVisibility);

    // Sync the HUD before Pixi loads: after a hot reload it can still show an earlier World.
    const opened = tickUpdate(world);
    this.callbacks.onTickUpdate?.(opened);
    this.cityNotes = new CityNotes(opened);
    this.peopleNews = new PeopleNews(opened.population, opened.mapTiles);
    this.lastSyncedMoney = world.getMoney();
    this.lastSyncedElapsedDays = world.getElapsedDays();
    this.lastSyncedMilestone = world.getMilestone();
    this.hasSkyscraper = findSkyscraper(world) !== null;

    // Initialize PixiJS app
    const pixiApp = new PixiApp(world, {
      onTileHover: (tile) => {
        pixiApp.setHoverTile(tile);
        this.callbacks.onTileHover?.(tile);
      },
      onTileClick: (tile) => this.callbacks.onTileClick(tile),
      onFpsUpdate: (fps) => this.callbacks.onFpsUpdate(fps),
      onCameraUpdate: (x, y, zoom) => this.callbacks.onCameraUpdate(x, y, zoom),
      gameSpeed: () => (this.gameLoop === null || this.gameLoop.isPaused() ? 0 : this.gameLoop.getSpeedMultiplier()),
      onSeeThrough: () => {
        // With Select, towers fade for a sight.
        if (!this.isPointing() && this.toolManager.getCurrentTool() !== Tool.SELECT) return;
        this.pointerHandler?.refreshHover();
        this.pointerHandler?.refreshPress();
      },
      onTurn: (direction) => {
        // The bubble stands where the tile was.
        this.callbacks.onRefused?.(null);
        this.deckHold.forget();
        this.pointerHandler?.followMap();
        this.callbacks.onTurn?.(direction);
      },
      onLow: () => this.pointerHandler?.followMap(),
      onPhase: (phase) => this.callbacks.onPhaseChange?.(phase),
      onPaperLight: (light) => this.callbacks.onPaperLight?.(light),
      onBeachScene: (scene) => this.callbacks.onBeachScene?.(scene),
      onContextLost: () => {
        // The player must not come back to a city that went on unseen.
        this.gameLoop?.setPaused(true);
        this.callbacks.onMapFailed?.(false);
      },
    });
    this.pixiApp = pixiApp;
    pixiApp.startDay(this.daytime, openingHour());
    pixiApp.startSeason(SEASON.load(), (this.visit && years.get(this.visit)) ?? SeasonClock.ofMonth(world.getDate().month));

    // Keyboard listener was attached above for race-safety; if Pixi init fails or returns
    // early, detach it so the dead session does not intercept window keystrokes.
    try {
    // Initialize PixiJS (async)
    await pixiApp.init(container, width, height);

    // Cleanup already ran while init() was pending — discard this app.
    if (this.disposed) {
      pixiApp.destroy();
      this.keyboardHandler?.detach();
      this.keyboardHandler = null;
      return;
    }

    // Not before the map is there: the button says for two seconds why the city stays dark.
    this.callbacks.onDaytimeChange?.(this.daytime);
    this.callbacks.onSeasonChange?.(SEASON.load());
    // PixiApp ignores a resize until it has a camera, so catch up with one made during init().
    pixiApp.resize(window.innerWidth, window.innerHeight);
    if (this.visit) {
      pixiApp.showView(this.visit.view);
      this.callbacks.onTurn?.(this.visit.view.direction);
      const { newLand } = this.visit;
      if (newLand) pixiApp.glideTo(newLandIn(newLand, world.getMap().getWidth(), world.getMap().getHeight()));
    }

    const camera = pixiApp.getCamera();
    const canvas = pixiApp.getCanvas();
    if (!camera || !canvas) {
      pixiApp.destroy();
      this.keyboardHandler?.detach();
      this.keyboardHandler = null;
      return;
    }

    // Dev-only injection surface for Playwright / browser-console testing.
    // Installed AFTER pixiApp.init() succeeds and camera/canvas are confirmed
    // present — otherwise `setCameraTile` / `markDirty` would silently no-op.
    // No-op in production builds (see devApi.ts).
    installDevApi(world, pixiApp, { resetWorld: () => this.resetWorld(), saveNow: () => this.saveNow(), regenerateTerrain: (seed, kind) => this.regenerateTerrain(seed, kind), resetFlat: () => this.resetFlat() });

    // Flush data-view selection buffered before start() (e.g. mount effect ran
    // before PixiApp was constructed). Mirrors the pending speed/pause flush below.
    pixiApp.setDataView(this.pendingDataView);
    pixiApp.setGrid(gridFor(this.toolManager.getCurrentTool()));
    pixiApp.setStopMarks(this.toolManager.getCurrentTool() === Tool.BUS_STOP);
    pixiApp.setBuilding(this.toolManager.getCurrentTool() !== Tool.SELECT);

    // Setup input handlers
    const pointerHandler = new PointerHandler(canvas, camera, {
      onTileHover: (tile) => {
        pixiApp.setHoverTile(tile);
        if (tile === null) this.clearPlan();
        else this.showPlan(tile, tile);
        this.callbacks.onTileHover?.(tile);
      },
      onTileClick: (tile, screen) => {
        // Single-tile execution goes through the dispatcher, same as drags
        // Read before the click acts: after a landmark Select is in hand, and must not open its info at once.
        const inspects = this.toolManager.getCurrentTool() === Tool.SELECT;
        const built = this.act(tile, tile, screen, (held) => executeClick(held, tile, world));
        pixiApp.setHoverTile(tile);
        this.callbacks.onTileClick(tile);
        // SELECT clicks emit an info snapshot and where the pointer was;
        // other tools clear the panel.
        this.callbacks.onTileInspect?.(inspects ? inspectTile(world, tile) : null, screen);
        return built;
      },
      onTileDrag: (start, end, screen) => {
        // Resolve path with the current tool at drag time
        const built = this.act(start, end, screen, (tool) => executeDrag(tool, start, end, world));
        pixiApp.setHoverTile(end);
        return built;
      },
      onPress: () => this.deckHold.press(),
      onDragPreview: (start, end) => this.showPlan(start, end),
      dragPans: () => {
        const tool = this.toolManager.getCurrentTool();
        return tool === Tool.SELECT || tool === Tool.BUS_STOP || tool === Tool.SUBWAY || (isStructureType(tool) && tool !== Tool.PARK);
      },
      pick: (point) => {
        const tool = this.toolManager.getCurrentTool();
        return this.deckHold.pick(tool, meantByDrawn(tool, pixiApp.pickDrawn(point), world), point, camera.getZoom()) ?? pixiApp.pickGround(point);
      },
      onCameraMove: () => pixiApp.notifyCameraUpdate(),
    });
    this.pointerHandler = pointerHandler;

    const cameraController = new CameraController(canvas, camera, {
      onCameraUpdate: (x, y, zoom) => {
        pointerHandler.followMap();
        this.callbacks.onCameraUpdate(x, y, zoom);
      },
      isPanning: () => pointerHandler.isPanning(),
    });
    this.cameraController = cameraController;

    // Start fixed-timestep simulation loop; render/persist are gated on
    // changed > 0, but onTickUpdate fires every drained pump for the HUD.
    const gameLoop = new GameLoop(world, (agg: GameLoopTickInfo) => {
      const money = world.getMoney();
      const economyDirty = this.lastSyncedMoney !== null && money !== this.lastSyncedMoney;
      const elapsedDays = world.getElapsedDays();
      const calendarDirty = this.lastSyncedElapsedDays !== null && elapsedDays !== this.lastSyncedElapsedDays;
      if (agg.changedTiles.length > 0) {
        // Only re-render what changed this pump, as markIfChanged does for a tool.
        this.pixiApp?.markChanged(agg.changedTiles, agg.changedBuildingIds);
        if (agg.changedBuildingIds.length > 0) {
          // On the next frame, because picking sees a building only once it is drawn. With a tool that builds, only
          // while the plan of one tile shows: a click has just cleared it, or a refused drag still shows why.
          cancelAnimationFrame(this.hoverFrame);
          this.hoverFrame = requestAnimationFrame(() => {
            if (this.isPointing() || this.toolManager.getCurrentTool() === Tool.SELECT) this.pointerHandler?.refreshHover();
          });
        }
        this.scheduleSave();
      }
      // Tax-only/date-only change still persists. Guard by changedTiles.length to avoid
      // double-schedule (WorldTickResult contract from Task 4: changed === changedTiles.length).
      if (agg.changedTiles.length === 0 && (economyDirty || calendarDirty)) {
        this.scheduleSave();
      }
      const update = tickUpdate(world);
      this.callbacks.onTickUpdate?.(update);
      const dayBefore = this.lastSyncedElapsedDays ?? elapsedDays;
      this.lastSyncedMoney = money;
      this.lastSyncedElapsedDays = elapsedDays;
      const milestone = world.getMilestone();
      const isNewTier = this.lastSyncedMilestone !== null && milestone > this.lastSyncedMilestone;
      const people = this.peopleNews?.next(update.population) ?? null;
      let celebrates = isNewTier || people !== null;
      if (celebrates) {
        if (isNewTier) this.callbacks.onMilestone?.(milestone);
        if (people !== null) this.callbacks.onPeople?.(people);
        this.soundPlayer.play('milestone');
        this.pixiApp?.startFeast(feastFor(people, update.mapTiles));
      } else if (agg.changedBuildingIds.length > 0) {
        // With one of these in the same tick it waits for the next change: one sound at a time.
        const tile = findSkyscraper(world);
        if (tile !== null && !this.hasSkyscraper) {
          celebrates = true;
          this.callbacks.onSkyscraper?.(tile);
          this.soundPlayer.play('milestone');
        }
        this.hasSkyscraper = tile !== null;
      }
      // Only to be seen, so it needs no turn among the messages and sounds; after a feast of this very tick it is not due.
      if (this.pixiApp && isNewYearFeast(dayBefore, elapsedDays, milestone, this.pixiApp.restedFromFeast(), update.blackout !== null)) this.pixiApp.startFeast('year');
      this.lastSyncedMilestone = milestone;
      // One sound at a time: what is not told now is still news at the next tick.
      if (!celebrates) this.playCityNote(update);
      // Hover only fires when the pointer changes tile, and a tick can bring in the money or
      // unlock the tool under a still mouse.
      if (this.planned) this.showPlan(this.planned.start, this.planned.end);
    });
    // Closes the race window between `sessionRef.current = session` and `await session.start()`.
    // Flush any pause/speed commands received before the loop existed.
    // We deliberately do NOT emit onSpeedChange/onPauseChange here — the
    // unconditional initial-sync emit below covers both flushed and default cases
    // with a single fan-out, avoiding the noisy "flush emit + initial sync emit" double-fire.
    if (this.pendingSpeedMultiplier !== null) {
      gameLoop.setSpeedMultiplier(this.pendingSpeedMultiplier); // validated; invalid values silently ignored
      this.pendingSpeedMultiplier = null;
    }
    if (this.pendingPauseToggleCount % 2 === 1) {
      // Odd parity: one net toggle. Even parity: net no-op (still drain the count).
      gameLoop.setPaused(true); // a new loop is never paused, so odd count ⇒ paused=true.
    }
    this.pendingPauseToggleCount = 0;
    // Single initial-sync emit covers both the flushed and the default case in one fan-out (no duplicate emits).
    this.callbacks.onSpeedChange?.(gameLoop.getSpeedMultiplier());
    this.callbacks.onPauseChange?.(gameLoop.isPaused());
    this.gameLoop = gameLoop;
    if (!document.hidden) gameLoop.start();
    } catch (err) {
      this.keyboardHandler?.detach();
      this.keyboardHandler = null;
      // Before destroy(): an error of its own must not hide this one.
      if (!this.disposed) {
        console.error(err);
        this.callbacks.onMapFailed?.(!isWebGLSupported());
      }
      pixiApp.destroy();
    }
  }

  /**
   * Handle window resize
   */
  resize(width: number, height: number): void {
    this.pixiApp?.resize(width, height);
  }

  dispose(): void {
    this.disposed = true;

    this.flushSave();
    window.removeEventListener('pagehide', this.flushSave);
    document.removeEventListener('visibilitychange', this.handleVisibility);
    const started = this.gameLoop !== null;
    if (this.gameLoop && this.pixiApp) {
      leftAt = this.pixiApp.getClock().hour;
      const visit: CityVisit = { paused: this.gameLoop.isPaused(), speed: this.gameLoop.getSpeedMultiplier(), view: this.pixiApp.getView() };
      years.set(visit, this.pixiApp.getYear().year);
      rememberVisit(visit);
    }
    this.gameLoop?.stop();
    this.gameLoop = null;
    this.pointerHandler?.detach();
    this.cameraController?.detach();
    this.keyboardHandler?.detach();
    this.soundPlayer.dispose();
    // Clear the dev injection BEFORE destroying pixiApp so any in-flight
    // browser-console reference is severed cleanly.
    uninstallDevApi();
    // Before the loop exists init() is still pending, or it failed; start() sees `disposed` and destroys what init() made.
    if (started) this.pixiApp?.destroy();
    else this.pixiApp?.abandon();

    this.pixiApp = null;
    this.pointerHandler = null;
    this.cameraController = null;
    this.keyboardHandler = null;
    this.world = null;
  }
}
