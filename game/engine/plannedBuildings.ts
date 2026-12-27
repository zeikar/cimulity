import { isStructureType } from '../core/StructureMap';
import type { PlannedBuildings } from '../render/structureLook';
import type { ActionPlan } from './CommandDispatcher';

/** The buildings that `plan` puts up or, if it can not or is too dear, would like to. Null for a tool that builds none. */
export function plannedBuildings({ tool, preview, reason }: ActionPlan): PlannedBuildings | null {
  if (!isStructureType(tool) || preview.pathTiles.length === 0) return null;
  const refused = reason !== null;
  // Without two banks there is nothing to draw.
  if (tool === 'hydro_dam' && preview.pathTiles.length === 1) return null;
  if (tool !== 'park') return { type: tool, footprints: [preview.pathTiles], refused };
  // A drag goes round what refuses it. Without money all its tiles are `rejected`, but not `refused`.
  const free = preview.pathTiles.filter((tile) => !preview.refused.has(tile));
  return { type: tool, footprints: (free.length > 0 ? free : preview.pathTiles).map((tile) => [tile]), refused };
}
