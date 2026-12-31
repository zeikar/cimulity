/**
 * Render-only shared utility-status overlay. Reads world.getPowerMap() + world.getWaterMap() +
 * world.getMap().getBuildings(); never mutates core. Draws AT MOST ONE badge per building,
 * glyph-switched by the missing utility with priority POWER > WATER (bolt = no power; drop =
 * powered but no water). One badge avoids stacking two icons on one roof.
 * Recompute is owned by World.tick, CommandDispatcher.applyCommands, and the bulk-rebuild
 * drains (save/reset/regenerate). No drop is drawn before the water tower unlocks.
 *
 * Empty zones (zoned, no building yet) get one sign per area explaining why nothing is growing
 * there (signPlaces.ts), priority SLOPE > ROAD > POWER. SLOPE is land beside a road that is too steep for a lot
 * from it (lotGround.ts), powered or not. The ground itself has a mark for that too (SLOPE_MARK in zoneMarks.ts).
 * Road is the more fundamental gate: power only ever reaches a cell orthogonally adjacent
 * to a road (see roadNetworkPropagation), so a roadless zone can never be powered AND can never
 * spawn (the spawn frontage gate). Conversely a powered empty zone is ALWAYS road-adjacent, so
 * "powered but roadless" cannot happen. Both gates follow lot COVERAGE via
 * classifyEmptyZoneSpawnBlock: it finds the frontage seed whose road-fronting lot (grown along
 * contiguous same-type empty cells on one pad that no other street takes) would cover this tile, and takes the
 * road AND power verdicts on that seed — because the spawner checks power on the seed and the lot then
 * absorbs deeper cells. Land that the lot of a standing building will take has no icon.
 * So interior cells of a deep lot are NOT mislabeled (neither a road glyph nor a false bolt); a
 * road across unzoned land does not count (contiguity required). Thus on ground that is not too steep:
 *   - no road-fronting lot reaches the tile → road glyph (build/extend a road; also unblocks power),
 *   - a lot reaches it but no covering frontage seed is powered → bolt (common early-game: zoned by
 *     a road, no power plant connected yet),
 *   - a powered frontage seed will spawn a covering lot → no icon (and missing demand stays
 *     unbadged, since a road/power can't fix it).
 * Water is NEVER shown on empty zones: water gates only level-up/density, not spawn, so an
 * unwatered-but-powered zone still spawns a level-1 building — that building then carries a drop
 * badge until a tower reaches it.
 *
 * A plant, water tower or service does nothing until a road touches it. Then the road sign of the zones hangs over
 * it, at every zoom: one such building can be the reason for all the badges in the city. It is under them, so it hides none.
 *
 * A roof badge warns about its own building, so nothing covers it. Nothing covers a slope sign either:
 * it can stand for a single tile, which the goal card sends the player to look for, and it shows at every
 * zoom. The other signs of empty zones stand on the ground: they are drawn among the buildings, and one in
 * front of them covers them.
 */

import { Graphics, Container } from 'pixi.js';
import { coreOf, surfaceOf, turnOf, type BuildingView, type CityView } from '../cityView';
import type { Turn } from '../turn';
import { isBuildingPowered } from '@/game/core/PowerMap';
import { isBuildingWatered } from '@/game/core/WaterMap';
import { NEEDED_TO_GROW, requiredMilestone } from '@/game/core/milestones';
import { touchesRoad } from '@/game/core/roadGraph';
import type { Silhouette } from '../buildingPick';
import type { Horizon } from '../horizon';
import type { StructureRenderer } from '../StructureRenderer';
import type { TileRenderer } from '../TileRenderer';
import type { DepthOrder } from '../depthOrder';
import type { Construction } from '../life/construction';
import { clamp01 } from '../life/quadWriter';
import { towerForms } from '../towerForms';
import type { VisibleTileBounds } from '../viewportCulling';
import { isBuildingVisible, isTileVisible } from '../viewportCulling';
import type { VisualRegistry } from '../visuals/visualRegistry';
import { ISO_CONFIG, tileToScreenWithHeight } from '../IsoTransform';
import { signPlaces } from './signPlaces';
import { PAPER } from '../visuals/style/sharedColors';
import { slopeMarkAt } from '../TileRenderer';
import type { ScreenCoord, TileCoord } from '@/game/types/coordinates';
import { isZoneType } from '@/game/core/Tile';
import { classifyEmptyZoneSpawnBlock } from '@/game/core/zoneGrowth';
import type { BuildingVisualInput } from '../visuals/TileVisual';

// Lightning-bolt polygon points in local coordinates (centered roughly at 0,0).
// A simple 5-point zigzag bolt shape.
const BOLT_COLOR = 0xffd84a;
const BOLT_POINTS: ReadonlyArray<{ x: number; y: number }> = [
  { x: 3,  y: -8 },
  { x: -1, y: -1 },
  { x: 2,  y: -1 },
  { x: -3, y:  8 },
  { x: 1,  y:  1 },
  { x: -2, y:  1 },
];

// Water-drop polygon: point at top, rounded bottom approximated as a 7-point polygon.
// The shape tapers to a tip at y=-8 and bulges to a rounded bottom at y=+6.
const DROP_COLOR = 0x4ab8ff;
const DROP_POINTS: ReadonlyArray<{ x: number; y: number }> = [
  { x:  0, y: -8 }, // top tip
  { x:  3, y: -3 }, // upper-right shoulder
  { x:  5, y:  2 }, // right side
  { x:  3, y:  6 }, // lower-right
  { x: -3, y:  6 }, // lower-left
  { x: -5, y:  2 }, // left side
  { x: -3, y: -3 }, // upper-left shoulder
];

/** Under the signs on empty land: small and calm, because a large district has some. */
const PLATE = { color: PAPER, line: 0x7a5238, halfWidth: 7.5, halfHeight: 5.5, corner: 3.5 } as const;
// Road: two kerbs with a dash between them. Means "no road frontage in reach → can't spawn".
const ROAD_RECTS = [[-5, -3.2, 10, 1.5], [-5, 1.7, 10, 1.5], [-3.9, -0.6, 2.8, 1.2], [1.1, -0.6, 2.8, 1.2]] as const;
/** Like the mark in the ground. */
const RAMP = [-5.4, 2.4, 5.4, 2.4, 5.4, -2.6];
/** Of the bolt of the badges, which means the same here: as high as the plate allows, and broad enough to be no slash. */
const PLATE_BOLT_SCALE = { x: 1, y: 0.55 } as const;
/** From the back corner of the tile. */
const ZONE_SIGN_DOWN_PX = 3;
/** From the middle of the tile, so that it leaves the mark in the front corner free. */
const SLOPE_SIGN_UP_PX = 5;
/** From the highest point of a building without a road to the middle of its sign. */
const ROOF_SIGN_UP_PX = 8;
/** Below this zoom the signs are only grit. */
const ZONE_SIGN_ZOOM = 0.5;

// Badges stand on roofs from near-white to dark red. Drawn first, so half the width shows.
const GLYPH_OUTLINE = { color: 0x24323a, width: 3 } as const;

type GlyphKind = 'bolt' | 'drop';
/** What an empty zone lacks, or that its ground is too steep. */
type ZoneSignKind = 'slope' | 'road' | 'power';

function drawBolt(gfx: Graphics): void {
  gfx.clear();
  gfx.beginPath();
  gfx.moveTo(BOLT_POINTS[0].x, BOLT_POINTS[0].y);
  for (let i = 1; i < BOLT_POINTS.length; i++) {
    gfx.lineTo(BOLT_POINTS[i].x, BOLT_POINTS[i].y);
  }
  gfx.closePath();
  gfx.stroke(GLYPH_OUTLINE);
  gfx.fill({ color: BOLT_COLOR });
}

function drawDrop(gfx: Graphics): void {
  gfx.clear();
  gfx.beginPath();
  gfx.moveTo(DROP_POINTS[0].x, DROP_POINTS[0].y);
  for (let i = 1; i < DROP_POINTS.length; i++) {
    gfx.lineTo(DROP_POINTS[i].x, DROP_POINTS[i].y);
  }
  gfx.closePath();
  gfx.stroke(GLYPH_OUTLINE);
  gfx.fill({ color: DROP_COLOR });
}

function drawZoneSign(gfx: Graphics, kind: ZoneSignKind): void {
  const { halfWidth, halfHeight, corner, color, line } = PLATE;
  gfx.roundRect(-halfWidth, -halfHeight, 2 * halfWidth, 2 * halfHeight, corner).fill({ color }).stroke({ color: line, width: 1.2 });
  if (kind === 'slope') gfx.poly(RAMP);
  else if (kind === 'road') for (const [x, y, w, h] of ROAD_RECTS) gfx.rect(x, y, w, h);
  else gfx.poly(BOLT_POINTS.map(({ x, y }) => ({ x: x * PLATE_BOLT_SCALE.x, y: y * PLATE_BOLT_SCALE.y })));
  gfx.fill({ color: line });
}

/** The highest point of a drawing. The middle of the whole can be beside a tower at one end, over the building behind it. */
function tipOf({ shapes }: Silhouette): ScreenCoord {
  const points = shapes.flatMap((shape) => shape.points);
  const y = Math.min(...points.map((point) => point.y));
  const top = points.filter((point) => point.y < y + 1).map((point) => point.x);
  return { x: (Math.min(...top) + Math.max(...top)) / 2, y };
}

function drawGlyph(gfx: Graphics, kind: GlyphKind): void {
  if (kind === 'bolt') drawBolt(gfx);
  else drawDrop(gfx);
}

function buildingToVisualInput(building: BuildingView, renderHeight: number, powered: boolean, turn: Turn, form: number | undefined, horizon: Horizon | null): Omit<BuildingVisualInput, 'street'> {
  return {
    buildingId: building.id,
    type: building.type,
    level: building.level,
    density: building.density,
    structureRect: building.structureRect,
    frontage: building.frontage,
    turn,
    form,
    renderHeight,
    horizon,
    abandoned: building.abandoned,
    powered,
  };
}

export class UtilityStatusOverlay {
  private container: Container;
  private buildingContainer: Container;
  private registry: VisualRegistry;
  private iconsByBuildingId: Map<number, Graphics> = new Map();
  // Tracks which glyph is currently drawn per building so we can redraw on kind change.
  private glyphKindByBuildingId: Map<number, GlyphKind> = new Map();
  /** On EMPTY zones that can't spawn, keyed by tile index y*width+x in core; `tile`: where the picture shows it. */
  private zoneSignsByTile: Map<number, { gfx: Graphics; kind: ZoneSignKind; tile: TileCoord }> = new Map();
  /** Over structures that no road touches, by their id. */
  private readonly offRoadSigns = new Map<number, Graphics>();
  /** Of the city (DepthOrder) when they were placed. */
  private zoneRevision = -1;
  private light = 0xffffff;

  constructor(container: Container, buildingContainer: Container, registry: VisualRegistry, private readonly structures: Pick<StructureRenderer, 'drawn'>, private readonly tiles: Pick<TileRenderer, 'horizonOf'>) {
    this.container = container;
    this.buildingContainer = buildingContainer;
    this.registry = registry;
  }

  /** Signs are paper like the panels. A badge on a roof is a warning light and keeps its colour. */
  showLight(light: number): void {
    this.light = light;
    for (const gfx of this.offRoadSigns.values()) gfx.tint = light;
    for (const { gfx } of this.zoneSignsByTile.values()) gfx.tint = light;
  }

  render(world: CityView, depth: DepthOrder, visibleBounds: VisibleTileBounds | undefined, construction: Construction, zoom = 1): void {
    const pw = world.getPowerMap();
    const wm = world.getWaterMap();
    const map = world.getMap();
    // Until water towers unlock, a drop is a complaint the player cannot act on.
    const showDrops = world.getMilestone() >= requiredMilestone('water_tower');

    // Build the set of building ids that need an icon this frame.
    const needsIcon = new Set<number>();
    // Only when one does: this runs each frame.
    let forms: ReadonlyMap<number, number> | undefined;

    for (const building of map.getBuildings().iterBuildings()) {
      if (visibleBounds && !isBuildingVisible(building.footprint, visibleBounds.buildings)) {
        continue;
      }

      let kind: GlyphKind | null = null;
      const powered = isBuildingPowered(building, pw);
      if (!powered) {
        // Priority: missing power wins regardless of water status.
        kind = 'bolt';
      } else if (showDrops && !isBuildingWatered(building, wm)) {
        kind = 'drop';
      }

      if (kind === null) continue;

      needsIcon.add(building.id);

      // Mount new icon or redraw if the glyph kind has switched (e.g. power restored).
      let gfx = this.iconsByBuildingId.get(building.id);
      if (!gfx) {
        gfx = new Graphics();
        this.container.addChild(gfx);
        this.iconsByBuildingId.set(building.id, gfx);
      }

      const currentKind = this.glyphKindByBuildingId.get(building.id);
      if (currentKind !== kind) {
        // Kind changed or newly mounted — (re)draw.
        drawGlyph(gfx, kind);
        this.glyphKindByBuildingId.set(building.id, kind);
      }

      // Stand the icon on the roof.
      const buildingVisual = this.registry.getBuilding(building.type);
      const renderHeight = surfaceOf(world).getRenderHeight(building.structureRect.x, building.structureRect.y);
      forms ??= towerForms(world);
      const input = buildingToVisualInput(building, renderHeight, powered, turnOf(world), forms.get(building.id), this.tiles.horizonOf(building, world));
      const { x, y } = buildingVisual.getBadgePoint(input);
      gfx.position.set(x, y - 6);
      // Not before the roof is up. By its opacity: adding it only then would make Pixi collect the whole stage again.
      gfx.alpha = clamp01(construction.inUse(building.structureRect) * 5);
    }

    // Unmount icons for buildings no longer needing them.
    for (const [id, gfx] of this.iconsByBuildingId) {
      if (!needsIcon.has(id)) {
        gfx.destroy();
        this.iconsByBuildingId.delete(id);
        this.glyphKindByBuildingId.delete(id);
      }
    }

    this.renderOffRoadSigns(world, construction);
    this.renderZoneSigns(world, depth, visibleBounds, zoom);
  }

  private renderOffRoadSigns(world: CityView, construction: Construction): void {
    const core = coreOf(world);
    const needed = new Set<number>();
    for (const { id, type, footprint } of core.getStructureMap().iterStructures()) {
      if (!NEEDED_TO_GROW.includes(type) || touchesRoad(core.getMap(), footprint)) continue;
      const drawn = this.structures.drawn(id);
      const structure = world.getStructureMap().getStructure(id);
      if (drawn === null || structure === null) continue;
      needed.add(id);
      let gfx = this.offRoadSigns.get(id);
      if (gfx === undefined) {
        gfx = this.container.addChildAt(new Graphics(), 0);
        drawZoneSign(gfx, 'road');
        gfx.tint = this.light;
        this.offRoadSigns.set(id, gfx);
      }
      const { body: { position }, silhouette } = drawn;
      const tip = tipOf(silhouette);
      gfx.position.set(position.x + tip.x, position.y + tip.y - ROOF_SIGN_UP_PX);
      gfx.alpha = clamp01(construction.inUse(structure.anchor) * 5);
    }
    for (const [id, gfx] of this.offRoadSigns) {
      if (needed.has(id)) continue;
      gfx.destroy();
      this.offRoadSigns.delete(id);
    }
  }

  /**
   * One sign for every area of empty zones that lack the same thing, a road or power: the player-facing "why nothing is growing
   * here" cue. Both follow lot COVERAGE (the verdict is taken on the frontage seed that would spawn a lot covering a tile), so
   * deep interior cells aren't mislabeled. And one for every area too steep to build on from its road. The areas are those of the whole city in core, so no sign moves with the view or a turn.
   */
  private renderZoneSigns(world: CityView, depth: DepthOrder, visibleBounds: VisibleTileBounds | undefined, zoom: number): void {
    if (depth.revision !== this.zoneRevision) {
      this.zoneRevision = depth.revision;
      const [core, turn] = [coreOf(world), turnOf(world)];
      const [map, terrain, pw] = [core.getMap(), core.getTerrain(), core.getPowerMap()];
      const width = map.getWidth();
      const lacking: Record<ZoneSignKind, TileCoord[]> = { slope: [], road: [], power: [] };
      for (let y = 0; y < map.getHeight(); y++) for (let x = 0; x < width; x++) {
        const tile = map.getTile(x, y);
        if (!tile || !isZoneType(tile.type) || map.getBuildings().getBuildingAt(x, y) !== null) continue;
        const block = classifyEmptyZoneSpawnBlock({ x, y }, core, (px, py) => pw.isPowered(px, py));
        if (block !== null) lacking[block].push({ x, y });
      }
      const needed = new Map<number, ZoneSignKind>();
      for (const { x, y } of signPlaces(lacking.slope)) needed.set(y * width + x, 'slope');
      // The other signs lie over the front corner of the tile behind them, and which one that is changes with every turn.
      const coversNoMark = ({ x, y }: TileCoord) => ![[-1, -1], [1, -1], [-1, 1], [1, 1]].some(([dx, dy]) => slopeMarkAt(core, { x: x + dx, y: y + dy }));
      for (const kind of ['road', 'power'] as const) for (const { x, y } of signPlaces(lacking[kind], coversNoMark)) needed.set(y * width + x, kind);
      for (const [idx, sign] of this.zoneSignsByTile) {
        if (needed.get(idx) === sign.kind) continue;
        sign.gfx.destroy();
        this.zoneSignsByTile.delete(idx);
      }
      for (const [idx, kind] of needed) {
        const at = { x: idx % width, y: Math.floor(idx / width) };
        const tile = turn.tile(at);
        let sign = this.zoneSignsByTile.get(idx);
        if (sign === undefined) {
          sign = { gfx: (kind === 'slope' ? this.container : this.buildingContainer).addChild(new Graphics()), kind, tile };
          drawZoneSign(sign.gfx, kind);
          sign.gfx.tint = this.light;
          this.zoneSignsByTile.set(idx, sign);
        }
        sign.tile = tile;
        if (kind === 'slope') {
          const { topH, rightH, bottomH, leftH } = terrain.getTileCornerHeights(at.x, at.y);
          const { x, y } = tileToScreenWithHeight(tile, (topH + rightH + bottomH + leftH) / 4);
          sign.gfx.position.set(x, y + ISO_CONFIG.TILE_HEIGHT / 2 - SLOPE_SIGN_UP_PX);
        } else {
          const { x, y } = tileToScreenWithHeight(tile, terrain.getRenderHeight(at.x, at.y));
          // Above the sign of the zone's use (zoneMarks.ts).
          sign.gfx.position.set(x, y + ZONE_SIGN_DOWN_PX);
        }
        sign.gfx.zIndex = depth.zIndexAt(tile.x, tile.y);
      }
    }
    const area = visibleBounds?.terrain;
    for (const { gfx, kind, tile } of this.zoneSignsByTile.values()) {
      gfx.visible = (zoom >= ZONE_SIGN_ZOOM || kind === 'slope') && (!area || isTileVisible(tile, area));
    }
  }

  destroy(): void {
    for (const gfx of this.iconsByBuildingId.values()) {
      gfx.destroy();
    }
    for (const { gfx } of this.zoneSignsByTile.values()) {
      gfx.destroy();
    }
    for (const gfx of this.offRoadSigns.values()) gfx.destroy();
    this.offRoadSigns.clear();
    this.iconsByBuildingId.clear();
    this.glyphKindByBuildingId.clear();
    this.zoneSignsByTile.clear();
    // Both containers are owned by PixiApp — not destroyed here.
  }
}
