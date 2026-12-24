/**
 * Render-only renderer for park decoration sprites (trees, benches, flowerbeds)
 * and street trees on roadside grass tiles.
 *
 * Keyed by stable slot key (string) — one Sprite per decoration slot. Scans the
 * structure map every frame for 'park' structures (park: prefix) and iterates
 * visible tiles for street trees (street: prefix) and empty-land trees (land:
 * prefix). All three share a single prune pass so removal is automatic.
 *
 * Shared decoration textures (loaded by faceTexture's preloadFaceTextures) are
 * held for the process lifetime and are NOT destroyed here — see faceTexture.ts
 * for the Assets.load/process-lifetime rationale. Only the per-sprite Sprite
 * objects are destroyed on prune/destroy.
 *
 * Does NOT destroy buildingContainer — owned by PixiApp.
 */

import { Container, Sprite } from 'pixi.js';
import type { Texture } from 'pixi.js';
import { coreOf, turnOf, type CityView } from './cityView';
import { tileToScreenWithHeight, ISO_CONFIG } from './IsoTransform';
import { isBuildingVisible, iterateVisibleTiles } from './viewportCulling';
import type { VisibleTileBounds } from './viewportCulling';
import type { DepthOrder } from './depthOrder';
import { parkObjectsForCell, streetTreeForCell, landTreesForCell, STREET_TREE_SCALE } from './visuals/polygon/decorationPlacement';
import type { ParkObjectKind } from './visuals/polygon/decorationPlacement';
import {
  getTreeTexture,
  getBenchTexture,
  getFlowerbedTexture,
  getGreyTexture,
} from './visuals/polygon/faceTexture';
import { TileType } from '@/game/core/Tile';

function resolveTexture(kind: ParkObjectKind): Texture | null {
  switch (kind) {
    case 'tree0': return getTreeTexture(0);
    case 'tree1': return getTreeTexture(1);
    case 'bench': return getBenchTexture();
    case 'flowerbed': return getFlowerbedTexture();
  }
}

// Within-tile depth tiebreak: objects on the SAME tile sort by their feet
// screen-Y (iso painter's order). dy is the only within-tile variable in the
// feet position, so a higher dy (more toward the front/south) gets a higher
// zIndex and draws on top. The factor keeps the offset a small fraction
// (|dy|≤~9 ⇒ |offset|≤~0.09), far inside the whole-number step between ranks, so it
// never reorders distinct tiles.
const WITHIN_TILE_DEPTH = 0.01;

/** Between the ground and the buildings, which a view is about more often. */
const GREY_TINT = 0xe4e4e4;

export class DecorationRenderer {
  private readonly buildingContainer: Container;
  private readonly byKey: Map<string, Sprite> = new Map();
  private grey = false;

  constructor(buildingContainer: Container) {
    this.buildingContainer = buildingContainer;
  }

  /**
   * Mount or update a decoration sprite.
   *
   * Skips silently when tex is null (texture not yet loaded). Adds the key to
   * visibleKeys only after confirming a non-null texture so the prune pass does
   * not destroy a slot that should retry next frame.
   */
  private mountOrUpdate(
    key: string,
    tex: Texture | null,
    screenX: number,
    screenY: number,
    zIndex: number,
    visibleKeys: Set<string>,
    scale = 1,
  ): void {
    if (tex === null) return;

    // Only after a non-null texture: record the key as visible.
    visibleKeys.add(key);

    let sprite = this.byKey.get(key);
    if (!sprite) {
      sprite = new Sprite();
      sprite.anchor.set(0.5, 1.0);
      sprite.scale.set(scale);
      this.buildingContainer.addChild(sprite);
      this.byKey.set(key, sprite);
    }
    const texture = this.grey ? getGreyTexture(tex) : tex;
    if (sprite.texture !== texture) {
      sprite.texture = texture;
      sprite.tint = this.grey ? GREY_TINT : 0xffffff;
    }
    // Every time, in case terrain elevation changed under the tile.
    sprite.position.set(screenX, screenY);
    sprite.zIndex = zIndex;
  }

  /** `grey`: a data view is on. */
  render(world: CityView, depth: DepthOrder, visibleBounds: VisibleTileBounds, grey: boolean): void {
    this.grey = grey;
    const structureMap = world.getStructureMap();
    const terrain = world.getTerrain();

    const visibleKeys = new Set<string>();

    // ── Park pass ─────────────────────────────────────────────────────────────
    for (const structure of structureMap.iterStructures()) {
      if (structure.type !== 'park') continue;

      if (!isBuildingVisible(structure.footprint, visibleBounds.buildings)) {
        continue;
      }

      const { x: ax, y: ay } = structure.anchor;
      const slots = parkObjectsForCell(structure.id, ax, ay);

      // Hoist loop-invariant computations: both depend only on the anchor.
      const screen = tileToScreenWithHeight({ x: ax, y: ay }, terrain.getRenderHeight(ax, ay));
      const baseZ = depth.zIndexAt(ax, ay);

      for (let slotIndex = 0; slotIndex < slots.length; slotIndex++) {
        const slot = slots[slotIndex];
        const posX = screen.x + slot.dx;
        const posY = screen.y + ISO_CONFIG.TILE_HEIGHT / 2 + slot.dy;
        const zIndex = baseZ + slot.dy * WITHIN_TILE_DEPTH;
        this.mountOrUpdate(slot.key, resolveTexture(slot.kind), posX, posY, zIndex, visibleKeys, slot.scale);
      }
    }

    // ── Street-tree pass ──────────────────────────────────────────────────────
    // A tree belongs to a place in core and leans the same way over the ground: seen from another side, it stands where it stood.
    const core = coreOf(world);
    const turn = turnOf(world);
    const map = core.getMap();
    const isRoad = (x: number, y: number): boolean =>
      map.getTile(x, y)?.type === TileType.ROAD;
    // A tree would grow through the deck of a track.
    const isPlainGrass = (x: number, y: number): boolean =>
      map.getTile(x, y)?.type === TileType.GRASS && !core.isWater(x, y) && core.getStructureMap().getStructureAt(x, y) === null && !core.getRails().has(x, y);

    for (const { x, y } of iterateVisibleTiles(visibleBounds.buildings)) {
      const [coreX, coreY] = [turn.coreX(x, y), turn.coreY(x, y)];
      const candidate = streetTreeForCell(coreX, coreY, isRoad, isPlainGrass);
      if (candidate !== null) {
        const screen = tileToScreenWithHeight({ x, y }, terrain.getRenderHeight(x, y));
        const lean = turn.offset({ x: candidate.dx, y: candidate.dy });
        const posX = screen.x + lean.x;
        const posY = screen.y + ISO_CONFIG.TILE_HEIGHT / 2 + lean.y;
        const zIndex = depth.zIndexAt(x, y);
        this.mountOrUpdate(candidate.key, getTreeTexture(candidate.variant), posX, posY, zIndex, visibleKeys, STREET_TREE_SCALE);
        continue;
      }

      // Empty-land pass: only reached when no street tree here. Resolve trees
      // before the screen projection so the terrain read stays off the hot path
      // for the majority of (non-grass) tiles, which yield no trees.
      const landTrees = landTreesForCell(coreX, coreY, isRoad, isPlainGrass);
      if (landTrees.length === 0) continue;
      const screen = tileToScreenWithHeight({ x, y }, terrain.getRenderHeight(x, y));
      const baseZ = depth.zIndexAt(x, y);
      for (const tree of landTrees) {
        const lean = turn.offset({ x: tree.dx, y: tree.dy });
        const posX = screen.x + lean.x;
        const posY = screen.y + ISO_CONFIG.TILE_HEIGHT / 2 + lean.y;
        const zIndex = baseZ + lean.y * WITHIN_TILE_DEPTH;
        this.mountOrUpdate(tree.key, getTreeTexture(tree.variant), posX, posY, zIndex, visibleKeys);
      }
    }

    // Prune sprites for keys absent from the current visible pass (covers
    // park:, street:, and land: prefixes — no separate prune needed).
    for (const [key, sprite] of this.byKey) {
      if (!visibleKeys.has(key)) {
        // Default destroy options — do NOT pass { texture: true }; the texture
        // is a shared Assets.load texture owned by faceTexture for the process lifetime.
        sprite.destroy();
        this.byKey.delete(key);
      }
    }
  }

  destroy(): void {
    for (const sprite of this.byKey.values()) {
      // Default options — shared textures are NOT destroyed (see module JSDoc).
      sprite.destroy();
    }
    this.byKey.clear();
    // buildingContainer is owned by PixiApp — not destroyed here.
  }
}
