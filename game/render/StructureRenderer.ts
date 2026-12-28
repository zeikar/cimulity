/** Draws every player-placed structure. Trees and benches in parks are DecorationRenderer's. */

import { Container, Graphics, GraphicsContext } from 'pixi.js';
import { coreOf, type CityView } from './cityView';
import { isLandmark, structureFootprintSize, type Structure, type StructureType } from '../core/StructureMap';
import type { TileCoord } from '../types/coordinates';
import type { DepthOrder } from './depthOrder';
import type { Drawn } from './BuildingOutline';
import { silhouetteOf, type Silhouette } from './buildingPick';
import type { FadeTarget } from './seeThrough';
import { tileToScreenWithHeight } from './IsoTransform';
import { Construction, groundMiddle, type Resize, type Site } from './life/construction';
import { isBuildingVisible, type VisibleTileBounds } from './viewportCulling';
import { hash01, type Mass } from './visuals/polygon/buildingKit';
import type { Point } from './visuals/polygon/massingGeometry';
import { drawCivicBuilding } from './visuals/polygon/civicBuildings';
import { drawAirport } from './visuals/polygon/airportBuilding';
import { drawFerryTerminal } from './visuals/polygon/ferryBuilding';
import { drawHarbour } from './visuals/polygon/harbourBuilding';
import { drawLandmark } from './visuals/polygon/landmarks';
import { centralStationShapes, stationMasses } from './visuals/polygon/centralStationGeometry';
import { drawCentralStation } from './visuals/polygon/drawCentralStation';
import { REJECT_COLOR } from './SelectionRenderer';
import { drawingKey, lookOf, parksOf, placeOf, variantOf, type Ghost, type Place, type Placed } from './structureLook';
import type { ParkPlans } from './visuals/polygon/parkPlan';
import { SHADOW_Z, destroySharing, greyContext, paintFaces, paintShadow, unlitContext } from './visuals/polygon/paintKit';
import { drawLowBlock } from './visuals/polygon/lowBlock';
import { DATA_VIEW_SHADOW_TINT } from './visuals/style/tone';
import { LOW_VIEWS, type DataView } from './dataView';
import { NO_DATA_COLOR, isSource } from './dataViewColors';

/** Radians in a second. */
const ROTOR_SPEED = 1.5;

interface Block { faces: GraphicsContext; silhouette: Silhouette; refused?: GraphicsContext }

/** Shared by all structures of a type that look the same. */
interface Drawing {
  /** The drawing in its own colours, and the grey one once a data view has shown it. */
  faces: GraphicsContext;
  /** What turns on it, round the hub, and both together standing still; then `faces` are without it. */
  rotor?: { faces: GraphicsContext; hub: Point; still: GraphicsContext };
  grey?: GraphicsContext;
  /** The low block, once a view has shown it instead. */
  block?: Block;
  /** For a preview, once one has shown it. */
  unlit?: GraphicsContext;
  refused?: GraphicsContext;
  shadow: GraphicsContext;
  silhouette: Silhouette;
  masses: readonly Mass[];
}

interface Entry {
  type: StructureType;
  body: Graphics;
  shadow: Graphics;
  rotor: Graphics | null;
  drawing: Drawing;
  anchor: TileCoord;
  /** It is drawn again when that changes: by a turn, by a road, and a park by another one beside it. */
  look: string;
  resize: Resize;
}

function entryOf({ id, type, anchor }: Structure, drawing: Drawing, look: string): Entry {
  const rotor = drawing.rotor ? new Graphics(drawing.rotor.faces) : null;
  // Not all in step.
  if (rotor) rotor.rotation = hash01(id, 5) * 2 * Math.PI;
  const entry = { type, anchor, look, drawing, rotor, body: new Graphics(drawing.faces), shadow: new Graphics(drawing.shadow) };
  entry.body.origin = entry.shadow.origin = groundMiddle(structureFootprintSize(type));
  return {
    ...entry,
    resize(height, opacity) {
      entry.body.scale.y = height;
      entry.body.alpha = opacity;
      // The blades come last and go first.
      if (rotor) rotor.alpha = height === 1 ? opacity : 0;
      entry.shadow.scale.set(height);
      entry.shadow.alpha = opacity;
    },
  };
}

function siteOf({ type, anchor, body, drawing: { silhouette, masses, faces } }: Entry): Site {
  const rect = { ...anchor, ...structureFootprintSize(type) };
  return { rect, at: { x: body.x, y: body.y }, top: groundMiddle(rect).y - silhouette.minY, masses, drawings: [faces], silhouette, isLandmark: isLandmark(type) };
}

function draw(type: StructureType, variant: number, { street, form, ground, landmark, tower = 'clock', water = 'SW', terminal = 'SW' }: Place): Drawing {
  if (type === 'central_station') {
    const faces = new GraphicsContext();
    drawCentralStation(faces, variant, street, tower);
    const masses = stationMasses(tower);
    return { faces, shadow: paintShadow(masses), silhouette: silhouetteOf(centralStationShapes(tower)), masses };
  }
  const kit = isLandmark(type) ? drawLandmark(type, landmark) : type === 'harbour' ? drawHarbour(variant, water) : type === 'ferry_terminal' ? drawFerryTerminal(variant, water) : type === 'airport' ? drawAirport(variant, terminal) : drawCivicBuilding(type, variant, street, ground, form);
  // A landmark draws its shadows on its own ground. Of this one only the far end would be seen, as a strip beside that ground.
  const shadow = paintShadow(isLandmark(type) ? [] : kit.masses);
  const { rotor, shapes } = kit;
  const still = rotor ? [...shapes, ...rotor.shapes.map((shape) => ({ ...shape, points: shape.points.map(({ x, y }) => ({ x: x + rotor.hub.x, y: y + rotor.hub.y })) }))] : shapes;
  const turning = rotor && { faces: paintFaces(rotor), hub: rotor.hub, still: paintFaces({ shapes: still }) };
  // It turns in every frame, and in a batch with the buildings all of them would go to the card again.
  if (turning) turning.faces.batchMode = 'no-batch';
  return { faces: paintFaces(kit, type === 'park' ? type : undefined), ...(turning && { rotor: turning }), shadow, silhouette: silhouetteOf(still.filter(({ lamp, snow }) => lamp === undefined && snow === undefined)), masses: kit.masses };
}

function destroyDrawing({ faces, rotor, grey, block, unlit, refused, shadow }: Drawing): void {
  for (const context of [faces, rotor?.faces, rotor?.still, grey, block?.faces, block?.refused, unlit, refused, shadow]) context?.destroy();
}

function blockOf(type: Exclude<StructureType, 'park'>): Block {
  const { w, h } = structureFootprintSize(type);
  const kit = drawLowBlock(w, h, type);
  return { faces: paintFaces(kit, 'plate'), silhouette: silhouetteOf(kit.shapes) };
}

/** What it covers as it is drawn now. */
const shownSilhouette = ({ body, drawing: { block, silhouette } }: Entry): Silhouette =>
  (block !== undefined && body.context === block.faces ? block.silhouette : silhouette);

function destroyEntry({ body, shadow, rotor }: Entry): void {
  if (rotor) destroySharing(rotor);
  destroySharing(body);
  destroySharing(shadow);
}

export class StructureRenderer {
  private readonly byId = new Map<number, Entry>();
  /** By type, form, variant and street: so few that they are kept. Or by the look of a park: see `forgetParks`. */
  private readonly drawings = new Map<string, Drawing>();
  /** Those that a preview shows now. */
  private readonly ghosts = new Set<Drawing>();
  /** What a tool changed since the last frame. */
  private readonly changed = new Set<string>();
  private rotorsTurn = false;
  private hidden: ReadonlySet<number> = new Set();
  /** Of the city as it was last drawn. */
  parks?: ParkPlans;
  /** Everything that `parks` depends on. */
  private parksFor: readonly unknown[] = [];

  constructor(private readonly buildingContainer: Container, private readonly construction = new Construction()) {}

  /** A structure that comes or goes is only seen being built or pulled down if a tool did it, not when it is loaded or scrolls into view. */
  markTilesChanged(tiles: ReadonlyArray<TileCoord>): void {
    for (const { x, y } of tiles) this.changed.add(`${x},${y}`);
  }

  private isChanged({ anchor: { x, y } }: Entry): boolean {
    return this.changed.has(`${x},${y}`);
  }

  /** `seconds` at the pace of the game since the last frame; null where nothing moves, or too far out for that. */
  turnRotors(seconds: number | null): void {
    this.rotorsTurn = seconds !== null;
    for (const { rotor } of this.byId.values()) if (rotor) rotor.rotation = (rotor.rotation + (seconds ?? 0) * ROTOR_SPEED) % (2 * Math.PI);
  }

  render(world: CityView, depth: DepthOrder, visibleBounds?: VisibleTileBounds, view: DataView = 'none', low = LOW_VIEWS.has(view)): void {
    const terrain = world.getTerrain();
    const visibleIds = new Set<number>();
    const placed: Entry[] = [];
    const parksFor = [depth, depth.revision, world.getTerrainRevision(), coreOf(world).getStructureMap().getNextId()];
    const isChanged = parksFor.some((value, i) => value !== this.parksFor[i]);
    if (isChanged) [this.parksFor, this.parks] = [parksFor, parksOf(world)];

    for (const structure of world.getStructureMap().iterStructures()) {
      // Two at most, and the Sky Tower is higher than the bounds allow for.
      if (visibleBounds && !isLandmark(structure.type) && !isBuildingVisible(structure.footprint, visibleBounds.buildings)) continue;
      visibleIds.add(structure.id);

      let entry = this.byId.get(structure.id);
      const isNew = entry === undefined;
      const place = placeOf(world, structure, this.parks);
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
        if (entry.rotor) this.buildingContainer.addChild(entry.rotor);
        this.byId.set(structure.id, entry);
        if (isNew && this.isChanged(entry)) placed.push(entry);
      } else if (entry.look !== look) {
        entry.look = look;
        entry.drawing = this.drawing(structure, place);
        entry.shadow.context = entry.drawing.shadow;
      }
      entry.body.visible = !this.hidden.has(structure.id);
      const grey = view !== 'none' && !isSource(view, structure.type);
      // A park is ground.
      const { drawing } = entry;
      const block = low && structure.type !== 'park' ? (drawing.block ??= blockOf(structure.type)) : null;
      entry.shadow.visible = block === null;
      entry.shadow.tint = view === 'none' ? 0xffffff : DATA_VIEW_SHADOW_TINT;
      const standing = drawing.rotor && !this.rotorsTurn ? drawing.rotor.still : drawing.faces;
      const context = block ? block.faces : grey ? (drawing.grey ??= greyContext(drawing.rotor?.still ?? drawing.faces)) : standing;
      if (entry.body.context !== context) entry.body.context = context;
      // By itself: a low block is the same drawing with and without a data view.
      entry.body.tint = grey ? NO_DATA_COLOR : 0xffffff;
      // Seen from another side, another tile of it comes first.
      entry.anchor = structure.anchor;
      const { x, y } = structure.anchor;
      const screen = tileToScreenWithHeight(structure.anchor, terrain.getRenderHeight(x, y));
      entry.body.position.set(screen.x, screen.y);
      entry.shadow.position.set(screen.x, screen.y);
      // A park is ground, so its own trees and benches stand on it. What rises over one behind it is drawn after that one.
      entry.body.zIndex = structure.type === 'park' ? SHADOW_Z + 1 + (x + y) * 1e-4 : depth.zIndexAt(x, y);
      if (entry.rotor && drawing.rotor) {
        entry.rotor.visible = this.rotorsTurn && context === drawing.faces;
        entry.rotor.position.set(screen.x + drawing.rotor.hub.x, screen.y + drawing.rotor.hub.y);
        entry.rotor.zIndex = entry.body.zIndex;
      }
    }

    for (const [id, entry] of this.byId) {
      if (visibleIds.has(id)) continue;
      if (this.isChanged(entry)) this.construction.demolish(siteOf(entry));
      this.construction.forget(entry.resize);
      destroyEntry(entry);
      this.byId.delete(id);
    }
    this.changed.clear();
    if (isChanged) this.forgetParks();
    this.construction.build(placed.map((entry) => ({ site: siteOf(entry), before: [], resize: entry.resize })));
  }

  private drawing(structure: Placed, place: Place): Drawing {
    const key = drawingKey(structure, place);
    let drawing = this.drawings.get(key);
    if (drawing === undefined) this.drawings.set(key, (drawing = draw(structure.type, variantOf(structure, place), place)));
    return drawing;
  }

  /** A tile of a park has hundreds of looks, and every step of a drag shows some that nobody builds: those that are nowhere to be seen go. */
  private forgetParks(): void {
    const used = new Set([...this.byId.values()].map(({ drawing }) => drawing));
    for (const [key, drawing] of this.drawings) {
      if (!key.startsWith('park:') || used.has(drawing) || this.ghosts.has(drawing)) continue;
      destroyDrawing(drawing);
      this.drawings.delete(key);
    }
  }

  /** The drawing of a structure that a tool would build, without lamps: it stands nowhere yet. `refused`: in the red of the preview. */
  ghostFaces(ghost: Ghost, low: boolean, refused: boolean): GraphicsContext {
    const drawing = this.drawing(ghost, ghost.place);
    this.ghosts.add(drawing);
    const block = low && ghost.type !== 'park' ? (drawing.block ??= blockOf(ghost.type)) : null;
    if (!refused) return block?.faces ?? (drawing.unlit ??= unlitContext(drawing.rotor?.still ?? drawing.faces));
    return ((block ?? drawing).refused ??= greyContext(block?.faces ?? drawing.rotor?.still ?? drawing.faces, REJECT_COLOR));
  }

  /** Parks that a preview shows as they will be, until it is called without them. At once, or for one frame both would be seen, or none. */
  hide(ids: ReadonlySet<number>): void {
    this.ghosts.clear();
    this.hidden = ids;
    for (const [id, { body }] of this.byId) body.visible = !ids.has(id);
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
