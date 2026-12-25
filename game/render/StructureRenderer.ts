/** Draws every player-placed structure. Trees, benches and flowerbeds in parks are DecorationRenderer's. */

import { Container, Graphics, GraphicsContext } from 'pixi.js';
import { coreOf, turnOf, type CityView, type MapView } from './cityView';
import { TileType } from '../core/Tile';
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
import { drawCivicBuilding, type ParkGround } from './visuals/polygon/civicBuildings';
import { parkJoins, parkPlan } from './visuals/polygon/decorationPlacement';
import { STATION_MASSES, centralStationShapes } from './visuals/polygon/centralStationGeometry';
import { drawCentralStation } from './visuals/polygon/drawCentralStation';
import { streetOf, type Street } from './streetSides';
import { SHADOW_Z, destroySharing, greyContext, paintFaces, paintShadow } from './visuals/polygon/paintKit';
import { drawLowBlock } from './visuals/polygon/lowBlock';
import { LOW_VIEWS, type DataView } from './dataView';
import { NO_DATA_COLOR, isSource } from './dataViewColors';

/** Shared by all structures of a type that look the same. */
interface Drawing {
  /** The drawing in its own colours, and the grey one once a data view has shown it. */
  faces: GraphicsContext;
  grey?: GraphicsContext;
  /** The low block, once a view has shown it instead. */
  block?: { faces: GraphicsContext; silhouette: Silhouette };
  shadow: GraphicsContext;
  silhouette: Silhouette;
  masses: readonly Mass[];
}

interface Entry {
  type: StructureType;
  body: Graphics;
  shadow: Graphics;
  drawing: Drawing;
  anchor: TileCoord;
  /** It is drawn again when that changes: by a turn, by a road, and a park by another one beside it. */
  look: string;
  resize: Resize;
}

/** Which windows are lit is all that differs within a type and a street, so a few drawings serve a whole city. */
const VARIANTS = 4;

/** What the look depends on beside the type and the variant. */
interface Place { street: Street; ground?: ParkGround }

const lookOf = ({ street, ground }: Place): string => (ground ? [ground.look, ...ground.joins].join() : street);

function placeOf(world: CityView, structure: Structure): Place {
  if (structure.type === 'park') return { street: 'away', ground: parkGround(world, structure) };
  // A water tower is the same from every side.
  return { street: structure.type === 'water_tower' ? 'away' : streetOf(world, { ...structure.anchor, ...structureFootprintSize(structure.type) }) };
}

function entryOf({ type, anchor }: Structure, drawing: Drawing, look: string): Entry {
  const entry = { type, anchor, look, drawing, body: new Graphics(drawing.faces), shadow: new Graphics(drawing.shadow) };
  entry.body.origin = entry.shadow.origin = groundMiddle(structureFootprintSize(type));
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

function siteOf({ type, anchor, body, drawing: { silhouette, masses, faces } }: Entry): Site {
  const rect = { ...anchor, ...structureFootprintSize(type) };
  return { rect, at: { x: body.x, y: body.y }, top: groundMiddle(rect).y - silhouette.minY, masses, drawings: [faces], silhouette };
}

function draw(type: StructureType, variant: number, { street, ground }: Place): Drawing {
  if (type === 'central_station') {
    const faces = new GraphicsContext();
    drawCentralStation(faces, variant, street);
    return { faces, shadow: paintShadow(STATION_MASSES), silhouette: silhouetteOf(centralStationShapes()), masses: STATION_MASSES };
  }
  const kit = drawCivicBuilding(type, variant, street, ground);
  return { faces: paintFaces(kit, type === 'park'), shadow: paintShadow(kit.masses), silhouette: silhouetteOf(kit.shapes.filter(({ lamp, snow }) => lamp === undefined && snow === undefined)), masses: kit.masses };
}

function destroyDrawing({ faces, grey, block, shadow }: Drawing): void {
  for (const context of [faces, grey, block?.faces, shadow]) context?.destroy();
}

/** The look follows the place in core; the open sides are those of the picture. */
function parkGround(world: CityView, { id, anchor }: Structure): ParkGround {
  const isPark = (map: Pick<MapView, 'getTile'>) => (x: number, y: number) => map.getTile(x, y)?.type === TileType.PARK;
  const { x, y } = turnOf(world).coreTile(anchor);
  return { look: parkPlan(x, y, id, isPark(coreOf(world).getMap())).look, joins: parkJoins(anchor.x, anchor.y, isPark(world.getMap())) };
}

function blockOf(type: Exclude<StructureType, 'park'>): { faces: GraphicsContext; silhouette: Silhouette } {
  const { w, h } = structureFootprintSize(type);
  const kit = drawLowBlock(w, h, type);
  return { faces: paintFaces(kit), silhouette: silhouetteOf(kit.shapes) };
}

/** What it covers as it is drawn now. */
const shownSilhouette = ({ body, drawing: { block, silhouette } }: Entry): Silhouette =>
  (block !== undefined && body.context === block.faces ? block.silhouette : silhouette);

function destroyEntry({ body, shadow }: Entry): void {
  destroySharing(body);
  destroySharing(shadow);
}

export class StructureRenderer {
  private readonly byId = new Map<number, Entry>();
  /** By type, variant and street, or by the look of a park. So few that they are kept. */
  private readonly drawings = new Map<string, Drawing>();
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
      const isNew = entry === undefined;
      const place = placeOf(world, structure);
      const look = lookOf(place);
      // World.reset restarts the ids, so an id can come back as another type.
      if (entry !== undefined && entry.type !== structure.type) {
        this.construction.forget(entry.resize);
        destroyEntry(entry);
        entry = undefined;
      }
      if (entry === undefined) {
        entry = entryOf(structure, this.drawing(structure, place), look);
        entry.shadow.zIndex = SHADOW_Z;
        this.buildingContainer.addChild(entry.shadow, entry.body);
        this.byId.set(structure.id, entry);
        if (isNew && this.isChanged(entry)) placed.push(entry);
      } else if (entry.look !== look) {
        entry.look = look;
        entry.drawing = this.drawing(structure, place);
        entry.shadow.context = entry.drawing.shadow;
      }
      const grey = view !== 'none' && !isSource(view, structure.type);
      // A park is ground.
      const { drawing } = entry;
      const block = low && structure.type !== 'park' ? (drawing.block ??= blockOf(structure.type)) : null;
      entry.shadow.visible = block === null;
      const context = block ? block.faces : grey ? (drawing.grey ??= greyContext(drawing.faces)) : drawing.faces;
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

  private drawing({ type, id }: Structure, place: Place): Drawing {
    const variant = place.ground ? 0 : id % VARIANTS;
    const key = `${type}:${variant}:${lookOf(place)}`;
    let drawing = this.drawings.get(key);
    if (drawing === undefined) this.drawings.set(key, (drawing = draw(type, variant, place)));
    return drawing;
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
    for (const drawing of this.drawings.values()) destroyDrawing(drawing);
    this.drawings.clear();
    // buildingContainer is owned by PixiApp.
  }
}
