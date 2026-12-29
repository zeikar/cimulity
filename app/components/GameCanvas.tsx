'use client';

/**
 * GameCanvas component: thin React shell that mounts/disposes a GameSession
 *
 * React StrictMode Safety:
 * - useEffect cleanup disposes the GameSession (GameSession's disposed flag
 *   discards an in-flight async init)
 * - sessionRef prevents double-initialization
 */

import { useEffect, useRef } from 'react';
import { GameSession } from '@/game/engine';
import type { ActionPlan, PlannedAction, TileInfo, TickUpdate } from '@/game/engine';
import { Tool } from '@/game/tools';
import type { TaxRate } from '@/game/core/taxes';
import type { BeachScene } from '@/game/render/beachShapes';
import type { DataView } from '@/game/render/dataView';
import type { Phase } from '@/game/render/dayClock';
import type { Direction } from '@/game/render/turn';
import type { Daytime, SeasonChoice } from '@/game/storedChoice';
import type { TileCoord, ScreenCoord } from '@/game/types/coordinates';

export interface GameCanvasProps {
  onTileHover?: (tile: TileCoord | null) => void;
  onTileClick: (tile: TileCoord) => void;
  /** SELECT-click tile snapshot (null when a non-SELECT tool clicks); `screen` decides the side its panel opens on. */
  onTileInspect?: (info: TileInfo | null, screen: ScreenCoord) => void;
  onFpsUpdate: (fps: number) => void;
  onCameraUpdate: (x: number, y: number, zoom: number) => void;
  onTickUpdate?: (update: TickUpdate) => void;
  /** Fires once when the simulation reaches a new population tier. */
  onMilestone?: (to: number) => void;
  /** Fires once in a visit for each number of people to aim for. */
  onPeople?: (people: number) => void;
  /** Fires when a running city without a skyscraper gets one. */
  onSkyscraper?: (tile: TileCoord) => void;
  /** What the held tool would do where the pointer is; null while no footprint shows. */
  onAction?: (action: PlannedAction | null) => void;
  /** The last click or drag with a tool, also one that worked, and where to say what there is to say of it; null once the map turns. */
  onRefused?: (refused: { plan: ActionPlan; screen: ScreenCoord } | null) => void;
  currentTool?: Tool;
  onToolChange?: (tool: Tool) => void;
  /** Escape while Select was already held. */
  onEscape?: () => void;
  /** Engine → React mirror callback for the authoritative speed tier. */
  onSpeedChange?: (multiplier: 1 | 2 | 3) => void;
  /** Engine → React mirror callback for the authoritative paused flag. */
  onPauseChange?: (paused: boolean) => void;
  /** Engine → React mirror callback for the authoritative mute flag. */
  onMuteChange?: (muted: boolean) => void;
  /** Engine → React mirror callback for the side the map is seen from. */
  onTurn?: (direction: Direction) => void;
  /** Engine → React mirror callback for the low buildings. */
  onLowChange?: (low: boolean) => void;
  /** Engine → React mirror callback for the choice of the time of day. */
  onDaytimeChange?: (daytime: Daytime) => void;
  /** Engine → React mirror callback for the part of the day over the city: a few calls in a whole day, none per frame. */
  onPhaseChange?: (phase: Phase) => void;
  /** Engine → React mirror callback for the light on the paper of panels: none by day and by night, some dozens in a dusk. */
  onPaperLight?: (light: number) => void;
  /** Engine → React mirror callback for who shows on the selected tile of a beach. */
  onBeachScene?: (scene: BeachScene | null) => void;
  /** Engine → React mirror callback for the choice of the season. */
  onSeasonChange?: (season: SeasonChoice) => void;
  /** The map could not be drawn, so there is no game. */
  onMapFailed?: (webGLOff: boolean) => void;
  /** Page-supplied ref; GameCanvas populates with a speed commander after mount. */
  commandSpeedRef?: React.RefObject<((m: 1 | 2 | 3) => void) | null>;
  /** Page-supplied ref; GameCanvas populates with a pause-toggle commander after mount. */
  commandPauseRef?: React.RefObject<(() => void) | null>;
  /** Page-supplied ref; GameCanvas populates with a mute-toggle commander after mount. */
  commandMuteRef?: React.RefObject<(() => void) | null>;
  /** Page-supplied ref; GameCanvas populates with a commander that turns the map by quarters after mount. */
  commandTurnRef?: React.RefObject<((quarters: number) => void) | null>;
  /** Page-supplied ref; GameCanvas populates with a commander that turns the map back to its first side after mount. */
  commandTurnBackRef?: React.RefObject<(() => void) | null>;
  /** Page-supplied ref; GameCanvas populates with a commander that switches the low buildings after mount. */
  commandLowRef?: React.RefObject<(() => void) | null>;
  /** Page-supplied ref; GameCanvas populates with a commander that chooses the next time of day after mount. */
  commandDaytimeRef?: React.RefObject<(() => void) | null>;
  /** Page-supplied ref; GameCanvas populates with a commander that chooses the season after mount. */
  commandSeasonRef?: React.RefObject<((season: SeasonChoice) => void) | null>;
  /** Page-supplied ref; GameCanvas populates with a commander that moves the map to a tile after mount. */
  commandShowRef?: React.RefObject<((tile: TileCoord, to: TileCoord | null) => void) | null>;
  /** The same for a sight. */
  commandSightRef?: React.RefObject<((tile: TileCoord) => void) | null>;
  /** Page-supplied ref; GameCanvas populates with a commander that chooses the tax rate after mount. */
  commandTaxRef?: React.RefObject<((rate: TaxRate) => void) | null>;
  /** Page-supplied ref; GameCanvas populates with a commander that takes the picture for the home screen after mount. */
  commandPictureRef?: React.RefObject<(() => void) | null>;
  /** Fires AFTER commandSpeedRef/commandPauseRef are populated, so the page can drain any pre-mount Toolbar clicks. */
  onCommandsReady?: () => void;
  /** Controlled overlay view; synced to the engine on mount and on every change. */
  dataView?: DataView;
  /** The tile whose info is open; it is marked on the map. */
  selected?: TileCoord | null;
}

export function GameCanvas({
  onTileHover,
  onTileClick,
  onTileInspect,
  onFpsUpdate,
  onCameraUpdate,
  onTickUpdate,
  onMilestone,
  onPeople,
  onSkyscraper,
  onAction,
  onRefused,
  currentTool = Tool.SELECT,
  onToolChange,
  onEscape,
  onSpeedChange,
  onPauseChange,
  onMuteChange,
  onTurn,
  onLowChange,
  onDaytimeChange,
  onPhaseChange,
  onPaperLight,
  onBeachScene,
  onSeasonChange,
  onMapFailed,
  commandSpeedRef,
  commandPauseRef,
  commandMuteRef,
  commandTurnRef,
  commandTurnBackRef,
  commandLowRef,
  commandDaytimeRef,
  commandSeasonRef,
  commandShowRef,
  commandSightRef,
  commandTaxRef,
  commandPictureRef,
  onCommandsReady,
  dataView = 'none',
  selected = null,
}: GameCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const sessionRef = useRef<GameSession | null>(null);

  // Latest prop callbacks, refreshed every render so stable forwarders below
  // always reach the current callbacks without recreating the session.
  const callbacksRef = useRef({
    onTileHover,
    onTileClick,
    onTileInspect,
    onFpsUpdate,
    onCameraUpdate,
    onTickUpdate,
    onMilestone,
    onPeople,
    onSkyscraper,
    onAction,
    onRefused,
    onToolChange,
    onEscape,
    onSpeedChange,
    onPauseChange,
    onMuteChange,
    onTurn,
    onLowChange,
    onDaytimeChange,
    onPhaseChange,
    onPaperLight,
    onBeachScene,
    onSeasonChange,
    onMapFailed,
  });

  // Stable forwarders: identity never changes; read callbacksRef at call time.
  const stableForwarders = useRef({
    onTileHover: (t: TileCoord | null) => callbacksRef.current.onTileHover?.(t),
    onTileClick: (t: TileCoord) => callbacksRef.current.onTileClick(t),
    onTileInspect: (info: TileInfo | null, screen: ScreenCoord) =>
      callbacksRef.current.onTileInspect?.(info, screen),
    onFpsUpdate: (fps: number) => callbacksRef.current.onFpsUpdate(fps),
    onCameraUpdate: (x: number, y: number, zoom: number) =>
      callbacksRef.current.onCameraUpdate(x, y, zoom),
    onTickUpdate: (update: TickUpdate) => callbacksRef.current.onTickUpdate?.(update),
    onMilestone: (to: number) => callbacksRef.current.onMilestone?.(to),
    onPeople: (people: number) => callbacksRef.current.onPeople?.(people),
    onSkyscraper: (tile: TileCoord) => callbacksRef.current.onSkyscraper?.(tile),
    onAction: (action: PlannedAction | null) => callbacksRef.current.onAction?.(action),
    onRefused: (refused: { plan: ActionPlan; screen: ScreenCoord } | null) => callbacksRef.current.onRefused?.(refused),
    onToolChange: (tool: Tool) => callbacksRef.current.onToolChange?.(tool),
    onEscape: () => callbacksRef.current.onEscape?.(),
    onSpeedChange: (multiplier: 1 | 2 | 3) => callbacksRef.current.onSpeedChange?.(multiplier),
    onPauseChange: (paused: boolean) => callbacksRef.current.onPauseChange?.(paused),
    onMuteChange: (muted: boolean) => callbacksRef.current.onMuteChange?.(muted),
    onTurn: (direction: Direction) => callbacksRef.current.onTurn?.(direction),
    onLowChange: (low: boolean) => callbacksRef.current.onLowChange?.(low),
    onDaytimeChange: (daytime: Daytime) => callbacksRef.current.onDaytimeChange?.(daytime),
    onPhaseChange: (phase: Phase) => callbacksRef.current.onPhaseChange?.(phase),
    onPaperLight: (light: number) => callbacksRef.current.onPaperLight?.(light),
    onBeachScene: (scene: BeachScene | null) => callbacksRef.current.onBeachScene?.(scene),
    onSeasonChange: (season: SeasonChoice) => callbacksRef.current.onSeasonChange?.(season),
    onMapFailed: (webGLOff: boolean) => callbacksRef.current.onMapFailed?.(webGLOff),
  });

  // Track current tool so the mount effect can read the initial tool without
  // closing over `currentTool` (avoids an exhaustive-deps warning).
  const currentToolRef = useRef(currentTool);
  // Track current data view so the mount effect can read the initial view
  // without closing over `dataView` (mirrors currentToolRef pattern).
  const dataViewRef = useRef(dataView);

  // Refresh refs after every commit (no deps array). Declared before the
  // mount effect so refs are current when the mount effect first reads them.
  useEffect(() => {
    callbacksRef.current = {
      onTileHover,
      onTileClick,
      onTileInspect,
      onFpsUpdate,
      onCameraUpdate,
      onTickUpdate,
      onMilestone,
      onPeople,
      onSkyscraper,
      onAction,
      onRefused,
      onToolChange,
      onEscape,
      onSpeedChange,
      onPauseChange,
      onMuteChange,
      onTurn,
      onLowChange,
      onDaytimeChange,
      onPhaseChange,
      onPaperLight,
      onBeachScene,
      onSeasonChange,
      onMapFailed,
    };
    currentToolRef.current = currentTool;
    dataViewRef.current = dataView;
  });

  // Sync external tool changes to the session (subsequent changes only;
  // the mount effect already did the initial sync).
  useEffect(() => {
    sessionRef.current?.setTool(currentTool);
  }, [currentTool]);

  // Sync data-view changes to the session (subsequent changes only;
  // the mount effect + start() flush cover the initial sync).
  useEffect(() => {
    sessionRef.current?.setDataView(dataView);
  }, [dataView]);

  useEffect(() => {
    sessionRef.current?.setSelectedTile(selected);
  }, [selected]);

  useEffect(() => {
    if (!containerRef.current) return;

    // Prevent double initialization in StrictMode
    if (sessionRef.current) return;

    const container = containerRef.current;

    const session = new GameSession(stableForwarders.current);
    sessionRef.current = session;
    // Apply a non-default initial tool even if the [currentTool] effect's
    // first run preceded sessionRef.current being set.
    session.setTool(currentToolRef.current);
    // Buffer the initial data-view so start() can flush it to PixiApp once
    // init() resolves (pixiApp is null at this point in the mount sequence).
    session.setDataView(dataViewRef.current);
    if (commandSpeedRef) {
      commandSpeedRef.current = (m) => sessionRef.current?.setSpeedMultiplier(m);
    }
    if (commandPauseRef) {
      commandPauseRef.current = () => sessionRef.current?.togglePaused();
    }
    if (commandMuteRef) {
      commandMuteRef.current = () => sessionRef.current?.toggleMuted();
    }
    if (commandTurnRef) {
      commandTurnRef.current = (quarters) => sessionRef.current?.turn(quarters);
    }
    if (commandTurnBackRef) {
      commandTurnBackRef.current = () => sessionRef.current?.turnBack();
    }
    if (commandLowRef) {
      commandLowRef.current = () => sessionRef.current?.toggleLow();
    }
    if (commandDaytimeRef) {
      commandDaytimeRef.current = () => sessionRef.current?.nextDaytime();
    }
    if (commandSeasonRef) {
      commandSeasonRef.current = (season) => sessionRef.current?.chooseSeason(season);
    }
    if (commandShowRef) {
      commandShowRef.current = (tile, to) => sessionRef.current?.showTile(tile, to);
    }
    if (commandSightRef) {
      commandSightRef.current = (tile) => sessionRef.current?.showSight(tile);
    }
    if (commandTaxRef) {
      commandTaxRef.current = (rate) => sessionRef.current?.chooseTaxRate(rate);
    }
    if (commandPictureRef) {
      commandPictureRef.current = () => sessionRef.current?.takePicture();
    }
    // Notify the page that the command refs are live, so it can drain any pre-mount
    // Toolbar clicks queued in pendingCommandsRef. Calls into the refs above resolve
    // to GameSession.setSpeedMultiplier/togglePaused, which queue internally until
    // gameLoop is constructed in start() — so no input is silently dropped (after hydration).
    onCommandsReady?.();
    void session.start(container, window.innerWidth, window.innerHeight);

    // Handle window resize
    const handleResize = () => {
      sessionRef.current?.resize(window.innerWidth, window.innerHeight);
    };
    window.addEventListener('resize', handleResize);

    // Cleanup function
    return () => {
      window.removeEventListener('resize', handleResize);
      if (commandSpeedRef) commandSpeedRef.current = null;
      if (commandPauseRef) commandPauseRef.current = null;
      if (commandMuteRef) commandMuteRef.current = null;
      if (commandTurnRef) commandTurnRef.current = null;
      if (commandTurnBackRef) commandTurnBackRef.current = null;
      if (commandLowRef) commandLowRef.current = null;
      if (commandDaytimeRef) commandDaytimeRef.current = null;
      if (commandSeasonRef) commandSeasonRef.current = null;
      if (commandShowRef) commandShowRef.current = null;
      if (commandSightRef) commandSightRef.current = null;
      if (commandTaxRef) commandTaxRef.current = null;
      if (commandPictureRef) commandPictureRef.current = null;
      session.dispose();
      sessionRef.current = null;
    };
  }, [commandSpeedRef, commandPauseRef, commandMuteRef, commandTurnRef, commandTurnBackRef, commandLowRef, commandDaytimeRef, commandSeasonRef, commandShowRef, commandSightRef, commandTaxRef, commandPictureRef, onCommandsReady]);

  return (
    <div
      ref={containerRef}
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        width: '100vw',
        height: '100vh',
      }}
    />
  );
}
