import { requiredMilestone } from '../core/milestones';
import { isPowerPlant } from '../core/StructureMap';
import { Tool } from './Tool';

/** The letter that chooses each tool, as the toolbar shows it. All plants share one, see `plantForKey`. M is Mute; Escape also chooses Select. */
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
  [Tool.BOTANICAL_GARDEN]: 'O', // orangery
  [Tool.SKY_TOWER]: 'Y',
  [Tool.RAIL]: 'V', // viaduct
  [Tool.TERRAIN_UP]: 'R',
  [Tool.TERRAIN_DOWN]: 'F',
  [Tool.TERRAIN_LEVEL]: 'G',
  [Tool.BULLDOZE]: 'B',
};

/** What the key of the plants takes in hand: the one used `last`, or with a plant in hand already the next one that the city has unlocked. */
export function plantForKey(held: Tool, last: Tool, milestone: number): Tool {
  if (!isPowerPlant(held)) return last;
  const open = Object.values(Tool).filter((tool) => isPowerPlant(tool) && requiredMilestone(tool) <= milestone);
  return open[(open.indexOf(held) + 1) % open.length];
}
