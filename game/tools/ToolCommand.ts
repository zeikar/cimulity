/**
 * Tool commands: pure descriptions of intended mutations
 *
 * Tools build these from world state; the engine dispatcher applies them
 * to core. Tools never mutate core directly.
 *
 * `TileWriteCommand`      — write a tile at a grid coordinate
 * `VertexEditCommand`    — set terrain vertex heights, all together
 * `PlaceStructureCommand` — place a structure anchored at (x, y)
 * `RemoveStructureCommand`— atomically remove a structure by id
 * `TrackCommand`          — lay or remove the track over one tile
 * `BusStopCommand`        — place or remove the bus stop on one road tile
 * `EntranceCommand`       — place or remove the subway entrance on one road tile
 * `ToolCommand`           — discriminated union of the above
 */

import type { StructureType, Way } from '../core/StructureMap';
import type { VertexWrite } from '../core/Terrain';
import type { Tile } from '../core/Tile';

/**
 * A single intended tile write at grid coordinates
 */
export interface TileWriteCommand {
  readonly kind: 'tile';
  readonly x: number;
  readonly y: number;
  readonly tile: Tile;
  /** The zone is on a slope, and the walls there are paid for with it. */
  readonly walls?: true;
}

export interface VertexEditCommand {
  readonly kind: 'vertex-edit';
  readonly direction: 'up' | 'down' | 'level';
  readonly writes: readonly VertexWrite[];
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
  readonly structureType: StructureType;
  /** Of a harbour, see Structure. */
  readonly way?: Way;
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

/** The road below stays a road. */
export interface BusStopCommand {
  readonly kind: 'bus-stop';
  readonly x: number;
  readonly y: number;
  readonly on: boolean;
}

/** The same. What its tunnel costs is worked out when it is paid. */
export interface EntranceCommand {
  readonly kind: 'entrance';
  readonly x: number;
  readonly y: number;
  readonly on: boolean;
}

export type ToolCommand = TileWriteCommand | VertexEditCommand | PlaceStructureCommand | RemoveStructureCommand | TrackCommand | BusStopCommand | EntranceCommand;
