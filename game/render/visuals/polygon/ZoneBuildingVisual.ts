import { Container, Graphics, GraphicsContext } from 'pixi.js';
import { tileToScreenWithHeight } from '@/game/render/IsoTransform';
import { silhouetteOf, type Silhouette } from '@/game/render/buildingPick';
import type { BuildingVisual, BuildingVisualInput } from '../TileVisual';
import type { Condition } from './buildingKit';
import type { Point } from './massingGeometry';
import { SHADOW_Z, paintFaces, paintShadow } from './paintKit';
import { drawZoneBuilding, lookVariant } from './zoneBuildings';

interface Look {
  faces: GraphicsContext;
  shadow: GraphicsContext;
  badge: Point;
  silhouette: Silhouette;
}

function conditionOf(input: BuildingVisualInput): Condition {
  if (input.abandoned) return 'derelict';
  return input.powered ? 'normal' : 'unpowered';
}

/** `destroy` alone leaves Pixi's listeners on the shared context, which then keeps the Graphics in memory. */
function destroySharing(graphics: Graphics): void {
  graphics.context = new GraphicsContext();
  graphics.destroy();
}

/**
 * Draws zone buildings. Buildings in the same state with the same look share one drawing,
 * so the cache is bounded by the reachable states, not by the number of buildings.
 */
export class ZoneBuildingVisual implements BuildingVisual {
  readonly layer = 'building' as const;
  private readonly looks = new Map<string, Look>();
  /** Per mounted body. Drop shadows are its siblings, so they can sort below every building. */
  private readonly mounted = new WeakMap<Container, { shadow: Graphics; look: Look }>();

  private look(input: BuildingVisualInput): Look {
    const { type, level, density, buildingId, structureRect: { w, h } } = input;
    const condition = conditionOf(input);
    const variant = lookVariant(buildingId);
    const key = `${type}:${level}:${density}:${w}x${h}:${variant}:${condition}`;
    let look = this.looks.get(key);
    if (look === undefined) {
      const kit = drawZoneBuilding({ type, level, density, w, h, variant, condition });
      look = {
        faces: paintFaces(kit),
        shadow: paintShadow(kit.masses),
        badge: kit.badge,
        silhouette: silhouetteOf(kit.shapes),
      };
      this.looks.set(key, look);
    }
    return look;
  }

  mount(input: BuildingVisualInput, parent: Container): Container {
    const look = this.look(input);
    const body = new Graphics(look.faces);
    const shadow = new Graphics(look.shadow);
    shadow.zIndex = SHADOW_Z;
    parent.addChild(shadow, body);
    this.mounted.set(body, { shadow, look });
    this.update(input, body);
    return body;
  }

  update(input: BuildingVisualInput, body: Container): void {
    const drawn = this.mounted.get(body);
    if (!(body instanceof Graphics) || drawn === undefined) return;
    const look = this.look(input);
    if (body.context !== look.faces) {
      body.context = look.faces;
      drawn.shadow.context = look.shadow;
      drawn.look = look;
    }
    const { x, y } = tileToScreenWithHeight(input.structureRect, input.renderHeight ?? 0);
    body.position.set(x, y);
    drawn.shadow.position.set(x, y);
  }

  unmount(body: Container): void {
    const drawn = this.mounted.get(body);
    if (!(body instanceof Graphics) || drawn === undefined) return;
    destroySharing(drawn.shadow);
    destroySharing(body);
  }

  getBadgePoint(input: BuildingVisualInput): Point {
    const origin = tileToScreenWithHeight(input.structureRect, input.renderHeight ?? 0);
    const { badge } = this.look(input);
    return { x: origin.x + badge.x, y: origin.y + badge.y };
  }

  getSilhouette(body: Container): Silhouette {
    const drawn = this.mounted.get(body);
    if (drawn === undefined) throw new Error('ZoneBuildingVisual: not a mounted building');
    return drawn.look.silhouette;
  }

  dispose(): void {
    for (const { faces, shadow } of this.looks.values()) {
      faces.destroy();
      shadow.destroy();
    }
    this.looks.clear();
  }
}
