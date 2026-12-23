/** Development only. The playtest skill reads "Selected Tile:" from it, and scripts read its props from React, so keep both. */

import type { TileCoord } from '@/game/types/coordinates';
import { Tool } from '@/game/tools';
import { TOOL_INFO } from '@/app/hooks/toolInfo';

export interface DebugPanelProps {
  selectedTile: TileCoord | null;
  fps: number;
  tick: number;
  dirt: number;
  cameraX: number;
  cameraY: number;
  cameraZoom: number;
  currentTool: Tool;
  speedMultiplier: 1 | 2 | 3;
  paused: boolean;
}

export function DebugPanel({ selectedTile, fps, tick, dirt, cameraX, cameraY, cameraZoom, currentTool, speedMultiplier, paused }: DebugPanelProps) {
  const lines: [string, string | number][] = [
    ['FPS', fps],
    ['Speed', `${speedMultiplier}x`],
    ['Status', paused ? 'Paused' : 'Running'],
    ['Tick', tick],
    ['Dirt', dirt],
    ['Tool', TOOL_INFO[currentTool].name],
    ['Selected Tile', selectedTile ? `(${selectedTile.x}, ${selectedTile.y})` : 'None'],
    ['Camera', `(${Math.round(cameraX)}, ${Math.round(cameraY)}) | Zoom: ${cameraZoom.toFixed(2)}`],
  ];
  return (
    // Between the two side columns. Without room there it has no height, but its text can still be read from the page.
    <div className="h-0 overflow-hidden rounded-md bg-panel text-[12px] text-dim lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:h-auto lg:self-end lg:justify-self-start lg:px-3 lg:py-2">
      <div>DEBUG</div>
      {lines.map(([label, value]) => <div key={label}><strong>{label}:</strong> {value}</div>)}
    </div>
  );
}
