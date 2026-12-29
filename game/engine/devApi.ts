/**
 * Dev-only injection API for e2e / Playwright testing + browser-console debugging.
 *
 * Installs `window.__cimulity` (in development builds only) so tests can:
 *   - read `world` / `pixiApp` directly
 *   - seed a controlled scene with `dev.seedScene(...)`
 *   - center the camera on a tile with `dev.setCameraTile(x, y)`
 *   - force a renderer refresh with `dev.markDirty()`
 *   - look at a feast with `dev.feast()`
 *   - see what lies beside the city with `dev.landBeside()` and get it with one side open from `dev.openLand(side)`
 *   - reset the world with `dev.resetWorld()` (delegates to `GameSession.resetWorld()`)
 *
 * Prod builds strip this entirely via the `NODE_ENV === 'development'` gate +
 * tree-shaking of the namespace assignment. The legacy `__cimulityWorld`
 * singleton on globalThis (owned by `worldStore.ts`) is **untouched** — tests
 * still rely on it for HMR-survive semantics. This is an additive dev surface.
 *
 * Dev paths bypass `applyCommands`, so they must manually mark+drain every
 * derived-field dirty flag — `power`, `water`, `service` coverage, and `school`
 * coverage — after writing graph-relevant tiles. `recomputePowerIfDirty()` /
 * `recomputeWaterIfDirty()` / `recomputeServiceIfDirty()` /
 * `recomputeSchoolIfDirty()` alone are insufficient — the flags are only set
 * automatically by the dispatcher.
 */

import type { World } from '../core/World';
import type { MapKind } from '../core/mapKinds';
import type { PixiApp } from '../render/PixiApp';
import type { Feast } from '../render/life/feast';
import { isStructureType } from '../core/StructureMap';
import { TileType, createTile } from '../core/Tile';
import type { Building, BuildingType } from '../core/Building';
import { lotBboxOf } from '../core/buildingFootprint';
import { serializeWorld } from '../core/mapSerialization';
import { landBeside, openLand, type Side, type Tract } from '../core/openLand';
import { currentLand } from '../core/worldStore';
import type { Frontage } from '../core/buildingFootprint';

export interface SeedBuildingSpec {
  id: number;
  type: BuildingType;
  footprint: ReadonlyArray<{ x: number; y: number }>;
  anchor: { x: number; y: number };
  level: number;
  density: 0 | 1 | 2;
  age?: number;
  abandoned?: boolean;
  frontage: Frontage;
  structureRect?: { x: number; y: number; w: number; h: number };
}

export interface SeedSceneSpec {
  /** Tiles to write via `map.setTile`. Existing tiles at the same coord are overwritten. Those of structures (`isStructureType`) are forbidden — place them via their respective placement tools. */
  tiles?: ReadonlyArray<{ x: number; y: number; type: TileType; level?: number }>;
  /** Buildings to hydrate via `buildings.addExistingBuilding`. */
  buildings?: ReadonlyArray<SeedBuildingSpec>;
  /** When true (default), `BuildingMap.clear()` runs before seeding. */
  clearExisting?: boolean;
  /** Vertex height overrides via `terrain.unsafeSetVertexHeight`. Out-of-bounds or invalid entries are silently skipped. */
  vertexHeights?: ReadonlyArray<{ vx: number; vy: number; height: number }>;
}

export interface DevApi {
  world: World;
  pixiApp: PixiApp;
  dev: {
    /** Seed the world from a declarative spec. Returns counts for verification. */
    seedScene(spec: SeedSceneSpec): { tilesPlaced: number; buildingsAdded: number; elevationsApplied: number };
    /** Pan the camera so the given world tile is at viewport center (zoom-aware). */
    setCameraTile(tileX: number, tileY: number): void;
    /** Force a full renderer redraw on the next frame. */
    markDirty(): void;
    /**
     * Full reset of the current city — delegates to `GameSession.resetWorld()` so the
     * save key, pending save timer, HUD sync, selection/hover, and GameLoop
     * accumulator are all cleaned up alongside `world.reset()`. Use this in
     * e2e tests when you need a guaranteed-fresh world (a plain `world.reset()`
     * leaves session state behind, including a localStorage save that would
     * re-hydrate on the next page reload).
     */
    resetWorld(): void;
    /** Forces an immediate save (bypasses the save delay). Use after seedScene(...) so a hard-reload sees the seeded state in localStorage. */
    saveNow(): void;
    /**
     * Destructive reset — clears world state and regenerates terrain with the given seed (or default) and kind of land (or lakes).
     * Used by QA / manual smoke.
     */
    regenerateTerrain(seed?: number, kind?: MapKind): void;
    /**
     * Reset to an all-MIN_LAND_ELEVATION, all-grass canvas. TEST/DEBUG only —
     * players start cities from the home screen (worldStore.newCity).
     * Water is derived from elevation — no flat canvas contains water by default.
     */
    resetFlat(): void;
    /** The feast for a new tier, for a number of people, for the last one or for the new year: balloons by day, fireworks from dusk to dawn. */
    feast(kind?: Feast): void;
    /** What lies on each side of the open city, and which sides cannot be opened; none for a city that is not 64x64. */
    landBeside(): Tract[];
    /** The save of the open city with the land on `side` open. The running city stays as it is: put the save into localStorage where no game runs, because one that closes writes its own. */
    openLand(side: Side): string;
  };
}

/**
 * Hooks the dev API needs from `GameSession`. Keeping the dependency direction
 * one-way — devApi.ts doesn't import GameSession (would be a cycle); the
 * caller passes the hooks it needs.
 */
export interface DevApiHooks {
  /** Triggers the full `GameSession.resetWorld()` flow. */
  resetWorld: () => void;
  /** Bypasses the save delay and writes the world to localStorage immediately. */
  saveNow: () => void;
  /** Triggers the full `GameSession.regenerateTerrain()` flow. */
  regenerateTerrain: (seed?: number, kind?: MapKind) => void;
  /** Triggers the full `GameSession.resetFlat()` flow. */
  resetFlat: () => void;
}

declare global {
  // Module augmentation for `globalThis.__cimulity`. `var` is required here —
  // `declare global { let | const }` is a TS error for global-scope augmentation.
  var __cimulity: DevApi | undefined;
}

export function installDevApi(world: World, pixiApp: PixiApp, hooks: DevApiHooks): void {
  if (process.env.NODE_ENV !== 'development') return;

  globalThis.__cimulity = {
    world,
    pixiApp,
    dev: {
      seedScene(spec: SeedSceneSpec): { tilesPlaced: number; buildingsAdded: number; elevationsApplied: number } {
        for (const t of spec.tiles ?? []) {
          // They stand in the structure map, which a tile alone does not change.
          if (isStructureType(t.type)) throw new Error(`seedScene cannot seed ${t.type} tiles directly — place it with its tool.`);
        }
        const map = world.getMap();
        const buildings = map.getBuildings();
        if (spec.clearExisting !== false) {
          buildings.clear();
          for (const s of world.getStructureMap().getAllStructures()) {
            for (const cell of s.footprint) {
              map.setTile(cell.x, cell.y, createTile(cell.x, cell.y, TileType.GRASS));
            }
          }
          world.getStructureMap().clear();
        }

        let tilesPlaced = 0;
        if (spec.tiles) {
          for (const t of spec.tiles) {
            const ok = map.setTile(t.x, t.y, {
              x: t.x,
              y: t.y,
              type: t.type,
              level: t.level ?? 0,
            });
            if (ok) tilesPlaced++;
          }
        }

        let buildingsAdded = 0;
        if (spec.buildings && spec.buildings.length > 0) {
          for (const b of spec.buildings) {
            if (b.footprint.length === 0) continue;
            const lot = b.structureRect ? null : lotBboxOf(b.footprint);
            const building: Building = {
              id: b.id,
              type: b.type,
              footprint: b.footprint,
              anchor: b.anchor,
              level: b.level,
              density: b.density,
              age: b.age ?? 0,
              abandoned: b.abandoned ?? false,
              frontage: b.frontage,
              structureRect: b.structureRect ?? { x: lot!.x, y: lot!.y, w: lot!.w, h: lot!.h },
            };
            if (buildings.addExistingBuilding(building)) buildingsAdded++;
          }
          // setNextIdFloor above the max seeded id so subsequent organic growth
          // can allocate ids without colliding.
          let maxId = -1;
          for (const b of spec.buildings) if (b.id > maxId) maxId = b.id;
          if (maxId >= 0) buildings.setNextIdFloor(maxId);
        }

        let elevationsApplied = 0;
        for (const v of spec.vertexHeights ?? []) {
          if (world.getTerrain().unsafeSetVertexHeight(v.vx, v.vy, v.height)) elevationsApplied++;
        }

        pixiApp.getTileRenderer()?.markDirty();
        world.markPowerDirty();
        world.recomputePowerIfDirty();
        world.markWaterDirty();
        world.recomputeWaterIfDirty();
        world.markServiceDirty();
        world.recomputeServiceIfDirty();
        world.markFireDirty();
        world.recomputeFireIfDirty();
        world.markHospitalDirty();
        world.recomputeHospitalIfDirty();
        world.markSchoolDirty();
        world.recomputeSchoolIfDirty();
        world.markTrafficDirty();
        world.markLaborDirty();
        return { tilesPlaced, buildingsAdded, elevationsApplied };
      },
      setCameraTile(tileX: number, tileY: number): void {
        pixiApp.centerOn({ x: tileX, y: tileY });
      },
      markDirty(): void {
        pixiApp.getTileRenderer()?.markDirty();
      },
      resetWorld(): void {
        // Delegate to GameSession.resetWorld() — clears the localStorage save,
        // pending save timer, HUD sync, selection/hover, GameLoop accumulator,
        // and resets pause/speed defaults. A bare `world.reset()` would leak
        // session state and a stale save would re-hydrate on next page reload.
        hooks.resetWorld();
      },
      saveNow(): void {
        hooks.saveNow();
      },
      regenerateTerrain(seed?: number, kind?: MapKind): void {
        hooks.regenerateTerrain(seed, kind);
      },
      resetFlat(): void {
        hooks.resetFlat();
      },
      feast(kind: Feast = 'tier'): void {
        pixiApp.startFeast(kind);
      },
      landBeside: () => landBeside(world, currentLand()),
      openLand: (side) => serializeWorld(openLand(world, side, currentLand())),
    },
  };
}

export function uninstallDevApi(): void {
  if (process.env.NODE_ENV !== 'development') return;
  globalThis.__cimulity = undefined;
}
