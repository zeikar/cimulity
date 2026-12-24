/**
 * Tool commands: pure descriptions of intended mutations
 *
 * Tools build these from world state; the engine dispatcher applies them
 * to core. Tools never mutate core directly.
 *
 * `TileWriteCommand`      — write a tile at a grid coordinate
 * `VertexEditCommand`    — set terrain vertex heights in deterministic order
 * `PlaceStructureCommand` — place a power plant, water tower, police station, fire station, hospital, school, or park anchored at (x, y)
 * `RemoveStructureCommand`— atomically remove a structure by id
 * `TrackCommand`          — lay or remove the track over one tile
 * `ToolCommand`           — discriminated union of the above
 */

import type { Tile } from '../core/Tile';

/**
 * A single intended tile write at grid coordinates
 */
export interface TileWriteCommand {
  readonly kind: 'tile';
  readonly x: number;
  readonly y: number;
  readonly tile: Tile;
}

export interface VertexEditCommand {
  readonly kind: 'vertex-edit';
  readonly direction: 'up' | 'down' | 'level';
  readonly writes: ReadonlyArray<{
    readonly vx: number;
    readonly vy: number;
    readonly height: number;
  }>;
}

/**
 * Place a service structure (power plant, water tower, police station, fire station, hospital, school, park, or central station)
 * anchored at its NW corner (x, y). Footprint size is derived from the type
 * via the StructureMap registry.
 */
export interface PlaceStructureCommand {
  readonly kind: 'place-structure';
  /** NW anchor x */
  readonly x: number;
  /** NW anchor y */
  readonly y: number;
  readonly structureType: 'power_plant' | 'water_tower' | 'police_station' | 'fire_station' | 'hospital' | 'school' | 'park' | 'central_station';
}

/**
 * Atomic removal by structure id. Writes DIRT to every footprint cell and
 * unregisters the StructureMap entry. A drag-rect bulldoze that overlaps N
 * cells of one plant produces exactly one of these commands — cost charged once.
 */
export interface RemoveStructureCommand {
  readonly kind: 'remove-structure';
  readonly structureId: number;
}

/** The tile below stays what it is. */
export interface TrackCommand {
  readonly kind: 'track';
  readonly x: number;
  readonly y: number;
  readonly on: boolean;
}

export type ToolCommand = TileWriteCommand | VertexEditCommand | PlaceStructureCommand | RemoveStructureCommand | TrackCommand;
