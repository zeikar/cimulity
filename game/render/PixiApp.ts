/**
 * PixiJS Application wrapper with lifecycle management
 * Handles initialization, cleanup, and React integration
 */

import { Application, ColorMatrixFilter, Container, Graphics, Rectangle, UPDATE_PRIORITY, type Batcher, type ColorMatrix, type WebGLRenderer } from 'pixi.js';
import { Camera, type CameraConstraints } from './Camera';
import { TileRenderer, buildPixiAppRegistry } from './TileRenderer';
import { StopRenderer } from './StopRenderer';
import { busStopShapes } from './busStopShapes';
import { entranceShapes } from './subwayShapes';
import { DistrictLight } from './DistrictLight';
import { farAt } from './districtPixels';
import { BuildingOutline, type Drawn } from './BuildingOutline';
import { HOVER_COLOR, SELECTED_COLOR, SelectionRenderer } from './SelectionRenderer';
import { GhostRenderer } from './GhostRenderer';
import { ReachRenderer } from './ReachRenderer';
import { TunnelRenderer, type TunnelPlan } from './TunnelRenderer';
import { UtilityStatusOverlay } from './overlays/UtilityStatusOverlay';
import { DataViewOverlay } from './overlays/DataViewOverlay';
import { LOW_VIEWS, type DataView } from './dataView';
import { BuildingColors, GROUND_MATRIX, NO_DATA_COLOR, greyGround } from './dataViewColors';
import { StructureRenderer } from './StructureRenderer';
import { BridgeRenderer } from './BridgeRenderer';
import { JettyRenderer } from './JettyRenderer';
import { BeachRenderer } from './BeachRenderer';
import type { BeachScene } from './beachShapes';
import { RailRenderer } from './RailRenderer';
import { DecorationRenderer } from './DecorationRenderer';
import { FADE_ZOOM, LifeRenderer, PACE } from './life/LifeRenderer';
import { Construction } from './life/construction';
import { ScaffoldRenderer } from './life/ScaffoldRenderer';
import { WATER_FRAMES, WATER_FRAME_SECONDS } from './life/waterFrames';
import type { View } from './life/carTraffic';
import { GridRenderer } from './GridRenderer';
import type { GridGround } from './gridLines';
import { MapEdgeRenderer } from './MapEdgeRenderer';
import { Backdrop } from './Backdrop';
import { cloudDrift } from './cloudField';
import { BACKGROUND_COLOR } from './visuals/palette';
import { NOON, backdropAt, daylightAt, inWeather, mixColor, onPaper, sheenOf, type Daylight } from './visuals/style/daylight';
import { SUMMER, onSnow, shareOf, snowfallOf } from './visuals/style/seasons';
import { showDaylight } from './visuals/polygon/lightPicture';
import { loadSeason } from './visuals/polygon/seasonPictures';
import { DayClock, type Phase } from './dayClock';
import { SeasonClock, seasonAt } from './seasonClock';
import { SeasonPainter } from './SeasonPainter';
import { Downfall, RAIN, SNOW } from './life/Downfall';
import { Rings } from './life/Rings';
import { FeastRenderer } from './life/FeastRenderer';
import type { Feast } from './life/feast';
import { FogBanks } from './FogBanks';
import { WeatherClock, snowShare } from './weatherClock';
import { StreetGlow } from './StreetGlow';
import { IceMarks } from './IceMarks';
import { WaterDepth } from './waterDepth';
import { WaterLight } from './WaterLight';
import { WetStreets } from './WetStreets';
import type { Daytime, SeasonChoice } from '../storedChoice';
import type { Rect } from '../core/buildingFootprint';
import { changePlaces, railSideOf } from '../core/changes';
import { centralStations } from '../core/downtown';
import { tileCornerHeights } from './terrain/tileCornerHeights';
import { keepOnMap, centerOffset } from './cameraConstraints';
import { ISO_CONFIG, screenToTileRaw, tileToScreen, tileToScreenWithHeight } from './IsoTransform';
import { groundAt, seenFrom, surfaceOf, type BuildingView, type CityView } from './cityView';
import { addTurns, Turn, type Direction } from './turn';
import { startTile } from './startTile';
import { covers, frontmostAt, type DrawnDeck } from './buildingPick';
import { SeeThrough, pointsToSee, type FadeTarget } from './seeThrough';
import type { DepthOrder } from './depthOrder';
import { visibleTileBounds, type VisibleTileBounds } from './viewportCulling';
import { preloadFaceTextures, repaintPictures, showOwnLights, showWaterFrame } from './visuals/polygon/faceTexture';
import { ELEVATION_HEIGHT } from '../core/Terrain';
import { structureFootprintSize } from '../core/StructureMap';
import type { World } from '../core/World';
import type { Reach } from '../core/reach';
import type { TileCoord, ScreenCoord } from '../types/coordinates';

export { isWebGLSupported } from 'pixi.js';

/** The place in the middle of the window as if at sea level, in tiles of core counted from where the city began, so that new land does not move it; the zoom, and the side the map is seen from. */
export interface CameraView {
  x: number;
  y: number;
  zoom: number;
  direction: Direction;
}

/** Ground that a turn goes round: a point of core in tiles, its height in px, and where it is in the window. */
interface PlaceToKeep {
  place: ScreenCoord;
  lift: number;
  at: ScreenCoord;
}

export interface PixiAppCallbacks {
  onTileHover: (tile: TileCoord | null) => void;
  onTileClick: (tile: TileCoord) => void;
  onFpsUpdate: (fps: number) => void;
  onCameraUpdate: (x: number, y: number, zoom: number) => void;
  /** Speed of the game now, 0 while it is paused. */
  gameSpeed: () => number;
  /** A tower became see-through or solid, so a still pointer may point at something else. Not in the frame of onTurn or onLow. */
  onSeeThrough: () => void;
  /** The map was turned, and the new picture is drawn: a still pointer points at something else. */
  onTurn: (direction: Direction) => void;
  /** All buildings became low or full again, by the player's choice or a data view, and are drawn so: as onTurn for a still pointer. */
  onLow: () => void;
  /** Another part of the day begins; also once at the start. */
  onPhase: (phase: Phase) => void;
  /** The light on the paper of signs and panels changes; also once at the start. */
  onPaperLight: (light: number) => void;
  /** Somebody else, or nobody, shows on the beach tile that is selected. */
  onBeachScene: (scene: BeachScene | null) => void;
  /** The browser took the graphics context away and does not give it back: the picture stands still for good. */
  onContextLost: () => void;
}

/**
 * How long a frame may draw what came into view. Every frame that draws some has all of it packed for the card again, so many
 * short ones would take much longer until the picture is complete.
 */
const PORTION_MS = 40;

/** How long the picture before a turn takes to fade. */
const TURN_FADE_MS = 150;

/** The way to new land: seconds in which the player finds the place where they were, seconds of the way itself, and tiles from every edge of the land to where it ends at least. In a small window or close up they are fewer: the land begins no farther from the middle than this share of the way to the edge of the window, so that the city stays in view. */
const [GLIDE_WAIT, GLIDE_SECONDS, GLIDE_INTO, GLIDE_IN_VIEW] = [0.8, 2, 12, 0.4];

/** Seconds that the map has to stand still before the buildings out of view are painted, and how long a frame may do that. */
const STILL_FOR = 0.5;
const PREPARE_MS = 3;

/** Of the weather in the light. */
const WEATHER_STEPS = 16;
/** Puddles are bluer than the horizon until the lamps are on, by a low sun too: gold on brown asphalt would be mud. */
const PUDDLE_SKY = 0x8ed4f8;

/** Of the picture for the home screen, which shows it at half that size or a little more. In a quality that makes 50 to 60 KB. */
const PICTURE = { width: 480, height: 320, quality: 0.75 } as const;

/** Seconds. After a reset of its graphics process a browser gives the context back in one or two. */
const LONGEST_WITHOUT_CONTEXT = 5;

const NO_PLACES: readonly Rect[] = [];

export class PixiApp {
  private app: Application | null = null;
  private camera: Camera | null = null;
  private tileRenderer: TileRenderer | null = null;
  private selectionRenderer: SelectionRenderer | null = null;
  private ghostRenderer: GhostRenderer | null = null;
  private hoverOutline: BuildingOutline | null = null;
  private selectedOutline: BuildingOutline | null = null;
  private hoverTile: TileCoord | null = null;
  private selectedTile: TileCoord | null = null;
  private beachScene: BeachScene | null = null;
  private toolTile: TileCoord | null = null;
  private sightTiles: ReadonlyArray<TileCoord> = [];
  private marksStops = false;
  /** Where people can change to a bus. */
  private places: { key: string; at: readonly Rect[] } = { key: '', at: NO_PLACES };
  /** Where the pointer last picked, in world px. */
  private pointedAt: ScreenCoord | null = null;
  private readonly seeThrough = new SeeThrough();
  private utilityOverlay: UtilityStatusOverlay | null = null;
  private structureRenderer: StructureRenderer | null = null;
  private bridgeRenderer: BridgeRenderer | null = null;
  private jettyRenderer: JettyRenderer | null = null;
  private beachRenderer: BeachRenderer | null = null;
  private railRenderer: RailRenderer | null = null;
  /** Of the bus stops and of the subway. */
  private stopRenderers: StopRenderer[] = [];
  private decorationRenderer: DecorationRenderer | null = null;
  private lifeRenderer: LifeRenderer | null = null;
  private scaffoldRenderer: ScaffoldRenderer | null = null;
  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  private dataViewOverlay: DataViewOverlay | null = null;
  private readonly buildingColors = new BuildingColors();
  /** Takes the colour out of the ground while a data view is on. */
  private groundFilter: ColorMatrixFilter | null = null;
  private gridRenderer: GridRenderer | null = null;
  private mapEdgeRenderer: MapEdgeRenderer | null = null;
  private reachRenderer: ReachRenderer | null = null;
  private tunnelRenderer: TunnelRenderer | null = null;
  /** Holds the terrain and the map edge. */
  private groundContainer: Container | null = null;
  private terrainContainer: Container | null = null;
  private gridContainer: Container | null = null;
  private mapEdgeContainer: Container | null = null;
  private reachContainer: Container | null = null;
  private buildingContainer: Container | null = null;
  private dataViewContainer: Container | null = null;
  private overlayContainer: Container | null = null;
  private selectionContainer: Container | null = null;
  private dataView: DataView = 'none';
  /** The player's own choice; some data views draw low whatever it is. */
  private low = false;
  /** Frames since something in view was still to be drawn by `tileRenderer`. */
  private completeFor = Infinity;
  /** What the structures and all that comes after them draw: the last view that was complete, until the new one is. */
  private structureBounds: VisibleTileBounds | undefined;
  private drawnBounds: VisibleTileBounds | undefined;
  /** Seconds since the camera moved or something in view was still to be drawn. */
  private stillFor = 0;
  private lastView = '';
  /** Whether the last frame drew low. */
  private drawnLow = false;
  private readonly clock = new DayClock();
  private phase: Phase | null = null;
  private backdrop: Backdrop | null = null;
  private streetGlow: StreetGlow | null = null;
  /** All that the light on raised lots follows, as it was shown. */
  private lotLight = '';
  private districtLight: DistrictLight | null = null;
  private waterLight: WaterLight | null = null;
  private readonly waterDepth = new WaterDepth();
  private iceMarks: IceMarks | null = null;
  private readonly year = new SeasonClock();
  private seasonPainter: SeasonPainter | null = null;
  private feastRenderer: FeastRenderer | null = null;
  private snowfall: Downfall | null = null;
  private rainfall: Downfall | null = null;
  private rings: Rings | null = null;
  private wetStreets: WetStreets | null = null;
  private fogBanks: FogBanks | null = null;
  private readonly weather = new WeatherClock();
  /** What the last frame drew of it in the light, in steps too small to be seen: each one paints as much as a step of a dusk. */
  private drawnWeather = { cloud: 0, fog: 0, wet: 0 };
  /** 0..1: with a tool in hand rain and fog are thin, so that the player sees what they build. */
  private clear = 0;
  private isBuilding = false;
  /** Whether the last frame drew a data view. */
  private wasViewing = false;
  /** The light of the last frame. */
  private light: Daylight = NOON;
  private paperLight: number | null = null;
  /** What it was, in words; empty if all of it has to be shown again. */
  private drawnLight = '';
  /** The city itself. Every tile that comes in or goes out of this class is one of its tiles. */
  private world: World;
  private turn: Turn;
  /** What is drawn: the city from the side `turn` says. */
  private city: CityView;
  /** Quarter turns asked for since the last frame. A turn waits for the frame that draws it, or what is picked in between would belong to neither picture. */
  private quarters = 0;
  /** A copy of the last picture before a turn, over the canvas until the one from the new side is complete. */
  private oldPicture: HTMLCanvasElement | null = null;
  /** What the last turn went round. Good while neither the camera nor the marked or selected tile changes, so that four turns lead back exactly. */
  private pivot: (PlaceToKeep & { selected: TileCoord | null; view: CameraView }) | null = null;
  /** The way of the map to a place, in px of the picture, how long it has gone on, and the view it has led to so far; null while none is under way. */
  private glide: { from: ScreenCoord; to: ScreenCoord; seconds: number; view: string } | null = null;
  /** Tiles changed since the last frame. */
  private changedTiles: TileCoord[] = [];
  private construction: Construction | null = null;
  private callbacks: PixiAppCallbacks;
  private fpsUpdateInterval: number = 0;
  /** Seconds the graphics context has been gone while the page is in view. */
  private withoutContext = 0;
  /** Seconds the water has moved. */
  private waterClock = 0;
  /** Cells of their grid that the clouds have drifted. */
  private cloudsDrifted = 0;
  private abandoned = false;

  constructor(world: World, callbacks: PixiAppCallbacks) {
    this.world = world;
    this.turn = new Turn(0, world.getMap().getWidth(), world.getMap().getHeight(), world.getOrigin());
    this.city = world;
    this.callbacks = callbacks;
  }

  /**
   * Initialize PixiJS application
   * Safe for React StrictMode (idempotent)
   */
  async init(container: HTMLElement, width: number, height: number): Promise<void> {
    if (this.app) {
      console.warn('PixiApp already initialized');
      return;
    }

    // Create PixiJS app with auto-detected renderer. Pixi creates and owns
    // its own canvas (a fresh WebGL context every init) — React only owns
    // the container, so HMR/Fast Refresh re-init is clean.
    const app = new Application();
    await app.init({
      width,
      height,
      backgroundColor: BACKGROUND_COLOR,
      antialias: true,
      autoStart: true,
      autoDensity: true,
      resolution: window.devicePixelRatio || 1,
    });
    // Only now: destroy() throws on an Application whose init() failed.
    this.app = app;

    // Without a context Pixi throws as soon as it needs a new program, as for a data view, and after that no frame ever follows.
    this.app.canvas.addEventListener('webglcontextlost', () => this.app?.stop());
    this.app.renderer.runners.contextChange.add({ contextChange: () => {
      // What the card and the canvases held is gone, as on a phone after a while in the background: the next frame paints the season and the light again.
      // Pixi forgets what was bound to the first 16 slots only: on a card with more it would draw black for a picture that lay in a later one.
      (this.app?.renderer as WebGLRenderer).texture.resetState();
      repaintPictures();
      this.seasonPainter?.repaint();
      this.drawnLight = '';
      // Also if a frame came between the loss and its event, and threw.
      this.app?.stop();
      this.app?.start();
    } });

    const registry = buildPixiAppRegistry();

    // Setup camera with constraints based on map size
    const { screen } = this.app;
    const constraints: CameraConstraints = {
      minZoom: 0.25,
      maxZoom: 2,
      clampPosition: (at, zoom) => keepOnMap(at, zoom, this.turn.width, this.turn.height, screen.width, screen.height),
    };

    this.camera = new Camera(this.app.stage, constraints);

    // Create explicit layer containers in draw order: backdrop → ground (terrain → map edge) → street glow → light on the water → rings → wet streets → data view → grid → reach → building → light from afar → feast → rain → snow → selection → tunnels → overlay.
    // addChild order enforces z-layering; no zIndex tricks needed for cross-layer ordering.
    // A tint on a render group is one number for the card; on any other container it is packed into every point of it.
    this.groundContainer = new Container({ isRenderGroup: true });
    // The whole stage, and not measured in every frame.
    this.groundContainer.filterArea = new Rectangle(-1e5, -1e5, 2e5, 2e5);
    this.groundFilter = new ColorMatrixFilter({ resolution: 'inherit' });
    this.groundFilter.matrix = GROUND_MATRIX as ColorMatrix;

    this.terrainContainer = new Container();
    // Elevation-aware iso depth sort: higher cells (and their south/east walls)
    // must draw after lower neighbors. See DiamondTileVisual.computeTerrainZIndex.
    this.terrainContainer.sortableChildren = true;

    this.gridContainer = new Container();
    this.mapEdgeContainer = new Container();
    this.reachContainer = new Container();

    // On its own, or a tile that comes into view would have everything packed again.
    this.buildingContainer = new Container({ isRenderGroup: true });
    this.buildingContainer.sortableChildren = true; // buildings sort within their own layer

    // Above the ground, which has lost its colours, and below everything built: no wall takes the colour of a road.
    this.dataViewContainer = new Container();
    this.dataViewContainer.sortableChildren = true; // like the terrain, so that a hill hides the land behind it

    this.overlayContainer = new Container();
    this.overlayContainer.sortableChildren = false;

    this.selectionContainer = new Container();
    this.selectionContainer.sortableChildren = false;

    this.groundContainer.addChild(this.terrainContainer, this.mapEdgeContainer);
    this.iceMarks = new IceMarks(this.groundContainer);
    this.backdrop = new Backdrop(this.app.stage);
    // It is what shows while the pictures of the map are on their way. Drawn before the canvas is in the page, where it would be black without a picture.
    this.backdrop.showLight(backdropAt(daylightAt(this.clock.hour)));
    this.app.render();
    this.app.canvas.style.display = 'block';
    container.appendChild(this.app.canvas);
    this.app.stage.addChild(this.groundContainer);
    const glows = this.app.stage.addChild(new Container());
    this.streetGlow = new StreetGlow(glows);
    this.waterLight = new WaterLight(this.app.stage.addChild(new Container()));
    this.rings = new Rings(this.app.stage.addChild(new Container()));
    this.wetStreets = new WetStreets(this.app.stage.addChild(new Container()));
    this.app.stage.addChild(this.dataViewContainer);
    this.app.stage.addChild(this.gridContainer); // above the colours of Land value, which would hide it
    this.app.stage.addChild(this.reachContainer);
    this.app.stage.addChild(this.buildingContainer);
    this.districtLight = new DistrictLight(glows, this.app.stage.addChild(new Container()));
    this.feastRenderer = new FeastRenderer(this.app.stage.addChild(new Container()));
    // Below the previews, the badges and the warnings on roofs: no weather makes them harder to see.
    this.rainfall = new Downfall(this.app.stage.addChild(new Container()), RAIN);
    this.snowfall = new Downfall(this.app.stage.addChild(new Container()), SNOW);
    this.app.stage.addChild(this.selectionContainer);
    // Above it, or the tint of the tile in hand would colour the stop that it plans.
    this.tunnelRenderer = new TunnelRenderer(this.app.stage.addChild(new Container()));
    // Above it, or the building in a preview would hide the warnings on the roofs behind it.
    this.app.stage.addChild(this.overlayContainer);

    // Initialize renderers, each bound to its own container.
    const construction = (this.construction = new Construction());
    this.tileRenderer = new TileRenderer(this.terrainContainer, this.buildingContainer, registry, construction, (drawing) => this.triangulate(drawing));
    this.gridRenderer = new GridRenderer(this.gridContainer);
    this.mapEdgeRenderer = new MapEdgeRenderer(this.mapEdgeContainer);
    this.reachRenderer = new ReachRenderer(this.reachContainer, this.buildingContainer, this.selectionContainer);
    this.structureRenderer = new StructureRenderer(this.buildingContainer, construction);
    this.bridgeRenderer = new BridgeRenderer(this.buildingContainer);
    this.jettyRenderer = new JettyRenderer(this.buildingContainer);
    this.beachRenderer = new BeachRenderer(this.buildingContainer);
    this.railRenderer = new RailRenderer(this.buildingContainer);
    this.stopRenderers = [new StopRenderer(this.buildingContainer, 'getBusStops', busStopShapes), new StopRenderer(this.buildingContainer, 'getEntrances', entranceShapes)];
    this.lifeRenderer = new LifeRenderer(this.buildingContainer);
    this.fogBanks = new FogBanks(this.buildingContainer);
    this.scaffoldRenderer = new ScaffoldRenderer(this.buildingContainer);
    this.dataViewOverlay = new DataViewOverlay(this.dataViewContainer);
    this.utilityOverlay = new UtilityStatusOverlay(this.overlayContainer, this.buildingContainer, registry, this.structureRenderer, this.tileRenderer);
    this.selectionRenderer = new SelectionRenderer(this.selectionContainer);
    this.hoverOutline = new BuildingOutline(this.buildingContainer, HOVER_COLOR);
    this.selectedOutline = new BuildingOutline(this.buildingContainer, SELECTED_COLOR);

    // Before the first render, so no tile is drawn without its texture.
    const { from, to } = seasonAt(this.year.year);
    await Promise.all([preloadFaceTextures(), loadSeason(from), loadSeason(to)]);
    if (this.abandoned) return;
    this.decorationRenderer = new DecorationRenderer(this.buildingContainer, this.app.renderer);
    this.ghostRenderer = new GhostRenderer(this.selectionRenderer.ghostLayer, this.structureRenderer, this.decorationRenderer);
    this.smoothFilters(this.app.renderer.resolution);
    this.seasonPainter = new SeasonPainter(this.decorationRenderer, this.mapEdgeRenderer, this.gridRenderer);

    // Render initial frame
    this.centerOn(startTile(this.world));
    const visibleBounds = this.computeVisibleBounds();
    this.tileRenderer.render(this.city, visibleBounds, null, false, 1, 'none');
    this.structureBounds = this.drawnBounds = visibleBounds;
    const depth = this.tileRenderer.getDepthOrder();
    this.structureRenderer.render(this.city, depth, visibleBounds, 'none', false);
    if (this.decorationRenderer && this.world && visibleBounds) {
      this.decorationRenderer.render(this.city, depth, visibleBounds, false, 1);
    }
    this.renderDaylight(0);

    // Pixi marks only the stage as drawn. Without this it takes all that is in a group of its own for unused, and once a minute throws the city on the screen away.
    const groups = [this.groundContainer, this.buildingContainer];
    this.app.renderer.runners.prerender.add({ prerender: () => { for (const { renderGroup } of groups) renderGroup.gcTick = renderGroup.instructionSet.gcTick; } });

    // Setup render loop
    this.app.ticker.add(() => {
      // A window moved to a sharper screen keeps its size, so no resize event tells it. The change event of a resolution query can come late or never.
      if (this.app && this.app.renderer.resolution !== (window.devicePixelRatio || 1)) this.resize(this.app.screen.width, this.app.screen.height);
      this.takeTurn();
      this.stepGlide((this.app?.ticker.deltaMS ?? 0) / 1000);
      const turning = this.oldPicture !== null;
      const wantedBounds = this.computeVisibleBounds();
      const viewing = this.dataView !== 'none';
      const low = this.isLow();
      const lowChanged = low !== this.drawnLow;
      this.drawnLow = low;
      const changed = this.changedTiles.map((tile) => this.turn.tile(tile));
      this.changedTiles = [];
      this.tileRenderer?.markTilesChanged(changed);
      this.structureRenderer?.markTilesChanged(changed);
      if (this.app && this.camera) {
        // After a long gap, as in a tab that was hidden, half the city would rise at once.
        const live = this.app.ticker.elapsedMS < 1000;
        construction.step(this.app.ticker.deltaMS / 1000, live && !viewing && !low && !this.reducedMotion.matches && this.camera.getZoom() > FADE_ZOOM[0]);
      }
      const colorOf = this.buildingColors.of(this.dataView, this.world);
      if (this.groundContainer && this.groundFilter && viewing !== Boolean(this.groundContainer.filters?.length)) this.groundContainer.filters = viewing ? [this.groundFilter] : [];
      this.renderDaylight((this.app?.ticker.deltaMS ?? 0) / 1000);
      const winter = shareOf('winter', this.seasonPainter?.shown ?? SUMMER);
      this.waterDepth.render(this.city, this.light.water, sheenOf(this.light), winter);
      if (this.tileRenderer && this.world) {
        const reached = this.reachRenderer?.tints();
        const tintOf = viewing ? (building: BuildingView) => colorOf(building) ?? NO_DATA_COLOR : reached;
        this.tileRenderer.render(this.city, wantedBounds, tintOf, low, this.camera?.getZoom(), this.dataView, {
          until: performance.now() + PORTION_MS, window: this.view(), isHidden: turning,
        });
      }
      // Where the ground and the zone buildings took more than a frame, the others follow in the next two.
      this.completeFor = this.tileRenderer?.isWaiting() ? 0 : this.completeFor + 1;
      // Under the old picture each step of a turn has a frame of its own, and one of them draws the canvas, or the last frame would have to pack the whole city for the card.
      if (turning && this.completeFor < 2) return;
      if (this.completeFor > 1) this.structureBounds = wantedBounds;
      if (this.camera && this.app) {
        if (!viewing && !this.reducedMotion.matches && this.callbacks.gameSpeed() > 0) this.cloudsDrifted += cloudDrift(this.app.ticker.deltaMS / 1000, this.app.screen);
        const shown = this.seasonPainter?.shown ?? SUMMER;
        this.backdrop?.render(this.view(), this.turn.width, this.turn.height, this.app.screen, this.app.renderer.resolution, this.cloudsDrifted, Math.max(this.weather.cloud, snowfallOf(shown)));
        this.gridRenderer?.render(this.city, depth.revision, this.camera.getZoom() * this.app.renderer.resolution);
      }
      this.mapEdgeRenderer?.render(this.city);
      this.iceMarks?.render(this.city, depth.revision, winter);
      if (this.camera) this.reachRenderer?.render(surfaceOf(this.city), this.city.getTerrainRevision() + depth.revision, 1 / Math.min(1, this.camera.getZoom()), this.turn, this.dataView);
      if (this.structureRenderer && this.world) {
        const turns = !viewing && !this.reducedMotion.matches && this.camera && this.camera.getZoom() > FADE_ZOOM[0];
        this.structureRenderer.turnRotors(turns ? ((this.app?.ticker.deltaMS ?? 0) / 1000) * PACE[this.callbacks.gameSpeed()] : null);
        this.structureRenderer.render(this.city, depth, this.structureBounds, this.dataView, low);
      }
      if (this.completeFor > 2) this.drawnBounds = wantedBounds;
      const visibleBounds = this.drawnBounds;
      this.bridgeRenderer?.render(this.tileRenderer?.getSpans() ?? [], this.turn, depth, viewing);
      this.jettyRenderer?.render(this.city, depth, viewing, winter);
      const planned = this.selectionRenderer?.getDragPreview();
      this.beachRenderer?.render(this.city, depth, viewing, { hour: this.clock.hour, summer: shareOf('summer', this.seasonPainter?.shown ?? SUMMER), winter, rain: this.weather.falling },
        planned ? [...planned.standardTiles, ...planned.rejectedTiles, ...planned.affectedFootprintTiles] : []);
      const beachScene = (this.selectedTile && this.beachRenderer?.sceneAt(this.selectedTile)) ?? null;
      if (beachScene !== this.beachScene) this.callbacks.onBeachScene((this.beachScene = beachScene));
      this.railRenderer?.render(this.city, depth, this.dataView, low);
      for (const stops of this.stopRenderers) stops.render(this.city, depth, viewing);
      if (turning && this.completeFor < 4) {
        if (this.completeFor === 3) this.app?.render();
        return;
      }
      // onTurn and onLow have the pointer picked again, and a press must not mean what is at its place now.
      if (this.renderSeeThrough() && !turning && !lowChanged) this.callbacks.onSeeThrough();
      this.scaffoldRenderer?.render(construction, depth);
      if (this.decorationRenderer && this.world && visibleBounds) {
        this.decorationRenderer.render(this.city, depth, visibleBounds, viewing, this.camera?.getZoom());
      }
      if (this.camera) {
        // Close up the lamps themselves are seen, and it is where the player builds: half as much from zoom 0.75.
        const near = Math.min(1, Math.max(0, (this.camera.getZoom() - 0.5) / 0.25));
        // And on wet asphalt, which mirrors more than it scatters.
        this.streetGlow?.render(this.city, depth.revision, this.light.street * (1 - near / 2) * (1 - 0.45 * this.drawnWeather.wet));
        const lotLight = `${this.drawnLight} ${depth.revision} ${near}`;
        if (lotLight !== this.lotLight) {
          this.lotLight = lotLight;
          this.tileRenderer?.showGroundLight(({ x, y }) => this.streetGlow!.tintOf(this.light.ground, y * this.turn.width + x));
        }
        // The colours of a data view and of low blocks are answers.
        const far = viewing || low ? 0 : farAt(this.camera.getZoom());
        this.districtLight?.render(this.city, depth.revision, far, this.light, winter, (this.app?.ticker.deltaMS ?? 0) / 1000);
      }
      // Low blocks have no windows. In the others the lamps come on later than in the streets, and so does their light on the water.
      this.waterLight?.render(this.city, depth.revision, low ? 0 : this.light.street ** 2);
      const still = viewing || this.reducedMotion.matches;
      this.renderWeather(depth, visibleBounds, viewing, low);
      // At one pace for all speeds of the game, too.
      if (this.app && this.camera) this.feastRenderer?.render(this.city, this.view(), this.callbacks.gameSpeed() === 0 ? 0 : this.app.ticker.deltaMS / 1000, !still, this.light, this.clock.phase === 'day');
      if (still) this.lifeRenderer?.hide();
      else if (visibleBounds && this.app) {
        const seconds = this.app.ticker.deltaMS / 1000;
        this.lifeRenderer?.render(this.city, depth, () => this.pickTargets(), visibleBounds, this.view(), seconds, this.callbacks.gameSpeed(), construction, this.railRenderer?.getRuns() ?? [], low, {
          hour: this.clock.hour, season: this.seasonPainter?.shown ?? SUMMER,
        }, this.structureRenderer?.parks);
        this.moveWater(seconds);
      }
      if (!viewing) this.dataViewOverlay?.clear();
      else if (visibleBounds) this.dataViewOverlay?.render(this.city, this.dataView, colorOf, visibleBounds);
      if (this.utilityOverlay && this.world) {
        this.utilityOverlay.render(this.city, depth, visibleBounds, construction, this.camera?.getZoom());
      }
      if (this.selectionRenderer && this.world && this.camera) {
        const lineScale = 1 / Math.min(1, this.camera.getZoom());
        this.renderMarks(this.selectionRenderer, lineScale);
        this.tunnelRenderer?.render(this.city, this.dataView === 'subway', low, lineScale, this.reducedMotion.matches ? 0 : (this.app!.ticker.deltaMS / 1000) * PACE[this.callbacks.gameSpeed()]);
        this.reachRenderer?.renderRims((id) => this.tileRenderer?.drawn(id) ?? null, lineScale, viewing);
        const surface = surfaceOf(this.city);
        this.selectionRenderer.refreshIfDirty(
          // Neither count goes back, and a turn changes the first by less than one, so their sum tells every change. A new bridge is one of the second.
          this.city.getTerrainRevision() + depth.revision,
          this.camera.getZoom(),
          (x, y) => tileCornerHeights(surface, x, y),
          this.turn,
        );
        this.ghostRenderer?.render(this.city, this.selectionRenderer.getDragPreview(), depth.revision, low, this.light.ground);
      }
      // So that a step back, or the way to another part of the city, finds them painted.
      const view = Object.values(this.getView()).join();
      this.stillFor = view === this.lastView && this.drawnBounds === wantedBounds ? this.stillFor + (this.app?.ticker.deltaMS ?? 0) / 1000 : 0;
      this.lastView = view;
      if (this.stillFor > STILL_FOR && this.tileRenderer?.prepare(this.city, performance.now() + PREPARE_MS)) this.structureRenderer?.prepare(this.city, performance.now() + PREPARE_MS);
      if (this.oldPicture) this.showTurned(this.oldPicture);
      if (lowChanged) this.callbacks.onLow();
    });

    // Setup FPS counter
    this.fpsUpdateInterval = window.setInterval(() => {
      if (this.app) {
        this.callbacks.onFpsUpdate(Math.round(this.app.ticker.FPS));
        // A browser may keep the context back while nobody looks, so only what the player waits counts.
        if (!(this.app.renderer as WebGLRenderer).context.isLost) this.withoutContext = 0;
        else if (!document.hidden && (this.withoutContext += 0.5) === LONGEST_WITHOUT_CONTEXT) this.callbacks.onContextLost();
      }
    }, 500);
  }

  /** Pixi would do it for all new drawings at once, in the frame that shows them. */
  private triangulate(drawn: Container): void {
    if (drawn instanceof Graphics) (this.app!.renderer as WebGLRenderer).graphicsContext.updateGpuContext(drawn.context);
    for (const child of drawn.children) this.triangulate(child);
  }

  /** Let the time of day and of the year pass and show the light and the season. Nothing is drawn again: a few pictures and the tint of the ground change. */
  private renderDaylight(seconds: number): void {
    const viewing = this.dataView !== 'none';
    // Nobody should come back from a data view to another time of day, or have missed the snow.
    const pace = PACE[this.callbacks.gameSpeed()];
    if (!viewing) {
      for (const clock of [this.clock, this.year]) clock.step(seconds, pace);
      this.weather.step(seconds, pace, this.clock.hour, seasonAt(this.year.year));
    }
    const { phase } = this.clock;
    if (phase !== this.phase) this.callbacks.onPhase((this.phase = phase));
    const painter = this.seasonPainter!;
    if (painter.show(viewing ? SUMMER : seasonAt(this.year.year), viewing || this.wasViewing || this.drawnLight === '')) this.drawnLight = '';
    this.wasViewing = viewing;
    const snow = shareOf('winter', painter.shown ?? SUMMER);
    // The colours of a data view are data.
    const fair = { cloud: 0, fog: 0, wet: 0 };
    const weather = (this.drawnWeather = viewing ? fair : this.weatherInSteps());
    const light = viewing ? NOON : onSnow(inWeather(daylightAt(this.clock.hour), weather), snow);
    const drawnLight = `${viewing} ${weather.cloud} ${Object.values(light).join()}`;
    if (drawnLight === this.drawnLight) return;
    if (this.drawnLight === '' || light.ground !== this.light.ground || light.built !== this.light.built || light.street !== this.light.street) {
      this.decorationRenderer!.showDaylight(light);
      this.lifeRenderer!.showDaylight(light, snow);
    }
    this.drawnLight = drawnLight;
    this.light = light;
    showDaylight(light);
    showOwnLights(light);
    this.mapEdgeRenderer!.showLight(light);
    this.groundContainer!.tint = light.ground;
    const paper = onPaper(light);
    if (paper !== this.paperLight) {
      this.paperLight = paper;
      this.utilityOverlay!.showLight(paper);
      this.callbacks.onPaperLight(paper);
    }
    this.backdrop!.showLight(backdropAt(light, weather.cloud), viewing ? greyGround : undefined);
  }

  /** Snow in winter falls out of a bright sky, and lies on dry streets, also when the player has chosen a winter after a shower. */
  private weatherInSteps(): { cloud: number; fog: number; wet: number } {
    const { cloud, fog, wet } = this.weather;
    const rainy = 1 - snowShare(this.seasonPainter!.shown ?? SUMMER);
    const step = (share: number) => Math.round(share * WEATHER_STEPS) / WEATHER_STEPS;
    return { cloud: step(cloud * rainy), fog: step(fog), wet: step(wet * rainy) };
  }

  /** None in a data view. With reduced motion nothing falls, trembles or drifts. At one pace for all speeds of the game. */
  private renderWeather(depth: DepthOrder, bounds: VisibleTileBounds | undefined, viewing: boolean, low: boolean): void {
    const still = viewing || this.reducedMotion.matches;
    const { falling, fog, wet } = this.weather;
    const snowy = snowShare(this.seasonPainter!.shown ?? SUMMER);
    const { light } = this;
    const frame = this.app!.ticker.deltaMS / 1000;
    const seconds = still || this.callbacks.gameSpeed() === 0 ? 0 : frame;
    // At once enough to see, and back more slowly.
    this.clear = Math.min(1, Math.max(0, this.clear + (this.isBuilding ? frame / 0.4 : -frame / 2)));
    const thin = 1 - 0.7 * this.clear;
    const rain = still ? 0 : falling * (1 - snowy);
    const view = this.view();
    const paler = (share: number) => mixColor(light.ground, 0xffffff, share);
    this.rainfall!.render(rain * thin, view, seconds, paler(0.6));
    this.rings!.render(this.city, view.zoom > FADE_ZOOM[1] ? rain : 0, view, seconds, paler(0.35));
    const sky = mixColor(backdropAt(light).top, PUDDLE_SKY, 0.85 * (1 - light.street));
    this.wetStreets!.render(this.city, depth.revision, { wet: viewing ? 0 : wet * (1 - snowy), falling: rain, street: light.street, sky, low, zoom: view.zoom }, seconds);
    if (bounds) this.fogBanks!.render(this.city, depth, bounds.terrain, viewing ? 0 : fog * thin * (low ? 0.5 : 1), seconds, paler(0.55));
    // A choice can run back through a passage, and no snow falls while it melts. A shower of winter is a light one.
    const snow = still || this.year.isBack ? 0 : Math.max(snowfallOf(this.seasonPainter!.shown ?? SUMMER), 0.6 * falling * snowy * thin);
    this.snowfall!.render(snow, view, seconds, paler(0.45));
  }

  /** At one pace for all speeds of the game: faster it would be restless. Far out it stands still, like all that moves in the city. */
  private moveWater(seconds: number): void {
    if (this.callbacks.gameSpeed() === 0 || this.camera!.getZoom() <= FADE_ZOOM[0]) return;
    this.waterClock += seconds;
    showWaterFrame(Math.floor(this.waterClock / WATER_FRAME_SECONDS) % WATER_FRAMES);
  }

  /** Turn the map by quarters, clockwise on the screen, round what is marked or selected or else the middle of the window. The next frame shows it. */
  turnBy(quarters: number): void {
    this.quarters += quarters;
  }

  /** Turn the map back to its first side. However often it is asked for before the next frame, it leads there. */
  turnBack(): void {
    this.quarters = -this.turn.direction;
  }

  /** Turns the city, but not yet the picture: until all of it is drawn from the new side, the player sees the old one. Another turn before that starts anew from here. */
  private takeTurn(): void {
    const direction = addTurns(this.turn.direction, this.quarters);
    this.quarters = 0;
    if (direction === this.turn.direction) return;
    this.oldPicture ??= this.copyPicture();
    const now = this.getView();
    // The marks of `Show` are the newer of the two: a click on the map clears them.
    const marked = this.selectionRenderer?.getMarked() ?? [];
    const selected = marked[0] ?? this.selectedTile;
    const old = this.pivot;
    const same = old !== null && old.view.x === now.x && old.view.y === now.y && old.view.zoom === now.zoom
      && old.selected?.x === selected?.x && old.selected?.y === selected?.y;
    const { place, lift, at } = same ? old : this.placeToKeep(selected, marked.at(-1));
    this.seeFrom(direction);
    const there = this.inWindow(place, lift);
    this.camera!.pan(at.x - there.x, at.y - there.y);
    this.notifyCameraUpdate();
    this.pivot = { place, lift, at, selected, view: this.getView() };
  }

  /** Lays a copy of the picture over the canvas, on which nothing is drawn from now on by itself. */
  private copyPicture(): HTMLCanvasElement {
    const app = this.app!;
    // A canvas can only be read in the task that drew it.
    app.render();
    app.ticker.remove(app.render, app);
    const { width, height } = app.canvas;
    const copy = Object.assign(document.createElement('canvas'), { width, height });
    copy.getContext('2d')!.drawImage(app.canvas, 0, 0);
    Object.assign(copy.style, { position: 'absolute', left: '0', top: '0', width: `${app.screen.width}px`, height: `${app.screen.height}px`, pointerEvents: 'none' });
    app.canvas.after(copy);
    return copy;
  }

  /** The city is drawn from the new side: the old picture goes. */
  private showTurned(old: HTMLCanvasElement): void {
    this.oldPicture = null;
    this.app!.ticker.add(this.app!.render, this.app!, UPDATE_PRIORITY.LOW);
    const fade = old.animate({ opacity: [1, 0] }, { duration: this.reducedMotion.matches ? 0 : TURN_FADE_MS, fill: 'forwards' });
    fade.onfinish = () => old.remove();
    this.callbacks.onTurn(this.turn.direction);
  }

  /** The middle of the ground from `selected` to `last`, or of what stands on `selected`, if it is inside the window, else the ground in the middle of the window. */
  private placeToKeep(selected: TileCoord | null, last?: TileCoord): PlaceToKeep {
    const { width, height } = this.app!.screen;
    const surface = surfaceOf(this.world);
    if (selected !== null) {
      const structure = this.world.getStructureMap().getStructureAt(selected.x, selected.y);
      const { x, y, w, h } = this.world.getMap().getBuildings().getBuildingAt(selected.x, selected.y)?.structureRect
        ?? (structure ? { ...structure.anchor, ...structureFootprintSize(structure.type) } : { ...selected, w: 1, h: 1 });
      const { place, lift } = last ? this.middleOf(selected, last) : this.middleOf({ x, y }, { x: x + w - 1, y: y + h - 1 });
      const at = this.inWindow(place, lift);
      if (at.x >= 0 && at.x <= width && at.y >= 0 && at.y <= height) return { place, lift, at };
    }
    const at = { x: width / 2, y: height / 2 };
    const point = this.camera!.screenToWorld(at);
    const tile = groundAt(point, this.city);
    const lift = tile === null ? 0 : surface.getRenderHeight(tile.x, tile.y) * ELEVATION_HEIGHT;
    return { place: this.turn.corePoint(screenToTileRaw(point.x, point.y + lift)), lift, at };
  }

  /** Where a point of core `lift` px above the sea is in the window. */
  private inWindow(place: ScreenCoord, lift: number): ScreenCoord {
    const { x, y } = tileToScreen(this.turn.point(place));
    return this.camera!.worldToScreen({ x, y: y - lift });
  }

  private seeFrom(direction: Direction): void {
    const before = this.turn;
    this.turn = new Turn(direction, this.world.getMap().getWidth(), this.world.getMap().getHeight(), this.world.getOrigin());
    this.city = seenFrom(this.world, this.turn);
    // It was a place in the old picture.
    this.pointedAt = null;
    // What is being built stands at once: its scaffolding belongs to the old picture.
    this.construction?.step(0, false);
    this.tileRenderer?.turned(before, this.turn);
  }

  private isLow(): boolean {
    return this.low || LOW_VIEWS.has(this.dataView);
  }

  /** Put `tile`, as if it lay at sea level, in the middle of the window and keep the zoom. */
  centerOn(tile: TileCoord): void {
    this.centerOnPoint(tileToScreen(this.turn.tile(tile)));
  }

  /** The same for the middle between the ground of two tiles, or with `topPx` the middle of the tower that rises so high from there. */
  showPlace(from: TileCoord, to: TileCoord, topPx = 0): void {
    const { place, lift } = this.middleOf(from, to);
    const { x, y } = tileToScreen(this.turn.point(place));
    const middle = { x, y: y - lift - (this.isLow() ? 0 : topPx / 2) };
    // Near the back of the map that can lie beyond its edge, where the camera would slip to the side (keepOnMap): straight down again.
    const tile = screenToTileRaw(middle.x, middle.y);
    this.centerOnPoint({ x, y: middle.y + Math.max(0, -tile.x, -tile.y) * ISO_CONFIG.TILE_HEIGHT });
  }

  /** Show both ends of a gap, or only `at` in the middle where they are too far apart for the window: at most so high that no panel at the top covers one. */
  showGap(at: TileCoord, to: TileCoord): void {
    const [a, b] = [this.placeOf(at), this.placeOf(to)];
    if (!a || !b || !this.app) return;
    const { width, height } = this.app.screen;
    const fits = Math.abs(a.x - b.x) <= width * 0.8 && Math.abs(a.y - b.y) <= height * 0.35;
    this.showPlace(at, fits ? to : at);
  }

  /** The middle of the ground between two tiles of core, both included, and its height in px above the sea. */
  private middleOf(from: TileCoord, to: TileCoord): { place: ScreenCoord; lift: number } {
    const surface = surfaceOf(this.world);
    const lift = (surface.getRenderHeight(from.x, from.y) + surface.getRenderHeight(to.x, to.y)) / 2 * ELEVATION_HEIGHT;
    return { place: { x: (from.x + to.x + 1) / 2, y: (from.y + to.y + 1) / 2 }, lift };
  }

  private centerOnPoint(point: ScreenCoord): void {
    if (!this.camera || !this.app) return;

    const offset = centerOffset(point, this.app.screen.width, this.app.screen.height, this.camera.getZoom());
    // pan-delta from current pos because Camera has no setPosition; clamping is centralized in pan.
    const cur = this.camera.getPosition();
    this.camera.pan(offset.x - cur.x, offset.y - cur.y);
    this.notifyCameraUpdate();
  }

  getView(): CameraView {
    const { width, height } = this.app!.screen;
    const { x, y } = this.camera!.screenToWorld({ x: width / 2, y: height / 2 });
    return { ...this.turn.place(this.turn.corePoint(screenToTileRaw(x, y))), zoom: this.camera!.getZoom(), direction: this.turn.direction };
  }

  /** Go to what getView() gave; the window can have another size by now. */
  showView({ x, y, zoom, direction }: CameraView): void {
    if (direction !== this.turn.direction) this.seeFrom(direction);
    // The player waits for the city, which was drawn for another place so far, and must not see it come in portions.
    this.tileRenderer?.markDirty();
    const { width, height } = this.app!.screen;
    const camera = this.camera!;
    camera.zoomAround(zoom - camera.getZoom(), { x: 0, y: 0 });
    const origin = this.world.getOrigin();
    const at = camera.worldToScreen(tileToScreen(this.turn.point({ x: x + origin.x, y: y + origin.y })));
    camera.pan(width / 2 - at.x, height / 2 - at.y);
    this.notifyCameraUpdate();
  }

  /** Let the map glide to the part of `land` that is nearest to the middle of the window, up to GLIDE_INTO tiles inside it. Whoever moves the map meanwhile ends it. */
  glideTo({ x, y, w, h }: Rect): void {
    const { width, height } = this.app!.screen;
    const from = this.camera!.screenToWorld({ x: width / 2, y: height / 2 });
    const place = this.turn.corePoint(screenToTileRaw(from.x, from.y));
    const into = Math.min(GLIDE_INTO, GLIDE_IN_VIEW * Math.min(width / ISO_CONFIG.TILE_WIDTH, height / ISO_CONFIG.TILE_HEIGHT) / this.camera!.getZoom());
    const inside = (at: number, first: number, size: number) => Math.min(first + size - into, Math.max(first + into, at));
    const to = tileToScreen(this.turn.point({ x: inside(place.x, x, w), y: inside(place.y, y, h) }));
    this.glide = { from, to, seconds: this.reducedMotion.matches ? GLIDE_SECONDS : -GLIDE_WAIT, view: Object.values(this.getView()).join() };
  }

  private stepGlide(seconds: number): void {
    const { glide } = this;
    if (glide === null) return;
    if (Object.values(this.getView()).join() !== glide.view) {
      this.glide = null;
      return;
    }
    glide.seconds += seconds;
    const way = Math.min(1, Math.max(0, glide.seconds / GLIDE_SECONDS));
    const share = way * way * (3 - 2 * way);
    this.centerOnPoint({ x: glide.from.x + (glide.to.x - glide.from.x) * share, y: glide.from.y + (glide.to.y - glide.from.y) * share });
    glide.view = Object.values(this.getView()).join();
    if (way === 1) this.glide = null;
  }

  private computeVisibleBounds(): VisibleTileBounds | undefined {
    if (!this.camera || !this.app || !this.world) return undefined;
    const pos = this.camera.getPosition();
    return visibleTileBounds({
      cameraX: pos.x,
      cameraY: pos.y,
      zoom: this.camera.getZoom(),
      viewportW: this.app.screen.width,
      viewportH: this.app.screen.height,
      mapWidth: this.turn.width,
      mapHeight: this.turn.height,
    });
  }

  private view(): View {
    const { x, y } = this.camera!.getPosition();
    const zoom = this.camera!.getZoom();
    const { width, height } = this.app!.screen;
    return { left: -x / zoom, top: -y / zoom, right: (width - x) / zoom, bottom: (height - y) / zoom, zoom };
  }

  /** Tile of the building, structure, track, bus stop, subway entrance or somebody on a beach drawn at `point` in world px, or null where none is, as during a turn. */
  pickDrawn(point: ScreenCoord): TileCoord | null {
    if (this.oldPicture) return null;
    this.pointedAt = point;
    const buildings = this.pickTargets();
    // What one sees through one also points through. Select, which fades nothing but for a sight, may come a frame before the towers are solid again.
    const solid = this.tilesToSee().length === 0 ? buildings : buildings.filter((target) => !this.seeThrough.isFaded(target));
    // Where the raised floor of a lot or its wall is in front, one points at the ground.
    const floor = Math.max(-Infinity, ...[...(this.tileRenderer?.floorTargets() ?? [])].filter((target) => covers(target, point)).map(({ z }) => z));
    const tile = frontmostAt(point, [...solid, ...(this.railRenderer?.pickTargets(this.city) ?? []), ...(this.beachRenderer?.pickTargets(this.city) ?? []), ...this.stopRenderers.flatMap((stops) => [...stops.pickTargets(this.city)])].filter(({ z }) => z > floor));
    if (tile === null) return null;
    // One tile stands for a building from every side: its first one in core.
    const { x, y } = this.turn.coreTile(tile);
    const { x: ownX, y: ownY } = this.world.getMap().getBuildings().getBuildingAt(x, y)?.structureRect ?? this.world.getStructureMap().getStructureAt(x, y)?.anchor ?? { x, y };
    return { x: ownX, y: ownY };
  }

  /** Decks, bus stops and subway entrances that the action before this frame took, by their tiles of core; see RailRenderer. */
  goneDecks(): DrawnDeck[] {
    return [...(this.railRenderer?.goneDecks(this.city) ?? []), ...this.stopRenderers.flatMap((stops) => stops.goneStops(this.city))].map((deck) => ({ ...deck, tile: this.turn.coreTile(deck.tile) }));
  }

  /** Tile of the ground at `point` in world px, whatever stands in front of it, or null beyond the edge of the map and during a turn: what the player sees then is no longer there. */
  pickGround(point: ScreenCoord): TileCoord | null {
    return this.oldPicture ? null : groundAt(point, this.city);
  }

  /** Where the ground of `tile` is in the window. */
  placeOf(tile: TileCoord): ScreenCoord | null {
    if (!this.camera) return null;
    const { x, y } = this.turn.tile(tile);
    return this.camera.worldToScreen(tileToScreenWithHeight({ x, y }, surfaceOf(this.city).getRenderHeight(x, y)));
  }

  /** Redraw what a tick or a tool changed. */
  markChanged(tiles: ReadonlyArray<TileCoord>, buildingIds: ReadonlyArray<number>): void {
    // Turned in the frame that draws them, because a turn can still come before.
    this.changedTiles.push(...tiles);
    this.tileRenderer?.markBuildingsChanged(buildingIds);
  }

  /** The tile the tool in hand would change, or the end of its drag: a tower that hides it lets one see through. */
  setToolTile(tile: TileCoord | null): void {
    this.toolTile = tile;
  }

  /** The ground of a sight that is shown, none when empty: towers in front of it let one see through too, unless a tool is at work somewhere. */
  setSightTiles(tiles: ReadonlyArray<TileCoord>): void {
    this.sightTiles = tiles;
  }

  private tilesToSee(): ReadonlyArray<TileCoord> {
    return this.toolTile ? [this.toolTile] : this.sightTiles;
  }

  /** True if one sees through others than in the last frame. */
  private renderSeeThrough(toSee = this.tilesToSee()): boolean {
    const tiles = toSee.map((tile) => this.turn.tile(tile));
    const points = tiles.flatMap((each) => pointsToSee(each, this.pointedAt, this.city));
    const tile = tiles.at(0);
    const own = tile === undefined ? null : (this.city.getMap().getBuildings().getBuildingAt(tile.x, tile.y)?.structureRect
      ?? this.city.getStructureMap().getStructureAt(tile.x, tile.y)?.anchor ?? null);
    return this.seeThrough.render(() => this.pickTargets(), points, own);
  }

  private pickTargets(): FadeTarget[] {
    if (!this.tileRenderer || !this.structureRenderer) return [];
    return [...this.tileRenderer.pickTargets(this.city), ...this.structureRenderer.pickTargets(this.city)];
  }

  /** The tile under the pointer; the next frame marks it, or the building on it. */
  setHoverTile(tile: TileCoord | null): void {
    this.hoverTile = tile;
  }

  /** The tile whose info is open, marked the same way. */
  setSelectedTile(tile: TileCoord | null): void {
    this.selectedTile = tile;
  }

  /** The building whose lot covers `tile`, null while it is out of view, undefined on ground. A park is ground, like a road. */
  private buildingOn({ x, y }: TileCoord): Drawn | null | undefined {
    const building = this.world.getMap().getBuildings().getBuildingAt(x, y);
    if (building !== null) return this.tileRenderer?.drawn(building.id);
    const structure = this.world.getStructureMap().getStructureAt(x, y);
    return structure === null || structure.type === 'park' ? undefined : this.structureRenderer?.drawn(structure.id);
  }

  /** Asked again in every frame, so a mark follows its tile when a building there grows, merges or goes. */
  private renderMarks(ground: SelectionRenderer, lineScale: number): void {
    // The preview of a tool already says where the pointer is.
    const hoverTile = ground.isPreviewing() ? null : this.hoverTile;
    const hovered = hoverTile ? this.buildingOn(hoverTile) : null;
    const selected = this.selectedTile ? this.buildingOn(this.selectedTile) : null;
    ground.setHover(hovered === undefined ? hoverTile : null);
    ground.setSelected(selected === undefined ? this.selectedTile : null);
    ground.setStops(this.marksStops ? this.world!.getBusStops() : null);
    ground.setChangePlaces(this.marksStops ? this.changePlaces(this.world!) : NO_PLACES);
    this.selectedOutline?.render(selected ?? null, lineScale);
    this.hoverOutline?.render(hovered && hovered.body !== selected?.body ? hovered : null, lineScale);
  }

  /** Found again only once an entrance, a track or a station comes or goes. */
  private changePlaces(world: World): readonly Rect[] {
    const key = [world.getEntrances().revision, world.getRails().revision, ...centralStations(world.getStructureMap().iterStructures()).map(({ id }) => id)].join();
    if (key !== this.places.key) this.places = { key, at: changePlaces(railSideOf(world)) };
    return this.places.at;
  }

  /** Switch the data view; the next frame draws it. */
  setDataView(view: DataView): void {
    this.dataView = view;
  }

  /** Draw every building as a low block, whatever the data view, or as it is; the next frame does. */
  setLow(low: boolean): void {
    this.low = low;
  }

  /** Balloons or fireworks over the city for a while; see life/feast.ts. */
  startFeast(feast: Feast): void {
    this.feastRenderer?.start(this.world, feast);
  }

  /** Seconds of play since the last one began, or since the city was opened. */
  restedFromFeast(): number {
    return this.feastRenderer?.rested ?? 0;
  }

  getClock(): DayClock {
    return this.clock;
  }

  /** Before init(): the first picture shows `hour`, or what `daytime` holds. */
  startDay(daytime: Daytime, hour: number): void {
    this.clock.hour = hour;
    this.clock.choose(daytime, true);
  }

  /** The next choice of the button. The next frames run to its light. */
  nextDaytime(): Daytime {
    return this.clock.next(this.reducedMotion.matches);
  }

  getWeather(): WeatherClock {
    return this.weather;
  }

  getYear(): SeasonClock {
    return this.year;
  }

  /** Before init(): the first picture shows `year` of the SeasonClock, or the season that `choice` holds. */
  startSeason(choice: SeasonChoice, year: number): void {
    this.year.year = year;
    this.year.choose(choice, true);
  }

  /** The next frames run to that season. */
  chooseSeason(choice: SeasonChoice): void {
    // Now and not when the run gets there; pressed again, it also tries pictures again that did not come.
    if (choice !== 'passes') void loadSeason(choice);
    this.year.choose(choice, this.reducedMotion.matches);
  }

  /** Show what a building reaches, or nothing for null. */
  setReach(reach: Reach | null): void {
    this.reachRenderer?.setReach(reach);
  }

  /** Whether a tool is in hand. Not the tile below it: a finger has none between two taps, when the player looks for the next place. */
  setBuilding(isBuilding: boolean): void {
    this.isBuilding = isBuilding;
  }

  /** Show the tile grid round `ground` and all better ground, or none for null. */
  setGrid(ground: GridGround | null): void {
    this.gridRenderer?.setGround(ground);
  }

  /** The entrance and the tunnel that a click would build, with which the others show too, whatever the data view; or the walk from a new bus stop to what it joins. */
  setTunnelPlan(plan: TunnelPlan | null): void {
    this.tunnelRenderer?.setPlan(plan);
  }

  /** Mark the bus stops that stand and all that a new one can join, or no longer. */
  setStopMarks(on: boolean): void {
    this.marksStops = on;
  }

  /**
   * Get the Pixi-owned canvas (for attaching input handlers)
   */
  getCanvas(): HTMLCanvasElement | null {
    return this.app?.canvas ?? null;
  }

  /**
   * Get camera instance for input handling
   */
  getCamera(): Camera | null {
    return this.camera;
  }

  /**
   * Get tile renderer instance for marking dirty
   */
  getTileRenderer(): TileRenderer | null {
    return this.tileRenderer;
  }

  /**
   * Get selection renderer instance for drag preview
   */
  getSelectionRenderer(): SelectionRenderer | null {
    return this.selectionRenderer;
  }

  /**
   * Notify React of camera updates
   */
  notifyCameraUpdate(): void {
    if (!this.camera) return;
    const pos = this.camera.getPosition();
    this.callbacks.onCameraUpdate(pos.x, pos.y, this.camera.getZoom());
  }

  /**
   * Handle a new window size or a new pixel ratio
   */
  resize(width: number, height: number): void {
    if (this.camera && this.app) {
      const { width: oldWidth, height: oldHeight } = this.app.screen;
      this.app.renderer.resize(width, height, window.devicePixelRatio || 1);
      this.smoothFilters(this.app.renderer.resolution);
      // Keep what was in the middle of the window there.
      this.camera.pan((width - oldWidth) / 2, (height - oldHeight) / 2);
      this.pivot = null;
      this.notifyCameraUpdate();
    }
  }

  /** Four samples of every pixel of a phone's screen are a lot of memory, and its pixels are small. */
  private smoothFilters(resolution: number): void {
    for (const filter of [this.groundFilter, this.ghostRenderer?.filter]) if (filter) filter.antialias = resolution < 2 ? 'on' : 'off';
  }

  /**
   * The middle of the window as a small JPEG, for the home screen, without the marks of the tool in hand and of what is
   * selected. Null while the map shows an answer and not the city: a data view, low buildings, a reach or what a tool would do.
   * A refused road or track is no such answer: after a touch its red tiles stay, and they are left out like the other marks.
   * Null too while some of the city is still to be drawn: an older picture is better than half of a new one.
   */
  takePicture(): string | null {
    const { app, gridContainer, selectionContainer } = this;
    if (!app || !gridContainer || !selectionContainer || (app.renderer as WebGLRenderer).context.isLost) return null;
    if (this.oldPicture || this.completeFor < 3 || this.tileRenderer?.isWaiting()) return null;
    if (this.wasViewing || this.drawnLow || this.reachRenderer?.tints() || (this.selectionRenderer?.isPreviewing() && !this.selectionRenderer.getDragPreview().muted)) return null;
    const small = document.createElement('canvas');
    small.width = PICTURE.width;
    small.height = PICTURE.height;
    const context = small.getContext('2d');
    if (context === null) return null;
    this.hoverOutline?.render(null, 1);
    this.selectedOutline?.render(null, 1);
    // The towers in front of the tool are faded.
    this.renderSeeThrough([]);
    gridContainer.visible = selectionContainer.visible = false;
    // Drawn and copied at once: the browser empties the canvas as soon as it has shown it.
    app.render();
    const { width, height } = app.canvas;
    const scale = Math.min(width / PICTURE.width, height / PICTURE.height);
    const [w, h] = [PICTURE.width * scale, PICTURE.height * scale];
    context.imageSmoothingQuality = 'high';
    context.drawImage(app.canvas, (width - w) / 2, (height - h) / 2, w, h, 0, 0, PICTURE.width, PICTURE.height);
    // The next frame brings the outlines back by itself.
    gridContainer.visible = selectionContainer.visible = true;
    return small.toDataURL('image/jpeg', PICTURE.quality);
  }

  /** The city was left while init() still runs, which then draws nothing: ground, light and season are in pictures that all maps share, and by then they can be those of the next city. */
  abandon(): void {
    this.abandoned = true;
  }

  /**
   * Clean up resources
   * Safe for React StrictMode (idempotent)
   */
  destroy(): void {
    if (this.fpsUpdateInterval) {
      clearInterval(this.fpsUpdateInterval);
      this.fpsUpdateInterval = 0;
    }

    this.oldPicture?.remove();
    this.tileRenderer?.destroy();
    this.gridRenderer?.destroy();
    this.backdrop?.destroy();
    this.mapEdgeRenderer?.destroy();
    this.reachRenderer?.destroy();
    this.tunnelRenderer?.destroy();
    this.structureRenderer?.destroy();
    this.bridgeRenderer?.destroy();
    this.jettyRenderer?.destroy();
    this.beachRenderer?.destroy();
    this.railRenderer?.destroy();
    for (const stops of this.stopRenderers) stops.destroy();
    this.decorationRenderer?.destroy();
    this.lifeRenderer?.destroy();
    this.scaffoldRenderer?.destroy();
    this.streetGlow?.destroy();
    this.districtLight?.destroy();
    this.waterLight?.destroy();
    this.iceMarks?.destroy();
    if (this.seasonPainter) {
      this.seasonPainter.destroy();
      // Water, empty zones and the shade of slopes go back to their pictures of the day, or a hot reload of faceTexture at night would take the dark ones for them.
      showOwnLights(NOON);
    }
    this.feastRenderer?.destroy();
    this.snowfall?.destroy();
    this.rainfall?.destroy();
    this.rings?.destroy();
    this.wetStreets?.destroy();
    this.fogBanks?.destroy();
    this.dataViewOverlay?.clear();
    this.utilityOverlay?.destroy();
    this.ghostRenderer?.destroy();
    this.selectionRenderer?.destroy();
    this.hoverOutline?.destroy();
    this.selectedOutline?.destroy();

    // Explicitly destroy each layer container before app.destroy().
    // Pixi 8 app.destroy({ children: true }) does cascade to app.stage children,
    // so this is a defensive double-cleanup — it ensures any shared-cache
    // scenarios (e.g. visuals holding refs to these containers) are released
    // deterministically, before the renderer context is torn down.
    this.groundContainer?.destroy({ children: true });
    this.groundFilter?.destroy();
    this.gridContainer?.destroy({ children: true });
    this.reachContainer?.destroy({ children: true });
    this.buildingContainer?.destroy({ children: true });
    this.dataViewContainer?.destroy({ children: true });
    this.overlayContainer?.destroy({ children: true });
    this.selectionContainer?.destroy({ children: true });
    // Decoration sprite textures (tree/bench) are shared Assets.load
    // textures held by faceTexture for the process lifetime — intentionally not
    // destroyed here (matches all other face textures; keeps HMR re-init safe).

    if (this.app) {
      // Pixi lets go only of the points of the group it packed last, and those of a city are megabytes.
      const { batch } = this.app.renderer.renderPipes as unknown as { batch: { _batchersByInstructionSet: Record<string, Record<string, Batcher>> } };
      for (const batchers of Object.values(batch._batchersByInstructionSet)) for (const batcher of Object.values(batchers)) batcher.destroy();
      // removeView: true — Pixi owns this canvas; remove it so the next
      // init() creates a fresh canvas with a fresh WebGL context.
      this.app.destroy({ removeView: true }, { children: true });
      this.app = null;
    }

    this.camera = null;
    this.tileRenderer = null;
    this.gridRenderer = null;
    this.backdrop = null;
    this.mapEdgeRenderer = null;
    this.reachRenderer = null;
    this.tunnelRenderer = null;
    this.structureRenderer = null;
    this.bridgeRenderer = null;
    this.jettyRenderer = null;
    this.beachRenderer = null;
    this.railRenderer = null;
    this.stopRenderers = [];
    this.decorationRenderer = null;
    this.lifeRenderer = null;
    this.scaffoldRenderer = null;
    this.streetGlow = null;
    this.districtLight = null;
    this.waterLight = null;
    this.iceMarks = null;
    this.seasonPainter = null;
    this.feastRenderer = null;
    this.snowfall = null;
    this.rainfall = null;
    this.rings = null;
    this.wetStreets = null;
    this.fogBanks = null;
    this.dataViewOverlay = null;
    this.utilityOverlay = null;
    this.ghostRenderer = null;
    this.selectionRenderer = null;
    this.hoverOutline = null;
    this.selectedOutline = null;
    this.groundContainer = null;
    this.groundFilter = null;
    this.terrainContainer = null;
    this.gridContainer = null;
    this.mapEdgeContainer = null;
    this.reachContainer = null;
    this.buildingContainer = null;
    this.dataViewContainer = null;
    this.overlayContainer = null;
    this.selectionContainer = null;
  }
}
