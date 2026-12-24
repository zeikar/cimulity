/** Recipes for zone buildings: a look -> kit. Pure. */

import type { Frontage, Rect } from '@/game/core/buildingFootprint';
import type { BuildingType } from '@/game/core/Building';
import { BuildingKit, hash01 } from './buildingKit';
import { factory } from './factories';
import { homes } from './homes';
import { shops } from './offices';
import { formAt, lookVariant, quarterAt, streetCorner, type ZoneLook } from './zoneLooks';

export * from './zoneLooks';

/** What a building in the city looks like. Its condition is the caller's. */
export function zoneLookOf(b: { id: number; type: BuildingType; level: number; density: 0 | 1 | 2; structureRect: Rect; frontage: Frontage }): Omit<ZoneLook, 'condition'> {
  const corner = streetCorner(b.structureRect, b.frontage);
  const { w, h } = b.structureRect;
  return { type: b.type, level: b.level, density: b.density, w, h, form: formAt(corner.x, corner.y), quarter: quarterAt(corner.x, corner.y), variant: lookVariant(b.id) };
}

export const lookKey = ({ type, level, density, w, h, form, quarter, variant }: Omit<ZoneLook, 'condition'>): string =>
  `${type}:${level}:${density}:${w}x${h}:${form}:${quarter}:${variant}`;

export function drawZoneBuilding(look: ZoneLook): BuildingKit {
  const k = new BuildingKit(look.condition, look.variant);
  if (look.level <= 0) return k;
  if (look.type === 'residential') homes(k, look);
  else if (look.type === 'commercial') shops(k, look);
  else factory(k, look);
  if (look.condition === 'derelict') weeds(k, look);
  return k;
}

function weeds(k: BuildingKit, { w, h, variant }: ZoneLook): void {
  for (let i = 0; i < 2 + w; i++) k.bush(w * (0.1 + 0.85 * hash01(variant, i, 5)), h * 0.97, 0, 3.4, 0x9c9a3a);
}
