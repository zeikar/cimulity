import { requiredMilestone } from '../core/milestones';
import { isStructureType } from '../core/StructureMap';
import { Tool } from './Tool';

/** The letter that chooses each tool, as the toolbar shows it. All plants share one, and so do the harbours and the airport, see `toolForKey`. M is Mute; Escape also chooses Select. */
export const TOOL_KEYS: Record<Tool, string> = {
  [Tool.SELECT]: 'S',
  [Tool.ROAD]: 'T',
  [Tool.ZONE_RESIDENTIAL]: 'Q',
  [Tool.ZONE_COMMERCIAL]: 'W',
  [Tool.ZONE_INDUSTRIAL]: 'E',
  [Tool.POWER_PLANT]: 'P',
  [Tool.WIND_TURBINE]: 'P',
  [Tool.SOLAR_FARM]: 'P',
  [Tool.NUCLEAR_PLANT]: 'P',
  [Tool.FUSION_PLANT]: 'P',
  [Tool.WATER_TOWER]: 'A', // aqua
  [Tool.POLICE_STATION]: 'C', // cops
  [Tool.FIRE_STATION]: 'D',
  [Tool.HOSPITAL]: 'H',
  [Tool.SCHOOL]: 'L',
  [Tool.PARK]: 'K',
  [Tool.CENTRAL_STATION]: 'N',
  [Tool.HARBOUR]: 'I', // imports
  [Tool.FERRY_TERMINAL]: 'I',
  [Tool.AIRPORT]: 'I',
  [Tool.BOTANICAL_GARDEN]: 'O', // orangery
  [Tool.SKY_TOWER]: 'Y',
  [Tool.BUS_STOP]: 'U', // bus
  [Tool.RAIL]: 'V', // viaduct
  [Tool.SUBWAY]: 'J', // journey
  [Tool.TERRAIN_UP]: 'R',
  [Tool.TERRAIN_DOWN]: 'F',
  [Tool.TERRAIN_LEVEL]: 'G',
  [Tool.BULLDOZE]: 'B',
};

/** What the key of `last` takes in hand: that one, or with a tool of the same key in hand already the next one that the city has unlocked. */
export function toolForKey(held: Tool, last: Tool, milestone: number): Tool {
  if (TOOL_KEYS[held] !== TOOL_KEYS[last]) return last;
  const open = Object.values(Tool).filter((tool) => TOOL_KEYS[tool] === TOOL_KEYS[last] && (!isStructureType(tool) || requiredMilestone(tool) <= milestone));
  return open[(open.indexOf(held) + 1) % open.length] ?? held;
}
