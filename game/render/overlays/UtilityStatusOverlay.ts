/**
 * Render-only shared utility-status overlay. Reads world.getPowerMap() + world.getWaterMap() +
 * world.getMap().getBuildings(); never mutates core. Draws AT MOST ONE badge per building,
 * glyph-switched by the missing utility with priority POWER > WATER (bolt = no power; drop =
 * powered but no water). One badge avoids stacking two icons on one roof.
 * Recompute is owned by World.tick, CommandDispatcher.applyCommands, and the bulk-rebuild
 * drains (save/reset/regenerate). No drop is drawn before the water tower unlocks.
 *
 * Empty zones (zoned, no building yet) get AT MOST ONE icon explaining why nothing is growing
 * there, priority SLOPE > ROAD > POWER (mirrors the building badge's one-icon rule). A tile on a
 * slope never holds a building, whatever reaches it, and the goal card speaks of these marks. Road
 * comes next as the more fundamental gate: power only ever reaches a cell orthogonally adjacent
 * to a road (see roadNetworkPropagation), so a roadless zone can never be powered AND can never
 * spawn (the spawn frontage gate). Conversely a powered empty zone is ALWAYS road-adjacent, so
 * "powered but roadless" cannot happen. Both gates follow lot COVERAGE via
 * classifyEmptyZoneSpawnBlock: it finds the frontage seed whose road-fronting lot (grown along
 * contiguous same-type empty cells that no other street takes) would cover this tile, and takes the
 * road AND power verdicts on that seed — because the spawner checks power on the seed and the lot then
 * absorbs deeper cells. Land that the lot of a standing building will take has no icon.
 * So interior cells of a deep lot are NOT mislabeled (neither a road glyph nor a false bolt); a
 * road across unzoned land does not count (contiguity required); terrain is ignored. Thus on flat ground:
 *   - no road-fronting lot reaches the tile → road glyph (build/extend a road; also unblocks power),
 *   - a lot reaches it but no covering frontage seed is powered → bolt (common early-game: zoned by
 *     a road, no power plant connected yet),
 *   - a powered frontage seed will spawn a covering lot → no icon (and a slope in between or missing
 *     demand stays unbadged, since a road/power can't fix them).
 * Water is NEVER shown on empty zones: water gates only level-up/density, not spawn, so an
 * unwatered-but-powered zone still spawns a level-1 building — that building then carries a drop
 * badge until a tower reaches it. Power plants and water towers are structures, not
 * buildings/zones — they never get a badge.
 *
 * A roof badge warns about its own building, so nothing covers it. The road and power icons of an
 * empty zone lie on the ground: they are drawn among the buildings, and one in front of them covers
 * them. Nothing covers a slope icon either: it can be a single tile that the player has to find, and
 * no building has such a badge that it could be taken for.
 */

import { Graphics, Container } from 'pixi.js';
import { coreOf, turnOf, type BuildingView, type CityView } from '../cityView';
import type { Turn } from '../turn';
import { isBuildingPowered } from '@/game/core/PowerMap';
import { isBuildingWatered } from '@/game/core/WaterMap';
import { requiredMilestone } from '@/game/core/milestones';
import type { DepthOrder } from '../depthOrder';
import type { Construction } from '../life/construction';
import { clamp01 } from '../life/quadWriter';
import type { VisibleTileBounds } from '../viewportCulling';
import { isBuildingVisible, iterateVisibleTiles } from '../viewportCulling';
import type { VisualRegistry } from '../visuals/visualRegistry';
import { tileToScreenWithHeight, ISO_CONFIG } from '../IsoTransform';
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

// Road glyph: a horizontal grey road bar with two white centerline dashes — its horizontal
// orientation reads distinctly from the vertical bolt and the drop. Grey on a colored zone
// tile, with bright dashes so it pops. Means "no road frontage in reach → can't spawn".
const ROAD_BAR_COLOR = 0x555555;
const ROAD_DASH_COLOR = 0xf2f2f2;
const ROAD_BAR_POINTS: ReadonlyArray<{ x: number; y: number }> = [
  { x: -7, y: -3 },
  { x:  7, y: -3 },
  { x:  7, y:  3 },
  { x: -7, y:  3 },
];

// Slope glyph: a ramp seen from the side.
const SLOPE_COLOR = 0xff9a3c;
const SLOPE_POINTS: ReadonlyArray<{ x: number; y: number }> = [
  { x: -8, y: 5 },
  { x: 8, y: 5 },
  { x: 8, y: -5 },
];

// Badges stand on roofs from near-white to dark red. Drawn first, so half the width shows.
const GLYPH_OUTLINE = { color: 0x24323a, width: 3 } as const;

type GlyphKind = 'bolt' | 'drop' | 'road' | 'slope';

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

function drawRoad(gfx: Graphics): void {
  gfx.clear();
  // Road bar.
  gfx.beginPath();
  gfx.moveTo(ROAD_BAR_POINTS[0].x, ROAD_BAR_POINTS[0].y);
  for (let i = 1; i < ROAD_BAR_POINTS.length; i++) {
    gfx.lineTo(ROAD_BAR_POINTS[i].x, ROAD_BAR_POINTS[i].y);
  }
  gfx.closePath();
  gfx.fill({ color: ROAD_BAR_COLOR });
  // Two white centerline dashes so it reads as a road, not a plain bar.
  gfx.rect(-5, -0.7, 3, 1.4);
  gfx.rect(2, -0.7, 3, 1.4);
  gfx.fill({ color: ROAD_DASH_COLOR });
}

function drawSlope(gfx: Graphics): void {
  gfx.clear();
  gfx.poly([...SLOPE_POINTS]).stroke(GLYPH_OUTLINE).fill({ color: SLOPE_COLOR });
}

function drawGlyph(gfx: Graphics, kind: GlyphKind): void {
  if (kind === 'bolt') drawBolt(gfx);
  else if (kind === 'drop') drawDrop(gfx);
  else if (kind === 'slope') drawSlope(gfx);
  else drawRoad(gfx);
}

function buildingToVisualInput(building: BuildingView, renderHeight: number, powered: boolean, turn: Turn): BuildingVisualInput {
  return {
    buildingId: building.id,
    type: building.type,
    level: building.level,
    density: building.density,
    structureRect: building.structureRect,
    frontage: building.frontage,
    turn,
    renderHeight,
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
  // Icons on EMPTY zone tiles that can't spawn (keyed by tile index y*width+x), with the glyph
  // kind tracked per tile so we redraw on a power↔road switch (e.g. a tower powers a roadless zone).
  private zoneIconsByTile: Map<number, Graphics> = new Map();
  private zoneGlyphKindByTile: Map<number, GlyphKind> = new Map();

  constructor(container: Container, buildingContainer: Container, registry: VisualRegistry) {
    this.container = container;
    this.buildingContainer = buildingContainer;
    this.registry = registry;
  }

  render(world: CityView, depth: DepthOrder, visibleBounds: VisibleTileBounds | undefined, construction: Construction): void {
    const pw = world.getPowerMap();
    const wm = world.getWaterMap();
    const map = world.getMap();
    const terrain = world.getTerrain();
    // Until water towers unlock, a drop is a complaint the player cannot act on.
    const showDrops = world.getMilestone() >= requiredMilestone('water_tower');

    // Build the set of building ids that need an icon this frame.
    const needsIcon = new Set<number>();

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
      const renderHeight = terrain.getRenderHeight(building.structureRect.x, building.structureRect.y);
      const input = buildingToVisualInput(building, renderHeight, powered, turnOf(world));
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

    // Empty-zone icons: a zoned tile with no building yet that can't spawn gets ONE icon,
    // priority slope > road > power — the player-facing "why nothing is growing here" cue. Road and
    // power follow lot COVERAGE (the verdict is taken on the frontage seed that would spawn a
    // lot covering this tile), so deep interior cells aren't mislabeled. (Road-reachable + powered
    // empty zones will spawn → no cue; water never gates spawn.)
    const width = map.getWidth();
    const height = map.getHeight();
    const tileBounds = visibleBounds
      ? visibleBounds.terrain
      : { minX: 0, maxX: width, minY: 0, maxY: height };
    const halfTileH = ISO_CONFIG.TILE_HEIGHT / 2;
    // Why nothing grows is a question to core, and its answer has no direction.
    const core = coreOf(world);
    const isPoweredAt = (px: number, py: number) => core.getPowerMap().isPowered(px, py);
    const isWaterAt = (px: number, py: number) => world.isWater(px, py);
    const needsZoneIcon = new Set<number>();

    for (const { x, y } of iterateVisibleTiles(tileBounds)) {
      const tile = map.getTile(x, y);
      if (!tile || !isZoneType(tile.type)) continue;
      if (map.getBuildings().getBuildingAt(x, y) !== null) continue; // occupied — handled above

      const block = terrain.isFlatTile(x, y, isWaterAt) ? classifyEmptyZoneSpawnBlock(turnOf(world).coreTile({ x, y }), core, isPoweredAt) : 'slope';
      if (block === null) continue; // will spawn, or only demand or a slope in between blocks it → no cue
      const kind: GlyphKind = block === 'power' ? 'bolt' : block;

      const idx = y * width + x;
      needsZoneIcon.add(idx);
      let gfx = this.zoneIconsByTile.get(idx);
      if (!gfx) {
        gfx = new Graphics();
        this.zoneIconsByTile.set(idx, gfx);
      }
      if (this.zoneGlyphKindByTile.get(idx) !== kind) {
        (kind === 'slope' ? this.container : this.buildingContainer).addChild(gfx);
        drawGlyph(gfx, kind);
        this.zoneGlyphKindByTile.set(idx, kind);
      }
      // Float the icon near the tile's surface center, which on a slope lies between its corners.
      const { topH, rightH, bottomH, leftH } = terrain.getTileCornerHeights(x, y);
      const s = tileToScreenWithHeight({ x, y }, (topH + rightH + bottomH + leftH) / 4);
      gfx.position.set(s.x, s.y + halfTileH - 6);
      gfx.zIndex = depth.zIndexAt(x, y);
    }

    for (const [idx, gfx] of this.zoneIconsByTile) {
      if (!needsZoneIcon.has(idx)) {
        gfx.destroy();
        this.zoneIconsByTile.delete(idx);
        this.zoneGlyphKindByTile.delete(idx);
      }
    }
  }

  destroy(): void {
    for (const gfx of this.iconsByBuildingId.values()) {
      gfx.destroy();
    }
    for (const gfx of this.zoneIconsByTile.values()) {
      gfx.destroy();
    }
    this.iconsByBuildingId.clear();
    this.glyphKindByBuildingId.clear();
    this.zoneIconsByTile.clear();
    this.zoneGlyphKindByTile.clear();
    // Both containers are owned by PixiApp — not destroyed here.
  }
}
