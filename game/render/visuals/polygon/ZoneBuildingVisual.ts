import { Container, Graphics, type GraphicsContext } from 'pixi.js';
import { tileToScreenWithHeight } from '@/game/render/IsoTransform';
import { silhouetteOf, type Silhouette } from '@/game/render/buildingPick';
import { groundMiddle } from '@/game/render/life/construction';
import type { BuildingVisual, BuildingVisualInput } from '../TileVisual';
import type { BuildingKit, Condition, Mass } from './buildingKit';
import type { Point } from './massingGeometry';
import { SHADOW_Z, destroySharing, greyContext, paintFaces, paintShadow } from './paintKit';
import { drawLowBlock } from './lowBlock';
import { drawZoneBuilding, lookVariant } from './zoneBuildings';

interface Drawing {
  faces: GraphicsContext;
  /** Drawn the first time a data view shows it. */
  grey?: GraphicsContext;
  shadow: GraphicsContext;
  badge: Point;
  silhouette: Silhouette;
  masses: readonly Mass[];
}

function paint(kit: BuildingKit): Drawing {
  return { faces: paintFaces(kit), shadow: paintShadow(kit.masses), badge: kit.badge, silhouette: silhouetteOf(kit.shapes), masses: kit.masses };
}

function conditionOf(input: BuildingVisualInput): Condition {
  if (input.abandoned) return 'derelict';
  return input.powered ? 'normal' : 'unpowered';
}

/**
 * Draws zone buildings. Buildings in the same state with the same look share one drawing,
 * so the cache is bounded by the reachable states, not by the number of buildings.
 */
export class ZoneBuildingVisual implements BuildingVisual {
  readonly layer = 'building' as const;
  low = false;
  private readonly looks = new Map<string, Drawing>();
  /** The low blocks, by size. */
  private readonly blocks = new Map<string, Drawing>();
  /** Per mounted body. Drop shadows are its siblings, so they can sort below every building. */
  private readonly mounted = new WeakMap<Container, { shadow: Graphics; shown: Drawing; tint: number | null }>();

  private look(input: BuildingVisualInput): Drawing {
    const { type, level, density, buildingId, structureRect: { w, h } } = input;
    const condition = conditionOf(input);
    const variant = lookVariant(buildingId);
    const key = `${type}:${level}:${density}:${w}x${h}:${variant}:${condition}`;
    let look = this.looks.get(key);
    if (look === undefined) {
      look = paint(drawZoneBuilding({ type, level, density, w, h, variant, condition }));
      this.looks.set(key, look);
    }
    return look;
  }

  /** What to draw for a building now. */
  private shownFor(input: BuildingVisualInput): Drawing {
    if (!this.low) return this.look(input);
    const { w, h } = input.structureRect;
    const size = `${w}x${h}`;
    let block = this.blocks.get(size);
    if (block === undefined) this.blocks.set(size, (block = paint(drawLowBlock(w, h))));
    return block;
  }

  mount(input: BuildingVisualInput, parent: Container): Container {
    const shown = this.shownFor(input);
    const body = new Graphics(shown.faces);
    const shadow = new Graphics(shown.shadow);
    shadow.zIndex = SHADOW_Z;
    parent.addChild(shadow, body);
    this.mounted.set(body, { shadow, shown, tint: null });
    this.update(input, body);
    return body;
  }

  update(input: BuildingVisualInput, body: Container): void {
    const drawn = this.mounted.get(body);
    if (!(body instanceof Graphics) || drawn === undefined) return;
    const shown = this.shownFor(input);
    if (drawn.shown !== shown) {
      drawn.shadow.context = shown.shadow;
      drawn.shown = shown;
      this.setTint(body, drawn.tint);
    }
    const { x, y } = tileToScreenWithHeight(input.structureRect, input.renderHeight ?? 0);
    body.position.set(x, y);
    drawn.shadow.position.set(x, y);
    body.origin = drawn.shadow.origin = groundMiddle(input.structureRect);
  }

  setHeight(body: Container, height: number, opacity: number): void {
    body.scale.y = height;
    body.alpha = opacity;
    const shadow = this.mounted.get(body)?.shadow;
    shadow?.scale.set(height);
    // At 0 what stood here before is drawn instead, and has no shadow of its own.
    if (shadow) shadow.alpha = opacity || 1;
  }

  setTint(body: Container, tint: number | null): void {
    const drawn = this.mounted.get(body);
    if (!(body instanceof Graphics) || drawn === undefined) return;
    const { shown } = drawn;
    drawn.tint = tint;
    body.context = tint === null ? shown.faces : (shown.grey ??= greyContext(shown.faces));
    body.tint = tint ?? 0xffffff;
  }

  unmount(body: Container): void {
    const drawn = this.mounted.get(body);
    if (!(body instanceof Graphics) || drawn === undefined) return;
    destroySharing(drawn.shadow);
    destroySharing(body);
  }

  getBadgePoint(input: BuildingVisualInput): Point {
    const origin = tileToScreenWithHeight(input.structureRect, input.renderHeight ?? 0);
    const { badge } = this.shownFor(input);
    return { x: origin.x + badge.x, y: origin.y + badge.y };
  }

  getSilhouette(body: Container): Silhouette {
    return this.shownBy(body).silhouette;
  }

  getDrawing(body: Container): { drawing: GraphicsContext; masses: readonly Mass[] } {
    const { faces, masses } = this.shownBy(body);
    return { drawing: faces, masses };
  }

  private shownBy(body: Container): Drawing {
    const drawn = this.mounted.get(body);
    if (drawn === undefined) throw new Error('ZoneBuildingVisual: not a mounted building');
    return drawn.shown;
  }

  dispose(): void {
    for (const { faces, grey, shadow } of [...this.looks.values(), ...this.blocks.values()]) {
      faces.destroy();
      grey?.destroy();
      shadow.destroy();
    }
    this.looks.clear();
    this.blocks.clear();
  }
}
