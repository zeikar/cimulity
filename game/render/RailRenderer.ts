/**
 * Draws the viaducts: per road layer (see depthOrder.ts) one drawing of the pillars, which cars pass, and one of the decks
 * above them; per gatehouse one beside its station; and one of all shadows on the ground.
 *
 * The draw order changes with every tick that changes a tile, mostly without any effect here, so it is compared first.
 */

import { Graphics, GraphicsContext, type Container } from 'pixi.js';
import { centralStations } from '../core/downtown';
import { railLines } from '../core/railway';
import { TileType } from '../core/Tile';
import { coreOf, turnOf, type CityView } from './cityView';
import type { TileCoord } from '../types/coordinates';
import { silhouetteOf, type DrawnDeck, type PickTarget, type Silhouette } from './buildingPick';
import { LOW_VIEWS, type DataView } from './dataView';
import { NO_DATA_COLOR } from './dataViewColors';
import type { DepthOrder } from './depthOrder';
import { trainRun, type TrainRun } from './life/trainRun';
import {
  deckShapes, gateShapes, hasPillar, layTrack, middleLine, pillarShapes, plainDeckShapes, pierShapes, platformShapes, snowShapes, trackShadow, turnedTrack, type Gate,
} from './railGeometry';
import type { Shape } from './visuals/polygon/buildingKit';
import { SHADOW_ALPHA, SHADOW_COLOR } from './visuals/style/tone';
import { SHADOW_Z, greyContext, paintFaces } from './visuals/polygon/paintKit';

/** From the place of the cars of a layer. */
const PILLARS = -0.1;
const DECKS = 0.1;
/** The colours of a data view must stay readable below a deck. */
const VIEW_ALPHA = 0.4;

export class RailRenderer {
  private drawn: Graphics[] = [];
  private gates: { gate: Gate; body: Graphics }[] = [];
  /** The decks and gatehouses for picking, back to front. */
  private picks: { silhouette: Silhouette; tile: TileCoord; body: Graphics }[] = [];
  private decks: DrawnDeck[] = [];
  private runs: TrainRun[] = [];
  private depthRevision = -1;
  private railRevision = -1;
  private view: DataView = 'none';
  private low = false;
  /** Everything that the drawings depend on. */
  private key = '';

  constructor(private readonly buildingContainer: Container) {}

  /** The lines that have a train. */
  getRuns(): readonly TrainRun[] {
    return this.runs;
  }

  /** What is drawn now, for picking. A gatehouse stands for its station. */
  *pickTargets(world: CityView): Generator<PickTarget> {
    // From the front, because the decks of a layer have one place in the draw order.
    for (const { silhouette, tile, body } of [...this.picks].reverse()) {
      // A track bulldozed since the last frame is still drawn, but gone.
      const stands = world.getRails().has(tile.x, tile.y) || world.getStructureMap().getStructureAt(tile.x, tile.y) !== null;
      if (stands) yield { silhouette, at: body.position, z: body.zIndex, tile };
    }
  }

  /** The decks that are still drawn although their track is gone: until the next frame, those that an action just took. */
  goneDecks(world: CityView): DrawnDeck[] {
    return this.decks.filter(({ tile }) => !world.getRails().has(tile.x, tile.y));
  }

  /** Call it once the draw order of the frame is known. */
  render(world: CityView, depth: DepthOrder, view: DataView, low = LOW_VIEWS.has(view)): void {
    const core = coreOf(world);
    const rails = core.getRails();
    if (depth.revision === this.depthRevision && rails.revision === this.railRevision && view === this.view && low === this.low) return;
    this.depthRevision = depth.revision;
    this.railRevision = rails.revision;
    this.view = view;
    this.low = low;
    const viewing = view !== 'none';

    const isRoad = (x: number, y: number) => world.getMap().getTile(x, y)?.type === TileType.ROAD;
    const lines = railLines(rails, centralStations(core.getStructureMap().iterStructures()));
    // Laid in core and turned after that: a line begins at the same end from every side, or its train would jump.
    const tracks = lines.map((line) => turnedTrack(layTrack(line, rails.width, core.getTerrain()), turnOf(world)));
    // From the back of the map to the front, because the decks of a layer share a drawing.
    const pieces = tracks.flatMap(({ tiles, platforms }) => tiles.map((tile) => ({
      tile,
      platforms: platforms.filter((platform) => platform.tile === tile),
      layer: depth.layerAt(tile.x, tile.y),
      pillar: hasPillar(tile, isRoad),
    }))).sort((a, b) => a.tile.x + a.tile.y - b.tile.x - b.tile.y);

    const key = JSON.stringify([
      rails.revision, world.getTerrainRevision(), view, low,
      lines.map(({ stops }) => stops.map(({ station, at }) => [station.id, at])),
      pieces.map(({ layer, pillar }) => [layer, pillar]),
    ]);
    if (key !== this.key) {
      this.clear();
      this.key = key;
      this.runs = tracks.map(trainRun).filter((run) => run !== null);

      const deck = viewing ? plainDeckShapes : deckShapes;
      for (const layer of new Set(pieces.map((piece) => piece.layer))) {
        const inLayer = pieces.filter((piece) => piece.layer === layer);
        const pillars = this.mount(inLayer.flatMap(({ tile, pillar }) => (pillar ? pillarShapes(tile) : [])), depth.roadZIndex(layer) + PILLARS);
        const decks = this.mount(
          inLayer.flatMap(({ tile, platforms }) => [...deck(tile), ...(viewing ? [] : snowShapes(tile)), ...platforms.flatMap((platform) => platformShapes(platform, !viewing))]),
          depth.roadZIndex(layer) + DECKS,
        );
        if (viewing) pillars.alpha = decks.alpha = VIEW_ALPHA;
        for (const { tile, platforms } of inLayer) {
          const shapes = [...deckShapes(tile), ...platforms.flatMap((platform) => platformShapes(platform, true))];
          const drawn = { silhouette: silhouetteOf(shapes), tile: { x: tile.x, y: tile.y } };
          this.picks.push({ ...drawn, body: decks });
          this.decks.push({ ...drawn, line: middleLine(tile) });
        }
      }
      for (const gate of tracks.flatMap((track) => track.gates)) {
        const body = this.mount(low ? pierShapes(gate, deck) : gateShapes(gate), 0);
        this.picks.push({ silhouette: silhouetteOf(low ? pierShapes(gate, deckShapes) : gateShapes(gate)), tile: { x: gate.x, y: gate.y }, body });
        // A gatehouse is grey like its station, the end of a track as clear as the track.
        if (viewing && low) body.alpha = VIEW_ALPHA;
        else if (viewing) body.tint = NO_DATA_COLOR;
        this.gates.push({ gate, body });
      }
      // It would darken the colours of a data view.
      if (!viewing && pieces.length > 0) {
        const shadow = new GraphicsContext();
        shadow.batchMode = 'batch';
        for (const { tile } of pieces) shadow.poly(trackShadow(tile).flatMap(({ x, y }) => [x, y]));
        this.add(shadow.fill({ color: SHADOW_COLOR, alpha: SHADOW_ALPHA }), SHADOW_Z);
      }
    }
    for (const { gate: { x, y, side }, body } of this.gates) {
      // The end of a track stands on the block, also on its far side.
      body.zIndex = depth.zIndexAt(x, y) + (low || side.dx + side.dy > 0 ? 0.1 : -0.1);
    }
  }

  private mount(shapes: Shape[], zIndex: number): Graphics {
    const faces = paintFaces({ shapes });
    if (this.view === 'none') return this.add(faces, zIndex);
    const grey = greyContext(faces);
    faces.destroy();
    return this.add(grey, zIndex);
  }

  private add(context: GraphicsContext, zIndex: number): Graphics {
    const graphics = new Graphics(context);
    graphics.zIndex = zIndex;
    this.buildingContainer.addChild(graphics);
    this.drawn.push(graphics);
    return graphics;
  }

  private clear(): void {
    for (const graphics of this.drawn) graphics.destroy({ context: true });
    this.drawn = [];
    this.gates = [];
    this.picks = [];
    this.decks = [];
  }

  destroy(): void {
    this.clear();
    // buildingContainer is owned by PixiApp.
  }
}
