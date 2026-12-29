/**
 * What a zone building looks like: its form, its colours and its height. All of it follows from the building itself and the
 * place it stands on, never from another map, so a drawing never goes out of date. Pure.
 */

import { isSkyscraper, type BuildingType } from '@/game/core/Building';
import { isGiantSize } from '@/game/core/growthConstants';
import { LAMPLIGHTS } from '../style/daylight';
import { hash01, type Axis, type Condition } from './buildingKit';
import { restOf } from './decorationPlacement';

/** Colours and lit windows within a form. */
export const LOOK_VARIANTS = 16;
/** Forms of each state. Five, so that `formAt` can tell four neighbours in a row apart. */
export const FORMS = 5;
/** Of skyscrapers: another tower in each quarter. */
export const SIGNATURE = 4;
/** Kinds of neighbourhood: old brick, white garden, terracotta, harbour. */
export const QUARTERS = 4;

/** What a shop can be instead of one more office with a shop below it. */
export type Trade = 'cinema' | 'hotel' | 'store' | 'bank';

/** What a small house can have of its own. */
export type Charm = 'turret' | 'timber' | 'boat' | 'winterGarden' | 'ivy' | 'bakery';
/** What an industry makes from level 4 on, in the order of the forms: see TRADES in factories.ts. */
export const FACTORIES = ['machine_works', 'brewery', 'sawmill', 'grain_mill', 'assembly_plant'] as const;
export const FACTORY_LEVEL = 4;

export type ZoneLook = {
  type: BuildingType;
  level: number;
  density: 0 | 1 | 2;
  w: number;
  h: number;
  /** Which of the `FORMS` massings, and on the largest land another of its own. */
  form: number;
  /** Which of the `QUARTERS` colour families. */
  quarter: number;
  variant: number;
  /** Only of shops that `canHaveTrade`. */
  trade?: Trade;
  /** Only of homes that `canHaveCharm`. */
  charm?: Charm;
  /** The way the street runs in the picture. Only of homes that turn their gables to it, and of shops that have their court there. */
  street?: Axis;
  /** Only of Medium shops: one tile wide along its street, where fewer floors are allowed. */
  slim?: boolean;
  condition: Condition;
};

export function lookVariant(id: number): number {
  return Math.floor(hash01(id, 77) * LOOK_VARIANTS);
}

/** One colour for all lamps of a building. Three homes in ten have the rose one, and the forms for the largest land never the cool one: it would fight the gold light on them. */
export function lamplightOf({ type, variant, form }: Pick<ZoneLook, 'type' | 'variant' | 'form'>): number {
  if (form >= FORMS) return LAMPLIGHTS.commercial[variant % 2 ? 2 : 0];
  if (type === 'residential') return LAMPLIGHTS.residential[variant % 3 === 2 ? 1 : 0];
  return LAMPLIGHTS[type][variant % LAMPLIGHTS[type].length];
}

/** Numbers below `count`, each unlike the `count - 2` before it, in an order that does not repeat: streets five tiles apart would all look the same with one that does. */
export function shuffled(salt: number, count = FORMS): (i: number) => number {
  const numbers: number[] = [];
  /** Those of -1, -2 and so on. */
  const below: number[] = [];
  const next = (n: number, last: readonly number[]) => {
    const free = Array.from({ length: count }, (_, form) => form).filter((form) => !last.slice(2 - count).includes(form));
    return free[Math.floor(hash01(n, salt) * free.length)];
  };
  return (i) => {
    for (let n = numbers.length; n <= Math.max(i, count); n++) numbers.push(next(n, numbers));
    for (let n = below.length; n < -i; n++) below.push(next(-1 - n, [...numbers.slice(0, count).reverse(), ...below]));
    return i < 0 ? below[-1 - i] : numbers[i];
  };
}
const columnForm = shuffled(21);
const rowForm = shuffled(22);

/** `x`, `y`: a place, see `Turn.place`, as of all here. Two buildings up to three tiles apart along a street never get the same form. Towers look round first: see towerForms.ts. */
export function formAt(x: number, y: number): number {
  return (columnForm(x) + rowForm(y)) % FORMS;
}

/** Of a skyscraper on 3 by 3 tiles: the `FORMS` of any other, and after them those of skyscrapersLarge.ts. */
export const LARGE_FORMS = FORMS + 7;
/** The two on 3 by 4 tiles: see skyscrapersGiant.ts. */
export const TWINS = LARGE_FORMS;
export const GARDEN_TOWER = TWINS + 1;

/** Each stands twice, five apart or more: see `tradeAt`. */
const TRADES: readonly (Trade | undefined)[] = ['cinema', 'hotel', 'store', 'bank', undefined, 'cinema', 'hotel', 'store', 'bank', undefined, undefined];

/**
 * The trade of a shop whose door is on this tile. One tile in each cell of 2 x 2 can have one, and cells next to each other
 * never have the same, so that about one shop in six is a landmark of its street, and never two alike side by side.
 */
export function tradeAt(x: number, y: number): Trade | undefined {
  const [i, j] = [x >> 1, y >> 1];
  if (Math.floor(hash01(i, j, 51) * 4) !== (x & 1) + 2 * (y & 1)) return undefined;
  // Eleven cells do not fall in step with the usual blocks of streets, which would have nothing but banks.
  return TRADES[restOf(i + 3 * j, TRADES.length)];
}

/** A kiosk is too small for one, and a skyscraper has a form of its own. */
export const canHaveTrade = ({ type, level, density }: Pick<ZoneLook, 'type' | 'level' | 'density'>): boolean => type === 'commercial' && level > 1 && density < 2;

const CHARMS: readonly (Charm | undefined)[] = ['turret', undefined, 'bakery', undefined, 'timber', undefined, 'boat', undefined, 'winterGarden', undefined, 'ivy', undefined, undefined];

/** The same for small houses: about one in eight has something of its own, and never two alike side by side. */
export function charmAt(x: number, y: number): Charm | undefined {
  const [i, j] = [x >> 1, y >> 1];
  if (Math.floor(hash01(i, j, 61) * 4) !== (x & 1) + 2 * (y & 1)) return undefined;
  return CHARMS[restOf(i + 5 * j, CHARMS.length)];
}

/** On one tile, from the level at which a house is large enough for one until it becomes a block of flats. */
export const canHaveCharm = ({ type, level, density, w, h }: Pick<ZoneLook, 'type' | 'level' | 'density' | 'w' | 'h'>): boolean =>
  type === 'residential' && density === 0 && (level === 3 || level === 4) && w * h === 1;

/** Tiles between the middles of two neighbourhoods. */
const QUARTER_SIZE = 12;

/** The neighbourhood a tile belongs to: that of the nearest middle. The middles stand on a grid, moved about. */
export function quarterAt(x: number, y: number): number {
  let best = Infinity;
  let quarter = 0;
  const [cx, cy] = [Math.floor(x / QUARTER_SIZE), Math.floor(y / QUARTER_SIZE)];
  for (let j = cy - 1; j <= cy + 1; j++) for (let i = cx - 1; i <= cx + 1; i++) {
    const dx = (i + 0.15 + 0.7 * hash01(i, j, 11)) * QUARTER_SIZE - x;
    const dy = (j + 0.15 + 0.7 * hash01(i, j, 12)) * QUARTER_SIZE - y;
    const distance = dx * dx + dy * dy;
    if (distance >= best) continue;
    best = distance;
    // Next to each other they always differ.
    quarter = (((i + 2 * j) % QUARTERS) + QUARTERS) % QUARTERS;
  }
  return quarter;
}

type Range = readonly [number, number];

/**
 * Lowest and highest top of the main silhouette in px, by level 1..5 (index 0 unused), then Medium and High. No two ranges of
 * a use touch. With floors of 12 px none has more of them than core/landAllowance allows on the land where it grows, but for
 * one that counts as the roof; zoneBuildings.test.ts holds them to it.
 */
export const TOP_PX: Readonly<Record<BuildingType, readonly Range[]>> = {
  residential: [[0, 0], [17, 21], [25, 29], [34, 39], [44, 50], [55, 62], [72, 88], [106, 142]],
  commercial: [[0, 0], [14, 18], [25, 30], [37, 45], [52, 61], [68, 79], [112, 128]], // High is SKYSCRAPER_PX
  industrial: [[0, 0], [14, 17], [22, 28], [38, 46], [51, 58], [63, 71], [82, 96], [116, 140]], // stack top from level 3
};

/** Medium shops on land one tile wide: no more than its eight floors, and higher than any home there. */
export const SLIM_SHOP_PX: Range = [89, 96];

/** A High office is a skyscraper. The more tiles it stands on, the taller: one tile deep and up to 2 long, longer, 2 by 2, 2 deep and longer, 3 deep. */
export const SKYSCRAPER_PX: readonly Range[] = [[168, 192], [202, 226], [228, 237], [240, 250], [272, 296]];

/** On 3 by 4 tiles, from the garden tower to the twins: nothing but the Sky Tower is higher. */
const GIANT_PX: Range = [290, 332];

export function skyscraperClass(w: number, h: number): number {
  if (Math.min(w, h) < 2) return Math.max(w, h) < 3 ? 0 : 1;
  return w * h <= 4 ? 2 : Math.min(w, h) < 3 ? 3 : 4;
}

/** High homes on two tiles or more are towers with balconies: higher than any other home, lower than the office tower on a lot of the same size. */
export const HOME_TOWER_PX: readonly Range[] = [[144, 160], [156, 178], [172, 200], [190, 216], [220, 244]];

export const isHomeTower = ({ type, density, w, h }: Pick<ZoneLook, 'type' | 'density' | 'w' | 'h'>): boolean =>
  type === 'residential' && density === 2 && Math.max(w, h) >= 2;

export function topRange({ type, level, density, w, h, slim }: Pick<ZoneLook, 'type' | 'level' | 'density' | 'w' | 'h' | 'slim'>): Range {
  if (isSkyscraper({ type, density })) return isGiantSize({ w, h }) ? GIANT_PX : SKYSCRAPER_PX[skyscraperClass(w, h)];
  if (isHomeTower({ type, density, w, h })) return HOME_TOWER_PX[skyscraperClass(w, h)];
  if (type === 'commercial' && density === 1 && (slim || w * h === 1)) return SLIM_SHOP_PX;
  return TOP_PX[type][density === 0 ? Math.min(5, level) : 5 + density];
}

/** Two forms next to each other in a street are never at the same height either: each has its own part of the range. */
const FORM_HEIGHT = [0.1, 0.75, 0.4, 0.95, 0.6, 0.85, 0.3, 0.7, 0.3, 0.05, 0.5, 0.8, 0.95, 0.05];

export function silhouetteTopPx(look: Omit<ZoneLook, 'condition' | 'quarter'>): number {
  const [low, high] = topRange(look);
  const part = FORM_HEIGHT[look.form] + 0.1 * (hash01(look.variant, 31) - 0.5);
  return Math.round(low + (high - low) * Math.max(0, Math.min(1, part)));
}
