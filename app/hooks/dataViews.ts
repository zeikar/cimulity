/** Which data views a city offers, and which one its map shows. Pure. */

import type { DataView } from '@/game/render/dataView';
import { Tool } from '@/game/tools';
import { toolLockedUntil } from './milestoneStatus';

/** Whether the Data panel has a button for `view`: that of the subway comes with its tool. */
export const offersView = (view: DataView, milestone: number): boolean => view !== 'subway' || toolLockedUntil(Tool.SUBWAY, milestone) === null;

/** With the subway in hand the map shows it, unless the player chose a view. Nothing has to be put back after that. */
export const shownView = (chosen: DataView, tool: Tool, milestone: number): DataView =>
  chosen === 'none' && tool === Tool.SUBWAY && offersView('subway', milestone) ? 'subway' : chosen;
