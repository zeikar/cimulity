import { Container, Graphics, GraphicsContext } from 'pixi.js';
import { tileToScreenWithHeight } from '@/game/render/IsoTransform';
import { TILE_COLORS } from '@/game/render/visuals/palette';
import { silhouetteOf, type Silhouette } from '@/game/render/buildingPick';
import { cutPolygon, cutShapes, type Horizon } from '@/game/render/horizon';
import { groundMiddle } from '@/game/render/life/construction';
import type { BuildingVisual, BuildingVisualInput } from '../TileVisual';
import type { BuildingKit, Condition, Mass, Shape } from './buildingKit';
import type { Point } from './massingGeometry';
import { SHADOW_Z, destroySharing, greyContext, paintFaces, paintShadow } from './paintKit';
import { DATA_VIEW_SHADOW_TINT } from '../style/tone';
import type { LowBlock } from './lightPicture';
import { drawLowBlock } from './lowBlock';
import type { Street } from '../../streetSides';
import { splitFronts } from './streetFront';
import { drawZoneBuilding, lookKey, zoneLookOf } from './zoneBuildings';

/** Of a low block, by what stands there. */
export const USE_COLORS = { residential: TILE_COLORS.zone_residential, commercial: TILE_COLORS.zone_commercial, industrial: TILE_COLORS.zone_industrial };
export const ABANDONED_COLOR = 0x8f8a80;

interface Painted {
  faces: GraphicsContext;
  /** Drawn the first time a data view shows it. */
  grey?: GraphicsContext;
}

interface Drawing extends Painted {
  shadow: GraphicsContext;
  silhouette: Silhouette;
  badge: Point;
  masses: readonly Mass[];
}

/** What lies on the walls at the street. */
interface Front extends Painted {
  /** Of the body too. */
  silhouette: Silhouette;
}

/** The body is the same from every side, so that a turn draws only the fronts again. */
interface Look {
  key: string;
  body: Drawing;
  /** The shapes of a front. Which they are takes longer to find out than to draw them, so it is done with the body and not in a turn. */
  frontOf: (street: Street) => Shape[];
  /** Those drawn so far; null where there is nothing to draw: a home from behind. */
  fronts: Map<Street, Front | null>;
  /** Mounted buildings that have it. */
  users: number;
}

/** What a building shows. */
interface Shown {
  body: Drawing;
  front: Front | null;
}

interface Mounted {
  body: Graphics;
  front: Graphics;
  shadow: Graphics;
  look: Look;
  shown: Shown;
  tint: number | null;
}

function paint(kit: Pick<BuildingKit, 'shapes' | 'masses' | 'badge'>, body = kit.shapes, whole?: LowBlock, horizon?: Horizon): Drawing {
  const silhouette = silhouetteOf(kit.shapes.filter(({ front, lamp, snow }) => front === undefined && lamp === undefined && snow === undefined));
  return { faces: paintFaces({ shapes: body }, whole), shadow: paintShadow(kit.masses, horizon && ((piece) => cutPolygon(piece, horizon))), silhouette, badge: kit.badge, masses: kit.masses };
}

/** Drawings kept at least, for buildings out of view that come back. */
const MAX_UNUSED = 400;

function destroyPainted({ faces, grey }: Painted): void {
  faces.destroy();
  grey?.destroy();
}

function destroyLook({ body, fronts }: Look): void {
  for (const painted of [body, ...fronts.values()]) if (painted) destroyPainted(painted);
  body.shadow.destroy();
}

function contextOf(painted: Painted, tint: number | null): GraphicsContext {
  return tint === null ? painted.faces : (painted.grey ??= greyContext(painted.faces));
}

function paintFront(shapes: Shape[], { body: { silhouette } }: Look): Front | null {
  if (shapes.length === 0) return null;
  const added = shapes.filter((shape) => shape.front);
  const own = silhouetteOf(added);
  return {
    faces: paintFaces({ shapes }),
    silhouette: added.length === 0 ? silhouette : {
      shapes: [...silhouette.shapes, ...added],
      minX: Math.min(silhouette.minX, own.minX),
      maxX: Math.max(silhouette.maxX, own.maxX),
      minY: Math.min(silhouette.minY, own.minY),
      maxY: Math.max(silhouette.maxY, own.maxY),
    },
  };
}

function conditionOf(input: Pick<BuildingVisualInput, 'abandoned' | 'powered'>): Condition {
  if (input.abandoned) return 'derelict';
  return input.powered ? 'normal' : 'unpowered';
}

const placeOf = ({ structureRect, renderHeight = 0 }: Pick<BuildingVisualInput, 'structureRect' | 'renderHeight'>): Point => tileToScreenWithHeight(structureRect, renderHeight);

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
  /** The low blocks, by size and colour. */
  private readonly blocks = new Map<string, Drawing>();
  /** Nothing, for a building without a front. Pixi reads the drawing of a hidden Graphics too, and one destroyed since then stops its ticker for good. */
  private readonly noFront = new GraphicsContext();
  /** Per mounted building. Drop shadows are its siblings, so they can sort below every building. */
  private readonly mounted = new WeakMap<Container, Mounted>();

  private look(input: Omit<BuildingVisualInput, 'street'>): Look {
    const condition = conditionOf(input);
    const zoneLook = zoneLookOf({ ...input, id: input.buildingId });
    const at = placeOf(input);
    const horizon = input.horizon?.map(({ x, y }) => ({ x: x - at.x, y: y - at.y }));
    const key = `${lookKey(zoneLook)}:${condition}${horizon ? `:${horizon.map(({ x, y }) => `${x},${y}`).join()}` : ''}`;
    let found = this.looks.get(key);
    if (found === undefined) {
      const kit = drawZoneBuilding({ ...zoneLook, condition });
      const shapes = horizon ? cutShapes(kit.shapes, horizon) : kit.shapes;
      const { body, frontOf } = splitFronts(shapes);
      found = { key, body: paint({ ...kit, shapes }, body, undefined, horizon), frontOf, fronts: new Map(), users: 0 };
      this.looks.set(key, found);
      this.unused.add(found);
    }
    return found;
  }

  /** What to draw for a building with this look now. */
  private shownFor(look: Look, input: BuildingVisualInput): Shown {
    if (this.low) return { body: this.block(input), front: null };
    const { street } = input;
    const { body, frontOf, fronts } = look;
    let front = fronts.get(street);
    if (front === undefined) fronts.set(street, (front = paintFront(frontOf(street), look)));
    return { body, front };
  }

  private block({ structureRect: { w, h }, type, abandoned }: Pick<BuildingVisualInput, 'structureRect' | 'type' | 'abandoned'>): Drawing {
    const color = abandoned ? ABANDONED_COLOR : USE_COLORS[type];
    const key = `${w}x${h}:${color}`;
    let block = this.blocks.get(key);
    if (block === undefined) {
      const kit = drawLowBlock(w, h);
      const white = paint(kit, kit.shapes, 'block');
      this.blocks.set(key, (block = { ...white, faces: greyContext(white.faces, color), grey: greyContext(white.faces) }));
      white.faces.destroy();
    }
    return block;
  }

  private use(look: Look): void {
    if (look.users++ === 0) this.unused.delete(look);
  }

  private release(look: Look): void {
    if (--look.users > 0) return;
    this.unused.add(look);
    for (const oldest of this.unused) {
      if (this.unused.size <= this.maxUnused()) break;
      this.drop(oldest);
    }
  }

  /** As many as are shown: a blackout and its end each need every drawing of the city again. */
  private maxUnused(): number {
    return Math.max(MAX_UNUSED, this.looks.size - this.unused.size);
  }

  private drop(look: Look): void {
    this.unused.delete(look);
    this.looks.delete(look.key);
    destroyLook(look);
  }

  prepare(input: BuildingVisualInput): boolean {
    // One more would go when the next building leaves the view, to be painted again after that.
    if (this.unused.size >= this.maxUnused()) return false;
    this.shownFor(this.look(input), input);
    return true;
  }

  mount(input: BuildingVisualInput, parent: Container): Container {
    const look = this.look(input);
    this.use(look);
    const shown = this.shownFor(look, input);
    const drawn: Mounted = { body: new Graphics(shown.body.faces), front: new Graphics(shown.front?.faces ?? this.noFront), shadow: new Graphics(shown.body.shadow), look, shown, tint: null };
    drawn.front.visible = shown.front !== null;
    const building = new Container({ children: [drawn.body, drawn.front] });
    drawn.shadow.zIndex = SHADOW_Z;
    parent.addChild(drawn.shadow, building);
    this.mounted.set(building, drawn);
    this.update(input, building);
    return building;
  }

  private show({ body, front, shadow, shown, tint }: Mounted): void {
    shadow.context = shown.body.shadow;
    shadow.tint = tint === null ? 0xffffff : DATA_VIEW_SHADOW_TINT;
    body.context = contextOf(shown.body, tint);
    front.visible = shown.front !== null;
    front.context = shown.front ? contextOf(shown.front, tint) : this.noFront;
  }

  update(input: BuildingVisualInput, building: Container): void {
    const drawn = this.mounted.get(building);
    if (drawn === undefined) return;
    const before = drawn.look;
    const look = this.look(input);
    if (before !== look) this.use(look);
    drawn.look = look;
    const shown = this.shownFor(look, input);
    if (drawn.shown.body !== shown.body || drawn.shown.front !== shown.front) {
      drawn.shown = shown;
      this.show(drawn);
    }
    if (before !== look) this.release(before);
    const { x, y } = placeOf(input);
    building.position.set(x, y);
    drawn.shadow.position.set(x, y);
    building.origin = drawn.shadow.origin = groundMiddle(input.structureRect);
  }

  setHeight(building: Container, height: number, opacity: number): void {
    building.scale.y = height;
    building.alpha = opacity;
    const shadow = this.mounted.get(building)?.shadow;
    shadow?.scale.set(height);
    // At 0 what stood here before is drawn instead, and has no shadow of its own.
    if (shadow) shadow.alpha = opacity || 1;
  }

  setTint(building: Container, tint: number | null): void {
    const drawn = this.mounted.get(building);
    if (drawn === undefined) return;
    drawn.tint = tint;
    this.show(drawn);
    building.tint = tint ?? 0xffffff;
  }

  unmount(building: Container): void {
    const drawn = this.mounted.get(building);
    if (drawn === undefined) return;
    for (const graphics of [drawn.shadow, drawn.body, drawn.front]) destroySharing(graphics);
    building.destroy();
    this.release(drawn.look);
  }

  getBadgePoint(input: Omit<BuildingVisualInput, 'street'>): Point {
    const origin = placeOf(input);
    const { badge } = this.low ? this.block(input) : this.look(input).body;
    return { x: origin.x + badge.x, y: origin.y + badge.y };
  }

  getSilhouette(building: Container): Silhouette {
    const { body, front } = this.shownBy(building);
    return (front ?? body).silhouette;
  }

  getDrawings(building: Container): { drawings: GraphicsContext[]; masses: readonly Mass[] } {
    const { body, front } = this.shownBy(building);
    return { drawings: front ? [body.faces, front.faces] : [body.faces], masses: body.masses };
  }

  private shownBy(building: Container): Shown {
    const drawn = this.mounted.get(building);
    if (drawn === undefined) throw new Error('ZoneBuildingVisual: not a mounted building');
    return drawn.shown;
  }

  dispose(): void {
    for (const look of this.looks.values()) destroyLook(look);
    for (const block of this.blocks.values()) {
      destroyPainted(block);
      block.shadow.destroy();
    }
    this.noFront.destroy();
    this.looks.clear();
    this.blocks.clear();
    this.unused.clear();
  }
}
