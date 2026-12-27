import { isStructureType } from '../core/StructureMap';
import type { PlannedBuildings } from '../render/structureLook';
import type { ActionPlan } from './CommandDispatcher';

/** The buildings that `plan` puts up or, if it can not or is too dear, would like to. Null for a tool that builds none. */
export function plannedBuildings({ tool, preview, reason }: ActionPlan): PlannedBuildings | null {
  if (!isStructureType(tool) || preview.pathTiles.length === 0) return null;
  const refused = reason !== null;
  if (tool !== 'park') return { type: tool, anchors: [preview.pathTiles[0]], refused };
  // A drag goes round what refuses it. Without money all its tiles are `rejected`, but not `refused`.
  const free = preview.pathTiles.filter((tile) => !preview.refused.has(tile));
  return { type: tool, anchors: free.length > 0 ? free : preview.pathTiles, refused };
}
