/**
 * Isometric transformation utilities for diamond (classic) projection
 *
 * Diamond isometric uses 45° rotation where:
 * - Screen X increases when moving tile +X or -Y
 * - Screen Y increases when moving both +X and +Y
 */

import type { TileCoord, ScreenCoord } from '../types/coordinates';
import { ELEVATION_HEIGHT, MAX_ELEVATION } from '@/game/core';
import type { TerrainView } from './cityView';
import { tileCornerHeights } from './terrain/tileCornerHeights';

export const ISO_CONFIG = {
  TILE_WIDTH: 64,
  TILE_HEIGHT: 32,
} as const;

/**
 * Convert tile grid coordinates to screen coordinates (without camera transform)
 *
 * Algorithm:
 * screenX = (tileX - tileY) * (TILE_WIDTH / 2)
 * screenY = (tileX + tileY) * (TILE_HEIGHT / 2)
 */
export function tileToScreen(tile: TileCoord): ScreenCoord {
  const screenX = (tile.x - tile.y) * (ISO_CONFIG.TILE_WIDTH / 2);
  const screenY = (tile.x + tile.y) * (ISO_CONFIG.TILE_HEIGHT / 2);
  return { x: screenX, y: screenY };
}

/**
 * Convert tile grid coordinates to screen coordinates accounting for elevation.
 * At height=0 this is identical to tileToScreen.
 *
 * Algorithm:
 * screenX = (tileX - tileY) * (TILE_WIDTH / 2)
 * screenY = (tileX + tileY) * (TILE_HEIGHT / 2) - height * ELEVATION_HEIGHT
 */
export function tileToScreenWithHeight(tile: TileCoord, height: number): ScreenCoord {
  const screenX = (tile.x - tile.y) * (ISO_CONFIG.TILE_WIDTH / 2);
  const screenY = (tile.x + tile.y) * (ISO_CONFIG.TILE_HEIGHT / 2) - height * ELEVATION_HEIGHT;
  return { x: screenX, y: screenY };
}

/**
 * Fractional inverse of the iso projection — returns unfloored tile coordinates.
 *
 * Inverse derivation from:
 *   sx = (tx - ty) * TILE_WIDTH/2
 *   sy = (tx + ty) * TILE_HEIGHT/2
 * Solving: tx = (sx/(TILE_WIDTH/2) + sy/(TILE_HEIGHT/2)) / 2
 *          ty = (sy/(TILE_HEIGHT/2) - sx/(TILE_WIDTH/2)) / 2
 */
export function screenToTileRaw(sx: number, sy: number): { x: number; y: number } {
  const halfW = ISO_CONFIG.TILE_WIDTH / 2;
  const halfH = ISO_CONFIG.TILE_HEIGHT / 2;
  return {
    x: (sx / halfW + sy / halfH) / 2,
    y: (sy / halfH - sx / halfW) / 2,
  };
}

/**
 * Convert screen coordinates to tile grid coordinates (inverse transform)
 *
 * Algorithm (derived from linear algebra):
 * tileX = (screenX / (TILE_WIDTH / 2) + screenY / (TILE_HEIGHT / 2)) / 2
 * tileY = (screenY / (TILE_HEIGHT / 2) - screenX / (TILE_WIDTH / 2)) / 2
 */
export function screenToTile(screen: ScreenCoord): TileCoord {
  const r = screenToTileRaw(screen.x, screen.y);
  return { x: Math.floor(r.x), y: Math.floor(r.y) };
}

/** Heights of the ends of two sides of a tile, and those of the same places on the next tile: its two sides towards the viewer. */
const FRONT_SIDES = [
  { dx: 1, dy: 0, ends: [['right', 'rightH', 'topH'], ['bottom', 'bottomH', 'leftH']] },
  { dx: 0, dy: 1, ends: [['left', 'leftH', 'topH'], ['bottom', 'bottomH', 'rightH']] },
] as const;

/**
 * The tile whose ground is seen at a point of the screen, of all that lie there the nearest to the viewer. Where the level floor
 * of a lot ends higher or lower than the ground beside it (`isLot`), a wall closes the gap, and it belongs to its lot: of two to the
 * higher one, which it holds up.
 *
 * A point of the screen is a line through the land, which goes on by the same way in x and y the higher the ground is. So the
 * only tiles that can lie there are those on this way, from sea level to the highest land, and their neighbours for a point on
 * an edge. Such a point is the nearest tile's, and of two as near the one with the higher y, as in `computeTerrainZIndex`.
 *
 * Beside the land it is the tile at sea level, which may lie beyond the map.
 */
export function screenToTileWithTerrain(
  screen: ScreenCoord,
  terrain: TerrainView,
  mapWidth: number,
  mapHeight: number,
  isLot: (x: number, y: number) => boolean = () => false,
): TileCoord {
  const flat = screenToTile(screen);
  const isOnMap = (x: number, y: number) => x >= 0 && x < mapWidth && y >= 0 && y < mapHeight;
  const difference = flat.x - flat.y;
  const last = flat.x + flat.y + 2 * Math.ceil((MAX_ELEVATION * ELEVATION_HEIGHT) / ISO_CONFIG.TILE_HEIGHT) + 2;
  for (let sum = last; sum >= flat.x + flat.y - 2; sum--) {
    for (let y = Math.floor((sum - difference) / 2) + 1; sum - 2 * y <= difference + 2; y--) {
      const tile = { x: sum - y, y };
      if (!isOnMap(tile.x, y)) continue;
      const corners = tileCornerHeights(terrain, tile.x, y);
      for (const { dx, dy, ends: [a, b] } of FRONT_SIDES) {
        const next = { x: tile.x + dx, y: y + dy };
        const isOwn = isLot(tile.x, y);
        if (!isOnMap(next.x, next.y) || (!isOwn && !isLot(next.x, next.y))) continue;
        const beyond = tileCornerHeights(terrain, next.x, next.y);
        const face = [
          projectTileCornerScreen(tile, a[0], corners[a[1]]), projectTileCornerScreen(tile, b[0], corners[b[1]]),
          projectTileCornerScreen(tile, b[0], beyond[b[2]]), projectTileCornerScreen(tile, a[0], beyond[a[2]]),
        ];
        if ((corners[a[1]] > beyond[a[2]] || corners[b[1]] > beyond[b[2]]) && polygonContains(face, screen)) return isOwn ? tile : next;
      }
      const { topH, rightH, bottomH, leftH } = corners;
      const ground = [
        projectTileCornerScreen(tile, 'top', topH), projectTileCornerScreen(tile, 'right', rightH),
        projectTileCornerScreen(tile, 'bottom', bottomH), projectTileCornerScreen(tile, 'left', leftH),
      ];
      if (polygonContains(ground, screen)) return tile;
    }
  }
  return flat;
}

/**
 * Get the center screen position of a tile
 */
export function tileCenterToScreen(tile: TileCoord): ScreenCoord {
  const corner = tileToScreen(tile);
  return {
    x: corner.x,
    y: corner.y + ISO_CONFIG.TILE_HEIGHT / 2,
  };
}

export type CornerKey = 'top' | 'right' | 'bottom' | 'left';

/**
 * Project one corner of a deformed diamond tile to screen coordinates.
 *
 * Single source of truth for corner projection — used by DiamondTileVisual,
 * the picker (Task 6), and SelectionRenderer (Task 7).
 *
 * Derivation: start from screen0 = tileToScreenWithHeight(tile, 0), then apply
 * per-corner offset and subtract the corner's own elevation lift.
 *
 * hw = TILE_WIDTH/2, hh = TILE_HEIGHT/2
 *   top:    (screen0.x,      screen0.y - cornerHeight * ELEVATION_HEIGHT)
 *   right:  (screen0.x + hw, screen0.y + hh - cornerHeight * ELEVATION_HEIGHT)
 *   bottom: (screen0.x,      screen0.y + TILE_HEIGHT - cornerHeight * ELEVATION_HEIGHT)
 *   left:   (screen0.x - hw, screen0.y + hh - cornerHeight * ELEVATION_HEIGHT)
 */
export function projectTileCornerScreen(
  tile: TileCoord,
  corner: CornerKey,
  cornerHeight: number,
): ScreenCoord {
  const screen0 = tileToScreenWithHeight(tile, 0);
  const hw = ISO_CONFIG.TILE_WIDTH / 2;
  const hh = ISO_CONFIG.TILE_HEIGHT / 2;
  const lift = cornerHeight * ELEVATION_HEIGHT;

  switch (corner) {
    case 'top':
      return { x: screen0.x,      y: screen0.y - lift };
    case 'right':
      return { x: screen0.x + hw, y: screen0.y + hh - lift };
    case 'bottom':
      return { x: screen0.x,      y: screen0.y + ISO_CONFIG.TILE_HEIGHT - lift };
    case 'left':
      return { x: screen0.x - hw, y: screen0.y + hh - lift };
  }
}

/**
 * Returns true for any point inside the polygon (general polygon — convex OR concave)
 * OR exactly on any edge/vertex (inclusive boundary).
 *
 * Algorithm: on-segment test for every edge first (handles inclusive boundary uniformly);
 * fall through to winding-number for interior. The two-stage shape is required because
 * the MIN-of-4 corner rule permits concave deformed quads, where a convex-only half-plane
 * test misclassifies valid interior points.
 */
export function polygonContains(
  poly: ReadonlyArray<ScreenCoord>,
  point: ScreenCoord,
): boolean {
  const n = poly.length;
  const p = point;

  // Stage 1 — on-segment check (boundary inclusive).
  // For each edge, check if p is collinear and within the segment bounds.
  for (let i = 0; i < n; i++) {
    const v0 = poly[i];
    const v1 = poly[(i + 1) % n];

    const cross =
      (v1.x - v0.x) * (p.y - v0.y) - (v1.y - v0.y) * (p.x - v0.x);

    if (cross !== 0) continue; // not collinear with this edge

    // Collinear — check if p lies within the segment [v0, v1].
    const len2 =
      (v1.x - v0.x) * (v1.x - v0.x) + (v1.y - v0.y) * (v1.y - v0.y);

    if (len2 === 0) {
      // Degenerate zero-length edge: p is on it iff p equals v0.
      if (p.x === v0.x && p.y === v0.y) return true;
    } else {
      const dot =
        (p.x - v0.x) * (v1.x - v0.x) + (p.y - v0.y) * (v1.y - v0.y);
      if (dot >= 0 && dot <= len2) return true;
    }
  }

  // Stage 2 — winding-number interior check (Sunday algorithm).
  // A nonzero winding number means p is inside the polygon.
  // The Stage 1 on-segment check above means we don't hit the collinear edge
  // case here (any such point already returned true).
  let wn = 0;
  for (let i = 0; i < n; i++) {
    const v0 = poly[i];
    const v1 = poly[(i + 1) % n];

    if (v0.y <= p.y) {
      if (v1.y > p.y) {
        // Upward crossing — check if p is left of edge (v0→v1)
        const c =
          (v1.x - v0.x) * (p.y - v0.y) - (v1.y - v0.y) * (p.x - v0.x);
        if (c > 0) wn++;
      }
    } else {
      if (v1.y <= p.y) {
        // Downward crossing — check if p is right of edge (v0→v1)
        const c =
          (v1.x - v0.x) * (p.y - v0.y) - (v1.y - v0.y) * (p.x - v0.x);
        if (c < 0) wn--;
      }
    }
  }

  return wn !== 0;
}
