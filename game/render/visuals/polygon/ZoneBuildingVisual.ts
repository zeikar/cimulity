import { Container, Graphics, type GraphicsContext } from 'pixi.js';
import { tileToScreenWithHeight } from '@/game/render/IsoTransform';
import { silhouetteOf, type Silhouette } from '@/game/render/buildingPick';
import { groundMiddle } from '@/game/render/life/construction';
import type { BuildingVisual, BuildingVisualInput } from '../TileVisual';
import type { BuildingKit, Condition, Mass } from './buildingKit';
import type { Point } from './massingGeometry';
import { SHADOW_Z, destroySharing, greyContext, paintFaces, paintShadow } from './paintKit';
import { drawLowBlock } from './lowBlock';
import { drawZoneBuilding, lookKey, zoneLookOf } from './zoneBuildings';

interface Drawing {
  faces: GraphicsContext;
  /** Drawn the first time a data view shows it. */
  grey?: GraphicsContext;
  shadow: GraphicsContext;
  badge: Point;
  silhouette: Silhouette;
  masses: readonly Mass[];
}

interface Look extends Drawing {
  key: string;
  /** Mounted buildings that have it. */
  users: number;
}

function paint(kit: BuildingKit): Drawing {
  return { faces: paintFaces(kit), shadow: paintShadow(kit.masses), badge: kit.badge, silhouette: silhouetteOf(kit.shapes), masses: kit.masses };
}

/** Drawings kept at least, for buildings out of view and for those that just grew: scaffolding shows what stood there for up to 2.5 s. */
const MAX_UNUSED = 400;

function destroyDrawing({ faces, grey, shadow }: Drawing): void {
  faces.destroy();
  grey?.destroy();
  shadow.destroy();
}

function conditionOf(input: BuildingVisualInput): Condition {
  if (input.abandoned) return 'derelict';
  return input.powered ? 'normal' : 'unpowered';
}

/**
 * Draws zone buildings. Buildings in the same state with the same look share one drawing, but most have one of their own,
 * so of the drawings that no building shows any more only the last are kept.
 */
export class ZoneBuildingVisual implements BuildingVisual {
  readonly layer = 'building' as const;
  low = false;
  private readonly looks = new Map<string, Look>();
  /** Those without users, the longest unused first. */
  private readonly unused = new Set<Look>();
  /** The low blocks, by size. */
  private readonly blocks = new Map<string, Drawing>();
  /** Per mounted body. Drop shadows are its siblings, so they can sort below every building. */
  private readonly mounted = new WeakMap<Container, { shadow: Graphics; look: Look; shown: Drawing; tint: number | null }>();

  private look(input: BuildingVisualInput): Look {
    const condition = conditionOf(input);
    const zoneLook = zoneLookOf({ ...input, id: input.buildingId });
    const key = `${lookKey(zoneLook)}:${condition}`;
    let look = this.looks.get(key);
    if (look === undefined) {
      look = { ...paint(drawZoneBuilding({ ...zoneLook, condition })), key, users: 0 };
      this.looks.set(key, look);
      this.unused.add(look);
    }
    return look;
  }

  /** What to draw for a building with this look now. */
  private shownFor(look: Look, { structureRect: { w, h } }: BuildingVisualInput): Drawing {
    if (!this.low) return look;
    const size = `${w}x${h}`;
    let block = this.blocks.get(size);
    if (block === undefined) this.blocks.set(size, (block = paint(drawLowBlock(w, h))));
    return block;
  }

  private use(look: Look): void {
    if (look.users++ === 0) this.unused.delete(look);
  }

  private release(look: Look): void {
    if (--look.users > 0) return;
    this.unused.add(look);
    for (const oldest of this.unused) {
      // As many as are shown: a blackout and its end each need every drawing of the city again.
      if (this.unused.size <= Math.max(MAX_UNUSED, this.looks.size - this.unused.size)) break;
      this.unused.delete(oldest);
      this.looks.delete(oldest.key);
      destroyDrawing(oldest);
    }
  }

  mount(input: BuildingVisualInput, parent: Container): Container {
    const look = this.look(input);
    this.use(look);
    const shown = this.shownFor(look, input);
    const body = new Graphics(shown.faces);
    const shadow = new Graphics(shown.shadow);
    shadow.zIndex = SHADOW_Z;
    parent.addChild(shadow, body);
    this.mounted.set(body, { shadow, look, shown, tint: null });
    this.update(input, body);
    return body;
  }

  update(input: BuildingVisualInput, body: Container): void {
    const drawn = this.mounted.get(body);
    if (!(body instanceof Graphics) || drawn === undefined) return;
    const before = drawn.look;
    const look = this.look(input);
    if (before !== look) this.use(look);
    drawn.look = look;
    const shown = this.shownFor(look, input);
    if (drawn.shown !== shown) {
      drawn.shown = shown;
      drawn.shadow.context = shown.shadow;
      this.setTint(body, drawn.tint);
    }
    if (before !== look) this.release(before);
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
    this.release(drawn.look);
  }

  getBadgePoint(input: BuildingVisualInput): Point {
    const origin = tileToScreenWithHeight(input.structureRect, input.renderHeight ?? 0);
    const { badge } = this.shownFor(this.look(input), input);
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
    for (const drawing of [...this.looks.values(), ...this.blocks.values()]) destroyDrawing(drawing);
    this.looks.clear();
    this.blocks.clear();
    this.unused.clear();
  }
}
