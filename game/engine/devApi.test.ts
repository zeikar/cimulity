/**
 * Pure module-level tests for installDevApi hook-dispatch.
 * No real GameSession construction — only hand-built DevApiHooks mocks.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { installDevApi, uninstallDevApi, type DevApiHooks } from './devApi';
import { serializeWorld, worldOfSave } from '../core/mapSerialization';
import { World } from '../core/World';
import { TileType } from '../core/Tile';

// Minimal stubs for World and PixiApp — installDevApi only references them
// through the `dev.seedScene` and `dev.setCameraTile` closures which we never
// call in these tests. Casting avoids importing the real heavyweight modules.
const stubWorld = {} as Parameters<typeof installDevApi>[0];
const stubPixiApp = {
  getTileRenderer: () => null,
  getCamera: () => null,
} as unknown as Parameters<typeof installDevApi>[1];

function makeHooks(): {
  hooks: DevApiHooks;
  mocks: {
    regenerateTerrain: ReturnType<typeof vi.fn>;
    resetWorld: ReturnType<typeof vi.fn>;
    saveNow: ReturnType<typeof vi.fn>;
    resetFlat: ReturnType<typeof vi.fn>;
  };
} {
  const regenerateTerrain = vi.fn();
  const resetWorld = vi.fn();
  const saveNow = vi.fn();
  const resetFlat = vi.fn();
  return {
    hooks: { regenerateTerrain, resetWorld, saveNow, resetFlat },
    mocks: { regenerateTerrain, resetWorld, saveNow, resetFlat },
  };
}

// NODE_ENV is not 'development' in the test runner, so installDevApi is a no-op.
// Override it to 'development' so the dev surface is actually installed.
const originalNodeEnv = process.env.NODE_ENV;

beforeEach(() => {
  vi.stubEnv('NODE_ENV', 'development');
});

afterEach(() => {
  uninstallDevApi();
  vi.stubEnv('NODE_ENV', originalNodeEnv);
});

describe('seedScene — forbidden structure tiles', () => {
  it.each([TileType.PARK, TileType.CENTRAL_STATION, TileType.BOTANICAL_GARDEN, TileType.SKY_TOWER])('throws when given a %s tile', (type) => {
    const world = new World(8, 8, { regenerate: false });
    const pixiApp = {
      getTileRenderer: () => null,
      getCamera: () => null,
    } as unknown as Parameters<typeof installDevApi>[1];
    const hooks: DevApiHooks = {
      regenerateTerrain: () => {},
      resetWorld: () => {},
      saveNow: () => {},
      resetFlat: () => {},
    };
    installDevApi(world, pixiApp, hooks);
    expect(() =>
      globalThis.__cimulity!.dev.seedScene({ tiles: [{ x: 0, y: 0, type }] })
    ).toThrow('seedScene cannot seed');
  });
});

describe('installDevApi hook-dispatch', () => {
  it('(a) dev.regenerateTerrain(1) invokes hooks.regenerateTerrain with arg 1', () => {
    const { hooks, mocks } = makeHooks();
    installDevApi(stubWorld, stubPixiApp, hooks);

    globalThis.__cimulity!.dev.regenerateTerrain(1);

    expect(mocks.regenerateTerrain).toHaveBeenCalledTimes(1);
    expect(mocks.regenerateTerrain).toHaveBeenCalledWith(1, undefined);
  });

  it('(b) dev.regenerateTerrain() invokes hooks.regenerateTerrain with arg undefined', () => {
    const { hooks, mocks } = makeHooks();
    installDevApi(stubWorld, stubPixiApp, hooks);

    globalThis.__cimulity!.dev.regenerateTerrain();

    expect(mocks.regenerateTerrain).toHaveBeenCalledTimes(1);
    expect(mocks.regenerateTerrain).toHaveBeenCalledWith(undefined, undefined);
  });

  it('(c) dev.resetWorld() invokes hooks.resetWorld', () => {
    const { hooks, mocks } = makeHooks();
    installDevApi(stubWorld, stubPixiApp, hooks);

    globalThis.__cimulity!.dev.resetWorld();

    expect(mocks.resetWorld).toHaveBeenCalledTimes(1);
  });

  it('(c) dev.saveNow() invokes hooks.saveNow', () => {
    const { hooks, mocks } = makeHooks();
    installDevApi(stubWorld, stubPixiApp, hooks);

    globalThis.__cimulity!.dev.saveNow();

    expect(mocks.saveNow).toHaveBeenCalledTimes(1);
  });

  it('(d) dev.resetFlat() invokes hooks.resetFlat', () => {
    const { hooks, mocks } = makeHooks();
    installDevApi(stubWorld, stubPixiApp, hooks);

    globalThis.__cimulity!.dev.resetFlat();

    expect(mocks.resetFlat).toHaveBeenCalledTimes(1);
  });
});

describe('land beside the city', () => {
  it('says what lies there, and gives the save of the larger city without changing the open one', () => {
    const world = new World(64, 64, { regenerate: false });
    installDevApi(world, stubPixiApp, makeHooks().hooks);
    const before = serializeWorld(world);
    const { dev } = globalThis.__cimulity!;
    expect(dev.landBeside().map(({ side, closed }) => [side, closed])).toEqual([['north', null], ['east', null], ['south', null], ['west', null]]);
    const opened = worldOfSave(dev.openLand('west'))!;
    expect([opened.getMap().getWidth(), opened.getMap().getHeight(), opened.getOrigin()]).toEqual([96, 64, { x: 32, y: 0 }]);
    expect(serializeWorld(world)).toBe(before);
  });
});
