/**
 * Render-only renderer for what stands on the ground: trees on open land, along roads and in parks, benches, flowerbeds, street
 * lamps, and boulders and reeds on beaches.
 *
 * Keyed by stable slot key (string) — one Sprite per decoration. Everything is placed again when the city, the land, the part of
 * the map in view or the side it is seen from changes, and all in one pass, so removal is automatic.
 *
 * All of it belongs to a place in core and is turned when it is drawn: seen from another side, it stands where it stood.
 *
 * Shared decoration textures (loaded by faceTexture's preloadFaceTextures) are
 * held for the process lifetime and are NOT destroyed here — see faceTexture.ts
 * for the Assets.load/process-lifetime rationale. The sprites and the sheet of
 * these pictures in the light of the day (LitPictures.ts) are.
 *
 * Does NOT destroy buildingContainer — owned by PixiApp.
 */

import { Container, Sprite } from 'pixi.js';
import type { Renderer, Texture } from 'pixi.js';
import { TileType, isZoneType } from '@/game/core/Tile';
import { SEA_LEVEL } from '@/game/core/Terrain';
import { contains } from '@/game/core/buildingFootprint';
import type { ScreenCoord, TileCoord } from '@/game/types/coordinates';
import { coreOf, turnOf, type CityView } from './cityView';
import { tileToScreen, tileToScreenWithHeight, ISO_CONFIG } from './IsoTransform';
import { boundsKey, isBuildingVisible, iterateVisibleTiles } from './viewportCulling';
import type { VisibleTileBounds } from './viewportCulling';
import type { DepthOrder } from './depthOrder';
import { frontAt, isDevelopedLand } from './TileRenderer';
import { endlessHeights } from './terrain/tileCornerHeights';
import { isPaved, openWater } from './visuals/polygon/roadDrawing';
import { roadAutoTile } from './roadAutoTile';
import { clamp01 } from './life/quadWriter';
import {
  STREET_TREE_SCALE, beachObject, landTreesForCell, parkObjectsForCell, parkPlan, pavementObjects, streetTreeForCell, type DecoKind,
} from './visuals/polygon/decorationPlacement';
import { SHADOW_Z } from './visuals/polygon/paintKit';
import type { Daylight } from './visuals/style/daylight';
import { LitPictures } from './LitPictures';
import { getBenchTexture, getFlowerbedTexture, getGlowTexture, getGreyTexture, getGroundSprite, getTreeTexture } from './visuals/polygon/faceTexture';

function resolveTexture(kind: DecoKind): Texture | null {
  switch (kind) {
    case 'tree0': return getTreeTexture(0);
    case 'tree1': return getTreeTexture(1);
    case 'tree2': return getGroundSprite('tree-2');
    case 'bush': return getGroundSprite('bush');
    case 'street-tree': return getGroundSprite('tree-street');
    case 'planter':
    case 'boulders':
    case 'reeds':
    case 'lamp': return getGroundSprite(kind);
    case 'bench': return getBenchTexture();
    case 'flowerbed': return getFlowerbedTexture();
  }
}

// Within-tile depth tiebreak: objects on the SAME tile sort by their feet
// screen-Y (iso painter's order). dy is the only within-tile variable in the
// feet position, so a higher dy (more toward the front/south) gets a higher
// zIndex and draws on top. The factor keeps the offset a small fraction
// (|dy|≤16 ⇒ |offset|≤0.16), far inside the whole-number step between ranks, so it
// never reorders distinct tiles.
const WITHIN_TILE_DEPTH = 0.01;

/** The foot of every decoration in its picture, which has room for the shadow below it. See scripts/groundTiles.mjs. */
const FOOT = { x: 24 / 48, y: 52 / 60 };

/** Lamps are gone below the first zoom and fully there from the second. Later than the cars: from afar thin poles are only ticks. */
const LAMP_FADE = [0.5, 0.75] as const;

/** The glass of a lamp above its foot, the light round it and the light on the ground, as parts of 64 px. The ground is what lies flat: parks too. */
const LAMP_HEAD_PX = 17.2;
const HALO = { x: 0.6, y: 0.6 };
const POOL = { x: 2, y: 1 };
const POOL_Z = SHADOW_Z + 2;

const KINDS = ['tree0', 'tree1', 'tree2', 'bush', 'street-tree', 'planter', 'boulders', 'reeds', 'bench', 'flowerbed', 'lamp'] as const satisfies readonly DecoKind[];

/** Between the ground and the buildings, which a view is about more often. */
const GREY_TINT = 0xe4e4e4;

export class DecorationRenderer {
  private readonly buildingContainer: Container;
  private readonly byKey: Map<string, Sprite> = new Map();
  /** Those that fade with the zoom. */
  private lamps: Sprite[] = [];
  private lampAlpha = 1;
  private grey = false;
  private readonly pictures: LitPictures<DecoKind | 'lit-lamp' | 'glow'> | null;
  /** Everything that the sprites depend on. */
  private drawnFor = '';

  /** Call it when the pictures are loaded. Without a `renderer` everything has its colours of the day. */
  constructor(buildingContainer: Container, renderer?: Renderer) {
    this.buildingContainer = buildingContainer;
    const picture = (name: DecoKind | 'lit-lamp', kind: DecoKind, light: 'ground' | 'lamp') => {
      const texture = resolveTexture(kind);
      return texture ? [{ name, texture, light }] : [];
    };
    this.pictures = !renderer ? null : new LitPictures(renderer, [
      ...KINDS.flatMap((kind) => picture(kind, kind, 'ground')), ...picture('lit-lamp', 'lamp', 'lamp'), { name: 'glow', texture: getGlowTexture(), light: 'glow' },
    ]);
  }

  showDaylight(light: Daylight): void {
    this.pictures?.show(light);
  }

  /** Skips silently when the texture is not loaded, and tries again in the next frame. */
  private mountOrUpdate(key: string, kind: DecoKind, at: ScreenCoord, zIndex: number, visibleKeys: Set<string>, scale = 1, mirrored = false, lit = false): void {
    const tex = resolveTexture(kind);
    if (tex === null) {
      this.drawnFor = '';
      return;
    }
    visibleKeys.add(key);

    let sprite = this.byKey.get(key);
    if (!sprite) {
      sprite = new Sprite();
      sprite.anchor.set(FOOT.x, FOOT.y);
      this.buildingContainer.addChild(sprite);
      this.byKey.set(key, sprite);
    }
    sprite.texture = this.grey ? getGreyTexture(tex) : this.pictures?.get(lit ? 'lit-lamp' : kind) ?? tex;
    sprite.tint = this.grey ? GREY_TINT : 0xffffff;
    sprite.scale.set(mirrored ? -scale : scale, scale);
    // Every time, in case terrain elevation changed under the tile.
    sprite.position.set(at.x, at.y);
    sprite.zIndex = zIndex;
    // Every time, because a tree can take the place of a lamp.
    const fades = kind === 'lamp' || kind === 'planter';
    sprite.alpha = fades ? this.lampAlpha : 1;
    if (fades) this.lamps.push(sprite);
    if (!lit) return;
    this.mountGlow(`${key}:halo`, { x: at.x, y: at.y - LAMP_HEAD_PX }, zIndex, HALO, visibleKeys);
    this.mountGlow(`${key}:pool`, at, POOL_Z, POOL, visibleKeys);
  }

  private mountGlow(key: string, at: ScreenCoord, zIndex: number, scale: ScreenCoord, visibleKeys: Set<string>): void {
    visibleKeys.add(key);
    let glow = this.byKey.get(key);
    if (!glow) {
      glow = new Sprite({ texture: this.pictures?.get('glow') ?? getGlowTexture(), anchor: 0.5, scale });
      this.buildingContainer.addChild(glow);
      this.byKey.set(key, glow);
    }
    glow.position.set(at.x, at.y);
    glow.zIndex = zIndex;
    glow.alpha = this.lampAlpha;
    this.lamps.push(glow);
  }

  /** `grey`: a data view is on. */
  render(world: CityView, depth: DepthOrder, visibleBounds: VisibleTileBounds, grey: boolean, zoom = 1): void {
    const lampAlpha = clamp01((zoom - LAMP_FADE[0]) / (LAMP_FADE[1] - LAMP_FADE[0]));
    if (lampAlpha !== this.lampAlpha) {
      this.lampAlpha = lampAlpha;
      for (const lamp of this.lamps) lamp.alpha = lampAlpha;
    }
    const core = coreOf(world);
    const turn = turnOf(world);
    const rails = core.getRails();
    const drawnFor = [boundsKey(visibleBounds.buildings), turn.direction, depth.revision, world.getTerrainRevision(), rails.revision, grey, lampAlpha > 0].join();
    if (drawnFor === this.drawnFor) return;
    this.drawnFor = drawnFor;

    this.grey = grey;
    this.lamps = [];
    const terrain = world.getTerrain();
    const visibleKeys = new Set<string>();

    /** `dx`, `dy`: px from the middle of a tile of the picture in a city that is not turned. */
    const standBeside = (key: string, kind: DecoKind, { x, y }: TileCoord, dx: number, dy: number, scale?: number, mirrored?: boolean) => {
      const middle = tileToScreenWithHeight({ x, y }, terrain.getRenderHeight(x, y));
      const lean = turn.offset({ x: dx, y: dy });
      const at = { x: middle.x + lean.x, y: middle.y + ISO_CONFIG.TILE_HEIGHT / 2 + lean.y };
      this.mountOrUpdate(key, kind, at, depth.zIndexAt(x, y) + lean.y * WITHIN_TILE_DEPTH, visibleKeys, scale, mirrored);
    };
    /** On the ground at a point of core on the tile `x`, `y` of the picture, also on a slope. */
    const standAt = (key: string, kind: DecoKind, { x, y }: TileCoord, corePoint: ScreenCoord, scale: number, lit = false) => {
      const point = turn.point(corePoint);
      const [u, v] = [point.x - x, point.y - y];
      const { topH, rightH, bottomH, leftH } = terrain.getTileCornerHeights(x, y);
      const at = tileToScreenWithHeight(point, (topH * (1 - u) + rightH * u) * (1 - v) + (leftH * (1 - u) + bottomH * u) * v);
      this.mountOrUpdate(key, kind, at, depth.zIndexAt(x, y) + tileToScreen({ x: u - 0.5, y: v - 0.5 }).y * WITHIN_TILE_DEPTH, visibleKeys, scale, false, lit);
    };

    // From here on x and y are in core, unless they come from `tile`.
    const map = core.getMap();
    const heightAt = endlessHeights(core.getTerrain());
    const typeAt = (x: number, y: number) => map.getTile(x, y)?.type;
    const isPark = (x: number, y: number) => typeAt(x, y) === TileType.PARK;
    const isRoad = (x: number, y: number) => typeAt(x, y) === TileType.ROAD;
    // A tree would grow through the deck of a track.
    const isWild = (x: number, y: number) => typeAt(x, y) === TileType.GRASS && core.getStructureMap().getStructureAt(x, y) === null && !rails.has(x, y);
    const isPlainGrass = (x: number, y: number) => isWild(x, y) && !core.isWater(x, y);
    const isDeveloped = (x: number, y: number) => {
      const type = typeAt(x, y);
      return type !== undefined && isDevelopedLand(type);
    };
    /** Nothing stands there that a small tree in front of it could hide: a meadow, a park or a yard. */
    const isOpen = (x: number, y: number) => {
      const type = typeAt(x, y);
      if (type === undefined || !isZoneType(type)) return isPlainGrass(x, y) || (type === TileType.PARK && !rails.has(x, y));
      const building = map.getBuildings().getBuildingAt(x, y);
      return building !== null && !rails.has(x, y) && !contains(building.structureRect, { x, y });
    };

    for (const structure of world.getStructureMap().iterStructures()) {
      if (structure.type !== 'park' || !isBuildingVisible(structure.footprint, visibleBounds.buildings)) continue;
      const { x, y } = turn.coreTile(structure.anchor);
      for (const { key, kind, scale, dx, dy, mirrored } of parkObjectsForCell(structure.id, parkPlan(x, y, structure.id, isPark))) {
        // After a quarter turn a bench lies along the other axis.
        standBeside(key, kind, structure.anchor, dx, dy, scale, kind === 'bench' && mirrored !== (turn.direction % 2 === 1));
      }
    }

    for (const tile of iterateVisibleTiles(visibleBounds.buildings)) {
      const [x, y] = [turn.coreX(tile.x, tile.y), turn.coreY(tile.x, tile.y)];
      if (isRoad(x, y)) {
        // The views colour the roads.
        if (grey || rails.has(x, y)) continue;
        const isRoadAt = (dx: number, dy: number) => isRoad(x + dx, y + dy);
        const isWater = openWater(isRoadAt, (dx, dy) => heightAt(x + dx, y + dy));
        if (!isPaved(isRoadAt, (dx, dy) => isDeveloped(x + dx, y + dy), 0, 0, isWater)) continue;
        const objects = pavementObjects(x, y, roadAutoTile(isRoadAt), {
          isRoad: isRoadAt,
          canPlant: (dx, dy) => isOpen(x + dx, y + dy),
          isShop: (dx, dy) => frontAt(map, { x: x + dx, y: y + dy }) === 'shop',
          isWater,
        });
        for (const { key, kind, u, v, scale } of objects) {
          if (kind !== 'street-tree' && lampAlpha === 0) continue;
          standAt(key, kind, tile, { x: x + u, y: y + v }, scale, kind === 'lamp' && core.getPowerMap().isPowered(x, y));
        }
        continue;
      }
      if (!isWild(x, y)) continue;

      const beach = beachObject(x, y, (dx, dy) => heightAt(x + dx, y + dy), SEA_LEVEL);
      if (beach !== null) {
        standAt(`beach:${x}:${y}`, beach.kind, tile, { x: x + beach.u, y: y + beach.v }, beach.scale);
        continue;
      }
      const tree = streetTreeForCell(x, y, isRoad, isPlainGrass);
      if (tree !== null) {
        standBeside(tree.key, tree.variant === 0 ? 'tree0' : 'tree1', tile, tree.dx, tree.dy, STREET_TREE_SCALE);
        continue;
      }
      for (const { key, kind, scale, dx, dy } of landTreesForCell(x, y, isRoad, isPlainGrass)) standBeside(key, kind, tile, dx, dy, scale);
    }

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
    this.lamps = [];
    this.pictures?.destroy();
    // buildingContainer is owned by PixiApp — not destroyed here.
  }
}
