/**
 * Render-only renderer for what stands on the ground: trees on open land, along roads and in parks, benches, street lamps,
 * and boulders and reeds on beaches.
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

import { Container, Sprite, Texture } from 'pixi.js';
import type { Renderer } from 'pixi.js';
import { TileType } from '@/game/core/Tile';
import { quays } from '@/game/core/harbour';
import { SEA_LEVEL } from '@/game/core/Terrain';
import type { ScreenCoord, TileCoord } from '@/game/types/coordinates';
import { coreOf, surfaceOf, turnOf, type CityView } from './cityView';
import type { Turn } from './turn';
import { screenToTileRaw, tileToScreenWithHeight, ISO_CONFIG } from './IsoTransform';
import { boundsKey, isBuildingVisible, iterateVisibleTiles } from './viewportCulling';
import type { VisibleTileBounds } from './viewportCulling';
import type { DepthOrder } from './depthOrder';
import { streetFurniture } from './streetFurniture';
import { endlessHeights, isGroundHidden } from './terrain/tileCornerHeights';
import { isDevelopedLand } from './visuals/polygon/roadDrawing';
import { hasLight, parksOf } from './structureLook';
import { clamp01 } from './life/quadWriter';
import {
  STREET_TREE_SCALE, beachObject, kindOnGround, landTreesForCell, streetTreeForCell, type DecoKind, type TreeKind,
} from './visuals/polygon/decorationPlacement';
import { heathObject } from './heath';
import { aboveHeath } from './visuals/polygon/shoreLine';
import { parkKey, parkObjectsForCell, type ParkPlan, type ParkPlans } from './visuals/polygon/parkPlan';
import { SHADOW_Z } from './visuals/polygon/paintKit';
import type { Daylight } from './visuals/style/daylight';
import { LitPictures } from './LitPictures';
import { getBenchTexture, getGlowTexture, getGreyTexture, getGroundSprite, getTreeTexture } from './visuals/polygon/faceTexture';
import { getFirLights, getSeasonSprite, type SpriteFile } from './visuals/polygon/seasonPictures';
import { partOf, shareOf, type Season, type SeasonNow } from './visuals/style/seasons';

function resolveTexture(kind: DecoKind): Texture | null {
  switch (kind) {
    case 'tree0': return getTreeTexture(0);
    case 'tree1': return getTreeTexture(1);
    case 'tree2':
    case 'fir': return getGroundSprite('tree-2');
    case 'oak':
    case 'birch':
    case 'poplar':
    case 'pine':
    case 'willow': return getGroundSprite(`tree-${kind}`);
    case 'clump': return getGroundSprite('wood-clump');
    case 'street-tree': return getGroundSprite('tree-street');
    case 'bush':
    case 'planter':
    case 'boulders':
    case 'outcrop':
    case 'crag':
    case 'dwarf-pine':
    case 'reeds':
    case 'lamp': return getGroundSprite(kind);
    case 'bench': return getBenchTexture();
  }
}

/** From the place of the cars and people of a layer: what stands on the far pavement has all of them in front of it, and all earlier layers behind it. */
const BEHIND_TRAFFIC = -0.3;

/** The foot of every decoration in its picture, which has room for the shadow below it. See scripts/groundTiles.mjs. */
const FOOT = { x: 24 / 48, y: 52 / 60 };

/** Lamps are gone below the first zoom and fully there from the second. Later than the cars: from afar thin poles are only ticks. */
const LAMP_FADE = [0.5, 0.75] as const;

/** The glass of a lamp above its foot, the light round it and the light on the ground, as parts of 64 px. The ground is what lies flat: parks too. */
const LAMP_HEAD_PX = 17.2;
const HALO = { x: 0.6, y: 0.6 };
const POOL = { x: 2, y: 1 };
const POOL_Z = SHADOW_Z + 2;

const KINDS = ['tree0', 'tree1', 'tree2', 'oak', 'birch', 'poplar', 'pine', 'willow', 'clump', 'bush', 'street-tree', 'planter', 'boulders', 'outcrop', 'crag', 'dwarf-pine', 'reeds', 'bench', 'lamp', 'fir'] as const satisfies readonly DecoKind[];

/** Trees turn in so many steps, one after the other. */
const TREE_GROUPS = 4;
const TURNING: Partial<Record<DecoKind, SpriteFile>> = { tree0: 'tree-0', tree1: 'tree-1', tree2: 'tree-2', oak: 'tree-oak', birch: 'tree-birch', poplar: 'tree-poplar', pine: 'tree-pine', willow: 'tree-willow', clump: 'wood-clump', bush: 'bush', 'street-tree': 'tree-street' };
/** These change as one. */
const OTHERS: Partial<Record<DecoKind, SpriteFile>> = { fir: 'tree-2', planter: 'planter', reeds: 'reeds', boulders: 'boulders', outcrop: 'outcrop', crag: 'crag', 'dwarf-pine': 'dwarf-pine', bench: 'bench' };
const GROUPS = Array.from({ length: TREE_GROUPS }, (_, group) => group);
/** Those with blossom in spring. All others are in two groups, for the sheet of their pictures would be a third larger. */
const BLOSSOM: readonly string[] = ['tree0', 'tree1', 'street-tree'] satisfies DecoKind[];
const groupsOf = (kind: string): readonly number[] => (BLOSSOM.includes(kind) ? GROUPS : kind in TURNING ? [1, 3] : [0]);
/** Those in the light of grey things. */
const STONES: readonly DecoKind[] = ['boulders', 'outcrop', 'crag'];
/** This one has no blossom in spring, and the low trees of the other are red in autumn. */
const [GREEN_GROUP, RED_GROUP] = [2, 3];
/** The groups for open land and roadsides, where trees stand in groves and rows of one colour: without the two above that have another one. */
const GROVE_GROUPS: Partial<Record<DecoKind, readonly number[]>> = { tree0: [0, 1], tree1: [0, 1, 3] };
/** By its key and so by its place, so that a tree turns at the same time from whichever side one looks. */
function groupOf(key: string, kind: DecoKind): number {
  const groups = (!key.startsWith('park:') && GROVE_GROUPS[kind]) || groupsOf(kind);
  return groups[([...key].reduce((hash, c) => Math.imul(hash ^ c.charCodeAt(0), 0x45d9f3b), 7) >>> 16) % groups.length];
}
/** Their share of a passage into or out of winter at which the firs have their lights on. */
const LIT_FROM = 0.7;
/** The middle of the light of a fir above its foot, and its size as parts of 64 px. */
const FIR_GLOW = { up: 20, x: 1, y: 1.1 };

/** From the back corner of a tile of the picture. `dx`, `dy`: px from its middle in a city that is not turned. */
function leanOf(turn: Turn, dx: number, dy: number): ScreenCoord {
  const { x, y } = turn.offset({ x: dx, y: dy });
  return { x, y: ISO_CONFIG.TILE_HEIGHT / 2 + y };
}

/** After a quarter turn a bench lies along the other axis. */
const isMirrored = (kind: DecoKind, mirrored: boolean, turn: Turn): boolean => kind === 'bench' && mirrored !== (turn.direction % 2 === 1);

/** Steps between the corners of a tile from which on what grows there stands on the ground at its own point. */
const STEEP = 2;

const AROUND = [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dy) => [dx, dy] as const));

/** Between the ground and the buildings, which a view is about more often. */
const GREY_TINT = 0xe4e4e4;

export class DecorationRenderer {
  private readonly buildingContainer: Container;
  private readonly byKey: Map<string, Sprite> = new Map();
  /** Those that fade with the zoom. */
  private lamps: Sprite[] = [];
  private lampAlpha = 1;
  private grey = false;
  private hidden: ReadonlySet<number> = new Set();
  private readonly pictures: LitPictures<string> | null;
  /** Everything that the sprites depend on. */
  private drawnFor = '';
  private parks: ParkPlans = new Map();
  /** Everything that `parks` depends on: a pan of the camera changes none of it. */
  private parksFor = '';

  /** Call it when the pictures are loaded. Without a `renderer` everything has its colours of the day. */
  constructor(buildingContainer: Container, renderer?: Renderer) {
    this.buildingContainer = buildingContainer;
    const picture = (name: string, kind: DecoKind, light: 'ground' | 'stone' | 'crown' | 'lamp') => {
      const texture = resolveTexture(kind);
      return texture ? [{ name, texture, light }] : [];
    };
    // In the light of a blossom green would be brown.
    const lightOf = (kind: DecoKind, group: number) => (BLOSSOM.includes(kind) && group !== GREEN_GROUP ? 'crown' : STONES.includes(kind) ? 'stone' : 'ground');
    this.pictures = !renderer ? null : new LitPictures(renderer, [
      ...KINDS.flatMap((kind) => groupsOf(kind).flatMap((group) => picture(`${kind}${group}`, kind, lightOf(kind, group)))),
      ...picture('lit-lamp', 'lamp', 'lamp'), { name: 'glow', texture: getGlowTexture(), light: 'glow' },
      { name: 'fir-lights', texture: resolveTexture('fir') ?? Texture.EMPTY, light: 'fir' }, { name: 'fir-glow', texture: getGlowTexture(), light: 'fir-glow' },
    ]);
  }

  /** Call `showDaylight` after it, which paints the sheet. */
  showSeason(now: SeasonNow): void {
    const { pictures } = this;
    if (!pictures) return;
    const cross = (kind: string, group: number, file: SpriteFile, share: number) => {
      const of = (season: Season) => {
        if (season === 'spring' && group === GREEN_GROUP) return getSeasonSprite('summer', file);
        return getSeasonSprite(season, season === 'autumn' && group === RED_GROUP && file === 'tree-0' ? 'tree-1' : file);
      };
      const [from, to] = [of(now.from), of(now.to)];
      if (from && to) pictures.cross(`${kind}${group}`, from, to, share);
    };
    // The tall ones turn half a step after the round ones.
    for (const [kind, file] of Object.entries(TURNING)) for (const group of groupsOf(kind)) cross(kind, group, file, partOf(now.t, group + (kind === 'tree1' ? 0.5 : 0), TREE_GROUPS + 0.5));
    for (const [kind, file] of Object.entries(OTHERS)) cross(kind, 0, file, now.t);
    pictures.showBlossom(shareOf('spring', now));
    const lights = getFirLights();
    if (lights) pictures.lightFirs(lights, clamp01((shareOf('winter', now) - LIT_FROM) / (1 - LIT_FROM)));
  }

  showDaylight(light: Daylight): void {
    this.pictures?.show(light);
  }

  /** In the light of the day and the look of the season. */
  private pictureOf(key: string, kind: DecoKind): Texture | null {
    return this.pictures?.get(`${kind}${groupOf(key, kind)}`) ?? null;
  }

  /** What will stand on a park that is not built yet, from the back corner of its tile, without lights. With a `color`, all in that one. */
  parkSprites(id: number, plan: ParkPlan, turn: Turn, color: number | null): Sprite[] {
    return parkObjectsForCell(id, plan).flatMap(({ key, kind, scale, dx, dy, mirrored }) => {
      const summer = resolveTexture(kind);
      if (summer === null) return [];
      const texture = color === null ? this.pictureOf(key, kind) ?? summer : getGreyTexture(summer);
      const sprite = new Sprite({ texture, anchor: FOOT, tint: color ?? 0xffffff, scale: { x: isMirrored(kind, mirrored, turn) ? -scale : scale, y: scale } });
      sprite.position.copyFrom(leanOf(turn, dx, dy));
      return [sprite];
    });
  }

  /** What stands on these parks, as `StructureRenderer.hide`. */
  hide(parks: ReadonlySet<number>): void {
    this.hidden = parks;
    this.showOthers();
  }

  private showOthers(): void {
    for (const [key, sprite] of this.byKey) sprite.visible = !(key.startsWith('park:') && this.hidden.has(Number(key.split(':')[1])));
  }

  /** Skips silently when the texture did not load: all are asked for before the first frame, so it will not come later. */
  private mountOrUpdate(key: string, kind: DecoKind, at: ScreenCoord, zIndex: number, visibleKeys: Set<string>, scale = 1, mirrored = false, lit = false): void {
    const tex = resolveTexture(kind);
    if (tex === null) return;
    visibleKeys.add(key);

    let sprite = this.byKey.get(key);
    if (!sprite) {
      sprite = new Sprite();
      sprite.anchor.set(FOOT.x, FOOT.y);
      this.buildingContainer.addChild(sprite);
      this.byKey.set(key, sprite);
    }
    sprite.texture = this.grey ? getGreyTexture(tex) : (lit && kind === 'lamp' && this.pictures?.get('lit-lamp')) || this.pictureOf(key, kind) || tex;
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
    if (kind === 'fir') {
      const lights = this.pictures?.get('fir-lights');
      if (!lights || this.grey) return;
      this.mountLight(`${key}:glow`, 'fir-glow', { x: at.x, y: at.y - FIR_GLOW.up * scale }, zIndex, { x: FIR_GLOW.x * scale, y: FIR_GLOW.y * scale }, { x: 0.5, y: 0.5 }, visibleKeys);
      this.mountLight(`${key}:lights`, 'fir-lights', at, zIndex, { x: scale, y: scale }, FOOT, visibleKeys);
      return;
    }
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

  /** Part of the sheet, which is clear there out of winter. */
  private mountLight(key: string, name: string, at: ScreenCoord, zIndex: number, scale: ScreenCoord, anchor: ScreenCoord, visibleKeys: Set<string>): void {
    visibleKeys.add(key);
    let light = this.byKey.get(key);
    if (!light) {
      light = new Sprite({ texture: this.pictures!.get(name)!, anchor });
      this.buildingContainer.addChild(light);
      this.byKey.set(key, light);
    }
    light.position.set(at.x, at.y);
    light.scale.set(scale.x, scale.y);
    // Over its fir, and below all in front of it.
    light.zIndex = zIndex + 1e-6;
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
    const stops = [core.getBusStops(), core.getEntrances()];
    const drawnFor = [boundsKey(visibleBounds.buildings), turn.direction, depth.revision, world.getTerrainRevision(), rails.revision, ...stops.map(({ revision }) => revision), grey, lampAlpha > 0].join();
    if (drawnFor === this.drawnFor) return;
    this.drawnFor = drawnFor;

    this.grey = grey;
    this.lamps = [];
    const terrain = surfaceOf(world);
    const visibleKeys = new Set<string>();

    /** `dx`, `dy`: px from the middle of a tile of the picture in a city that is not turned. */
    const standBeside = (key: string, kind: DecoKind, { x, y }: TileCoord, dx: number, dy: number, scale?: number, mirrored?: boolean, lit?: boolean) => {
      const corner = tileToScreenWithHeight({ x, y }, terrain.getRenderHeight(x, y));
      const lean = leanOf(turn, dx, dy);
      const at = { x: corner.x + lean.x, y: corner.y + lean.y };
      const { x: u, y: v } = screenToTileRaw(lean.x, lean.y);
      this.mountOrUpdate(key, kind, at, depth.zIndexOf({ x, y }, { x: x + u, y: y + v }), visibleKeys, scale, mirrored, lit);
    };
    /** On the ground at a point of core on the tile `x`, `y` of the picture, also on a slope. */
    const standAt = (key: string, kind: DecoKind, { x, y }: TileCoord, corePoint: ScreenCoord, scale: number, lit = false, onPavement = false) => {
      const point = turn.point(corePoint);
      const [u, v] = [point.x - x, point.y - y];
      const { topH, rightH, bottomH, leftH } = terrain.getTileCornerHeights(x, y);
      const at = tileToScreenWithHeight(point, (topH * (1 - u) + rightH * u) * (1 - v) + (leftH * (1 - u) + bottomH * u) * v);
      const z = onPavement && u + v < 0.99
        ? depth.roadZIndex(depth.layerAt(x, y)) + BEHIND_TRAFFIC + (x + y) * 1e-4
        : depth.zIndexOf({ x, y }, point);
      this.mountOrUpdate(key, kind, at, z, visibleKeys, scale, false, lit);
    };

    // From here on x and y are in core, unless they come from `tile`.
    const map = core.getMap();
    const heightAt = endlessHeights(core.getTerrain()), seenHeightAt = endlessHeights(world.getTerrain());
    const typeAt = (x: number, y: number) => map.getTile(x, y)?.type;
    const isRoad = (x: number, y: number) => typeAt(x, y) === TileType.ROAD;
    // A tree would grow through the deck of a track.
    const isWild = (x: number, y: number) => typeAt(x, y) === TileType.GRASS && core.getStructureMap().getStructureAt(x, y) === null && !rails.has(x, y);
    const isPlainGrass = (x: number, y: number) => isWild(x, y) && !core.isWater(x, y);
    const isNearWater = (x: number, y: number) => AROUND.some(([dx, dy]) => core.isWater(x + dx, y + dy));
    const isDeveloped = (x: number, y: number) => {
      const type = typeAt(x, y);
      return type !== undefined && isDevelopedLand(type);
    };
    const isBuilt = (x: number, y: number) => isRoad(x, y) || isDeveloped(x, y);
    /** What grows is asked for by place (see `Turn.place`), and asks back by place. */
    const origin = core.getOrigin();
    const [roadAt, grassAt, waterAt, builtAt] = [isRoad, isPlainGrass, isNearWater, isBuilt].map((is) => (px: number, py: number) => is(px + origin.x, py + origin.y));

    const parksFor = [depth.revision, world.getTerrainRevision()].join();
    if (parksFor !== this.parksFor) [this.parksFor, this.parks] = [parksFor, parksOf(world)];
    // All tiles of a park share the list of what is beside it.
    const lights = new Map<ParkPlan['beside'], boolean>();
    for (const structure of world.getStructureMap().iterStructures()) {
      if (structure.type !== 'park' || !isBuildingVisible(structure.footprint, visibleBounds.buildings)) continue;
      const { x, y } = turn.coreTile(structure.anchor);
      const plan = this.parks.get(parkKey(x, y))!;
      const hasPower = lights.get(plan.beside) ?? hasLight(core.getPowerMap(), plan);
      lights.set(plan.beside, hasPower);
      for (const { key, kind, scale, dx, dy, mirrored } of parkObjectsForCell(structure.id, plan)) {
        if (kind === 'lamp' && (grey || lampAlpha === 0)) continue;
        standBeside(key, kind, structure.anchor, dx, dy, scale, isMirrored(kind, mirrored, turn), (kind === 'fir' || kind === 'lamp') && hasPower);
      }
    }

    const furniture = streetFurniture(core);
    const underQuays = new Set(quays(core).map(({ x, y }) => `${x},${y}`));
    for (const tile of iterateVisibleTiles(visibleBounds.buildings)) {
      const [x, y] = [turn.coreX(tile.x, tile.y), turn.coreY(tile.x, tile.y)];
      if (isRoad(x, y)) {
        // The views colour the roads.
        if (grey || rails.has(x, y)) continue;
        for (const { key, kind, u, v, scale } of furniture(x, y) ?? []) {
          if (kind !== 'street-tree' && lampAlpha === 0) continue;
          standAt(key, kind, tile, { x: x + u, y: y + v }, scale, kind === 'lamp' && core.getPowerMap().isPowered(x, y), true);
        }
        continue;
      }
      if (!isWild(x, y)) continue;

      const { x: px, y: py } = turn.place({ x, y });
      const isHidden = (u: number, v: number) => {
        const point = turn.point({ x: x + u, y: y + v });
        return isGroundHidden((dx, dy) => seenHeightAt(tile.x + dx, tile.y + dy), point.x - tile.x, point.y - tile.y);
      };
      const beach = underQuays.has(`${x},${y}`) ? null : beachObject(px, py, (dx, dy) => heightAt(x + dx, y + dy), SEA_LEVEL);
      if (beach !== null) {
        if (!isHidden(beach.u, beach.v)) standAt(`beach:${px}:${py}`, beach.kind, tile, { x: x + beach.u, y: y + beach.v }, beach.scale);
        continue;
      }
      const grow = (key: string, tree: TreeKind, dx: number, dy: number, scale: number, slot: number) => {
        const { x: u, y: v } = screenToTileRaw(dx, ISO_CONFIG.TILE_HEIGHT / 2 + dy);
        const kind = kindOnGround(px, py, slot, tree, aboveHeath((cx, cy) => heightAt(x + cx, y + cy), u, v));
        // On a very steep slope that falls away it would stand in the water or the meadow behind it.
        if (kind === null || isHidden(u, v)) return;
        // And so it would on a steep one, if it stood as high as the highest corner.
        const corners = Object.values(terrain.getTileCornerHeights(tile.x, tile.y));
        if (Math.max(...corners) - Math.min(...corners) >= STEEP) standAt(key, kind, tile, { x: x + u, y: y + v }, scale);
        else standBeside(key, kind, tile, dx, dy, scale);
      };
      const tree = streetTreeForCell(px, py, roadAt, grassAt);
      if (tree !== null) {
        grow(tree.key, tree.kind, tree.dx, tree.dy, STREET_TREE_SCALE, 0);
        continue;
      }
      const trees = landTreesForCell(px, py, roadAt, grassAt, waterAt, builtAt);
      for (const { key, kind, scale, dx, dy, slotIndex } of trees) grow(key, kind, dx, dy, scale, slotIndex);
      const low = trees.length > 0 ? null : heathObject(px, py, builtAt, (dx, dy) => heightAt(x + dx, y + dy));
      if (low !== null && !isHidden(low.u, low.v)) standAt(`heath:${px}:${py}`, low.kind, tile, { x: x + low.u, y: y + low.v }, low.scale);
    }

    for (const [key, sprite] of this.byKey) {
      if (!visibleKeys.has(key)) {
        // Default destroy options — do NOT pass { texture: true }; the texture
        // is a shared Assets.load texture owned by faceTexture for the process lifetime.
        sprite.destroy();
        this.byKey.delete(key);
      }
    }
    this.showOthers();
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
