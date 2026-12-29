/**
 * Which form a skyscraper or a tower of homes gets. They are what one sees of a city first, so equal ones must not stand near
 * each other, across a street or a corner either; `formAt`, which all other buildings follow, knows the place and not the
 * neighbours. Pure, but for the towers it remembers.
 */

import { doorOf, isSkyscraper, type Building, type BuildingType } from '../core/Building';
import type { Rect } from '../core/buildingFootprint';
import { isGiantSize } from '../core/growthConstants';
import type { TileCoord } from '../types/coordinates';
import { coreOf, turnOf, type CityView } from './cityView';
import type { Turn } from './turn';
import { hash01 } from './visuals/polygon/buildingKit';
import { FORMS, formAt, GARDEN_TOWER, isHomeTower, LARGE_FORMS, quarterAt, SIGNATURE, skyscraperClass, TWINS } from './visuals/polygon/zoneLooks';

interface Tower {
  readonly id: number;
  readonly type: BuildingType;
  /** As core has it. */
  readonly rect: Rect;
  readonly form: number;
  /** Those of the same use with the same one look alike. */
  readonly look: string;
}

/**
 * The forms that a tower can have on its land, in the order in which its place prefers them. `far`: tiles from which on two equal
 * ones are far enough apart, and this order decides. Without such a limit each form would follow from every tower of the city, and
 * after loading, half of them could have another one: that was so in grown cities with the twelve forms for 3 by 3 tiles.
 */
function choicesFor({ type, structureRect: { w, h } }: Building, { x, y }: TileCoord): { forms: number[]; far: number } {
  const from = (first: number, count: number): number[] => Array.from({ length: count }, (_, i) => (first + i) % count);
  // So the first of a city is always the twins, and the second the garden tower.
  if (type === 'commercial' && isGiantSize({ w, h })) return { forms: [TWINS, GARDEN_TOWER], far: Infinity };
  if (type === 'commercial' && skyscraperClass(w, h) === 4) return { forms: from(Math.floor(hash01(x, y, 61) * LARGE_FORMS), LARGE_FORMS), far: 10 };
  return { forms: from(formAt(x, y), FORMS), far: 7 };
}

/** Asked of every building of the city, in some frames too, so it copies none. */
const isTower = ({ type, density, structureRect: { w, h } }: Building): boolean => density === 2 && (isSkyscraper({ type, density }) || isHomeTower({ type, density, w, h }));

const lookOf = ({ type }: Building, form: number, quarter: number): string => `${form}${type === 'commercial' && form === SIGNATURE ? ` ${quarter}` : ''}`;

/** Between the middles, squared, in tiles. */
const distance = (a: Rect, b: Rect): number => (a.x + a.w / 2 - b.x - b.w / 2) ** 2 + (a.y + a.h / 2 - b.y - b.h / 2) ** 2;

/** What was chosen, so that a tower keeps its form for as long as it stands, whatever comes and goes round it. */
const known = new WeakMap<Building, Tower>();

/** The form whose nearest like among `standing` is farthest away; of equal ones that which comes first for the place. */
function choose(building: Building, standing: readonly Tower[], turn: Turn): Tower {
  const { id, structureRect: rect } = building;
  const door = turn.place(doorOf(building));
  const quarter = quarterAt(door.x, door.y);
  const { forms, far } = choicesFor(building, door);
  const others = standing.filter(({ type }) => type === building.type);
  // In a city of few towers the nearest one stands farther away, and must differ all the same.
  const enough = Math.max(far ** 2, 1 + Math.min(...others.map((tower) => distance(tower.rect, rect))));
  let best: Tower | null = null;
  let farthest = -1;
  for (const form of forms) {
    const look = lookOf(building, form, quarter);
    const nearest = Math.min(enough, ...others.flatMap((tower) => (tower.look === look ? [distance(tower.rect, rect)] : [])));
    if (nearest <= farthest) continue;
    farthest = nearest;
    best = { id, type: building.type, rect, form, look };
  }
  return best!;
}

/**
 * The form of each tower of the city, by its id. Nothing about it is saved: after loading they are gone through by age. So one can
 * get another form if it once had to avoid a tower that is gone since, or if ages do not tell the order in which they came,
 * as when one of them stood without power or a road for a time and did not age. What follows from that ends where the limit does.
 */
export function towerForms(city: CityView): ReadonlyMap<number, number> {
  const standing: Tower[] = [];
  const arrived: Building[] = [];
  for (const building of coreOf(city).getMap().getBuildings().iterBuildings()) {
    if (!isTower(building)) continue;
    const tower = known.get(building);
    // Core gives it another rectangle when it grows, and it is drawn anew then anyway.
    if (tower?.rect === building.structureRect) standing.push(tower);
    else arrived.push(building);
  }
  // Ids tell less: a tower can be an old house that got denser. An age counts from the last growth, and is saved.
  arrived.sort((a, b) => b.age - a.age || a.id - b.id);
  for (const building of arrived) {
    const tower = choose(building, standing, turnOf(city));
    known.set(building, tower);
    standing.push(tower);
  }
  return new Map(standing.map(({ id, form }) => [id, form]));
}
