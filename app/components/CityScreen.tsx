'use client';

/**
 * The running game: canvas, HUD and toolbar for the city worldStore holds.
 * Mounted once per visit to a city, so every piece of state below starts fresh.
 */

import { useCallback, useRef, useState } from 'react';
import { useStatsHistory } from '@/app/hooks/useStatsHistory';
import { GameCanvas } from './GameCanvas';
import { GameHUD } from './GameHUD';
import { TileInfoPanel } from './TileInfoPanel';
import { Toolbar } from './Toolbar';
import { MilestoneBanner } from './MilestoneBanner';
import { StatusBar } from './StatusBar';
import { Tool } from '@/game/tools';
import type { DataView } from '@/game/render/dataView';
import { STARTING_FUNDS, EMPTY_CITY_HAPPINESS } from '@/game/core/World';
import { EMPTY_CITY_DEMAND } from '@/game/core/Demand';
import type { TileCoord, ScreenCoord } from '@/game/types/coordinates';
import type { TileInfo, TickUpdate } from '@/game/engine';
import { laborStatus } from '@/app/hooks/laborStatus';
import { budgetStatus } from '@/app/hooks/budgetStatus';
import { migrationStatus } from '@/app/hooks/migrationStatus';
import { milestoneStatus, lockedToolMessage } from '@/app/hooks/milestoneStatus';
import { FUNDING_FULL_PER_MILLE } from '@/game/core/serviceFunding';
import { missingForNext } from '@/game/core/milestones';
import { getWorld, saveWorld } from '@/game/core/worldStore';

export function CityScreen({ onMenu }: { onMenu: () => void }) {
  // Minimal React state: only UI display values
  const [selectedTile, setSelectedTile] = useState<TileCoord | null>(null);
  // Inspector snapshot + the cursor position that anchors its panel.
  const [inspect, setInspect] = useState<{ info: TileInfo; anchor: ScreenCoord } | null>(null);
  const [fps, setFps] = useState<number>(0);
  const [camera, setCamera] = useState({ x: 0, y: 0, zoom: 1 });
  const [sim, setSim] = useState<TickUpdate>({ tick: 0, dirt: 0, population: 0, money: STARTING_FUNDS, date: { year: 1, month: 1, day: 1 }, demand: EMPTY_CITY_DEMAND, happiness: EMPTY_CITY_HAPPINESS, congestion: 0, employed: 0, unemployed: 0, jobsCapacity: 0, monthlyIncome: 0, monthlyUpkeep: 0, serviceFundingPerMille: FUNDING_FULL_PER_MILLE, milestone: 0, missingForNext: missingForNext(0, []), growthBuildingsStanding: false });
  // Tier the banner is announcing; null once dismissed or timed out.
  const [reachedMilestone, setReachedMilestone] = useState<number | null>(null);
  const [currentTool, setCurrentTool] = useState<Tool>(Tool.SELECT);
  const [speedMultiplier, setSpeedMultiplier] = useState<1 | 2 | 3>(1);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  // React state is the single source of truth for the active data-view overlay.
  // useState's setter is already stable so no useCallback is needed.
  const [dataView, setDataView] = useState<DataView>('none');

  const speedCommandRef = useRef<((m: 1 | 2 | 3) => void) | null>(null);
  const pauseCommandRef = useRef<(() => void) | null>(null);
  const muteCommandRef = useRef<(() => void) | null>(null);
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
    setCamera({ x, y, zoom });
  }, []);

  const handleSimUpdate = useCallback((update: TickUpdate) => {
    setSim(update);
  }, []);

  // A SELECT click sends a snapshot + anchor; a non-SELECT click sends null,
  // which dismisses the panel.
  const handleTileInspect = useCallback((info: TileInfo | null, screen: ScreenCoord) => {
    setInspect(info ? { info, anchor: screen } : null);
  }, []);

  // Dismiss the inspector panel when switching to a non-SELECT tool, so a
  // build tool (even without clicking) hides stale tile info. Shared by the
  // Toolbar and the keyboard tool-change path.
  const handleToolChange = useCallback((tool: Tool) => {
    setCurrentTool(tool);
    if (tool !== Tool.SELECT) setInspect(null);
  }, []);

  const handleSpeedSync = useCallback((m: 1 | 2 | 3) => setSpeedMultiplier(m), []);
  const handlePauseSync = useCallback((p: boolean) => setPaused(p), []);

  const handleSpeedClick = useCallback((m: 1 | 2 | 3) => {
    if (speedCommandRef.current) {
      speedCommandRef.current(m);
    } else {
      pendingCommandsRef.current.speed = m;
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

  const labor = laborStatus({ employed: sim.employed, unemployed: sim.unemployed, jobsCapacity: sim.jobsCapacity });
  const budget = budgetStatus({ money: sim.money, monthlyIncome: sim.monthlyIncome, monthlyUpkeep: sim.monthlyUpkeep, serviceFundingPerMille: sim.serviceFundingPerMille });

  const migration = migrationStatus({ happiness: sim.happiness, monthlyNet: budget.netFlow, residentialDemand: sim.demand.residential, growthBuildingsStanding: sim.growthBuildingsStanding, underfunded: budget.underfunded });

  const milestone = milestoneStatus(sim.population, sim.milestone, sim.missingForNext, (budget.warning ? 1 : 0) + (labor.warning ? 1 : 0), migration.slowed);

  // Accumulate display-only sample history for the StatsPanel charts.
  // labor.rate (0..1) matches the happiness/congestion convention; percent formatting happens in the chart.
  const statsSamples = useStatsHistory(sim.tick, sim.population, sim.money, sim.happiness, sim.congestion, labor.rate);

  const dismissMilestone = useCallback(() => setReachedMilestone(null), []);

  const handleMenu = () => {
    if (saveWorld(getWorld()) || window.confirm('This city could not be saved. If you leave, everything not yet saved is lost. Leave anyway?')) {
      onMenu();
    }
  };

  return (
    <div style={{ width: '100vw', height: '100vh', overflow: 'hidden', backgroundColor: '#1a1a1a' }}>
      <GameCanvas
        onTileClick={setSelectedTile}
        onTileInspect={handleTileInspect}
        onFpsUpdate={setFps}
        onCameraUpdate={handleCameraUpdate}
        onTickUpdate={handleSimUpdate}
        onMilestone={setReachedMilestone}
        currentTool={currentTool}
        onToolChange={handleToolChange}
        commandSpeedRef={speedCommandRef}
        commandPauseRef={pauseCommandRef}
        commandMuteRef={muteCommandRef}
        onCommandsReady={handleCommandsReady}
        onSpeedChange={handleSpeedSync}
        onPauseChange={handlePauseSync}
        onMuteChange={setMuted}
        dataView={dataView}
      />
      <button
        onClick={handleMenu}
        style={{
          position: 'fixed',
          top: '16px',
          right: '16px',
          padding: '8px 16px',
          backgroundColor: 'rgba(60, 60, 60, 0.8)',
          color: 'white',
          border: '2px solid transparent',
          borderRadius: '4px',
          cursor: 'pointer',
          fontFamily: 'monospace',
          fontSize: '14px',
          // Above the HUD, which covers this corner on a phone.
          zIndex: 1001,
        }}
      >
        Menu
      </button>
      <GameHUD
        selectedTile={selectedTile}
        fps={fps}
        cameraX={camera.x}
        cameraY={camera.y}
        cameraZoom={camera.zoom}
        tick={sim.tick}
        dirt={sim.dirt}
        population={sim.population}
        money={sim.money}
        date={sim.date}
        demand={sim.demand}
        happiness={sim.happiness}
        happinessText={migration.text}
        currentTool={currentTool}
        speedMultiplier={speedMultiplier}
        paused={paused}
        statsSamples={statsSamples}
        labor={labor}
        budget={budget}
        milestone={milestone}
        dataView={dataView}
        onDataViewChange={setDataView}
      />
      <MilestoneBanner
        reached={reachedMilestone}
        lockedText={lockedToolMessage(currentTool, sim.population, sim.milestone, sim.missingForNext)}
        onDismiss={dismissMilestone}
      />
      <TileInfoPanel
        info={inspect?.info ?? null}
        anchor={inspect?.anchor ?? null}
        onClose={() => setInspect(null)}
      />
      <Toolbar
        currentTool={currentTool}
        onToolChange={handleToolChange}
        milestone={sim.milestone}
        paused={paused}
        speedMultiplier={speedMultiplier}
        onPauseToggle={handlePauseClick}
        onSpeedChange={handleSpeedClick}
        muted={muted}
        onMuteToggle={handleMuteClick}
      />
      <StatusBar />
    </div>
  );
}
