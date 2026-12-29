/**
 * Process-wide World singleton + localStorage persistence of up to MAX_CITIES cities.
 *
 * The instance is stashed on globalThis so it survives HMR / Fast Refresh
 * (which re-runs the GameCanvas effect and would otherwise build a fresh
 * World, discarding placed tiles). The home screen picks the city: `openCity`
 * and `newCity` install a World and its number, and every later `saveWorld`
 * writes to that city's key. Each city is one plain save under its own key.
 *
 * Cache reuse requires TWO checks to pass:
 *   1. `hasCurrentWorldApi` — structural backstop that verifies every
 *      load-bearing method is present on the stashed instance.
 *   2. `WORLD_SINGLETON_GUARD` sentinel — version string that is bumped
 *      whenever the stash format changes, catching HMR singletons that
 *      predate an API addition not yet covered by the method probe.
 * Either check failing discards the cached World and rebuilds fresh.
 */

import { World } from './World';
import { serializeWorld, worldOfSave } from './mapSerialization';
import { isMapKind, type MapKind } from './mapKinds';
import { MAP_SIZES, type MapSize } from './mapSizes';
import { openLand, type CityLand, type Side } from './openLand';
import type { SpeedMultiplier } from './GameLoop';

// Storage key bumped to 'cimulity:save:v21' to match WORLD_SAVE_VERSION = 21.
// Legacy saves at ':v20 and earlier' remain in localStorage untouched but are never read.
// First save under this key always creates fresh data (no silent overwrite of stale data).
const STORAGE_KEY = 'cimulity:save:v21';
// What the list shows but no save holds. Cosmetic: a missing or damaged index never hides a city.
const INDEX_KEY = 'cimulity:cities:v21';
// The city as it was left, as text of an image. It has no version, as nothing but <img> reads it, and does not begin like the saves, which cityNumbers looks for.
const PICTURE_KEY = 'cimulity:picture:';
/** Six normal maps built full (up to 400 KiB each) take half of the 5 MiB the whole origin shares. Of large ones (up to 900 KiB) the sixth may not fit; see saveWorld. */
export const MAX_CITIES = 6;

// Bumped to service-v27: World.tick gives buildings other lots, for which BuildingMap got `setLot`.
const WORLD_SINGLETON_GUARD = 'service-v27' as const;

const store = globalThis as unknown as {
  __cimulityWorld?: World;
  __cimulityWorldGuard?: string;
  /** Number of the city the World belongs to; stashed with it so HMR cannot save it under another key. 0 until its first save works. */
  __cimulityCity?: number;
  /** Seed and kind of land of the city that has no number yet. */
  __cimulitySeed?: number;
  __cimulityKind?: MapKind;
  /** The save text this tab last read or wrote. */
  __cimulitySaved?: string;
  /** When this tab opened the city, as it wrote it to the index. */
  __cimulityOpened?: number;
  /** Set once another tab has opened or deleted the city after this one opened it, and until this tab opens a city again. */
  __cimulityLost?: boolean;
  /** Set while the last write of the city failed, so that this tab holds the only copy of its latest play. */
  __cimulityUnsaved?: boolean;
  __cimulityVisits?: Record<number, CityVisit>;
  /** The first save of the city newCity made, until another city takes its place. */
  __cimulityNew?: string;
};

/** How the player left a city, for when they come back to it. Only this tab knows it, and only until a reload. */
export interface CityVisit {
  paused: boolean;
  speed: SpeedMultiplier;
  /** Written and read by the renderer alone: see CameraView in PixiApp. */
  view: { x: number; y: number; zoom: number; direction: 0 | 1 | 2 | 3 };
  /** Where land was opened since, which the player has not seen yet. */
  newLand?: Side;
}

export function rememberVisit(visit: CityVisit): void {
  (store.__cimulityVisits ??= {})[store.__cimulityCity ?? 1] = visit;
}

/** Null for a city this tab has not played yet. */
export function lastVisit(): CityVisit | null {
  return store.__cimulityVisits?.[store.__cimulityCity ?? 1] ?? null;
}

/** City 1 keeps the plain key, so a city saved before the home screen existed stays playable. */
function cityKey(city: number): string {
  return city === 1 ? STORAGE_KEY : `${STORAGE_KEY}:${city}`;
}

/** Writes a save or the index. Of all that is stored only the pictures are made again by themselves, so where storage is full they make room. */
function write(key: string, text: string): void {
  try {
    localStorage.setItem(key, text);
  } catch {
    const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i) ?? '');
    for (const picture of keys.filter((other) => other.startsWith(PICTURE_KEY))) localStorage.removeItem(picture);
    localStorage.setItem(key, text);
  }
}

/** Keeps what `take` makes of the current city for the home screen. Drawing it takes a while, so `take` is called only where the city has a save of this tab. */
export function savePicture(take: () => string | null): void {
  const city = store.__cimulityCity ?? 1;
  if (city === 0 || hasUnsavedPlay() || cityLost()) return;
  const picture = take();
  if (picture === null) return;
  try {
    localStorage.setItem(PICTURE_KEY + city, picture);
  } catch {
    // Storage is full or blocked: an older picture stays, or the home screen shows the map.
  }
}

/**
 * Whether the player deleted the city. A tab that plays it can save it once more before it hears of that, so whoever
 * asks also removes such a late save: the city stays deleted, and nothing of it takes up storage.
 */
function isDeleted(city: number): boolean {
  if (readIndex().cities[city]?.deleted !== true) return false;
  localStorage.removeItem(cityKey(city));
  localStorage.removeItem(PICTURE_KEY + city);
  return true;
}

function readSave(city = store.__cimulityCity ?? 1): string | null {
  try {
    return typeof localStorage === 'undefined' || isDeleted(city)
      ? null
      : localStorage.getItem(cityKey(city));
  } catch {
    return null;
  }
}

/**
 * First of two cache-reuse checks (paired with `WORLD_SINGLETON_GUARD`).
 *
 * A singleton that survived HMR/Fast Refresh may predate any API surface
 * the session/dispatcher/render layer relies on. We check every
 * load-bearing method on `World`, `GameMap`, `BuildingMap`, and `StructureMap` —
 * checking only a subset leaves stale singletons that have e.g. `iterBuildings`
 * but lack `addExistingBuilding`, which would silently no-op save-hydration.
 *
 * **Update this guard whenever a load-bearing method is added to `World`,
 * `GameMap`, `BuildingMap`, or `StructureMap` — stale HMR singletons missing
 * the method break the app.**
 *
 * Checked methods (as of service-v27):
 *   World: getMoney, trySpend, setMoney, getDate, getElapsedDays, setElapsedDays,
 *          getMap, getLandValue, markLandValueDirty, recomputeLandValueIfDirty,
 *          recomputeLandValue, getHappiness, getHappinessParts, getTerrain, installTerrain, getTerrainRevision,
 *          getLandRevision, isWater, isBridge, canBuildAt, canBuildRoadAt, regenerateTerrain,
 *          getDemand, markDemandDirty,
 *          getPowerMap, markPowerDirty, recomputePowerIfDirty, recomputePower,
 *          getWaterMap, markWaterDirty, recomputeWaterIfDirty, recomputeWater,
 *          getServiceCoverageMap, markServiceDirty, recomputeServiceIfDirty, recomputeService,
 *          getFireCoverageMap, markFireDirty, recomputeFireIfDirty, recomputeFire,
 *          getHospitalCoverageMap, markHospitalDirty, recomputeHospitalIfDirty, recomputeHospital,
 *          getSchoolCoverageMap, markSchoolDirty, recomputeSchoolIfDirty, recomputeSchool,
 *          getTrafficMap, markTrafficDirty, recomputeTrafficIfDirty, recomputeTraffic,
 *          getLaborMarket, markLaborDirty, recomputeLaborIfDirty, recomputeLabor,
 *          getEmployed, getUnemployed, getJobsCapacity,
 *          getServiceFundingPerMille, setServiceFundingPerMille, monthlyTaxIncome, monthlyUpkeep,
 *          getMilestone, setMilestone, getTaxRate, getRails, getBusStops, getEntrances, getOrigin,
 *          getStructureMap
 *   GameMap: getBuildings, setTileAndReconcile
 *   BuildingMap: getBuildingAt, getBuilding, iterBuildings, getAllBuildings,
 *                addBuilding, addExistingBuilding, setLot, removeBuilding, setNextIdFloor, clear
 *   StructureMap: getStructureAt, getStructure, iterStructures, getAllStructures,
 *                 addStructure, addExistingStructure, removeStructure, setNextIdFloor, clear
 *   Building.frontage: required Frontage field (added v9)
 */
function hasCurrentWorldApi(world: World): boolean {
  // World economy + calendar APIs (existing).
  if (
    typeof world.getMoney !== 'function' ||
    typeof world.trySpend !== 'function' ||
    typeof world.setMoney !== 'function' ||
    typeof world.getDate !== 'function' ||
    typeof world.getElapsedDays !== 'function' ||
    typeof world.setElapsedDays !== 'function'
  ) {
    return false;
  }
  // Service-funding ratio API (added service-v20): persisted per-mille + the income/upkeep
  // figures the monthly settlement derives it from.
  if (
    typeof world.getServiceFundingPerMille !== 'function' ||
    typeof world.setServiceFundingPerMille !== 'function' ||
    typeof world.monthlyTaxIncome !== 'function' ||
    typeof world.monthlyUpkeep !== 'function'
  ) {
    return false;
  }
  // Milestone API (added service-v21): the persisted highest tier the placement locks read.
  if (typeof world.getMilestone !== 'function' || typeof world.setMilestone !== 'function') {
    return false;
  }
  // Tax rate API: one probe for the methods that were added together.
  if (typeof world.getTaxRate !== 'function') return false;
  // Railway API: likewise.
  if (typeof world.getRails !== 'function') return false;
  // Bus API: likewise.
  if (typeof world.getBusStops !== 'function') return false;
  // Subway API: likewise.
  if (typeof world.getEntrances !== 'function') return false;
  // Revisions of the maps: likewise.
  if (typeof world.getLandRevision !== 'function') return false;
  // The tile where the city began: likewise.
  if (typeof world.getOrigin !== 'function') return false;
  // GameMap (added in Task 10): atomic tile/building reconcile + buildings access.
  if (typeof world.getMap !== 'function') return false;
  const map = world.getMap();
  if (
    typeof map.getBuildings !== 'function' ||
    typeof map.setTileAndReconcile !== 'function'
  ) {
    return false;
  }
  // BuildingMap (added in Task 9): all load-bearing methods used by render/save/growth.
  const buildings = map.getBuildings();
  if (
    typeof buildings.getBuildingAt !== 'function' ||
    typeof buildings.getBuilding !== 'function' ||
    typeof buildings.iterBuildings !== 'function' ||
    typeof buildings.getAllBuildings !== 'function' ||
    typeof buildings.addBuilding !== 'function' ||
    typeof buildings.addExistingBuilding !== 'function' ||
    typeof buildings.setLot !== 'function' ||
    typeof buildings.removeBuilding !== 'function' ||
    typeof buildings.setNextIdFloor !== 'function' ||
    typeof buildings.clear !== 'function'
  ) {
    return false;
  }
  // LandValueMap integration (added in Task 14): derived influence field + dirty-mark.
  if (
    typeof world.getLandValue !== 'function' ||
    typeof world.markLandValueDirty !== 'function' ||
    typeof world.recomputeLandValueIfDirty !== 'function' ||
    typeof world.recomputeLandValue !== 'function'
  ) {
    return false;
  }
  // Happiness KPI (added service-v7): derives from land value but is its own public read surface.
  if (typeof world.getHappiness !== 'function' || typeof world.getHappinessParts !== 'function') return false;
  // Terrain integration (added in Task 4): elevation r/w, install, revision, water/build predicates.
  if (
    typeof world.getTerrain !== 'function' ||
    typeof world.installTerrain !== 'function' ||
    typeof world.getTerrainRevision !== 'function' ||
    typeof world.isWater !== 'function' ||
    typeof world.isBridge !== 'function' ||
    typeof world.canBuildAt !== 'function' ||
    typeof world.canBuildRoadAt !== 'function'
  ) {
    return false;
  }
  // Procedural terrain API (added in Task 7): full regeneration entry-point.
  if (typeof world.regenerateTerrain !== 'function') {
    return false;
  }
  // Demand API (added in Task 2): demand snapshot + dirty-mark.
  if (typeof world.getDemand !== 'function' || typeof world.markDemandDirty !== 'function') {
    return false;
  }
  // PowerMap API (added in Task 4 / v11): derived power field + dirty-mark + recompute.
  if (
    typeof world.getPowerMap !== 'function' ||
    typeof world.markPowerDirty !== 'function' ||
    typeof world.recomputePowerIfDirty !== 'function' ||
    typeof world.recomputePower !== 'function'
  ) {
    return false;
  }
  // WaterMap API (added in Task 3 / water): derived water field + dirty-mark + recompute.
  if (
    typeof world.getWaterMap !== 'function' ||
    typeof world.markWaterDirty !== 'function' ||
    typeof world.recomputeWaterIfDirty !== 'function' ||
    typeof world.recomputeWater !== 'function'
  ) {
    return false;
  }
  // ServiceCoverageMap API (added in service / v13): derived coverage field + dirty-mark + recompute.
  if (
    typeof world.getServiceCoverageMap !== 'function' ||
    typeof world.markServiceDirty !== 'function' ||
    typeof world.recomputeServiceIfDirty !== 'function' ||
    typeof world.recomputeService !== 'function'
  ) {
    return false;
  }
  // FireCoverageMap API (added in service-v2 / v14): derived fire coverage field + dirty-mark + recompute.
  if (
    typeof world.getFireCoverageMap !== 'function' ||
    typeof world.markFireDirty !== 'function' ||
    typeof world.recomputeFireIfDirty !== 'function' ||
    typeof world.recomputeFire !== 'function'
  ) {
    return false;
  }
  // HospitalCoverageMap API (added in service-v3 / v15): derived hospital coverage field + dirty-mark + recompute.
  if (
    typeof world.getHospitalCoverageMap !== 'function' ||
    typeof world.markHospitalDirty !== 'function' ||
    typeof world.recomputeHospitalIfDirty !== 'function' ||
    typeof world.recomputeHospital !== 'function'
  ) {
    return false;
  }
  // SchoolCoverageMap API (added in service-v4 / v16): derived school coverage field + dirty-mark + recompute.
  if (
    typeof world.getSchoolCoverageMap !== 'function' ||
    typeof world.markSchoolDirty !== 'function' ||
    typeof world.recomputeSchoolIfDirty !== 'function' ||
    typeof world.recomputeSchool !== 'function'
  ) {
    return false;
  }
  // TrafficMap API (added in traffic task / v18): derived congestion field + dirty-mark + recompute.
  if (
    typeof world.getTrafficMap !== 'function' ||
    typeof world.markTrafficDirty !== 'function' ||
    typeof world.recomputeTrafficIfDirty !== 'function' ||
    typeof world.recomputeTraffic !== 'function'
  ) {
    return false;
  }
  // LaborMarketMap API (added in labor-market task): derived labor result + dirty-mark + recompute + thin reads.
  if (
    typeof world.getLaborMarket !== 'function' ||
    typeof world.markLaborDirty !== 'function' ||
    typeof world.recomputeLaborIfDirty !== 'function' ||
    typeof world.recomputeLabor !== 'function' ||
    typeof world.getEmployed !== 'function' ||
    typeof world.getUnemployed !== 'function' ||
    typeof world.getJobsCapacity !== 'function'
  ) {
    return false;
  }
  // StructureMap API (added in Task 2 / v11): all load-bearing methods used by save/dispatch/render.
  if (typeof world.getStructureMap !== 'function') return false;
  const structures = world.getStructureMap();
  if (
    typeof structures.getStructureAt !== 'function' ||
    typeof structures.getStructure !== 'function' ||
    typeof structures.iterStructures !== 'function' ||
    typeof structures.getAllStructures !== 'function' ||
    typeof structures.addStructure !== 'function' ||
    typeof structures.addExistingStructure !== 'function' ||
    typeof structures.removeStructure !== 'function' ||
    typeof structures.setNextIdFloor !== 'function' ||
    typeof structures.clear !== 'function'
  ) {
    return false;
  }
  return true;
}

export function getWorld(): World {
  if (
    !store.__cimulityWorld ||
    !hasCurrentWorldApi(store.__cimulityWorld) ||
    store.__cimulityWorldGuard !== WORLD_SINGLETON_GUARD
  ) {
    // Without a save that can be loaded, a fresh procedural world.
    store.__cimulityWorld = loadCity(store.__cimulityCity ?? 1) ?? new World(MAP_SIZES.normal, MAP_SIZES.normal, { regenerate: true });
    store.__cimulityWorldGuard = WORLD_SINGLETON_GUARD;
  }
  return store.__cimulityWorld;
}

/**
 * Whether another tab opened or deleted the current city after this one opened it. The newest tab has it: this
 * one, which holds an older copy, must not write any more.
 */
function cityLost(): boolean {
  const city = store.__cimulityCity ?? 1;
  const opened = readIndex().cities[city]?.opened;
  if (isDeleted(city) || (typeof opened === 'number' && opened > (store.__cimulityOpened ?? Infinity))) store.__cimulityLost = true;
  return store.__cimulityLost ?? false;
}

/** Calls `onLost` once another tab has opened or deleted the current city. Returns what stops the watch. */
export function watchForOtherTab(onLost: () => void): () => void {
  const check = () => { if (cityLost()) onLost(); };
  window.addEventListener('storage', check);
  // A page that comes back from the browser's cache heard nothing meanwhile.
  document.addEventListener('visibilitychange', check);
  return () => {
    window.removeEventListener('storage', check);
    document.removeEventListener('visibilitychange', check);
  };
}

/** For a city that another tab has: whether that tab deleted it, so that this one holds the only copy. */
export function isCityDeleted(): boolean {
  return readSave() === null;
}

/** Whether the city holds play that this tab tried to save and could not. */
export function hasUnsavedPlay(): boolean {
  return store.__cimulityUnsaved ?? false;
}

const unsavedWatchers = new Set<() => void>();

/** Calls `onChange` when hasUnsavedPlay may have changed. Returns what stops the watch. */
export function watchUnsavedPlay(onChange: () => void): () => void {
  unsavedWatchers.add(onChange);
  return () => { unsavedWatchers.delete(onChange); };
}

function setUnsaved(unsaved: boolean): void {
  store.__cimulityUnsaved = unsaved;
  for (const onChange of unsavedWatchers) onChange();
}

/** Go on with this tab's copy of a city that another tab has or deleted. It gets a number of its own once it can be saved. */
export function keepAsNewCity(): void {
  const { seed, kind } = readIndex().cities[store.__cimulityCity ?? 1] ?? {};
  const world = getWorld();
  const visit = lastVisit();
  install(world, 0);
  // listCities checks both.
  store.__cimulitySeed = seed as number | undefined;
  store.__cimulityKind = kind as MapKind | undefined;
  saveWorld(world);
  if (visit) rememberVisit(visit);
}

/** Persist the current city. Returns false when storage is full or blocked. A city that another tab has is left alone. */
export function saveWorld(world: World): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    if (cityLost()) return !hasUnsavedPlay();
    const text = serializeWorld(world);
    // Nothing to write, unless the save is gone: this tab may hold the only copy.
    if (text === store.__cimulitySaved && readSave() !== null) {
      setUnsaved(false);
      return true;
    }
    let city = store.__cimulityCity ?? 1;
    const isNew = city === 0;
    if (isNew) city = Math.max(readIndex().next, 1 + Math.max(0, ...cityNumbers()));
    // After a new save version, or without the index, numbers begin again, and an older city can have left a picture.
    if (isNew) localStorage.removeItem(PICTURE_KEY + city);
    write(cityKey(city), text);
    store.__cimulitySaved = text;
    setUnsaved(false);
    if (isNew) {
      store.__cimulityCity = city;
      updateIndex((index) => {
        index.next = city + 1;
        index.cities[city] = { seed: store.__cimulitySeed, kind: store.__cimulityKind };
        store.__cimulityOpened = takeFromOtherTabs(index, city);
      });
    }
    return true;
  } catch {
    // Quota exceeded / private mode. The goal card, the home screen, Menu and OtherTabScreen tell the player.
    setUnsaved(true);
    return false;
  }
}

/** Remove the current city's save (used by the dev API's resets). */
export function clearSave(): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(cityKey(store.__cimulityCity ?? 1));
    store.__cimulitySaved = undefined;
  } catch {
    // Ignore — nothing to clean up if storage is unavailable.
  }
}

export interface SavedCity {
  number: number;
  /** The city itself, for the list to read; null when the save cannot be loaded. */
  world: World | null;
  seed: number | null;
  /** What the seed was made into; null like the seed where the index does not know the city. */
  kind: MapKind | null;
  /** When it was last opened, in ms since 1970. */
  opened: number | null;
  /** What savePicture kept of it, for the `src` of an image. */
  picture: string | null;
}

interface CityIndex {
  /** Numbers are never reused, or a forgotten tab could save a deleted city over a new one. */
  next: number;
  cities: Record<string, { seed?: unknown; kind?: unknown; opened?: unknown; deleted?: unknown; knowsLand?: unknown }>;
}

function readIndex(): CityIndex {
  try {
    const raw = JSON.parse(localStorage.getItem(INDEX_KEY) ?? '') as Partial<CityIndex> | null;
    if (raw && Number.isSafeInteger(raw.next) && raw.cities && typeof raw.cities === 'object') return raw as CityIndex;
  } catch {
    // Missing or damaged: rebuild from the keys.
  }
  return { next: 1, cities: {} };
}

function updateIndex(change: (index: CityIndex) => void): void {
  try {
    const index = readIndex();
    change(index);
    write(INDEX_KEY, JSON.stringify(index));
  } catch {
    // Only the list's seed and date are lost: deleteCity makes room for its mark first.
  }
}

function cityNumbers(): number[] {
  const numbers: number[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i) ?? '';
    const city = key === STORAGE_KEY ? 1 : Number(key.startsWith(`${STORAGE_KEY}:`) ? key.slice(STORAGE_KEY.length + 1) : NaN);
    if (Number.isSafeInteger(city) && city > 0 && cityKey(city) === key) numbers.push(city);
  }
  return numbers.filter((city) => !isDeleted(city));
}

function loadCity(city: number): World | null {
  const save = readSave(city);
  return save === null ? null : worldOfSave(save);
}

function install(world: World, city: number): void {
  store.__cimulityWorld = world;
  store.__cimulityWorldGuard = WORLD_SINGLETON_GUARD;
  store.__cimulityCity = city;
  store.__cimulitySaved = undefined;
  store.__cimulityOpened = undefined;
  store.__cimulityLost = false;
  setUnsaved(false);
  store.__cimulityNew = undefined;
}

/** What the index knows of the map a city began on. Before there were kinds, every map was one of lakes. */
function landOf({ seed, kind }: { seed?: unknown; kind?: unknown } = {}): CityLand {
  return Number.isSafeInteger(seed) ? { seed: seed as number, kind: kind === undefined ? 'lakes' : isMapKind(kind) ? kind : undefined } : {};
}

/** The same of the current city, for the land beside it. */
export function currentLand(): CityLand {
  const city = store.__cimulityCity ?? 1;
  return landOf(city === 0 ? { seed: store.__cimulitySeed, kind: store.__cimulityKind } : readIndex().cities[city]);
}

/** Whether the player has read that the current city can open new land. In the index, because the save of a city without new land stays as it always was. */
export function knowsLand(): boolean {
  return readIndex().cities[store.__cimulityCity ?? 1]?.knowsLand === true;
}

export function rememberKnowsLand(): void {
  const city = store.__cimulityCity ?? 1;
  // One that could not be saved yet has no entry, and is played in this visit only.
  if (city !== 0) updateIndex((index) => { index.cities[city] = { ...index.cities[city], knowsLand: true }; });
}

/**
 * Open the land on `side` of the current city, save the larger one in its place and make it the current one. False, with the city as it
 * was, when the save does not fit. No game may run meanwhile: one that is closed afterwards would write its own city over the larger one.
 */
export function openNewLand(side: Side): boolean {
  const city = store.__cimulityCity ?? 1;
  if (city === 0 || cityLost()) return false;
  const larger = serializeWorld(openLand(getWorld(), side, currentLand()));
  try {
    write(cityKey(city), larger);
  } catch {
    // Storage is full or blocked: the save of the city as it was is still there.
    return false;
  }
  if (!openCity(city)) return false;
  // Changed, not copied: the engine keeps the season of the city by this very object.
  const visit = lastVisit();
  if (visit) visit.newLand = side;
  return true;
}

/** Every saved city, last opened first; null when the browser blocks storage. */
export function listCities(): SavedCity[] | null {
  try {
    const { cities } = readIndex();
    return cityNumbers()
      .map((number): SavedCity => {
        const { opened } = cities[number] ?? {};
        const land = landOf(cities[number]);
        return {
          number,
          world: loadCity(number),
          seed: land.seed ?? null,
          kind: land.kind ?? null,
          opened: Number.isSafeInteger(opened) ? (opened as number) : null,
          picture: localStorage.getItem(PICTURE_KEY + number),
        };
      })
      .sort((a, b) => (b.opened ?? 0) - (a.opened ?? 0) || b.number - a.number);
  } catch {
    return null;
  }
}

/** Make a saved city the current one. False, with nothing changed, when it is gone or damaged. */
export function openCity(city: number): boolean {
  const world = loadCity(city);
  if (world === null) return false;
  install(world, city);
  store.__cimulitySaved = serializeWorld(world);
  updateIndex((index) => { store.__cimulityOpened = takeFromOtherTabs(index, city); });
  return true;
}

/**
 * Writes down a time later than that of every tab that has the city, also when the clock was set back; see cityLost. Later than that of
 * every other city too, or one opened while the clock was ahead would stay the one to continue with.
 */
function takeFromOtherTabs(index: CityIndex, city: number): number {
  const opened = Math.max(Date.now(), ...Object.values(index.cities).map(({ opened }) => (Number.isSafeInteger(opened) ? (opened as number) + 1 : 0)));
  index.cities[city] = { ...index.cities[city], opened };
  return opened;
}

/** Load the current city again as another tab saved it last, which takes it back from that tab. */
export function reopenCity(): boolean {
  return openCity(store.__cimulityCity ?? 1);
}

/** Generate a city, make it the current one, and save it at once. Returns whether it could be saved. */
export function newCity(seed: number, kind: MapKind = 'lakes', size: MapSize = 'normal'): boolean {
  const world = new World(MAP_SIZES[size], MAP_SIZES[size], { regenerate: false });
  world.regenerateTerrain(seed, kind);
  // The first save that works picks the number: one held by an unsaved city could be given out again.
  install(world, 0);
  store.__cimulitySeed = seed;
  store.__cimulityKind = kind;
  const saved = saveWorld(world);
  // Every city that could not be saved has the number 0, and a lost index can give a number again.
  delete store.__cimulityVisits?.[store.__cimulityCity ?? 1];
  store.__cimulityNew = store.__cimulitySaved;
  return saved;
}

/** Take back the city that newCity made, for a player who never got to see it. A city in which anything happened stays, and so does one another tab has by now. */
export function discardNewCity(): void {
  if (store.__cimulityNew === undefined || cityLost()) return;
  if (serializeWorld(getWorld()) === store.__cimulityNew) deleteCity(store.__cimulityCity ?? 1);
}

export function deleteCity(city: number): void {
  delete store.__cimulityVisits?.[city];
  try {
    localStorage.removeItem(cityKey(city));
    localStorage.removeItem(PICTURE_KEY + city);
  } catch {
    // Storage is blocked; the list shows no cities then.
  }
  // The entry stays: a tab that plays the city, or was frozen meanwhile, must find that it lost it, or it would write it back.
  updateIndex((index) => {
    index.next = Math.max(index.next, city + 1);
    takeFromOtherTabs(index, city);
    index.cities[city].deleted = true;
  });
}
