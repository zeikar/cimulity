import { Tool } from './Tool';

/** The letter that chooses each tool, as the toolbar shows it. M is Mute; Escape also chooses Select. */
export const TOOL_KEYS: Record<Tool, string> = {
  [Tool.SELECT]: 'S',
  [Tool.ROAD]: 'T',
  [Tool.ZONE_RESIDENTIAL]: 'Q',
  [Tool.ZONE_COMMERCIAL]: 'W',
  [Tool.ZONE_INDUSTRIAL]: 'E',
  [Tool.POWER_PLANT]: 'P',
  [Tool.WATER_TOWER]: 'A', // aqua
  [Tool.POLICE_STATION]: 'C', // cops
  [Tool.FIRE_STATION]: 'D',
  [Tool.HOSPITAL]: 'H',
  [Tool.SCHOOL]: 'L',
  [Tool.PARK]: 'K',
  [Tool.CENTRAL_STATION]: 'N',
  [Tool.BOTANICAL_GARDEN]: 'O', // orangery
  [Tool.SKY_TOWER]: 'Y',
  [Tool.RAIL]: 'V', // viaduct
  [Tool.TERRAIN_UP]: 'R',
  [Tool.TERRAIN_DOWN]: 'F',
  [Tool.TERRAIN_LEVEL]: 'G',
  [Tool.BULLDOZE]: 'B',
};
