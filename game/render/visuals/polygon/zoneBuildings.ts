/** Recipes for zone buildings: a look -> kit. Pure. */

import type { Frontage, Rect } from '@/game/core/buildingFootprint';
import { doorOf, isSkyscraper, type BuildingType } from '@/game/core/Building';
import { BuildingKit, hash01 } from './buildingKit';
import { factory } from './factories';
import { homes, isPainted } from './homes';
import { shops } from './offices';
import { facesStreet } from './shopCourts';
import { tradeShop } from './shopTrades';
import { skyscraper } from './skyscrapers';
import { WILD } from '../style/yardColors';
import { NOT_TURNED, type Turn } from '../../turn';
import { canHaveCharm, canHaveTrade, charmAt, formAt, lamplightOf, lookVariant, quarterAt, tradeAt, type ZoneLook } from './zoneLooks';

export * from './zoneLooks';

/**
 * What a building in the city looks like. Its condition is the caller's. `structureRect` is that of the picture, but
 * `frontage` the side in core: form and quarter belong to a place in core, so a building keeps them from every side. `form`: of a
 * skyscraper or a tower of homes, from `towerForms`.
 */
export function zoneLookOf(b: { id: number; type: BuildingType; level: number; density: 0 | 1 | 2; structureRect: Rect; frontage: Frontage; turn?: Turn; form?: number }): Omit<ZoneLook, 'condition'> {
  const turn = b.turn ?? NOT_TURNED;
  const corner = turn.place(doorOf({ structureRect: turn.coreRect(b.structureRect), frontage: b.frontage }));
  const { w, h } = b.structureRect;
  const look: Omit<ZoneLook, 'condition'> = { type: b.type, level: b.level, density: b.density, w, h, form: b.form ?? formAt(corner.x, corner.y), quarter: quarterAt(corner.x, corner.y), variant: lookVariant(b.id), trade: canHaveTrade(b) ? tradeAt(corner.x, corner.y) : undefined, charm: canHaveCharm({ ...b, w, h }) ? charmAt(corner.x, corner.y) : undefined };
  const alongX = (b.frontage === 'N' || b.frontage === 'S') === (turn.direction % 2 === 0);
  if (b.type === 'commercial' && b.density === 1) look.slim = (alongX ? w : h) === 1;
  // Or it would have a second drawing just like the first from every other side.
  if (!facesStreet(look) && !isPainted(look)) return look;
  return { ...look, street: alongX ? 'x' : 'y' };
}

export const lookKey = ({ type, level, density, w, h, form, quarter, variant, trade, charm, street, slim }: Omit<ZoneLook, 'condition'>): string =>
  `${type}:${level}:${density}:${w}x${h}:${form}:${quarter}:${variant}:${trade ?? charm ?? ''}:${street ?? ''}:${slim ? 'slim' : ''}`;

export function drawZoneBuilding(look: ZoneLook): BuildingKit {
  const k = new BuildingKit(look.condition, look.variant);
  if (look.level <= 0) return k;
  k.lamplight = lamplightOf(look);
  if (look.type === 'residential') homes(k, look);
  else if (look.trade) tradeShop(k, look, look.trade);
  else if (isSkyscraper(look)) skyscraper(k, look);
  else if (look.type === 'commercial') shops(k, look);
  else factory(k, look);
  if (look.condition === 'derelict') weeds(k, look);
  return k;
}

function weeds(k: BuildingKit, { w, h, variant }: ZoneLook): void {
  // Alive, so without the dust that covers everything else: in its colour they were stones.
  const wild = new BuildingKit('normal', variant);
  for (let i = 0; i < 2 + w; i++) wild.bush(w * (0.1 + 0.85 * hash01(variant, i, 5)), h * 0.97, 0, 3.4, WILD.light);
  k.shapes.push(...wild.shapes);
}
