'use client';

/**
 * The running game: canvas, and one column of panels over it for the city worldStore holds.
 * Mounted once per visit to a city, so every piece of state below starts fresh; GameSession brings back pause, speed and view, the side included.
 */

import { useCallback, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { GameCanvas } from './GameCanvas';
import { TopBar } from './TopBar';
import { GoalCard } from './GoalCard';
import { TileInfoPanel } from './TileInfoPanel';
import { DataViewPanel } from './DataViewPanel';
import { StatsPanel } from './StatsPanel';
import { SightsPanel } from './SightsPanel';
import { LandPanel } from './LandPanel';
import { DebugPanel } from './DebugPanel';
import { Toolbar } from './Toolbar';
import { ToolStrip } from './ToolStrip';
import { RefusalBubble } from './RefusalBubble';
import { ViewButtons } from './ViewButtons';
import { MapFailedScreen } from './MapFailedScreen';
import { useBack } from './cityEntry';
import { useReadingTime } from './useReadingTime';
import { Tool } from '@/game/tools';
import { isPageZoomed, watchPageZoom } from '@/game/input/pageZoom';
import { backdropAt, daylightAt, onPaper, times } from '@/game/render/visuals/style/daylight';
import { PAPER } from '@/game/render/visuals/style/sharedColors';
import { LOW_VIEWS, type DataView } from '@/game/render/dataView';
import type { BeachScene } from '@/game/render/beachShapes';
import type { Phase } from '@/game/render/dayClock';
import { buildingNameAt, losesNameNext } from '@/game/render/sights';
import type { Direction } from '@/game/render/turn';
import type { Daytime, SeasonChoice } from '@/game/storedChoice';
import type { TileCoord, ScreenCoord } from '@/game/types/coordinates';
import { inspectTile, openingHour, tickUpdate } from '@/game/engine';
import type { ActionPlan, PlannedAction, TileInfo, TickUpdate } from '@/game/engine';
import { nextHistory } from '@/app/hooks/sampleStats';
import type { StatsSample } from '@/app/hooks/sampleStats';
import { cityStatus, sampleOf } from '@/app/hooks/cityStatus';
import { earnedLandmarks, landmarksToAnnounce, lockedToolMessage, onToolbar, toolsUnlockedAt } from '@/app/hooks/milestoneStatus';
import { shownView } from '@/app/hooks/dataViews';
import { BUILDING_NAMES } from '@/app/hooks/sightText';
import { servicesStrip } from '@/app/hooks/tileText';
import { TOOL_GROUPS, TOOL_INFO } from '@/app/hooks/toolInfo';
import type { ToolGroup } from '@/app/hooks/toolInfo';
import { LAND_FROM, offersLand } from '@/game/core/openLand';
import type { Side } from '@/game/core/openLand';
import { isLandmark } from '@/game/core/StructureMap';
import type { TaxRate } from '@/game/core/taxes';
import { discardNewCity, getWorld, hasUnsavedPlay, knowsLand, rememberKnowsLand, saveWorld, watchUnsavedPlay } from '@/game/core/worldStore';

// Without the debug panel, camera and FPS updates have no reader, so panning must not render React.
const IS_DEV = process.env.NODE_ENV === 'development';

/** A click this close to the right edge of the map would be under a panel opened there. */
const RIGHT_PANEL_ZONE = 300;

/** Px of the view buttons, which a sheet at the bottom of a phone pushes up: the tapped tile must not be behind them either. */
const VIEW_ROW = 56;

/** How long the toolbar points out a new tool. */
const FRESH_MS = 10_000;

/** How long messages leave the map free after `Show` or a sight on a phone. */
const CLEAR_MS = 10_000;
const isPhone = () => window.matchMedia('(width < 40rem)').matches;

const hex = (color: number): string => `#${color.toString(16).padStart(6, '0')}`;
const paperIn = (light: number): string => hex(times(PAPER, light));

export function CityScreen({ land, onMenu, onOpenLand }: {
  /** The player has just chosen a side: this is the larger city, or the city as it was, because the larger one could not be saved. */
  land: 'opened' | 'failed' | null;
  onMenu: () => void;
  /** Ends this screen: the larger city gets one of its own. */
  onOpenLand: (side: Side) => void;
}) {
  // Minimal React state: only UI display values
  const [selectedTile, setSelectedTile] = useState<TileCoord | null>(null);
  /** Tile info, shown on top of Data, Stats or Sights. `right` and `low` say where the click was, so that its panel opens away from it. */
  const [inspect, setInspect] = useState<{ info: TileInfo; right: boolean; low: boolean } | null>(null);
  const [panel, setPanel] = useState<'data' | 'stats' | 'sights' | 'land' | null>(land === 'failed' ? 'land' : null);
  /** Until the panel that says so is closed. */
  const [landFailed, setLandFailed] = useState(land === 'failed');
  const middleRef = useRef<HTMLDivElement>(null);
  const [fps, setFps] = useState<number>(0);
  const [camera, setCamera] = useState({ x: 0, y: 0, zoom: 1 });
  const [sim, setSim] = useState<TickUpdate>(() => tickUpdate(getWorld()));
  const [statsSamples, setHistory] = useState<StatsSample[]>(() => [sampleOf(sim)]);
  // Tier the message is announcing; null once dismissed or timed out.
  const [reachedMilestone, setReachedMilestone] = useState<number | null>(null);
  /** The number of people that a message is announcing; null once dismissed or timed out. */
  const [reachedPeople, setReachedPeople] = useState<number | null>(null);
  /** A city whose player knows of the offer had it before, so the lower number holds. */
  const [landOffered, setLandOffered] = useState(() => offersLand(sim.population, sim.mapTiles, landFailed || knowsLand()));
  /** The message about new land is still to come, or shows. */
  const [landIsNews, setLandIsNews] = useState(() => !knowsLand());
  /** The same for the one after a side was opened. */
  const [openedIsNews, setOpenedIsNews] = useState(land === 'opened');
  /** Where the city got a skyscraper; null once dismissed or timed out. */
  const [skyscraper, setSkyscraper] = useState<TileCoord | null>(null);
  /** Those just earned, as long as their messages wait or show. */
  const [newLandmarks, setNewLandmarks] = useState<readonly Tool[]>([]);
  /** The place that `Show` led to on a phone, as long as messages wait for it. A new object for every tap, whose time starts again. */
  const [clearFor, setClearFor] = useState<TileCoord | null>(null);
  /** What a tier unlocked or the city earned and the player has not taken in hand yet. Not tied to the message, which can be dismissed. `round` counts up with every new tool, whose time starts again. */
  const [fresh, setFresh] = useState<{ round: number; tools: readonly Tool[] } | null>(null);
  /** The landmarks not to point out any more: a button can go and come back. */
  const knownLandmarksRef = useRef<readonly Tool[]>(earnedLandmarks(sim));
  const [currentTool, setCurrentTool] = useState<Tool>(Tool.SELECT);
  const [action, setAction] = useState<PlannedAction | null>(null);
  const [refused, setRefused] = useState<{ plan: ActionPlan; screen: ScreenCoord } | null>(null);
  /** The tool last used in each toolbar group. */
  const [lastTools, setLastTools] = useState<Partial<Record<ToolGroup, Tool>>>({});
  const [speedMultiplier, setSpeedMultiplier] = useState<1 | 2 | 3>(1);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [direction, setDirection] = useState<Direction>(0);
  const [low, setLow] = useState(false);
  const [daytime, setDaytime] = useState<Daytime>('passes');
  const [phase, setPhase] = useState<Phase>('day');
  const [season, setSeason] = useState<SeasonChoice>('passes');
  /** Who shows on the tile whose info is open. */
  const [beachScene, setBeachScene] = useState<BeachScene | null>(null);
  const [mapFailed, setMapFailed] = useState<{ webGLOff: boolean } | null>(null);
  const pageZoomed = useSyncExternalStore(watchPageZoom, isPageZoomed, () => false);
  const unsaved = useSyncExternalStore(watchUnsavedPlay, hasUnsavedPlay, () => false);
  // React state is the single source of truth for the active data-view overlay.
  // useState's setter is already stable so no useCallback is needed.
  const [dataView, setDataView] = useState<DataView>('none');
  /** Tile under the mouse, kept only in the Services view: elsewhere nothing reads it, and every move would render React. */
  const [hovered, setHovered] = useState<TileCoord | null>(null);
  const speedCommandRef = useRef<((m: 1 | 2 | 3) => void) | null>(null);
  const pauseCommandRef = useRef<(() => void) | null>(null);
  const muteCommandRef = useRef<(() => void) | null>(null);
  const turnCommandRef = useRef<((quarters: number) => void) | null>(null);
  const turnBackCommandRef = useRef<(() => void) | null>(null);
  const lowCommandRef = useRef<(() => void) | null>(null);
  const daytimeCommandRef = useRef<(() => void) | null>(null);
  const seasonCommandRef = useRef<((season: SeasonChoice) => void) | null>(null);
  const showCommandRef = useRef<((tile: TileCoord, to: TileCoord | null) => void) | null>(null);
  const sightCommandRef = useRef<((tile: TileCoord) => void) | null>(null);
  const taxCommandRef = useRef<((rate: TaxRate) => void) | null>(null);
  const pictureCommandRef = useRef<(() => void) | null>(null);
  /**
   * Toolbar clicks that arrive before GameCanvas populates the command refs
   * are buffered here and drained inside `handleCommandsReady` (which
   * `GameCanvas.onCommandsReady` invokes after refs go live). Pause uses a
   * toggle COUNT — odd parity flips state, even is a no-op.
   */
  const pendingCommandsRef = useRef<{
    speed: 1 | 2 | 3 | null;
    pauseToggles: number;
  }>({ speed: null, pauseToggles: 0 });

  const handleCameraUpdate = useCallback((x: number, y: number, zoom: number) => {
    if (IS_DEV) setCamera({ x, y, zoom });
  }, []);

  const handleFpsUpdate = useCallback((value: number) => {
    if (IS_DEV) setFps(value);
  }, []);

  // A locked tool can be in hand already, and then needs no pointing out.
  const pointOut = (tools: readonly Tool[]) => setFresh((prev) => ({ round: (prev?.round ?? 0) + 1, tools: [...(prev?.tools ?? []), ...tools.filter((tool) => tool !== currentTool)] }));

  const handleSimUpdate = (update: TickUpdate) => {
    setSim(update);
    const offered = offersLand(update.population, update.mapTiles, landOffered);
    setLandOffered(offered);
    // Or it would open by itself when the offer is back.
    if (!offered) setPanel((open) => (open === 'land' ? null : open));
    const earned = earnedLandmarks(update).filter((tool) => !knownLandmarksRef.current.includes(tool));
    if (earned.length > 0) {
      knownLandmarksRef.current = [...knownLandmarksRef.current, ...earned];
      pointOut(earned);
    }
    setNewLandmarks((prev) => landmarksToAnnounce([...prev, ...earned], update));
    // In the same event, not in an effect after it: a state-setting effect on every tick made fast building raise React error #185.
    setHistory((prev) => nextHistory(prev, sampleOf(update, prev[prev.length - 1])));
    setInspect((prev) => {
      const info = prev && inspectTile(getWorld(), prev.info);
      return info && { ...prev, info };
    });
  };

  // A SELECT click sends a snapshot and where it was; a non-SELECT click sends null, which dismisses the panel.
  const handleTileInspect = useCallback((info: TileInfo | null, screen: ScreenCoord) => {
    const middle = middleRef.current?.getBoundingClientRect();
    if (!info || !middle) return setInspect(null);
    setInspect({ info, right: screen.x > middle.right - RIGHT_PANEL_ZONE, low: screen.y > middle.top + (middle.height - VIEW_ROW) / 2 });
  }, []);

  const switchPanel = (to: typeof panel) => {
    setPanel(to);
    setLandFailed(false);
  };
  /** Closing tile info brings back the panel under it. */
  const closePanel = () => {
    if (inspect) setInspect(null);
    else switchPanel(null);
  };

  const showing = inspect ? 'tile' : panel;
  const handlePanelButton = (which: 'data' | 'stats' | 'sights' | 'land') => {
    setInspect(null);
    switchPanel(showing === which ? null : which);
  };

  const handleMilestone = (tier: number) => {
    setReachedMilestone(tier);
    // A landmark is new when it is earned.
    pointOut(toolsUnlockedAt(tier).filter((tool) => !isLandmark(tool)));
  };

  useReadingTime(fresh?.round ?? null, FRESH_MS, paused, () => setFresh(null));

  // Dismiss the inspector panel when switching to a non-SELECT tool, so a
  // build tool (even without clicking) hides stale tile info. Shared by the
  // Toolbar and the keyboard tool-change path.
  const handleToolChange = useCallback((tool: Tool) => {
    setLastTools((prev) => ({ ...prev, [TOOL_INFO[tool].group]: tool }));
    setCurrentTool(tool);
    setRefused(null);
    setFresh((prev) => prev && { ...prev, tools: prev.tools.filter((other) => other !== tool) });
    if (tool !== Tool.SELECT) setInspect(null);
  }, []);

  const handleGroup = (group: ToolGroup) => {
    // A key can take a tool in hand that the toolbar does not show yet, and then the group must still lead to the ones it has.
    const shown = TOOL_GROUPS.find(({ name }) => name === group)!.tools.filter((tool) => onToolbar(tool, sim, currentTool));
    if (shown.includes(currentTool)) return;
    handleToolChange(shown.find((tool) => tool === lastTools[group]) ?? shown[0]);
  };

  const handleDataView = (view: DataView) => {
    setDataView(view);
    setHovered(null);
    // The subway in hand would bring its own view back at once.
    if (view === 'none' && shownView('none', currentTool, sim.milestone) !== 'none') handleToolChange(Tool.SELECT);
  };

  const handleSpeedSync = useCallback((m: 1 | 2 | 3) => setSpeedMultiplier(m), []);
  const handlePauseSync = useCallback((p: boolean) => setPaused(p), []);

  const handleSpeedClick = useCallback((m: 1 | 2 | 3) => {
    if (speedCommandRef.current) {
      speedCommandRef.current(m);
    } else {
      // As in GameSession.setSpeedMultiplier, a speed chosen after Pause ends the pause.
      pendingCommandsRef.current = { speed: m, pauseToggles: 0 };
    }
  }, []);

  const handlePauseClick = useCallback(() => {
    if (pauseCommandRef.current) {
      pauseCommandRef.current();
    } else {
      pendingCommandsRef.current.pauseToggles++;
    }
  }, []);

  const handleMuteClick = useCallback(() => muteCommandRef.current?.(), []);
  const handleTurn = useCallback((quarters: number) => turnCommandRef.current?.(quarters), []);
  const handleTurnBack = useCallback(() => turnBackCommandRef.current?.(), []);
  const handleLow = useCallback(() => lowCommandRef.current?.(), []);
  const handleDaytime = useCallback(() => daytimeCommandRef.current?.(), []);
  const handleSeason = useCallback((choice: SeasonChoice) => seasonCommandRef.current?.(choice), []);
  const handleTax = useCallback((rate: TaxRate) => taxCommandRef.current?.(rate), []);

  const handleCommandsReady = useCallback(() => {
    const pending = pendingCommandsRef.current;
    if (pending.speed !== null && speedCommandRef.current) {
      speedCommandRef.current(pending.speed);
      pending.speed = null;
    }
    if (pending.pauseToggles > 0 && pauseCommandRef.current) {
      const odd = pending.pauseToggles % 2 === 1;
      pending.pauseToggles = 0;
      if (odd) pauseCommandRef.current();
    }
  }, []);

  const { labor, budget, migration, milestone } = cityStatus(sim, statsSamples);
  const lockedText = lockedToolMessage(currentTool, sim, sim.missingForNext);

  const shown = shownView(dataView, currentTool, sim.milestone);
  const services = shown === 'services' && currentTool === Tool.SELECT
    ? servicesStrip(hovered && inspectTile(getWorld(), hovered), inspect?.info ?? null)
    : null;

  const tierShown = reachedMilestone !== null;
  const landShown = tierShown ? null : openedIsNews ? 'opened' : landOffered && landIsNews ? 'offer' : null;
  const peopleShown = !tierShown && !landShown && reachedPeople !== null;
  const skyscraperShown = !tierShown && !landShown && !peopleShown && skyscraper !== null;
  /** Closes the one of the messages that shows. */
  const dismissMessage = () => {
    if (tierShown) setReachedMilestone(null);
    else if (landShown === 'opened') setOpenedIsNews(false);
    else if (landShown) {
      setLandIsNews(false);
      rememberKnowsLand();
      // The message says how many people there are.
      setReachedPeople((people) => (people === LAND_FROM ? null : people));
    } else if (peopleShown) setReachedPeople(null);
    else if (skyscraperShown) setSkyscraper(null);
    else setNewLandmarks((prev) => prev.slice(1));
  };

  const chooseLand = () => {
    dismissMessage();
    setInspect(null);
    switchPanel('land');
  };

  const handleShow = (tile: TileCoord, to: TileCoord | null) => {
    // On a phone a message reaches down to the middle of the map, where the place then is.
    if (isPhone()) {
      // While messages are held back, none shows, and the next would go unread.
      if (!clearFor) dismissMessage();
      setClearFor({ ...tile });
    }
    showCommandRef.current?.(tile, to);
  };
  const handleSight = (tile: TileCoord) => {
    setPanel(null);
    // Messages wait here too, but none is over: this was not the button under one.
    if (isPhone()) setClearFor({ ...tile });
    sightCommandRef.current?.(tile);
  };
  useReadingTime(clearFor, CLEAR_MS, paused, () => setClearFor(null));

  const columnRef = useRef<HTMLDivElement>(null);
  /** Straight to the style: at dusk it comes about once a second, and nothing else in React depends on it. */
  const lightPaper = (light: number) => columnRef.current?.style.setProperty('--color-panel', paperIn(light));
  // Until the first picture is there, which can take a second: a day would flash before the night.
  const [opening] = useState(() => {
    const light = daylightAt(openingHour());
    return { sky: hex(backdropAt(light).middle), paper: paperIn(onPaper(light)) };
  });

  const clearRefused = useCallback(() => setRefused(null), []);

  /** False if the player stays. */
  const handleMenu = () => {
    if (!saveWorld(getWorld()) && !window.confirm('This city could not be saved. If you leave, everything not yet saved is lost. Leave anyway?')) return false;
    // Only on the way out: a player who turns WebGL on and reloads still has the city they started.
    if (mapFailed) discardNewCity();
    onMenu();
    // Last, so that a picture that fails keeps nobody in the city. The menu reads the cities only once this has run.
    pictureCommandRef.current?.();
    return true;
  };
  useBack(handleMenu);

  if (mapFailed) return <MapFailedScreen webGLOff={mapFailed.webGLOff} unsaved={unsaved} onMenu={handleMenu} />;

  // On a phone a sheet at the bottom, from 640px a column at the right.
  const bottom = 'max-sm:max-h-1/2 max-sm:shrink-0';
  const right = 'sm:col-start-3 sm:row-span-2 sm:row-start-1';
  // The view buttons keep the foot of the right column. In a low window they stand to the left of a panel there, which needs all the height.
  const besidePanel = showing !== null && !inspect?.right;
  const size = `sm:w-[272px] sm:self-start ${inspect?.right ? 'sm:max-h-full' : 'sm:max-h-[calc(100%-64px)] low-beside:max-h-full'}`;
  /** Over the free middle column too. */
  const wide = 'sm:col-span-2 sm:col-start-2 sm:row-span-2 sm:row-start-1 sm:max-h-[calc(100%-64px)] sm:max-w-full sm:self-start sm:justify-self-end low-beside:col-span-1 low-beside:col-start-3 low-beside:max-h-full';
  const buildingName = inspect && buildingNameAt(getWorld(), inspect.info);
  const tileInfo = inspect && <TileInfoPanel info={inspect.info} name={buildingName ? BUILDING_NAMES[buildingName] : undefined} losesName={inspect.info.building !== null && losesNameNext(getWorld(), inspect.info)} beach={beachScene} milestone={sim.milestone} className={`${size} ${inspect.low ? 'max-sm:order-first' : 'max-sm:max-h-[calc(50%-36px)] max-sm:shrink-0'} ${inspect.right ? 'sm:col-start-1 sm:row-start-2' : right}`} onClose={closePanel} />;

  return (
    <div className={`fixed inset-0 overflow-hidden ${pageZoomed ? '**:touch-pinch-zoom!' : ''}`} style={{ backgroundColor: opening.sky }}>
      <GameCanvas
        onTileHover={shown === 'services' ? setHovered : undefined}
        onTileClick={setSelectedTile}
        onTileInspect={handleTileInspect}
        onFpsUpdate={handleFpsUpdate}
        onCameraUpdate={handleCameraUpdate}
        onTickUpdate={handleSimUpdate}
        onMilestone={handleMilestone}
        onPeople={setReachedPeople}
        onSkyscraper={setSkyscraper}
        onAction={setAction}
        onRefused={setRefused}
        currentTool={currentTool}
        onToolChange={handleToolChange}
        onEscape={closePanel}
        commandSpeedRef={speedCommandRef}
        commandPauseRef={pauseCommandRef}
        commandMuteRef={muteCommandRef}
        commandTurnRef={turnCommandRef}
        commandTurnBackRef={turnBackCommandRef}
        commandLowRef={lowCommandRef}
        commandDaytimeRef={daytimeCommandRef}
        commandSeasonRef={seasonCommandRef}
        commandShowRef={showCommandRef}
        commandSightRef={sightCommandRef}
        commandTaxRef={taxCommandRef}
        commandPictureRef={pictureCommandRef}
        onCommandsReady={handleCommandsReady}
        onSpeedChange={handleSpeedSync}
        onPauseChange={handlePauseSync}
        onMuteChange={setMuted}
        onTurn={setDirection}
        onLowChange={setLow}
        onDaytimeChange={setDaytime}
        onPhaseChange={setPhase}
        onPaperLight={lightPaper}
        onBeachScene={setBeachScene}
        onSeasonChange={setSeason}
        onMapFailed={(webGLOff) => setMapFailed({ webGLOff })}
        dataView={shown}
        selected={inspect?.info ?? null}
      />
      {/* One column, so its parts cannot overlap. Its empty parts let the pointer through to the map. */}
      <div
        ref={columnRef}
        style={{ '--color-panel': opening.paper } as CSSProperties}
        className="pointer-events-none fixed inset-0 flex h-dvh touch-none flex-col text-[14px] leading-[1.3] select-none"
        // A mouse click must not leave the focus on a button, or Space would press it again instead of pausing.
        onMouseDown={(e) => { if ((e.target as Element).closest('button')) e.preventDefault(); }}
      >
        <TopBar
          sim={sim}
          tier={milestone.tier}
          netFlow={budget.netFlow}
          paused={paused}
          speedMultiplier={speedMultiplier}
          muted={muted}
          panel={showing}
          dataView={shown}
          onPauseToggle={handlePauseClick}
          onSpeedChange={handleSpeedClick}
          onMuteToggle={handleMuteClick}
          onPanel={handlePanelButton}
          onMenu={handleMenu}
        />
        {/* Tile info below the goal card keeps about half of a low window. */}
        <div ref={middleRef} className={`flex min-h-0 flex-1 flex-col gap-2.5 p-2 pt-3 sm:grid sm:pb-2.5 sm:grid-cols-[304px_minmax(0,1fr)_272px] ${inspect?.right ? 'sm:grid-rows-[fit-content(50%)_minmax(0,1fr)]' : 'sm:grid-rows-[fit-content(100%)_minmax(0,1fr)]'} ${besidePanel ? 'low-beside:grid-rows-[fit-content(calc(100%-66px))_minmax(0,1fr)]' : ''}`}>
          {/* A sheet at the top shares the upper half with the message, or that would cover the tapped tile. Both sheets give up half of the room that the view buttons take. */}
          <div className={inspect?.low ? 'flex max-h-[calc(50%-36px)] flex-col gap-2.5 sm:contents' : 'contents'}>
            <GoalCard status={milestone} unsaved={unsaved} reached={clearFor ? null : reachedMilestone} land={clearFor ? null : landShown} people={clearFor ? null : reachedPeople} skyscraper={clearFor ? null : skyscraper} landmark={clearFor ? null : newLandmarks[0] ?? null} city={sim} paused={paused} onDismiss={dismissMessage} onChooseLand={chooseLand} onShow={handleShow} panelOpen={showing !== null} />
            {inspect?.low && tileInfo}
          </div>
          {/* Before a sheet at the bottom, which pushes them up. */}
          <ViewButtons besidePanel={besidePanel} direction={direction} low={low} always={LOW_VIEWS.has(shown)} daytime={daytime} phase={phase} byDay={shown !== 'none'} sights={showing === 'sights'} land={landOffered ? showing === 'land' : null} onTurn={handleTurn} onTurnBack={handleTurnBack} onLowToggle={handleLow} onDaytimeNext={handleDaytime} onSights={() => handlePanelButton('sights')} onLand={landShown ? chooseLand : () => handlePanelButton('land')} />
          {!inspect?.low && tileInfo}
          {showing === 'data' && <DataViewPanel active={shown} milestone={sim.milestone} season={season} onSelect={handleDataView} onSeason={handleSeason} className={`${size} ${bottom} ${right}`} onClose={closePanel} />}
          {showing === 'stats' && <StatsPanel sim={sim} budget={budget} labor={labor} migration={migration} samples={statsSamples} className={`${size} ${bottom} ${right}`} onTax={handleTax} onClose={closePanel} />}
          {/* Wide enough for three pictures side by side. */}
          {showing === 'sights' && <SightsPanel world={getWorld()} className={`${bottom} ${wide} sm:w-[384px]`} onShow={handleSight} onClose={closePanel} />}
          {/* On a phone as high as it needs: with half of the window, its picture would be cut. */}
          {showing === 'land' && <LandPanel world={getWorld()} direction={direction} failed={landFailed} className={`${wide} sm:w-[336px]`} onOpen={onOpenLand} onClose={closePanel} />}
          {IS_DEV && (
            <DebugPanel
              selectedTile={selectedTile}
              fps={fps}
              tick={sim.tick}
              dirt={sim.dirt}
              cameraX={camera.x}
              cameraY={camera.y}
              cameraZoom={camera.zoom}
              currentTool={currentTool}
              speedMultiplier={speedMultiplier}
              paused={paused}
            />
          )}
        </div>
        {/* At the left where the toolbar has groups: in the middle every opened group would move them, and put Bulldoze under the pointer. */}
        <div className="flex shrink-0 flex-col items-start sm:gap-2.5 sm:px-2 sm:pb-2 min-[70rem]:items-center">
          <ToolStrip tool={currentTool} city={sim} action={action} lockedText={lockedText} view={shown} services={services} />
          <Toolbar currentTool={currentTool} onToolChange={handleToolChange} onGroup={handleGroup} lastTools={lastTools} money={sim.money} city={sim} fresh={fresh?.tools ?? []} />
        </div>
        <RefusalBubble refused={refused} lockedText={lockedText} onDone={clearRefused} />
      </div>
    </div>
  );
}
