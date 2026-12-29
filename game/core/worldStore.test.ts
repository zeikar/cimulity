/**
 * worldStore behavior tests.
 *
 * These tests RUN but are NOT in the vitest coverage gate (worldStore.ts is
 * intentionally excluded from the gated include list — it's I/O glue).
 *
 * Approach: install a fake in-memory localStorage on globalThis before each
 * test and reset the __cimulityWorld singleton so getWorld() re-hydrates from
 * the fake storage.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { World, STARTING_FUNDS } from './World';
import { TileType } from './Tile';
import { WORLD_SAVE_VERSION, serializeWorld } from './mapSerialization';

// We import the module under test AFTER setting up fakes so the module sees
// the fake localStorage at import-resolution time (but the functions call
// `typeof localStorage` at runtime, so we just need the global in place when
// they run).
import { currentLand, getWorld, saveWorld, clearSave, listCities, openCity, newCity, deleteCity, reopenCity, watchForOtherTab, hasUnsavedPlay, watchUnsavedPlay, isCityDeleted, keepAsNewCity, rememberVisit, lastVisit, discardNewCity, savePicture, openNewLand, knowsLand, rememberKnowsLand } from './worldStore';

// ---- fake localStorage ----

type FakeStorage = {
  _data: Record<string, string>;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  key(i: number): string | null;
  readonly length: number;
};

function makeFakeStorage(): FakeStorage {
  const _data: Record<string, string> = {};
  return {
    _data,
    getItem(key: string) { return Object.prototype.hasOwnProperty.call(_data, key) ? _data[key] : null; },
    setItem(key: string, value: string) { _data[key] = value; },
    removeItem(key: string) { delete _data[key]; },
    key(i: number) { return Object.keys(_data)[i] ?? null; },
    get length() { return Object.keys(_data).length; },
  };
}

// The storage key mirrors the constant in worldStore.ts (v21 cut).
const STORAGE_KEY = 'cimulity:save:v21';

// ---- singleton reset helper ----

function resetSingleton(): void {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  delete (globalThis as any).__cimulityWorld;
  // Also clear the paired sentinel so each test starts from a clean slate.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  delete (globalThis as any).__cimulityWorldGuard;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  delete (globalThis as any).__cimulityCity;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  delete (globalThis as any).__cimulitySeed;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  delete (globalThis as any).__cimulityKind;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  delete (globalThis as any).__cimulitySaved;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  delete (globalThis as any).__cimulityOpened;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  delete (globalThis as any).__cimulityLost;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  delete (globalThis as any).__cimulityUnsaved;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  delete (globalThis as any).__cimulityVisits;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  delete (globalThis as any).__cimulityNew;
}

// ---- test lifecycle ----

let fakeStorage: FakeStorage;

beforeEach(() => {
  fakeStorage = makeFakeStorage();
  // Install fake localStorage on globalThis so worldStore can reach it.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (globalThis as any).localStorage = fakeStorage;
  resetSingleton();
});

afterEach(() => {
  resetSingleton();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  delete (globalThis as any).localStorage;
});

// ---- tests ----

describe('saveWorld', () => {
  it('writes a current-version envelope to STORAGE_KEY with correct v, m, and d', () => {
    const world = new World(64, 64, { regenerate: false });
    world.trySpend(1500); // leave 8500 in the treasury (STARTING_FUNDS=10000)
    // Advance a few ticks so d is non-zero.
    world.tick();
    world.tick();
    world.tick();
    const expectedMoney = world.getMoney();
    const expectedDays = world.getElapsedDays(); // 3

    saveWorld(world);

    const raw = fakeStorage.getItem(STORAGE_KEY);
    expect(raw).not.toBeNull();
    const parsed = JSON.parse(raw as string);
    expect(parsed.v).toBe(WORLD_SAVE_VERSION);
    expect(parsed.m).toBe(expectedMoney);
    expect(parsed.d).toBe(expectedDays);
    expect('tk' in parsed).toBe(false); // no separate persisted tick field
  });
});

describe('getWorld — older envelopes are rejected and fall back to a fresh procedural world', () => {
  // The deserializer accepts only v === WORLD_SAVE_VERSION. Any older
  // envelope is rejected on load and worldStore falls back to a fresh
  // procedural world (money = STARTING_FUNDS, calendar = day 0).
  it.each([
    [
      'v3 envelope (no d)',
      () => {
        const tiles = Array(64 * 64).fill(TileType.GRASS) as TileType[];
        tiles[5 + 5 * 64] = TileType.ROAD;
        const levels = Array(64 * 64).fill(0) as number[];
        return JSON.stringify({ v: 3, w: 64, h: 64, t: tiles, l: levels, m: 7000 });
      },
    ],
    [
      'v2 envelope (no m)',
      () => {
        const tiles = Array(64 * 64).fill(TileType.GRASS) as TileType[];
        tiles[0] = TileType.ROAD;
        const levels = Array(64 * 64).fill(0) as number[];
        return JSON.stringify({ v: 2, w: 64, h: 64, t: tiles, l: levels });
      },
    ],
    [
      'v1 envelope (no l, no m)',
      () => {
        const tiles = Array(64 * 64).fill(TileType.GRASS) as TileType[];
        tiles[1] = TileType.DIRT;
        return JSON.stringify({ v: 1, w: 64, h: 64, t: tiles });
      },
    ],
  ])('rejects %s and returns a fresh procedural world', (_label, build) => {
    fakeStorage.setItem(STORAGE_KEY, build());

    const world = getWorld();

    // Fresh world: STARTING_FUNDS, calendar reset to day 0 / tick 0.
    expect(world.getMoney()).toBe(STARTING_FUNDS);
    expect(world.getElapsedDays()).toBe(0);
    expect(world.getTick()).toBe(0);
  });
});

describe('getWorld — current-version envelope restores calendar', () => {
  it('restores getElapsedDays, getTick, and getDate from a freshly-saved envelope', () => {
    const src = new World(64, 64, { regenerate: false });
    const N = 5;
    for (let i = 0; i < N; i++) src.tick();
    saveWorld(src);
    expect(src.getElapsedDays()).toBe(N);
    expect(src.getTick()).toBe(N);

    resetSingleton();
    const restored = getWorld();

    expect(restored.getElapsedDays()).toBe(N);
    expect(restored.getTick()).toBe(N);
    const date = restored.getDate();
    expect(date.year).toBe(src.getDate().year);
    expect(date.month).toBe(src.getDate().month);
    expect(date.day).toBe(src.getDate().day);
  });
});

describe('getWorld — stale singleton missing calendar API is discarded', () => {
  it('rebuilds from save when __cimulityWorld has economy API but no calendar methods', () => {
    // Build and save a v4 world so there is something to hydrate from.
    const src = new World(64, 64, { regenerate: false });
    const N = 7;
    for (let i = 0; i < N; i++) src.tick();
    saveWorld(src);

    // Install a fake singleton that has the economy API but is missing the calendar API.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (globalThis as any).__cimulityWorld = {
      getMoney: () => 0,
      trySpend: () => false,
      setMoney: () => false,
      // getDate, getElapsedDays, setElapsedDays intentionally absent.
    };

    const result = getWorld();

    // The stale fake must have been discarded and a real World re-hydrated from the save.
    expect(typeof result.getDate).toBe('function');
    expect(typeof result.getElapsedDays).toBe('function');
    expect(result.getElapsedDays()).toBe(N);
    expect(result.getTick()).toBe(N);
  });
});

describe('getWorld — stale singleton missing getTerrain is discarded', () => {
  it('rebuilds from save when __cimulityWorld lacks getTerrain', () => {
    // Save something to hydrate from.
    const src = new World(64, 64, { regenerate: false });
    saveWorld(src);

    // Install a fake singleton that has the full current API except getTerrain.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (globalThis as any).__cimulityWorld = {
      getMoney: () => 0,
      trySpend: () => false,
      setMoney: () => false,
      getDate: () => ({ year: 1, month: 1, day: 1 }),
      getElapsedDays: () => 0,
      setElapsedDays: () => false,
      getMap: () => ({
        getBuildings: () => ({
          getBuildingAt: () => null,
          getBuilding: () => null,
          iterBuildings: () => [],
          getAllBuildings: () => [],
          addBuilding: () => null,
          addExistingBuilding: () => false,
          removeBuilding: () => {},
          setNextIdFloor: () => {},
          clear: () => {},
        }),
        setTileAndReconcile: () => ({ changed: false, removedBuilding: null }),
      }),
      getLandValue: () => null,
      markLandValueDirty: () => {},
      recomputeLandValueIfDirty: () => {},
      recomputeLandValue: () => {},
      // getTerrain intentionally absent — stale singleton.
      installTerrain: () => {},
      getTerrainRevision: () => 0,
      isWater: () => false,
      canBuildAt: () => true,
      canBuildRoadAt: () => true,
    };

    const result = getWorld();

    // The stale fake must have been discarded; real World has getTerrain.
    expect(typeof result.getTerrain).toBe('function');
    expect(typeof result.installTerrain).toBe('function');
    expect(typeof result.getTerrainRevision).toBe('function');
    expect(typeof result.isWater).toBe('function');
    expect(typeof result.canBuildAt).toBe('function');
    expect(typeof result.canBuildRoadAt).toBe('function');
  });
});

describe('clearSave', () => {
  it('removes the key; subsequent getWorld() (after singleton reset) returns a fresh world with STARTING_FUNDS', () => {
    // Save something so the key exists.
    const world = new World(64, 64, { regenerate: false });
    world.trySpend(5000);
    saveWorld(world);

    expect(fakeStorage.getItem(STORAGE_KEY)).not.toBeNull();

    clearSave();

    expect(fakeStorage.getItem(STORAGE_KEY)).toBeNull();

    // Fresh getWorld() should start with STARTING_FUNDS (no save to restore from).
    resetSingleton();
    const fresh = getWorld();
    expect(fresh.getMoney()).toBe(STARTING_FUNDS);
  });
});

// ---- Task 7 hydration boundary tests ----

describe('getWorld — (a) no save → procedural terrain', () => {
  it('returns a world with at least one non-zero elevation and at least one water tile', () => {
    // localStorage is empty (fakeStorage has no entries).
    const world = getWorld();

    const terrain = world.getTerrain();
    const W = terrain.getWidth();
    const H = terrain.getHeight();

    let hasNonZeroElevation = false;
    let hasWaterTile = false;

    outer: for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        if (terrain.getTileElevation(x, y) !== 0) hasNonZeroElevation = true;
        if (world.isWater(x, y)) hasWaterTile = true;
        if (hasNonZeroElevation && hasWaterTile) break outer;
      }
    }

    expect(hasNonZeroElevation).toBe(true);
    expect(hasWaterTile).toBe(true);
  });
});

describe('getWorld — (b) valid current-version save → matches save terrain', () => {
  it('restores terrain exactly from a freshly-saved envelope', () => {
    // Build a source world with procedural terrain and save it.
    const src = new World(64, 64, { regenerate: true });
    const terrainSnapshot = src.getTerrain().toJSON();
    fakeStorage.setItem(STORAGE_KEY, serializeWorld(src));

    // Reset singleton and reload.
    resetSingleton();
    const restored = getWorld();

    expect(restored.getTerrain().toJSON()).toEqual(terrainSnapshot);
  });
});

describe('getWorld — (c) corrupt save → procedural fallback', () => {
  it('falls back to procedural terrain when the save is corrupt', () => {
    fakeStorage.setItem(STORAGE_KEY, '{not valid json');

    const world = getWorld();

    const terrain = world.getTerrain();
    const W = terrain.getWidth();
    const H = terrain.getHeight();

    let hasNonZeroElevation = false;
    outer: for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        if (terrain.getTileElevation(x, y) !== 0) { hasNonZeroElevation = true; break outer; }
      }
    }

    expect(hasNonZeroElevation).toBe(true);
  });
});

describe('getWorld — (d) HMR guard rejects stale singleton missing regenerateTerrain', () => {
  it('discards a singleton lacking regenerateTerrain and returns a real World', () => {
    // Build a source world and save it so getWorld() has something to hydrate from.
    const src = new World(64, 64, { regenerate: false });
    saveWorld(src);

    // Install a fake singleton that has the full current API except regenerateTerrain.
    const stale = {
      getMoney: () => 0,
      trySpend: () => false,
      setMoney: () => false,
      getDate: () => ({ year: 1, month: 1, day: 1 }),
      getElapsedDays: () => 0,
      setElapsedDays: () => false,
      getMap: () => ({
        getBuildings: () => ({
          getBuildingAt: () => null,
          getBuilding: () => null,
          iterBuildings: () => [],
          getAllBuildings: () => [],
          addBuilding: () => null,
          addExistingBuilding: () => false,
          removeBuilding: () => {},
          setNextIdFloor: () => {},
          clear: () => {},
        }),
        setTileAndReconcile: () => ({ changed: false, removedBuilding: null }),
      }),
      getLandValue: () => null,
      markLandValueDirty: () => {},
      recomputeLandValueIfDirty: () => {},
      recomputeLandValue: () => {},
      getTerrain: () => null,
      installTerrain: () => {},
      getTerrainRevision: () => 0,
      isWater: () => false,
      canBuildAt: () => true,
      canBuildRoadAt: () => true,
      // regenerateTerrain intentionally absent — stale singleton.
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (globalThis as any).__cimulityWorld = stale;

    const result = getWorld();

    // The stale fake must have been discarded; real World has regenerateTerrain.
    expect(result).not.toBe(stale);
    expect(typeof result.regenerateTerrain).toBe('function');
  });
});

describe('cities', () => {
  const INDEX_KEY = 'cimulity:cities:v21';
  const heights = (world: World) => JSON.stringify(world.getTerrain().toJSON().vertexHeights);

  it('lists nothing for a new player and does not write', () => {
    expect(listCities()).toEqual([]);
    expect(fakeStorage._data).toEqual({});
  });

  it('keeps a city saved before the home screen existed, byte for byte, as City 1', () => {
    const old = new World(64, 64);
    old.setMoney(4321);
    const json = serializeWorld(old);
    fakeStorage._data[STORAGE_KEY] = json;

    expect(listCities()!.map(({ number, seed, opened }) => ({ number, seed, opened }))).toEqual([{ number: 1, seed: null, opened: null }]);
    expect(fakeStorage._data).toEqual({ [STORAGE_KEY]: json });
    expect(newCity(7)).toBe(true);
    expect(fakeStorage._data[STORAGE_KEY]).toBe(json);
    expect(openCity(1)).toBe(true);
    expect(getWorld().getMoney()).toBe(4321);
    expect(fakeStorage._data[STORAGE_KEY]).toBe(json);
  });

  it('starts the map its seed makes and saves it at once', () => {
    expect(newCity(7)).toBe(true);
    const expected = new World(64, 64, { regenerate: false });
    expected.regenerateTerrain(7);
    expect(heights(getWorld())).toBe(heights(expected));
    expect(listCities()![0]).toMatchObject({ number: 1, seed: 7, kind: 'lakes' });
  });

  it('starts the kind of land that was chosen and remembers it', () => {
    newCity(7, 'river');
    const expected = new World(64, 64, { regenerate: false });
    expected.regenerateTerrain(7, 'river');
    expect(heights(getWorld())).toBe(heights(expected));
    openCity(1);
    expect(listCities()![0]).toMatchObject({ seed: 7, kind: 'river' });
  });

  it('starts, lists and opens a large map beside a normal one', () => {
    newCity(7, 'river', 'large');
    const expected = new World(96, 96, { regenerate: false });
    expected.regenerateTerrain(7, 'river');
    expect(heights(getWorld())).toBe(heights(expected));
    getWorld().setMoney(1234);
    saveWorld(getWorld());
    newCity(8);
    expect(listCities()!.map((c) => [c.number, c.world?.getMap().getWidth()]).sort()).toEqual([[1, 96], [2, 64]]);
    expect(openCity(1)).toBe(true);
    // As after a reload of the code, when the World is built from the save again.
    delete (globalThis as { __cimulityWorldGuard?: string }).__cimulityWorldGuard;
    expect(getWorld().getMap().getWidth()).toBe(96);
    expect(getWorld().getMoney()).toBe(1234);
  });

  it('opens a map that is large on one side only', () => {
    for (const [w, h] of [[96, 64], [64, 96]]) {
      const world = new World(w, h, { regenerate: false });
      world.regenerateTerrain(7);
      world.setMoney(1234);
      localStorage.setItem('cimulity:save:v21', serializeWorld(world));
      expect(listCities()![0].world).not.toBeNull();
      expect(openCity(1)).toBe(true);
      expect([getWorld().getMap().getWidth(), getWorld().getMap().getHeight(), getWorld().getMoney()]).toEqual([w, h, 1234]);
      expect(heights(getWorld())).toBe(heights(world));
    }
  });

  it('opens no map of any other size, and leaves its save alone', () => {
    for (const [w, h] of [[64, 80], [128, 64], [32, 32], [128, 128]]) {
      const save = serializeWorld(new World(w, h, { regenerate: false }));
      localStorage.setItem('cimulity:save:v21', save);
      expect(listCities()![0]).toMatchObject({ number: 1, world: null });
      expect(openCity(1)).toBe(false);
      expect(localStorage.getItem('cimulity:save:v21')).toBe(save);
    }
  });

  it('takes a city from before there were kinds for one with lakes, and any other gap for unknown', () => {
    newCity(7);
    newCity(8);
    newCity(9);
    const index = JSON.parse(fakeStorage._data['cimulity:cities:v21']);
    delete index.cities[1].kind;
    delete index.cities[2].seed;
    index.cities[3].kind = 'moon';
    fakeStorage._data['cimulity:cities:v21'] = JSON.stringify(index);
    expect(listCities()!.map((c) => [c.number, c.kind]).sort()).toEqual([[1, 'lakes'], [2, null], [3, null]]);
    // The same for the city that is open.
    expect([1, 2, 3].map((city) => openCity(city) && currentLand())).toEqual([{ seed: 7, kind: 'lakes' }, {}, { seed: 9, kind: undefined }]);
  });

  it('knows the land of a city that could not be saved yet', () => {
    vi.spyOn(fakeStorage, 'setItem').mockImplementation(() => { throw new Error('full'); });
    expect(newCity(7, 'hills')).toBe(false);
    expect(currentLand()).toEqual({ seed: 7, kind: 'hills' });
  });

  it('saves each city under its own key and lists the last opened first', () => {
    vi.useFakeTimers();
    try {
      newCity(1);
      vi.advanceTimersByTime(1000);
      newCity(2);
      getWorld().setMoney(222);
      saveWorld(getWorld());
      vi.advanceTimersByTime(1000);
      openCity(1);
      getWorld().setMoney(111);
      saveWorld(getWorld());
      expect(listCities()!.map((c) => [c.number, c.world!.getMoney()])).toEqual([[1, 111], [2, 222]]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('lists the last opened first also after a visit with the clock ahead', () => {
    vi.useFakeTimers();
    try {
      const now = Date.now();
      const numbers = () => listCities()!.map(({ number }) => number);
      newCity(1);
      newCity(2);
      vi.setSystemTime(now + 2 * 365 * 24 * 3600 * 1000);
      openCity(1);
      vi.setSystemTime(now + 1000);
      expect(numbers()).toEqual([1, 2]);
      openCity(2);
      expect(numbers()).toEqual([2, 1]);
      newCity(3);
      expect(numbers()).toEqual([3, 2, 1]);
      // This tab still has it.
      getWorld().setMoney(333);
      expect(saveWorld(getWorld())).toBe(true);
      expect(listCities()![0].world!.getMoney()).toBe(333);
    } finally {
      vi.useRealTimers();
    }
  });

  it('reports a damaged city, refuses to open it, and leaves its data and the current city alone', () => {
    newCity(1);
    const current = getWorld();
    fakeStorage._data[`${STORAGE_KEY}:2`] = '{broken';
    expect(listCities()!.find((c) => c.number === 2)!.world).toBeNull();
    expect(openCity(2)).toBe(false);
    expect(openCity(9)).toBe(false);
    expect(getWorld()).toBe(current);
    expect(fakeStorage._data[`${STORAGE_KEY}:2`]).toBe('{broken');
  });

  it('never gives a deleted city number to a new city', () => {
    newCity(1);
    newCity(2);
    deleteCity(2);
    expect(listCities()!.map((c) => c.number)).toEqual([1]);
    newCity(3);
    expect(listCities()!.map((c) => c.number).sort()).toEqual([1, 3]);
  });

  it('still lists and numbers cities when the index is damaged', () => {
    newCity(1);
    newCity(2);
    for (const bad of ['{', 'null', '[]', '{"next":"x","cities":{}}', '{"next":1,"cities":null}']) {
      fakeStorage._data[INDEX_KEY] = bad;
      expect(listCities()!.map((c) => c.number).sort()).toEqual([1, 2]);
    }
    newCity(3);
    expect(listCities()!.map((c) => c.number).sort()).toEqual([1, 2, 3]);
  });

  it('ignores keys that are not cities', () => {
    for (const key of ['cimulity:save:v20', `${STORAGE_KEY}:1`, `${STORAGE_KEY}:02`, `${STORAGE_KEY}:x`, 'cimulity:muted']) fakeStorage._data[key] = '1';
    expect(listCities()).toEqual([]);
  });

  it('plays on without saving when storage is full or blocked', () => {
    fakeStorage.setItem = () => { throw new Error('QuotaExceededError'); };
    expect(newCity(5)).toBe(false);
    expect(saveWorld(getWorld())).toBe(false);
    expect(listCities()).toEqual([]);
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('SecurityError'); } });
    expect(listCities()).toBeNull();
    expect(newCity(5)).toBe(false);
    expect(() => deleteCity(1)).not.toThrow();
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: fakeStorage });
  });

  it('leaves a newer copy from another tab alone while nothing changed here', () => {
    newCity(1);
    const newer = new World(64, 64, { regenerate: false });
    newer.setMoney(999999);
    fakeStorage._data[STORAGE_KEY] = serializeWorld(newer);
    expect(saveWorld(getWorld())).toBe(true);
    expect(fakeStorage._data[STORAGE_KEY]).toBe(serializeWorld(newer));

    openCity(1);
    newer.setMoney(1000000);
    fakeStorage._data[STORAGE_KEY] = serializeWorld(newer);
    expect(saveWorld(getWorld())).toBe(true);
    expect(fakeStorage._data[STORAGE_KEY]).toBe(serializeWorld(newer));

    getWorld().setMoney(5);
    saveWorld(getWorld());
    expect(JSON.parse(fakeStorage._data[STORAGE_KEY]).m).toBe(5);
  });

  it('writes an unchanged city back when its save is gone', () => {
    newCity(1);
    const saved = fakeStorage._data[STORAGE_KEY];
    delete fakeStorage._data[STORAGE_KEY];
    const setItem = fakeStorage.setItem;
    fakeStorage.setItem = () => { throw new Error('QuotaExceededError'); };
    expect(saveWorld(getWorld())).toBe(false);
    fakeStorage.setItem = setItem;
    expect(saveWorld(getWorld())).toBe(true);
    expect(fakeStorage._data[STORAGE_KEY]).toBe(saved);
  });

  it('tells who watches when a save fails and when one works again', () => {
    newCity(1);
    const seen: boolean[] = [];
    const stop = watchUnsavedPlay(() => { seen.push(hasUnsavedPlay()); });
    const setItem = fakeStorage.setItem;
    fakeStorage.setItem = () => { throw new Error('QuotaExceededError'); };
    getWorld().setMoney(5);
    saveWorld(getWorld());
    fakeStorage.setItem = setItem;
    saveWorld(getWorld());
    expect(seen).toEqual([true, false]);
    stop();
    getWorld().setMoney(6);
    saveWorld(getWorld());
    expect(seen).toHaveLength(2);
  });

  it('keeps the seed of a city that is opened, and saves a second city on that seed', () => {
    newCity(7);
    openCity(1);
    expect(listCities()!.map((c) => [c.number, c.seed])).toEqual([[1, 7]]);
    expect(newCity(7)).toBe(true);
    expect(listCities()!.map((c) => [c.number, c.seed]).sort()).toEqual([[1, 7], [2, 7]]);
  });

  it('stays on the open city when a hot reload drops the World', () => {
    newCity(1);
    newCity(2);
    getWorld().setMoney(222);
    saveWorld(getWorld());
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    delete (globalThis as any).__cimulityWorld;
    expect(getWorld().getMoney()).toBe(222);
    clearSave();
    expect(listCities()!.map((c) => c.number)).toEqual([1]);
  });

  it('gives a city its number at the first save that works', () => {
    newCity(1);
    const setItem = fakeStorage.setItem;
    fakeStorage.setItem = () => { throw new Error('QuotaExceededError'); };
    expect(newCity(77, 'coast')).toBe(false);
    fakeStorage.setItem = setItem;
    const other = serializeWorld(new World(64, 64, { regenerate: false }));
    fakeStorage._data[`${STORAGE_KEY}:2`] = other; // Another tab took the next number meanwhile.

    expect(saveWorld(getWorld())).toBe(true);
    expect(fakeStorage._data[`${STORAGE_KEY}:2`]).toBe(other);
    expect(listCities()!.find((c) => c.number === 3)).toMatchObject({ seed: 77, kind: 'coast' });
  });
});

describe('the picture of a city', () => {
  const pictures = () => listCities()!.map((c) => [c.number, c.picture]).sort();

  it('belongs to the city that is played, is no city itself, and goes with its city', () => {
    newCity(1);
    savePicture(() => 'data:1');
    newCity(2);
    expect(pictures()).toEqual([[1, 'data:1'], [2, null]]);
    savePicture(() => 'data:2');
    savePicture(() => null); // The map shows no city now.
    expect(pictures()).toEqual([[1, 'data:1'], [2, 'data:2']]);
    deleteCity(2);
    expect(pictures()).toEqual([[1, 'data:1']]);
    expect(Object.keys(fakeStorage._data).filter((key) => key.includes('picture'))).toEqual(['cimulity:picture:1']);
  });

  it('is not even drawn for a city without a save, or one that another tab deleted', () => {
    const take = vi.fn(() => 'data:');
    newCity(1);
    deleteCity(1);
    savePicture(take);
    const { setItem } = fakeStorage;
    fakeStorage.setItem = () => { throw new Error('QuotaExceededError'); };
    newCity(2);
    savePicture(take);
    fakeStorage.setItem = setItem;
    expect(take).not.toHaveBeenCalled();
    expect(Object.keys(fakeStorage._data).filter((key) => key.includes('picture'))).toEqual([]);
  });

  it('does not pass to a new city that gets the number of an older one', () => {
    fakeStorage._data['cimulity:picture:1'] = 'data:old';
    newCity(1);
    expect(pictures()).toEqual([[1, null]]);
  });

  it('never costs a save: where storage is full all pictures make room', () => {
    newCity(1);
    savePicture(() => 'x'.repeat(50_000));
    newCity(2);
    savePicture(() => 'x'.repeat(50_000));
    const { setItem } = fakeStorage;
    const used = () => Object.values(fakeStorage._data).join('').length;
    const limit = used() + 100;
    fakeStorage.setItem = (key, value) => {
      if (used() - (fakeStorage._data[key]?.length ?? 0) + value.length > limit) throw new Error('QuotaExceededError');
      setItem(key, value);
    };
    // One that does not fit leaves the older one alone.
    savePicture(() => 'y'.repeat(60_000));
    expect(pictures().map(([, picture]) => (picture as string)[0])).toEqual(['x', 'x']);

    expect(newCity(3)).toBe(true);
    expect(hasUnsavedPlay()).toBe(false);
    expect(pictures()).toEqual([[1, null], [2, null], [3, null]]);
  });
});

describe('a new city whose map cannot be drawn', () => {
  const numbers = () => listCities()!.map((c) => c.number).sort();

  it('is taken back while nothing has happened in it', () => {
    newCity(1);
    newCity(2);
    discardNewCity();
    expect(numbers()).toEqual([1]);
    expect(saveWorld(getWorld())).toBe(true); // Nothing to warn about, and it stays deleted.
    expect(numbers()).toEqual([1]);
  });

  it('stays once it was played or opened again', () => {
    newCity(1);
    getWorld().setMoney(5);
    discardNewCity();
    newCity(2);
    openCity(2);
    discardNewCity();
    expect(numbers()).toEqual([1, 2]);
  });

  it('is none of our business where no save was made', () => {
    newCity(1);
    fakeStorage.setItem = () => { throw new Error('QuotaExceededError'); };
    newCity(2);
    discardNewCity();
    expect(numbers()).toEqual([1]);
  });
});

describe('coming back to a city', () => {
  const PAUSED = { paused: true, speed: 3, view: { x: 10, y: 20, zoom: 0.5, direction: 3 } } as const;
  const RUNNING = { paused: false, speed: 1, view: { x: 0, y: 0, zoom: 1, direction: 0 } } as const;

  it('knows how each city was left, and nothing of one not played yet', () => {
    newCity(1);
    expect(lastVisit()).toBeNull();
    rememberVisit(PAUSED);
    newCity(2);
    expect(lastVisit()).toBeNull();
    rememberVisit(RUNNING);
    openCity(1);
    expect(lastVisit()).toEqual(PAUSED);
    openCity(2);
    expect(lastVisit()).toEqual(RUNNING);
  });

  it('forgets a deleted city, whose number a new one can get once the index is lost', () => {
    newCity(1);
    rememberVisit(PAUSED);
    deleteCity(1);
    expect(lastVisit()).toBeNull();
    rememberVisit(PAUSED);
    fakeStorage = makeFakeStorage();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (globalThis as any).localStorage = fakeStorage;
    newCity(2);
    expect(listCities()!.map((c) => c.number)).toEqual([1]);
    expect(lastVisit()).toBeNull();
  });

  it('does not take one city that cannot be saved for the next', () => {
    fakeStorage.setItem = () => { throw new Error('QuotaExceededError'); };
    newCity(1);
    rememberVisit(PAUSED);
    expect(lastVisit()).toEqual(PAUSED);
    newCity(2);
    expect(lastVisit()).toBeNull();
  });

  it('keeps it when the city goes on as a new one', () => {
    newCity(1);
    rememberVisit(PAUSED);
    keepAsNewCity();
    expect(listCities()).toHaveLength(2);
    expect(lastVisit()).toEqual(PAUSED);
  });
});

describe('new land', () => {
  const VIEW = { paused: true, speed: 2, view: { x: 10, y: 20, zoom: 1, direction: 1 } } as const;
  const size = () => [getWorld().getMap().getWidth(), getWorld().getMap().getHeight()];

  it('saves the larger city in place of the old one, and goes on with it as it was left', () => {
    newCity(23, 'river');
    getWorld().setMoney(4321);
    const visit = { ...VIEW };
    rememberVisit(visit);
    expect(openNewLand('north')).toBe(true);
    expect(size()).toEqual([64, 96]);
    expect(getWorld().getMoney()).toBe(4321);
    expect(serializeWorld(getWorld())).toBe(fakeStorage._data[STORAGE_KEY]);
    expect(currentLand()).toMatchObject({ seed: 23, kind: 'river' });
    expect(listCities()).toHaveLength(1);
    expect(lastVisit()).toEqual({ ...VIEW, newLand: 'north' });
    // The engine knows the season of the city by this object.
    expect(lastVisit()).toBe(visit);
  });

  it('leaves city and save alone where the larger one does not fit', () => {
    newCity(23, 'river');
    rememberVisit({ ...VIEW });
    const [world, save] = [getWorld(), fakeStorage._data[STORAGE_KEY]];
    const { setItem } = fakeStorage;
    fakeStorage.setItem = (key, value) => {
      if (key === STORAGE_KEY && value.length > save.length) throw new Error('QuotaExceededError');
      setItem(key, value);
    };
    expect(openNewLand('north')).toBe(false);
    expect(getWorld()).toBe(world);
    expect(fakeStorage._data[STORAGE_KEY]).toBe(save);
    expect(lastVisit()).toEqual(VIEW);
    expect(saveWorld(getWorld())).toBe(true);
  });

  it('is news once for each city, and leaves the saves as they are', () => {
    newCity(1);
    const save = fakeStorage._data[STORAGE_KEY];
    expect(knowsLand()).toBe(false);
    rememberKnowsLand();
    expect(knowsLand()).toBe(true);
    newCity(2);
    expect(knowsLand()).toBe(false);
    openCity(1);
    expect(knowsLand()).toBe(true);
    expect(fakeStorage._data[STORAGE_KEY]).toBe(save);
  });
});

describe('one city in two tabs', () => {
  /** Runs `act` as another tab: the same storage, but its own World and city. */
  function inTab(tab: Record<string, unknown>, act: () => void): void {
    const all = globalThis as unknown as Record<string, unknown>;
    const mine = Object.keys(all).filter((key) => key.startsWith('__cimulity')).map((key) => [key, all[key]]);
    resetSingleton();
    Object.assign(all, tab);
    act();
    for (const key of Object.keys(all)) if (key.startsWith('__cimulity')) tab[key] = all[key];
    resetSingleton();
    Object.assign(all, Object.fromEntries(mine));
  }
  const saveMoney = (money: number) => {
    getWorld().setMoney(money);
    return saveWorld(getWorld());
  };
  const savedMoney = () => JSON.parse(fakeStorage._data[STORAGE_KEY]).m;
  let other: Record<string, unknown>;

  beforeEach(() => {
    vi.useFakeTimers();
    other = {};
    newCity(1);
    saveMoney(100);
    vi.advanceTimersByTime(1000);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('only the tab that opened it last writes it', () => {
    inTab(other, () => { openCity(1); });
    // Before the newer tab has written anything itself; and nothing is wrong that Menu should warn about.
    expect(saveMoney(1)).toBe(true);
    expect(savedMoney()).toBe(100);
    inTab(other, () => { saveMoney(200); });
    saveMoney(1);
    expect(savedMoney()).toBe(200);
  });

  it('a new city whose map cannot be drawn here stays when the other tab has played it', () => {
    newCity(2);
    inTab(other, () => { openCity(2); saveMoney(200); });
    discardNewCity();
    expect(listCities()!.map((c) => [c.number, c.world!.getMoney()]).sort()).toEqual([[1, 100], [2, 200]]);
  });

  it('only the newest one opens new land, and the older one cannot write the smaller city back', () => {
    const larger = () => JSON.parse(fakeStorage._data[STORAGE_KEY]).h === 96;
    inTab(other, () => { openCity(1); });
    expect(openNewLand('north')).toBe(false);
    expect(larger()).toBe(false);
    inTab(other, () => { expect(openNewLand('north')).toBe(true); });
    expect(larger()).toBe(true);
    saveMoney(7);
    expect(larger()).toBe(true);
    expect(savedMoney()).toBe(100);
  });

  it('taking it back loads what the other tab saved, and stops that one', () => {
    inTab(other, () => { openCity(1); saveMoney(200); });
    saveMoney(1);
    vi.advanceTimersByTime(1000);
    expect(reopenCity()).toBe(true);
    expect(getWorld().getMoney()).toBe(200);
    saveMoney(300);
    inTab(other, () => { saveMoney(2); });
    expect(savedMoney()).toBe(300);
  });

  it('a city that the other tab opened and then deleted stays deleted', () => {
    inTab(other, () => { openCity(1); });
    saveMoney(1);
    inTab(other, () => { deleteCity(1); });
    saveMoney(2);
    expect(listCities()).toEqual([]);
    expect(reopenCity()).toBe(false);
  });

  it('and so it does when the older tab was frozen meanwhile', () => {
    inTab(other, () => { openCity(1); deleteCity(1); });
    saveMoney(1);
    expect(listCities()).toEqual([]);
  });

  /** This tab saves, and the other tab deletes the city after the check for that and before the write. */
  const saveTooLate = () => {
    const { setItem } = fakeStorage;
    fakeStorage.setItem = (key, value) => {
      fakeStorage.setItem = setItem;
      inTab(other, () => { deleteCity(1); });
      setItem(key, value);
    };
    saveMoney(1);
    expect(savedMoney()).toBe(1);
  };

  it('a save that comes just too late does not bring a deleted city back, wherever it is found', () => {
    saveTooLate();
    inTab(other, () => {
      expect(openCity(1)).toBe(false);
      expect(listCities()).toEqual([]);
    });
    expect(STORAGE_KEY in fakeStorage._data).toBe(false);

    fakeStorage._data[STORAGE_KEY] = serializeWorld(getWorld()); // The tab was closed before it heard of the delete.
    inTab(other, () => {
      expect(listCities()).toEqual([]);
      expect(newCity(2)).toBe(true);
      expect(listCities()!.map((c) => c.number)).toEqual([2]);
    });
    expect(STORAGE_KEY in fakeStorage._data).toBe(false);
  });

  it('the tab that saved a deleted city too late removes that save as soon as it hears of the delete', () => {
    const page = new EventTarget();
    vi.stubGlobal('window', page);
    vi.stubGlobal('document', page);
    const onLost = vi.fn();
    watchForOtherTab(onLost);
    saveTooLate();
    page.dispatchEvent(new Event('storage'));
    expect(onLost).toHaveBeenCalledOnce();
    expect(STORAGE_KEY in fakeStorage._data).toBe(false);
    expect(isCityDeleted()).toBe(true);
    saveMoney(2);
    expect(STORAGE_KEY in fakeStorage._data).toBe(false);
    keepAsNewCity();
    expect(listCities()!.map((c) => [c.number, c.seed, c.world!.getMoney()])).toEqual([[2, 1, 2]]);
  });

  it('marks a city as deleted also in a full storage, which has no room for the mark until the save is gone', () => {
    const { setItem } = fakeStorage;
    fakeStorage.setItem = (key, value) => {
      if (STORAGE_KEY in fakeStorage._data) throw new Error('QuotaExceededError');
      setItem(key, value);
    };
    inTab(other, () => { deleteCity(1); });
    fakeStorage.setItem = setItem;
    saveMoney(1);
    expect(listCities()).toEqual([]);
  });

  it('a city that the other tab deleted without opening it stays deleted, and can go on as a new one', () => {
    const page = new EventTarget();
    vi.stubGlobal('window', page);
    vi.stubGlobal('document', page);
    const onLost = vi.fn();
    watchForOtherTab(onLost);
    expect(isCityDeleted()).toBe(false);
    vi.setSystemTime(0); // Not even a clock that was set back lets this tab win.
    inTab(other, () => { deleteCity(1); });
    page.dispatchEvent(new Event('storage'));
    expect(onLost).toHaveBeenCalledOnce();
    expect(isCityDeleted()).toBe(true);
    saveMoney(700);
    expect(listCities()).toEqual([]);

    keepAsNewCity();
    expect(isCityDeleted()).toBe(false);
    saveMoney(800);
    expect(listCities()!.map((c) => [c.number, c.seed, c.world!.getMoney()])).toEqual([[2, 1, 800]]);
  });

  it('the newest tab has it even when the clock was set back, or did not move', () => {
    for (const back of [0, 60_000]) {
      openCity(1);
      vi.setSystemTime(Date.now() - back);
      inTab(other, () => { openCity(1); saveMoney(200); });
      saveMoney(1);
      expect(savedMoney()).toBe(200);
    }
  });

  it('keeps play that could not be saved as a city of its own', () => {
    const setItem = fakeStorage.setItem;
    const full = (key: string, value: string) => {
      if (key !== 'cimulity:cities:v21') throw new Error('QuotaExceededError');
      setItem(key, value);
    };
    fakeStorage.setItem = full;
    expect(saveMoney(500)).toBe(false);
    fakeStorage.setItem = setItem;
    expect(saveMoney(150)).toBe(true);
    expect(hasUnsavedPlay()).toBe(false);

    fakeStorage.setItem = full;
    saveMoney(500);
    inTab(other, () => { openCity(1); });
    // Menu must still ask before it leaves.
    expect(saveWorld(getWorld())).toBe(false);
    expect(hasUnsavedPlay()).toBe(true);
    keepAsNewCity();
    expect(hasUnsavedPlay()).toBe(true);
    fakeStorage.setItem = setItem;
    expect(saveMoney(600)).toBe(true);
    expect(listCities()!.map((c) => [c.number, c.seed, c.world!.getMoney()]).sort()).toEqual([[1, 1, 150], [2, 1, 600]]);
  });

  it('does not mind another city in another tab', () => {
    inTab(other, () => { newCity(2); saveMoney(200); });
    saveMoney(150);
    expect(savedMoney()).toBe(150);
  });

  it('tells the older tab once it hears of it', () => {
    const page = new EventTarget();
    vi.stubGlobal('window', page);
    vi.stubGlobal('document', page);
    const onLost = vi.fn();
    const stop = watchForOtherTab(onLost);
    saveMoney(150);
    page.dispatchEvent(new Event('storage'));
    expect(onLost).not.toHaveBeenCalled();
    inTab(other, () => { openCity(1); });
    page.dispatchEvent(new Event('storage'));
    page.dispatchEvent(new Event('visibilitychange'));
    expect(onLost).toHaveBeenCalledTimes(2);
    stop();
    page.dispatchEvent(new Event('storage'));
    expect(onLost).toHaveBeenCalledTimes(2);
  });
});
