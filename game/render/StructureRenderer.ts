/** Draws every player-placed structure. Trees, benches and flowerbeds in parks are DecorationRenderer's. */

import { Container, Graphics, GraphicsContext } from 'pixi.js';
import type { World } from '../core/World';
import type { Structure, StructureType } from '../core/StructureMap';
import type { DepthOrder } from './depthOrder';
import { silhouetteOf, type PickTarget, type Silhouette } from './buildingPick';
import { tileToScreenWithHeight } from './IsoTransform';
import { isBuildingVisible, type VisibleTileBounds } from './viewportCulling';
import { drawCivicBuilding } from './visuals/polygon/civicBuildings';
import { STATION_MASSES, centralStationShapes } from './visuals/polygon/centralStationGeometry';
import { drawCentralStation } from './visuals/polygon/drawCentralStation';
import { SHADOW_Z, greyContext, paintFaces, paintShadow } from './visuals/polygon/paintKit';
import type { DataView } from './dataView';
import { NO_DATA_COLOR, isSource } from './dataViewColors';

interface Entry {
  type: StructureType;
  body: Graphics;
  /** The drawing in its own colours, and the grey one once a data view has shown it. */
  faces: GraphicsContext;
  grey?: GraphicsContext;
  shadow: Graphics;
  silhouette: Silhouette;
}

function draw(structure: Structure): Entry {
  if (structure.type === 'central_station') {
    const faces = new GraphicsContext();
    drawCentralStation(faces, structure.id);
    return {
      type: structure.type,
      body: new Graphics(faces),
      faces,
      shadow: new Graphics(paintShadow(STATION_MASSES)),
      silhouette: silhouetteOf(centralStationShapes()),
    };
  }
  const kit = drawCivicBuilding(structure.type, structure.id);
  const faces = paintFaces(kit);
  return {
    type: structure.type,
    body: new Graphics(faces),
    faces,
    shadow: new Graphics(paintShadow(kit.masses)),
    silhouette: silhouetteOf(kit.shapes),
  };
}

function destroyEntry({ body, faces, grey, shadow }: Entry): void {
  // The contexts belong to this one structure; Pixi keeps a context passed to `new Graphics` by default.
  body.destroy();
  faces.destroy();
  grey?.destroy();
  shadow.destroy({ context: true });
}

export class StructureRenderer {
  private readonly byId = new Map<number, Entry>();

  constructor(private readonly buildingContainer: Container) {}

  render(world: World, depth: DepthOrder, visibleBounds?: VisibleTileBounds, view: DataView = 'none'): void {
    const terrain = world.getTerrain();
    const visibleIds = new Set<number>();

    for (const structure of world.getStructureMap().iterStructures()) {
      if (visibleBounds && !isBuildingVisible(structure.footprint, visibleBounds.buildings)) continue;
      visibleIds.add(structure.id);

      let entry = this.byId.get(structure.id);
      // World.reset restarts the ids, so an id can come back as another type.
      if (entry !== undefined && entry.type !== structure.type) {
        destroyEntry(entry);
        entry = undefined;
      }
      if (entry === undefined) {
        entry = draw(structure);
        entry.shadow.zIndex = SHADOW_Z;
        this.buildingContainer.addChild(entry.shadow, entry.body);
        this.byId.set(structure.id, entry);
      }
      const grey = view !== 'none' && !isSource(view, structure.type);
      const context = grey ? (entry.grey ??= greyContext(entry.faces)) : entry.faces;
      if (entry.body.context !== context) {
        entry.body.context = context;
        entry.body.tint = grey ? NO_DATA_COLOR : 0xffffff;
      }
      const { x, y } = structure.anchor;
      const screen = tileToScreenWithHeight(structure.anchor, terrain.getRenderHeight(x, y));
      entry.body.position.set(screen.x, screen.y);
      entry.shadow.position.set(screen.x, screen.y);
      // A park is ground, so its own trees and benches stand on it.
      entry.body.zIndex = structure.type === 'park' ? SHADOW_Z + 1 : depth.zIndexAt(x, y);
    }

    for (const [id, entry] of this.byId) {
      if (visibleIds.has(id)) continue;
      destroyEntry(entry);
      this.byId.delete(id);
    }
  }

  /** The structures as they are drawn now, for picking. */
  *pickTargets(world: World): Generator<PickTarget> {
    for (const [id, { body, silhouette }] of this.byId) {
      // Null for one demolished since the last frame: still drawn, but gone.
      const structure = world.getStructureMap().getStructure(id);
      if (structure !== null) yield { silhouette, at: body.position, z: body.zIndex, tile: structure.anchor };
    }
  }

  destroy(): void {
    for (const entry of this.byId.values()) destroyEntry(entry);
    this.byId.clear();
    // buildingContainer is owned by PixiApp.
  }
}
