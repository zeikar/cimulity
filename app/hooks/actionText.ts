// actionText: every sentence about the tool in hand and what it would do. Pure, so the wording stays under test.

import type { ActionPlan } from '@/game/engine';
import { MILESTONES } from '@/game/core/milestones';
import { isStructureType } from '@/game/core/StructureMap';
import { SETTLEMENT_RESERVE } from '@/game/core/World';
import { Tool } from '@/game/tools';
import type { GroundHold, Holder } from '@/game/tools/groundHold';
import { TOOL_INFO, ZONE_NAMES, formatNumber, priceText, tooDear } from './toolInfo';
import type { ToolCity } from './toolInfo';

type Reason = NonNullable<ActionPlan['reason']>;

/** Reasons that do not turn the footprint red: moving along an existing road must not fill the strip with red. */
const ONLY_AFTER_THE_CLICK: ReadonlySet<Reason> = new Set<Reason>(['same', 'nothing', 'occupied', 'ground']);

const GROUND: Partial<Record<Tool, string>> = {
  [Tool.TERRAIN_UP]: 'The ground cannot go higher here.',
  [Tool.TERRAIN_DOWN]: 'The ground cannot go lower here.',
  [Tool.TERRAIN_LEVEL]: 'The ground is already level.',
};

const HOLDERS: Record<Holder, string> = { road: 'road', zone: 'zoned land', building: 'building' };

/** What holds ground that Level cannot even out, and what to do. Road says it too, or the two would send the player to each other. */
function holdText({ by, side, from, click }: GroundHold): string {
  if (by === null) return from === null ? 'The ground around it is too steep. Level a larger area.' : `The ${HOLDERS[from]} beside it holds the ground. Drag Level from there.`;
  if (click) return `The ${HOLDERS[by]} beside it holds the ground. Click the slope with ${TOOL_INFO[click].name}, then a road fits.`;
  const remove = by === 'building' ? 'it' : 'that part';
  if (from === null) return `The ${HOLDERS[by]} beside it holds the ground. Bulldoze ${remove}, then use Level.`;
  const alike = by === from;
  return `The ${alike ? `${side} ` : ''}${HOLDERS[by]} beside it holds the ground. Bulldoze ${remove}, then drag Level from the ${alike ? 'other ' : ''}${HOLDERS[from]}.`;
}

/** Why an action changes nothing, or null when it does change something. `lockedText` is from lockedToolMessage. */
export function refusalText({ tool, reason, cost, money, hold }: ActionPlan, lockedText: string | null): string | null {
  switch (reason) {
    case null: return null;
    case 'locked': return lockedText;
    case 'money': return `Not enough money: this costs ${formatNumber(cost)}, you have ${formatNumber(money)}.`;
    case 'reserve': return `Until this is a ${MILESTONES[1].name}, keep ${formatNumber(SETTLEMENT_RESERVE)} for its first homes. This costs ${formatNumber(cost)}, you have ${formatNumber(money)}.`;
    case 'off-map': return 'That goes past the edge of the map.';
    case 'building': return 'A building is in the way. Bulldoze it first.';
    case 'zone': return 'This land is zoned. Bulldoze it first.';
    case 'road': return 'A road is in the way. Bulldoze it first.';
    case 'water': return 'There is water here. Use Raise first.';
    case 'slope': return tool === Tool.ROAD ? `Too steep for a road. ${hold ? holdText(hold) : 'Use Level first.'}` : 'The ground is not flat. Use Level first.';
    case 'same': return tool === Tool.ROAD || tool === Tool.PARK ? `There is a ${tool} here already.` : `This land is already ${TOOL_INFO[tool].name.toLowerCase()}.`;
    case 'nothing': return 'There is nothing to bulldoze here.';
    case 'occupied': return 'Ground under roads, zones and buildings cannot be reshaped.';
    case 'ground': return hold ? holdText(hold) : GROUND[tool] ?? null;
  }
}

const OFF_ROAD = 'No road touches it here.';

/** What to say after an action that worked, or null. */
export function afterText({ reason, offRoad }: ActionPlan): string | null {
  return reason === null && offRoad ? `${OFF_ROAD} It does nothing until one does.` : null;
}

function count(n: number, noun: string): string {
  return `${formatNumber(n)} ${noun}${n === 1 ? '' : 's'}`;
}

/** Names a single building: the ground under the pointer can belong to another one than the tower drawn there. */
function removedText(removes: ActionPlan['removes']): string {
  if (removes.length === 0) return '';
  if (removes.length > 1) return ` Removes ${count(removes.length, 'building')}.`;
  const [kind] = removes;
  return ` Removes ${isStructureType(kind) ? TOOL_INFO[kind].name : `1 ${ZONE_NAMES[kind].toLowerCase()} building`}.`;
}

/** What the action will cost and take away, where that is more than the price in the description. */
function effectText({ tool, tiles, changes, cost, money, removes }: ActionPlan, city: ToolCity): string | null {
  const { name, group, description } = TOOL_INFO[tool];
  if (group === 'Terrain') {
    const changed = count(changes, 'tile');
    // One click changes tiles around the one it is on, so the price of one tile is not the price of a click.
    if (tiles === 1) return `${name} ${description(city)} Here: ${changed}, ${formatNumber(cost)}.`;
    return `${name}, ${changed} ${changes === 1 ? 'changes' : 'change'}, ${formatNumber(cost)}.`;
  }
  const removed = removedText(removes);
  // Bulldoze takes no more than the treasury has.
  if (group === 'Bulldoze') return removes.length === 0 ? null : `${name} costs ${formatNumber(Math.min(cost, money))}.${removed}`;
  if (group !== 'Road' && group !== 'Zones' && tool !== Tool.PARK) return null;
  if (tiles === 1 && removes.length === 0) return null;
  return `${name}, ${changes < tiles ? `${formatNumber(changes)} of ` : ''}${count(tiles, 'tile')}, ${formatNumber(cost)}.${removed}`;
}

export interface StripText {
  tone: 'plain' | 'warn' | 'bad';
  /** Begins with the name of the tool, which the strip sets in bold. */
  text: string;
  /** Follows the description on a touch screen. */
  touchHint?: string;
}

/** The strip above the toolbar, or null for Select, which has none. `plan` is what a click or the drag would do now, if the pointer is on the map. */
export function stripText(tool: Tool, city: ToolCity & { money: number }, plan: ActionPlan | null, lockedText: string | null): StripText | null {
  if (tool === Tool.SELECT) return null;
  const { name, cost, upkeep, description } = TOOL_INFO[tool];
  if (lockedText !== null) return { tone: 'warn', text: `${lockedText} Costs ${priceText(cost(city), upkeep)}.` };
  // A plan can be a moment older than the tool.
  if (plan !== null && plan.tool === tool) {
    const effect = plan.reason === null ? effectText(plan, city) : null;
    if (effect !== null) return { tone: 'plain', text: effect };
    const refusal = plan.reason === null || ONLY_AFTER_THE_CLICK.has(plan.reason) ? null : refusalText(plan, lockedText);
    if (refusal !== null) return { tone: 'bad', text: `${name} ${refusal}` };
    if (plan.offRoad) return { tone: 'warn', text: `${name} ${priceText(cost(city), upkeep)}. ${OFF_ROAD}` };
  }
  if (tooDear(tool, city, city.money)) return { tone: 'warn', text: `${name} ${priceText(cost(city), upkeep)}. You have ${formatNumber(city.money)}.`, touchHint: touchHint(tool) };
  return { tone: 'plain', text: `${name} ${description(city)}`, touchHint: touchHint(tool) };
}

/** One finger builds with some tools and moves the map with the others, which need no hint. */
function touchHint(tool: Tool): string | undefined {
  const { group } = TOOL_INFO[tool];
  if (group === 'Select' || (group === 'Buildings' && tool !== Tool.PARK)) return undefined;
  // With no pointer over the map, nothing else says before a tap that it changes the neighbours too.
  return `${group === 'Bulldoze' ? 'Drag clears a box. ' : group === 'Terrain' ? 'A tap changes up to 9 tiles. ' : ''}Two fingers move the map.`;
}
