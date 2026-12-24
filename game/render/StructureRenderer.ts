/** Draws every player-placed structure. Trees, benches and flowerbeds in parks are DecorationRenderer's. */

import { Container, Graphics, GraphicsContext } from 'pixi.js';
import type { CityView } from './cityView';
import { structureFootprintSize, type Structure, type StructureType } from '../core/StructureMap';
import type { TileCoord } from '../types/coordinates';
import type { DepthOrder } from './depthOrder';
import type { Drawn } from './BuildingOutline';
import { silhouetteOf, type Silhouette } from './buildingPick';
import type { FadeTarget } from './seeThrough';
import { tileToScreenWithHeight } from './IsoTransform';
import { Construction, groundMiddle, type Resize, type Site } from './life/construction';
import { isBuildingVisible, type VisibleTileBounds } from './viewportCulling';
import type { Mass } from './visuals/polygon/buildingKit';
import { drawCivicBuilding } from './visuals/polygon/civicBuildings';
import { STATION_MASSES, centralStationShapes } from './visuals/polygon/centralStationGeometry';
import { drawCentralStation } from './visuals/polygon/drawCentralStation';
import { SHADOW_Z, greyContext, paintFaces, paintShadow } from './visuals/polygon/paintKit';
import { drawLowBlock } from './visuals/polygon/lowBlock';
import { LOW_VIEWS, type DataView } from './dataView';
import { NO_DATA_COLOR, isSource } from './dataViewColors';

interface Entry {
  type: StructureType;
  body: Graphics;
  /** The drawing in its own colours, and the grey one once a data view has shown it. */
  faces: GraphicsContext;
  grey?: GraphicsContext;
  /** The low block, once a view has shown it instead. */
  block?: { faces: GraphicsContext; silhouette: Silhouette };
  shadow: Graphics;
  silhouette: Silhouette;
  masses: readonly Mass[];
  anchor: TileCoord;
  resize: Resize;
}

function draw(structure: Structure): Entry {
  const entry = { ...drawingOf(structure), anchor: structure.anchor };
  entry.body.origin = entry.shadow.origin = groundMiddle(structureFootprintSize(structure.type));
  return {
    ...entry,
    resize(height, opacity) {
      entry.body.scale.y = height;
      entry.body.alpha = opacity;
      entry.shadow.scale.set(height);
      entry.shadow.alpha = opacity;
    },
  };
}

function siteOf({ type, anchor, body, silhouette, masses, faces }: Entry): Site {
  const rect = { ...anchor, ...structureFootprintSize(type) };
  return { rect, at: { x: body.x, y: body.y }, top: groundMiddle(rect).y - silhouette.minY, masses, drawing: faces, silhouette };
}

function drawingOf(structure: Structure): Omit<Entry, 'anchor' | 'resize'> {
  if (structure.type === 'central_station') {
    const faces = new GraphicsContext();
    drawCentralStation(faces, structure.id);
    return {
      type: structure.type,
      body: new Graphics(faces),
      faces,
      shadow: new Graphics(paintShadow(STATION_MASSES)),
      silhouette: silhouetteOf(centralStationShapes()),
      masses: STATION_MASSES,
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
    masses: kit.masses,
  };
}

function blockOf(type: Exclude<StructureType, 'park'>): { faces: GraphicsContext; silhouette: Silhouette } {
  const { w, h } = structureFootprintSize(type);
  const kit = drawLowBlock(w, h, type);
  return { faces: paintFaces(kit), silhouette: silhouetteOf(kit.shapes) };
}

/** What it covers as it is drawn now. */
const shownSilhouette = ({ body, block, silhouette }: Entry): Silhouette =>
  (block !== undefined && body.context === block.faces ? block.silhouette : silhouette);

function destroyEntry({ body, faces, grey, block, shadow }: Entry): void {
  // The contexts belong to this one structure; Pixi keeps a context passed to `new Graphics` by default.
  body.destroy();
  faces.destroy();
  grey?.destroy();
  block?.faces.destroy();
  shadow.destroy({ context: true });
}

export class StructureRenderer {
  private readonly byId = new Map<number, Entry>();
  /** What a tool changed since the last frame. */
  private readonly changed = new Set<string>();

  constructor(private readonly buildingContainer: Container, private readonly construction = new Construction()) {}

  /** A structure that comes or goes is only seen being built or pulled down if a tool did it, not when it is loaded or scrolls into view. */
  markTilesChanged(tiles: ReadonlyArray<TileCoord>): void {
    for (const { x, y } of tiles) this.changed.add(`${x},${y}`);
  }

  private isChanged({ anchor: { x, y } }: Entry): boolean {
    return this.changed.has(`${x},${y}`);
  }

  render(world: CityView, depth: DepthOrder, visibleBounds?: VisibleTileBounds, view: DataView = 'none', low = LOW_VIEWS.has(view)): void {
    const terrain = world.getTerrain();
    const visibleIds = new Set<number>();
    const placed: Entry[] = [];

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
        if (this.isChanged(entry)) placed.push(entry);
      }
      const grey = view !== 'none' && !isSource(view, structure.type);
      // A park is ground.
      const block = low && structure.type !== 'park' ? (entry.block ??= blockOf(structure.type)) : null;
      entry.shadow.visible = block === null;
      const context = block ? block.faces : grey ?(entry.grey ??= greyContext(entry.faces)) : entry.faces;
      if (entry.body.context !== context) entry.body.context = context;
      // By itself: a low block is the same drawing with and without a data view.
      entry.body.tint = grey ? NO_DATA_COLOR : 0xffffff;
      // Seen from another side, another tile of it comes first.
      entry.anchor = structure.anchor;
      const { x, y } = structure.anchor;
      const screen = tileToScreenWithHeight(structure.anchor, terrain.getRenderHeight(x, y));
      entry.body.position.set(screen.x, screen.y);
      entry.shadow.position.set(screen.x, screen.y);
      // A park is ground, so its own trees and benches stand on it.
      entry.body.zIndex = structure.type === 'park' ? SHADOW_Z + 1 : depth.zIndexAt(x, y);
    }

    for (const [id, entry] of this.byId) {
      if (visibleIds.has(id)) continue;
      if (this.isChanged(entry)) this.construction.demolish(siteOf(entry));
      this.construction.forget(entry.resize);
      destroyEntry(entry);
      this.byId.delete(id);
    }
    this.changed.clear();
    this.construction.build(placed.map((entry) => ({ site: siteOf(entry), before: [], resize: entry.resize })));
  }

  /** The structures as they are drawn now, for picking and for seeing through. */
  *pickTargets(world: CityView): Generator<FadeTarget> {
    for (const [id, entry] of this.byId) {
      // Null for one demolished since the last frame: still drawn, but gone.
      const structure = world.getStructureMap().getStructure(id);
      if (structure === null) continue;
      const { body, resize } = entry;
      yield { silhouette: shownSilhouette(entry), at: body.position, z: body.zIndex, tile: structure.anchor, resize: this.construction.isBuilding(resize) ? null : resize };
    }
  }

  /** A structure as it is drawn now, null if it is not in view. */
  drawn(id: number): Drawn | null {
    const entry = this.byId.get(id);
    return entry ? { body: entry.body, silhouette: shownSilhouette(entry), standIn: this.construction.standIn(entry.resize) } : null;
  }

  destroy(): void {
    for (const entry of this.byId.values()) destroyEntry(entry);
    this.byId.clear();
    // buildingContainer is owned by PixiApp.
  }
}
