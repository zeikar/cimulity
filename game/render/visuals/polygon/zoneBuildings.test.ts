import { describe, expect, it, vi } from 'vitest';
import type { BuildingType } from '@/game/core/Building';
import { landAllowance } from '@/game/core/landAllowance';
import { MAX_BUILDING_LIFT_PX } from '@/game/render/viewportCulling';
import { BAKERY, BINS, CLAY, CONSERVATORY, COPPER, CROWN_LIGHT, DECK, GLASSES, HOME_DOORS, HOME_PAINT, HOME_ROOFS, HOME_SLATE, KETTLE, LANDMARK, LOADING_DOOR, LOG, NO_POWER_GLASS, OFFICE_GLASSES, ROWING_BOAT, SHIP_HULL, SHOP_ROOFS, SHOP_WALLS, SHUTTER, SIGNS, SOLAR, STACKS, TIMBER, WHEAT } from '../style/buildingColors';
import { LAMPLIGHTS, isLeafy } from '../style/daylight';
import { LOOKS } from '../style/seasons';
import { CREAM, LEAF, LEAF_2, METAL_DARK, POOL, WHITE } from '../style/sharedColors';
import { LIGHT, SHADOW_COLOR, glassInShade, inGroundShadow, inShade } from '../style/tone';
import { TERRACE, WILD } from '../style/yardColors';
import { NOT_TURNED, Turn } from '../../turn';
import { BuildingKit, mix, type Condition, type Shape } from './buildingKit';
import { shadowPolygons } from './cubeDropShadow';
import { massingBoxFaces, type Point } from './massingGeometry';
import { isPainted } from './homes';
import { WAY } from './roadDrawing';
import {
  FORMS, HOME_TOWER_PX, LARGE_FORMS, LOOK_VARIANTS, QUARTERS, SKYSCRAPER_PX, SLIM_SHOP_PX, TOP_PX, drawZoneBuilding, formAt, lamplightOf, lookKey, lookVariant, quarterAt, canHaveCharm, canHaveTrade, charmAt, silhouetteTopPx, skyscraperClass, topRange, tradeAt, zoneLookOf, type Charm, type Trade, type ZoneLook,
} from './zoneBuildings';

const TYPES: BuildingType[] = ['residential', 'commercial', 'industrial'];
const TRADES: Trade[] = ['cinema', 'hotel', 'store', 'bank'];
const CHARMS: Charm[] = ['turret', 'timber', 'boat', 'winterGarden', 'ivy', 'bakery'];
/** Every use, every trade that a shop can have, and all that a small house can have of its own. */
const KINDS: Pick<ZoneLook, 'type' | 'trade' | 'charm'>[] = [...TYPES.map((type) => ({ type })), ...TRADES.map((trade) => ({ type: 'commercial' as const, trade })), ...CHARMS.map((charm) => ({ type: 'residential' as const, charm }))];
const CONDITIONS: Condition[] = ['normal', 'unpowered', 'derelict'];
const numbers = (n: number) => Array.from({ length: n }, (_, i) => i);
const look = (l: Partial<ZoneLook>): ZoneLook => {
  const all = { type: 'residential' as const, level: 5, density: 0 as const, w: 1, h: 1, form: 0, quarter: 0, variant: 0, condition: 'normal' as const, ...l };
  return canHaveCharm(all) ? all : { ...all, charm: undefined };
};
const draw = (l: Partial<ZoneLook>) => drawZoneBuilding(look(l));
/** Every state that a building can be in. */
const STATES = [...[1, 2, 3, 4, 5].map((level) => ({ level, density: 0 as const })), { level: 5, density: 1 as const }, { level: 5, density: 2 as const }];
const statesOf = ({ type, trade, charm }: Pick<ZoneLook, 'type' | 'trade' | 'charm'>) => STATES.filter((state) => (!trade || canHaveTrade({ type, ...state })) && (!charm || canHaveCharm({ type, ...state, w: 1, h: 1 })));
const nameOf = ({ type, trade, charm }: Pick<ZoneLook, 'type' | 'trade' | 'charm'>) => trade ?? charm ?? type;

/** Where homes of this state are drawn in a way of their own: painted houses at the harbour, along either street, dormers in the garden quarter, and on one tile those with something of their own. */
const placesOf = (level: number, density: 0 | 1 | 2, form: number): Pick<ZoneLook, 'quarter' | 'street' | 'charm'>[] => [
  { quarter: 0 },
  ...(level > 3 && density < 2 && (form === 0 || form === 3) ? [{ quarter: 1 }] : []),
  ...(isPainted({ type: 'residential', level, density, quarter: 3, form }) ? [{ quarter: 3, street: 'x' as const }, { quarter: 3, street: 'y' as const }] : []),
  ...(canHaveCharm({ type: 'residential', level, density, w: 1, h: 1 }) ? CHARMS.map((charm) => ({ quarter: 0, charm })) : []),
];

/** The ways the street of a building can run in the picture. Most shops look different along each. */
const streetsOf = ({ type }: Pick<ZoneLook, 'type'>): ZoneLook['street'][] => (type === 'commercial' ? ['x', 'y'] : [undefined]);

const DOOR_COLORS = new Set(HOME_DOORS.flatMap((color) => [inShade(color, LIGHT.left), color]));
const isDoor = ({ front, color, points }: Shape, side: 'SW' | 'SE') => front?.includes(side) && DOOR_COLORS.has(color) && points.length === 4;

/** The doors on one side of a home as [from, to] along its wall, in tiles. */
function doorsOf(look: ZoneLook, side: 'SW' | 'SE'): [number, number][] {
  return drawZoneBuilding(look).shapes.filter((shape) => isDoor(shape, side)).map(({ points }) => {
    // Its two feet are the lower corners on the ground.
    const feet = [...points].sort((a, b) => a.x - b.x).reduce<typeof points>((found, point) => {
      const last = found.at(-1);
      if (!last || point.x - last.x > 0.01) return [...found, point];
      return point.y > last.y ? [...found.slice(0, -1), point] : found;
    }, []);
    const along = feet.map(({ x, y }) => (side === 'SW' ? y / 16 + x / 32 : y / 16 - x / 32) / 2);
    return [Math.min(...along), Math.max(...along)];
  });
}

describe('the windows of all buildings', () => {
  it('stay on their wall', () => {
    const over = new Set<string>();
    let name = '';
    const draws = vi.spyOn(BuildingKit.prototype, 'windows').mockImplementation(function (this: BuildingKit, w, z0, z1, row, { pitch = 11, fill = 0.56, u0 = 0, u1 = 1 }) {
      // The first and the last pane, as `windows` places them.
      const du = (u1 - u0) / Math.max(1, Math.round((w.tiles * (u1 - u0) * 32) / pitch));
      const aside = (du * (1 - fill)) / 2;
      if (u0 + aside < 0 || u1 - aside > 1) over.add(`${name}: ${(u0 + aside).toFixed(2)} to ${(u1 - aside).toFixed(2)}`);
    });
    for (const kind of KINDS) for (const { level, density } of statesOf(kind)) for (const w of [1, 2, 3]) for (const h of [1, 2, 3]) for (let form = 0; form < FORMS; form++) {
      if (kind.charm && w * h > 1) continue;
      name = `${nameOf(kind)} L${level}D${density} ${w}x${h} form ${form}`;
      draw({ ...kind, level, density, w, h, form });
    }
    expect(draws).toHaveBeenCalled();
    draws.mockRestore();
    expect([...over]).toEqual([]);
  });
});

describe('the doors of homes', () => {
  // A hedge may cover one pixel.
  const [from, to] = [WAY[0] - 1 / 32 - 1e-6, WAY[1] + 1 / 32 + 1e-6];

  it('are in the middle of a tile, where the hedge along the street is open', () => {
    const wrong: string[] = [];
    for (const { level, density } of STATES) for (let form = 0; form < FORMS; form++) for (const place of placesOf(level, density, form)) for (let variant = 0; variant < 12; variant++) {
      for (const [w, h] of [1, 2, 3, 4].flatMap((a) => [1, 2, 3, 4].map((b) => [a, b]))) {
        if (place.charm && w * h > 1) continue;
        // High homes on more than one tile have a street without a hedge, see frontAt, and only fully grown homes merge to two tiles each way.
        if ((density === 2 && w * h > 1) || (level < 5 && Math.min(w, h) > 1)) continue;
        for (const side of ['SW', 'SE'] as const) {
          const doors = doorsOf(look({ level, density, form, ...place, variant, w, h }), side);
          const label = `L${level}D${density} quarter ${place.quarter} ${place.street ?? place.charm ?? ''} form ${form} v${variant} ${w}x${h} ${side}`;
          if (doors.length === 0) wrong.push(`${label}: none`);
          for (const [a, b] of doors) {
            const tile = Math.floor((a + b) / 2);
            if (a - tile < from || b - tile > to) wrong.push(`${label}: ${a.toFixed(2)} to ${b.toFixed(2)}`);
          }
        }
      }
    }
    expect(wrong).toEqual([]);
  });

  // The roof of a porch hides most of the door below it, and nothing else may hide more.
  it('are not hidden by what stands in front of them: at least a third of one on every street wall is seen', () => {
    const hidden: string[] = [];
    for (const { level, density } of STATES) for (const form of numbers(FORMS)) for (const place of placesOf(level, density, form)) for (const variant of numbers(LOOK_VARIANTS)) {
      for (const w of [1, 2, 3, 4]) for (const h of [1, 2, 3, 4]) for (const side of ['SW', 'SE'] as const) {
        if (place.charm && w * h > 1) continue;
        if (level < 5 && Math.min(w, h) > 1) continue;
        const shapes = draw({ level, density, form, ...place, variant, w, h }).shapes.filter(({ front }) => !front || front.includes(side));
        const seen = shapes.map((door, i) => {
          if (!isDoor(door, side)) return 0;
          const [x, y] = (['x', 'y'] as const).map((key) => door.points.map((point) => point[key]));
          const [x0, y0] = [Math.min(...x), Math.min(...y)];
          const spots = numbers(12 * 12).map((n) => ({ x: x0 + ((n % 12) + 0.51) * (Math.max(...x) - x0) / 12, y: y0 + (Math.floor(n / 12) + 0.51) * (Math.max(...y) - y0) / 12 })).filter((spot) => contains(door.points, spot));
          const later = shapes.slice(i + 1).filter((shape) => shape.line === undefined && !shape.alpha && !isDoor(shape, side));
          return spots.filter((spot) => !later.some(({ points }) => contains(points, spot))).length / spots.length;
        });
        if (Math.max(...seen) < 1 / 3) hidden.push(`L${level}D${density} quarter ${place.quarter} ${place.street ?? place.charm ?? ''} form ${form} v${variant} ${w}x${h} ${side}: ${Math.max(...seen).toFixed(2)}`);
      }
    }
    expect(hidden).toEqual([]);
  });
});

describe('the back of shops', () => {
  const LIGHTS = { SW: LIGHT.left, SE: LIGHT.right } as const;

  it('has a shutter and bins on every wall, and of those nothing is seen at a street', () => {
    const problems = new Set<string>();
    for (const kind of KINDS.filter(({ type }) => type === 'commercial')) for (const state of statesOf(kind)) for (const form of numbers(FORMS)) for (const variant of [0, 5, 11]) for (const street of streetsOf(kind)) for (const [w, h] of [[1, 1], [2, 1], [1, 3], [2, 2], [4, 3]]) {
      const { shapes } = draw({ ...kind, ...state, form, variant, street, w, h });
      for (const side of ['SW', 'SE'] as const) {
        const name = `${kind.trade ?? ''} L${state.level}D${state.density} form ${form} v${variant} ${street} ${w}x${h} ${side}`;
        const goods = new Set([SHUTTER.door, SHUTTER.slat, ...BINS].map((color) => inShade(color, LIGHTS[side])));
        const isGoods = ({ color, front }: Shape) => front === undefined && goods.has(color);
        if (!shapes.some(isGoods)) problems.add(`${name}: none`);
        const atStreet = shapes.filter(({ front }) => !front || front.includes(side));
        for (const shape of shapes.filter(isGoods)) {
          const middle = (key: 'x' | 'y') => shape.points.reduce((sum, point) => sum + point[key], 0) / shape.points.length;
          for (const { x, y } of shape.points) {
            // Just inside each of its corners.
            const spot = { x: x + (middle('x') - x) * 0.04, y: y + (middle('y') - y) * 0.04 };
            const top = atStreet.findLast(({ line, points }) => line === undefined && contains(points, spot));
            if (top && isGoods(top)) problems.add(`${name}: seen`);
          }
        }
      }
    }
    expect([...problems]).toEqual([]);
  });
});

describe('the glass of offices', () => {
  const [BRONZE, JADE, TEAL, COBALT] = GLASSES;
  /** A round house shows both panes of its family as they are: [the family, the wall]. */
  const familyOf = (l: Partial<ZoneLook>) => {
    const drum = vi.spyOn(BuildingKit.prototype, 'drum');
    draw({ type: 'commercial', form: 2, ...l });
    const [, , , , , , , { glass, dark, wall }] = drum.mock.calls[0];
    drum.mockRestore();
    const near = (color: number, other: number) => [16, 8, 0].reduce((sum, shift) => sum + Math.abs(((color >> shift) & 255) - ((other >> shift) & 255)), 0);
    const family = GLASSES.reduce((best, one) => (near(glass, one[0]) + near(dark, one[1]) < near(glass, best[0]) + near(dark, best[1]) ? one : best));
    return [family, wall] as const;
  };

  it('is that of the quarter on three buildings in four, and that of the next one on the fourth', () => {
    for (const [quarter, own, next] of [[1, JADE, TEAL], [2, TEAL, COBALT]] as const) {
      expect(numbers(8).map((variant) => familyOf({ quarter, variant })[0])).toEqual([own, own, own, next, own, own, own, next]);
    }
  });

  it('is rich only on skyscrapers, and calmer in every quarter on all that is lower', () => {
    for (const { level, density } of STATES) for (const quarter of numbers(QUARTERS)) {
      const drum = vi.spyOn(BuildingKit.prototype, 'drum');
      draw({ type: 'commercial', form: 2, level, density, quarter, variant: 0 });
      const [, , , , , , , { glass }] = drum.mock.calls[0];
      drum.mockRestore();
      const [own, dark] = (density === 2 ? GLASSES : OFFICE_GLASSES)[quarter];
      // Round houses of more than one floor have one pane between the two tones.
      expect(glass).toBe(level === 1 ? own : mix(own, dark, 0.6));
    }
    const richness = (color: number) => { const rgb = [16, 8, 0].map((shift) => (color >> shift) & 255); return Math.max(...rgb) - Math.min(...rgb); };
    for (const quarter of numbers(QUARTERS)) for (const pane of [0, 1]) expect(richness(OFFICE_GLASSES[quarter][pane])).toBeLessThan(richness(GLASSES[quarter][pane]));
  });

  it('is bronze only on skyscrapers, and those have a pale wall', () => {
    let count = 0;
    for (const { level, density } of STATES) for (const quarter of numbers(QUARTERS)) for (const variant of numbers(LOOK_VARIANTS)) {
      const [family, wall] = familyOf({ level, density, quarter, variant });
      if (family !== BRONZE) continue;
      count++;
      expect(density).toBe(2);
      expect(wall).toBe(mix(SHOP_WALLS[2][3], WHITE, 0.4));
    }
    expect(count).toBeGreaterThan(0);
  });

  it('is never bronze on the towers that only 3 by 3 tiles can carry', () => {
    const bronze = GLASSES[0].flatMap((color) => [LIGHT.left, LIGHT.right].map((light) => glassInShade(color, light)));
    for (let form = FORMS; form < LARGE_FORMS; form++) for (const variant of numbers(LOOK_VARIANTS)) {
      const { shapes } = draw({ type: 'commercial', density: 2, w: 3, h: 3, quarter: variant % QUARTERS, form, variant });
      expect(shapes.filter(({ color, line }) => line === undefined && bronze.includes(color))).toEqual([]);
    }
  });

  it('is bronze only in large sheets, never in single panes or on the one floor at the foot of a tower', () => {
    const dark = [LIGHT.left, LIGHT.right].map((light) => glassInShade(BRONZE[1], light));
    const heights = numbers(FORMS).flatMap((form) => numbers(LOOK_VARIANTS).flatMap((variant) => [[1, 1], [2, 2], [4, 1]].flatMap(([w, h]) =>
      draw({ type: 'commercial', density: 2, quarter: 0, form, variant, w, h }).shapes
        .filter(({ color, line }) => line === undefined && dark.includes(color)).map(({ points }) => Math.abs(points[0].y - points[3].y)))));
    expect(heights.length).toBeGreaterThan(0);
    // The floor at the foot has 14 px with its wall.
    expect(Math.min(...heights)).toBeGreaterThan(14);
  });
});

describe('the signature tower of each quarter', () => {
  const tower = (l: Partial<ZoneLook>) => draw({ type: 'commercial', density: 2, form: 4, ...l });
  const SIZES = [[2, 1], [1, 3], [4, 1], [2, 2], [3, 4], [4, 4]] as const;
  const outline = (l: Partial<ZoneLook>) => JSON.stringify(tower(l).shapes.map(({ points }) => points));

  it('has a drawing of its own, and the same colours in every look', () => {
    /** Copper on the crown, shrubs on the terraces, clay on the jar, and the blue hull of the liner. */
    const marks = [[COPPER], [LEAF.light], [CLAY], [SHIP_HULL]];
    for (const [w, h] of SIZES) {
      expect(new Set(numbers(QUARTERS).map((quarter) => outline({ quarter, w, h }))).size).toBe(QUARTERS);
      for (const quarter of numbers(QUARTERS)) for (const variant of numbers(LOOK_VARIANTS)) {
        const { shapes } = tower({ quarter, variant, w, h });
        expect(shapes.some(({ color }) => marks[quarter].includes(color)), `${quarter} ${variant} ${w}x${h}`).toBe(true);
      }
    }
  });

  it('is as high as its state says, but for a spire', () => {
    for (const [w, h] of SIZES) for (const quarter of numbers(QUARTERS)) for (const variant of numbers(LOOK_VARIANTS)) {
      const over = tower({ quarter, variant, w, h }).top - silhouetteTopPx(look({ type: 'commercial', density: 2, form: 4, w, h, variant }));
      expect(over).toBeGreaterThanOrEqual(0);
      expect(over).toBeLessThanOrEqual(20);
    }
  });

  it('stays inside its lot in every quarter', () => {
    for (const [w, h] of SIZES) for (const quarter of numbers(QUARTERS)) for (const form of [2, 4]) for (const variant of [0, 3, 6, 13]) {
      for (const { x, y } of tower({ quarter, form, variant, w, h }).shapes.flatMap(({ points }) => points)) {
        expect(x <= w * 32 && x >= -h * 32 && x / 2 + y <= w * 32 + 0.5 && y - x / 2 <= h * 32 + 0.5, `${quarter} ${form} ${w}x${h}`).toBe(true);
      }
    }
  });

  it('has its badge at the top, clear of what names it', () => {
    for (const [w, h] of SIZES) for (const quarter of numbers(QUARTERS)) {
      const { badge, shapes } = tower({ quarter, w, h });
      const highest = Math.min(...shapes.flatMap(({ points }) => points.map(({ y }) => y)));
      expect(badge.y - highest, `${quarter} ${w}x${h}`).toBeLessThanOrEqual(24);
    }
  });

  it('the gold round the gables of the brick one shines at night, and not without power', () => {
    const golds = [LIGHT.left, LIGHT.right].map((light) => inShade(LANDMARK.gold, light));
    const lit = (condition: Condition) => tower({ quarter: 0, condition, w: 2 }).shapes.filter((shape) => shape.lit && golds.includes(shape.color)).length;
    expect(lit('normal')).toBe(2);
    expect(lit('unpowered')).toBe(0);
  });

  it('the mouth of the jar shines at night and not without power, and no snow lies on its shoulder', () => {
    const jar = (l: Partial<ZoneLook>) => tower({ quarter: 2, ...l }).shapes;
    const mouth = (shapes: readonly Shape[]) => shapes.filter(({ color, lit, points }) => lit && color === CROWN_LIGHT && points.length === 16).length;
    expect([mouth(jar({ w: 2 })), mouth(jar({ w: 2, condition: 'unpowered' }))]).toEqual([1, 0]);
    for (const [w, h] of SIZES.slice(0, 4)) {
      const { shapes, top } = tower({ quarter: 2, w, h });
      const highest = Math.min(...shapes.flatMap(({ points }) => points.map(({ y }) => y)));
      const onShoulder = shapes.filter(({ snow, points }) => snow !== undefined && points.every(({ y }) => y < highest + top * 0.4 && y > highest + top * 0.14));
      expect(onShoulder.length, `${w}x${h}`).toBe(0);
    }
  });

  it('losing power changes colours, never the shape', () => {
    for (const quarter of numbers(QUARTERS)) {
      const byDay = (condition: Condition) => tower({ quarter, condition, w: 2 }).shapes.flatMap(({ points, lamp }) => (lamp === undefined ? [points] : []));
      expect(byDay('unpowered')).toEqual(byDay('normal'));
    }
  });
});

describe('snow on the roofs of shops', () => {
  it.each([
    ['the seams of a metal roof', { form: 3, level: 4 }, SIGNS.flatMap((sign) => [LIGHT.slopeSE, LIGHT.slopeSW].map((light) => inShade(mix(sign, SHOP_ROOFS[0], 0.15), 0.8 * light)))],
    ['the joints of a tiled deck', { form: 1, level: 4 }, [inShade(DECK.tiles, 0.86)]],
  ] as const)('covers %s', (_, l, colors) => {
    let count = 0;
    for (const variant of numbers(LOOK_VARIANTS)) {
      const { shapes } = draw({ type: 'commercial', quarter: 2, variant, ...l });
      const last = shapes.findLastIndex(({ color, line }) => line !== undefined && (colors as readonly number[]).includes(color));
      if (last < 0) continue;
      count++;
      expect(shapes[last + 1].snow, `${variant}`).toBeDefined();
    }
    expect(count).toBeGreaterThan(0);
  });
});

describe('the back of homes', () => {
  it('has a door of glass in the place of every front door, which covers it at a street', () => {
    for (const state of STATES) for (const form of numbers(FORMS)) for (const place of placesOf(state.level, state.density, form)) for (const variant of [0, 5, 11]) for (const [w, h] of [[1, 1], [2, 1], [1, 3], [2, 2]]) {
      if (place.charm && w * h > 1) continue;
      const { shapes } = draw({ ...state, form, ...place, variant, w, h });
      for (const [side, light] of [['SW', LIGHT.left], ['SE', LIGHT.right]] as const) {
        const frames = shapes.filter(({ front, color }) => !front && color === inShade(CREAM, light)).map(({ points }) => JSON.stringify(points));
        for (const { points } of shapes.filter((shape) => isDoor(shape, side))) expect(frames, `${JSON.stringify(state)} form ${form} ${w}x${h}`).toContain(JSON.stringify(points));
      }
    }
  });

  it('has slabs before its doors, and none of them shines in the shadow of its own home, which lies below them', () => {
    const middle = (points: Point[], key: 'x' | 'y') => points.reduce((sum, point) => sum + point[key], 0) / points.length;
    for (const state of STATES) for (const form of numbers(FORMS)) for (const place of placesOf(state.level, state.density, form)) for (const variant of [0, 5]) for (const [w, h] of [[1, 1], [2, 1], [1, 2], [2, 2]]) {
      if (place.charm && w * h > 1) continue;
      if ((state.density === 2 && w * h > 1) || (state.level < 5 && w * h > 2)) continue;
      const { shapes, masses } = draw({ ...state, form, ...place, variant, w, h });
      const name = `${JSON.stringify(state)} form ${form} v${variant} ${w}x${h}`;
      const slabs = (look: number) => shapes.filter(({ color }) => color === look);
      const sunny = slabs(TERRACE.base);
      expect(sunny.length + slabs(inGroundShadow(TERRACE.base)).length, name).toBeGreaterThan(0);
      const shadows = shadowPolygons(masses);
      const bodies = masses.map(({ rect }) => massingBoxFaces(rect, 0, 0).top);
      for (const { points } of sunny) {
        const spot = { x: middle(points, 'x'), y: middle(points, 'y') };
        // Of two houses wall to wall the second one stands on them.
        if (!bodies.some((body) => contains(body, spot))) expect(shadows.some((shadow) => contains(shadow, spot)), name).toBe(false);
      }
    }
  });
});

describe('the gardens of homes', () => {
  it('have pools and slabs with a colour for the winter, also in the shadow of the home', () => {
    const inBoth = (color: number) => [color, inGroundShadow(color)];
    const found = new Set<number>();
    for (const state of STATES) for (const form of numbers(FORMS)) for (const variant of numbers(LOOK_VARIANTS)) for (const [w, h] of [[1, 1], [2, 1], [1, 2]]) {
      for (const { color } of draw({ ...state, form, variant, w, h }).onGround) found.add(color);
    }
    // The rim of a pool is as white as snow already.
    for (const color of inBoth(WHITE)) found.delete(color);
    expect([...found].sort()).toEqual([TERRACE.base, POOL].flatMap(inBoth).sort());
    for (const color of found) expect(LOOKS.winter.flat.has(color), color.toString(16)).toBe(true);
  });
});

/** Even-odd point-in-polygon. */
function contains(points: Point[], { x, y }: Point): boolean {
  let inside = false;
  points.forEach((a, i) => {
    const b = points[(i + 1) % points.length];
    if (a.y > y !== b.y > y && x <= ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  });
  return inside;
}

describe('where a look comes from', () => {
  // New land can lie before the tile where the city began.
  it('up to three tiles apart along a street no two buildings have the same form', () => {
    for (let y = -32; y < 64; y++) for (let x = -32; x < 64; x++) for (const d of [1, 2, 3]) {
      expect(formAt(x + d, y)).not.toBe(formAt(x, y));
      expect(formAt(x, y + d)).not.toBe(formAt(x, y));
    }
  });

  it('blocks of the usual five tiles do not repeat', () => {
    const block = (x: number) => numbers(4).map((i) => formAt(x + i, 7)).join('');
    expect(new Set(numbers(12).map((i) => block(5 * i))).size).toBeGreaterThan(6);
  });

  it('has neighbourhoods of a few blocks, of every kind', () => {
    const count = numbers(QUARTERS).map((q) => numbers(4096).filter((i) => quarterAt(i % 64, i >> 6) === q).length);
    for (const n of count) expect(n).toBeGreaterThan(4096 * 0.12);
    const seams = numbers(4095).filter((i) => i % 64 < 63 && quarterAt(i % 64, i >> 6) !== quarterAt((i % 64) + 1, i >> 6)).length;
    expect(seams / 4095).toBeLessThan(0.12);
  });

  it('about one shop in six can have a trade, each of the four occurs, and two of a kind are never close', () => {
    const doors = numbers(4096).flatMap((i) => { const at = { x: (i % 64) - 32, y: (i >> 6) - 32 }; const trade = tradeAt(at.x, at.y); return trade ? [{ ...at, trade }] : []; });
    expect(doors.length / 4096).toBeGreaterThan(0.12);
    expect(doors.length / 4096).toBeLessThan(0.25);
    for (const trade of TRADES) expect(doors.filter((door) => door.trade === trade).length, trade).toBeGreaterThan(4096 * 0.015);
    const close = doors.filter((a, i) => doors.some((b, j) => i !== j && a.trade === b.trade && Math.hypot(a.x - b.x, a.y - b.y) < 3));
    expect(close).toEqual([]);
  });

  it('a shop has the trade of its place from level 2 on until it is a skyscraper, and no home or factory has one', () => {
    const place = numbers(64).find((x) => tradeAt(x, 9))!;
    const at = (more: { type?: BuildingType; level?: number; density?: 0 | 1 | 2 }) => zoneLookOf({ id: 7, type: 'commercial', level: 3, density: 0, frontage: 'S', structureRect: { x: place, y: 9, w: 1, h: 1 }, ...more });
    expect(STATES.map((state) => at(state).trade)).toEqual([undefined, ...Array(5).fill(tradeAt(place, 9)), undefined]);
    expect([at({ type: 'residential' }).trade, at({ type: 'industrial' }).trade]).toEqual([undefined, undefined]);
    // Or one of the two would get the drawing of the other.
    expect(lookKey(at({}))).not.toBe(lookKey({ ...at({}), trade: undefined }));
  });

  it('about one small house in eight has something of its own, each of the six occurs, and two of a kind are never close', () => {
    const places = numbers(4096).flatMap((i) => { const at = { x: (i % 64) - 32, y: (i >> 6) - 32 }; const charm = charmAt(at.x, at.y); return charm ? [{ ...at, charm }] : []; });
    expect(places.length / 4096).toBeGreaterThan(0.1);
    expect(places.length / 4096).toBeLessThan(0.15);
    for (const charm of CHARMS) expect(places.filter((place) => place.charm === charm).length, charm).toBeGreaterThan(4096 * 0.012);
    const close = places.filter((a, i) => places.some((b, j) => i !== j && a.charm === b.charm && Math.hypot(a.x - b.x, a.y - b.y) < 5));
    expect(close).toEqual([]);
  });

  it('a house keeps what its place gives it from level 3 to 4 and from every side, and nothing else has any of it', () => {
    const { x, y } = numbers(64).map((i) => ({ x: i, y: 9 })).find((at) => charmAt(at.x, at.y))!;
    const at = (more: { type?: BuildingType; level?: number; density?: 0 | 1 | 2 }, turn = NOT_TURNED, w = 1) =>
      zoneLookOf({ id: 7, type: 'residential', level: 4, density: 0, frontage: 'S', structureRect: turn.rect({ x, y, w, h: 1 }), turn, ...more });
    const own = charmAt(x, y);
    expect(STATES.map((state) => at(state).charm)).toEqual([undefined, undefined, own, own, undefined, undefined, undefined]);
    for (const direction of [0, 1, 2, 3] as const) expect(lookKey(at({}, new Turn(direction, 64, 64)))).toBe(lookKey(at({})));
    expect([at({ type: 'commercial' }).charm, at({ type: 'industrial' }).charm, at({}, NOT_TURNED, 2).charm]).toEqual([undefined, undefined, undefined]);
    expect(lookKey(at({}))).not.toBe(lookKey({ ...at({}), charm: undefined }));
  });

  it('a shop knows the way of its street in the picture only if its drawing depends on it: any other has one drawing for every side', () => {
    const shop = { type: 'commercial' as const, structureRect: { x: 5, y: 9, w: 2, h: 2 } };
    const streets = numbers(4096).flatMap((id) => [{ level: 1, density: 0 as const }, { level: 3, density: 0 as const }].map((state) => {
      const looks = ([0, 1] as const).map((direction) => { const turn = new Turn(direction, 64, 64); return zoneLookOf({ ...shop, ...state, id, frontage: 'S', structureRect: turn.rect({ ...shop.structureRect, x: id % 60, y: id >> 6 }), turn }); });
      const [a, b] = looks.map(({ street }) => street);
      expect([a, b]).toEqual(a ? ['x', 'y'] : [undefined, undefined]);
      expect(lookKey(looks[0]) === lookKey(looks[1])).toBe(!a);
      if (state.level === 1) expect(a).toBeUndefined();
      return a;
    }));
    expect(new Set(streets)).toEqual(new Set(['x', undefined]));
  });

  it('a structure that grows away from the street keeps form, quarter and colours', () => {
    const at = { id: 7, type: 'residential' as const, level: 3, density: 0 as const };
    const pairs = [
      ['S', { x: 5, y: 9, w: 1, h: 1 }, { x: 5, y: 8, w: 1, h: 2 }],
      ['N', { x: 5, y: 9, w: 1, h: 1 }, { x: 5, y: 9, w: 1, h: 2 }],
      ['E', { x: 5, y: 9, w: 1, h: 1 }, { x: 4, y: 9, w: 2, h: 1 }],
      ['W', { x: 5, y: 9, w: 1, h: 1 }, { x: 5, y: 9, w: 2, h: 1 }],
    ] as const;
    for (const [frontage, before, after] of pairs) {
      const [a, b] = [before, after].map((structureRect) => zoneLookOf({ ...at, frontage, structureRect }));
      expect([b.form, b.quarter, b.variant]).toEqual([a.form, a.quarter, a.variant]);
    }
  });

  it('a building id always gives the same colours, and all occur', () => {
    expect(new Set(numbers(400).map(lookVariant)).size).toBe(LOOK_VARIANTS);
  });

  it('all lamps of a building have one colour, that of its use, and every colour of a use occurs', () => {
    for (const type of TYPES) {
      const colors = numbers(LOOK_VARIANTS).map((variant) => {
        const { shapes } = draw({ type, w: 2, variant });
        // Of the shaded side only the light is another.
        const own = [lamplightOf({ type, variant, form: 0 }), inShade(lamplightOf({ type, variant, form: 0 }), 0.9 + 0.1 * LIGHT.left)];
        const lamps = shapes.filter(({ lamp }) => lamp !== undefined);
        expect(lamps.length).toBeGreaterThan(0);
        for (const { color } of lamps) expect(own).toContain(color);
        return own[0];
      });
      expect(new Set(colors)).toEqual(new Set(LAMPLIGHTS[type]));
    }
  });
});

describe('homes that only one quarter has', () => {
  const NEW = STATES.filter(({ level, density }) => level > 3 && density < 2);

  it('at the harbour a row of narrow houses, each in another paint than the next, the highest as high as the state says', () => {
    const gable = vi.spyOn(BuildingKit.prototype, 'gable');
    for (const state of NEW) for (const form of state.level === 4 ? [0, 1, 4] : [0, 1]) for (const street of ['x', 'y'] as const) for (const variant of numbers(LOOK_VARIANTS)) for (const [w, h] of [[1, 1], [2, 1], [1, 3], [4, 1]]) {
      gable.mockClear();
      const row = look({ ...state, quarter: 3, form, street, variant, w, h });
      const { top } = drawZoneBuilding(row);
      const walls = gable.mock.calls.map(([, , , , , wall]) => wall);
      expect(walls.length).toBeGreaterThan(1);
      for (const wall of walls) expect(HOME_PAINT.map((paint) => paint.wall)).toContain(wall);
      walls.slice(1).forEach((wall, i) => expect(wall).not.toBe(walls[i]));
      expect(Math.abs(top - silhouetteTopPx(row))).toBeLessThanOrEqual(1);
    }
    gable.mockRestore();
  });

  it('at the harbour gables that look at the street, on every lot and from every side', () => {
    const gable = vi.spyOn(BuildingKit.prototype, 'gable');
    // A place of each painted form.
    const places = [0, 1, 4].map((form) => numbers(4096).map((i) => ({ x: i % 64, y: i >> 6 })).find(({ x, y }) => quarterAt(x, y) === 3 && formAt(x, y) === form && !charmAt(x, y) && y > 0 && x > 0)!);
    for (const { x, y } of places) for (const frontage of ['N', 'S', 'E', 'W'] as const) for (const direction of [0, 1, 2, 3] as const) for (const [w, h] of [[1, 1], [2, 1], [1, 2]]) {
      const turn = new Turn(direction, 64, 64);
      // The street corner is on the tile of the place.
      const core = { x: frontage === 'E' ? x - w + 1 : x, y: frontage === 'S' ? y - h + 1 : y, w, h };
      const home = zoneLookOf({ id: 7, type: 'residential', level: 4, density: 0, frontage, structureRect: turn.rect(core), turn });
      gable.mockClear();
      draw(home);
      const street = Math.abs(turn.way(frontage === 'N' || frontage === 'S' ? { x: 1, y: 0 } : { x: 0, y: 1 }).x) === 1 ? 'x' : 'y';
      expect(gable.mock.calls.length).toBeGreaterThan(1);
      // The ridge leads away from the street.
      for (const [, , , , ridge] of gable.mock.calls) expect(ridge, `${frontage} ${direction} ${w}x${h}`).toBe(street === 'x' ? 'y' : 'x');
      expect(lookKey(home)).not.toBe(lookKey({ ...home, street: street === 'x' ? 'y' : 'x' }));
    }
    gable.mockRestore();
  });

  it('at the harbour rows in more than one order of paints', () => {
    const gable = vi.spyOn(BuildingKit.prototype, 'gable');
    const pairs = new Set(numbers(LOOK_VARIANTS).map((variant) => {
      gable.mockClear();
      draw({ level: 4, quarter: 3, form: 0, variant });
      return gable.mock.calls.map(([, , , , , wall]) => wall).join();
    }));
    expect(pairs.size).toBe(10);
    gable.mockRestore();
  });

  it('in the garden quarter two to four white dormers on a small lot, under slate or one of the roofs of the quarter', () => {
    const [prop, mansard] = (['prop', 'mansard'] as const).map((part) => vi.spyOn(BuildingKit.prototype, part));
    for (const state of NEW) for (const form of [0, 3]) for (const variant of numbers(LOOK_VARIANTS)) for (const [w, h] of [[1, 1], [2, 1], [1, 2]]) {
      prop.mockClear();
      mansard.mockClear();
      draw({ ...state, quarter: 1, form, variant, w, h });
      const dormers = prop.mock.calls.filter(([, , , wall]) => wall === WHITE).length;
      expect(dormers).toBeGreaterThanOrEqual(2);
      expect(dormers).toBeLessThanOrEqual(4);
      expect(form === 0 ? [HOME_SLATE] : HOME_ROOFS[1]).toContain(mansard.mock.calls[0][4]);
    }
    prop.mockRestore();
    mansard.mockRestore();
  });
});

describe('houses with something of their own', () => {
  const colorsOf = (l: Partial<ZoneLook>, street = 'SW+SE') => new Set(draw({ level: 4, ...l }).shapes.filter(({ front }) => !front || (front as readonly string[]).includes(street)).map(({ color }) => color));
  const inLights = (color: number) => [color, inShade(color, LIGHT.left)];

  it.each([['timber', TIMBER.beam], ['boat', ROWING_BOAT.hull], ['winterGarden', CONSERVATORY.pane], ['ivy', LEAF.shade], ['bakery', BAKERY.crust]] as const)('%s: shows what names it from every side, in every quarter, and no other house does', (charm, mark) => {
    for (const quarter of numbers(QUARTERS)) for (const variant of numbers(LOOK_VARIANTS)) for (const street of ['SW', 'SE', 'SW+SE', 'away']) {
      expect(colorsOf({ charm, quarter, variant }, street).has(mark), `${quarter} ${variant} ${street}`).toBe(true);
      // Gardens have leaves too.
      if (charm !== 'ivy') expect(inLights(mark).some((color) => colorsOf({ quarter, variant }, street).has(color))).toBe(false);
    }
  });

  it('the bakery has its awning only at a street, and its sign shines at night, but not without power', () => {
    expect(['SW', 'SE', 'SW+SE', 'away'].map((street) => colorsOf({ charm: 'bakery' }, street).has(BAKERY.stripe) || colorsOf({ charm: 'bakery' }, street).has(inShade(BAKERY.stripe, LIGHT.left)))).toEqual([true, true, true, false]);
    const shining = (condition: Condition) => draw({ level: 4, charm: 'bakery', condition }).shapes.filter(({ lit }) => lit).length;
    expect(shining('normal')).toBeGreaterThan(0);
    expect(shining('unpowered')).toBe(0);
  });

  it('ivy takes the colours of the seasons, and the plants behind glass do not', () => {
    for (const color of [LEAF.shade, LEAF.light, LEAF_2.light].flatMap(inLights)) expect(isLeafy(color)).toBe(true);
    for (const color of inLights(CONSERVATORY.plant)) expect(isLeafy(color)).toBe(false);
  });
});

describe('height', () => {
  it.each(TYPES)('%s: every state is higher than the one before, in every form and look', (type) => {
    const ranges = [...TOP_PX[type].slice(1), ...(type === 'commercial' ? [SKYSCRAPER_PX[0]] : [])];
    for (let i = 1; i < ranges.length; i++) expect(ranges[i][0] - ranges[i - 1][1]).toBeGreaterThanOrEqual(i < 5 ? 3 : 8);
  });

  it('a Medium shop one tile wide along its street is higher than one at Low and than any home there, and lower than a wider one', () => {
    const [low, high] = SLIM_SHOP_PX;
    expect(low - TOP_PX.commercial[5][1]).toBeGreaterThanOrEqual(8);
    expect(low).toBeGreaterThan(TOP_PX.residential[6][1]);
    expect(TOP_PX.commercial[6][0] - high).toBeGreaterThanOrEqual(8);
    for (const turn of [NOT_TURNED, new Turn(1, 20, 20)]) for (const frontage of ['N', 'E', 'S', 'W'] as const) for (const [width, depth] of [[1, 1], [1, 2], [2, 1], [2, 2]]) {
      const alongX = frontage === 'N' || frontage === 'S';
      const structureRect = turn.rect({ x: 4, y: 9, w: alongX ? width : depth, h: alongX ? depth : width });
      const top = silhouetteTopPx(zoneLookOf({ id: 7, type: 'commercial', level: 5, density: 1, frontage, structureRect, turn }));
      const [least, most] = width === 1 ? SLIM_SHOP_PX : TOP_PX.commercial[6];
      expect(top, `${width}x${depth} ${frontage}`).toBeGreaterThanOrEqual(least);
      expect(top, `${width}x${depth} ${frontage}`).toBeLessThanOrEqual(most);
    }
  });

  it('no look has more floors than the land allows on which it grows, plus one that counts as the roof', () => {
    const FLOOR_PX = 12;
    const highest = (w: number, h: number) => (landAllowance({ x: 0, y: 0, w, h }, 'S').floors + 1) * FLOOR_PX;
    for (const type of TYPES) {
      // Medium one tile wide would soon be a stick, so there the roof counts too.
      expect(topRange({ type, level: 5, density: 0, w: 1, h: 1 })[1], type).toBeLessThanOrEqual(highest(1, 1));
      for (const h of [1, 2]) expect(topRange({ type, level: 5, density: 1, w: 1, h, slim: type === 'commercial' })[1], type).toBeLessThanOrEqual(highest(1, 1) - FLOOR_PX);
      expect(TOP_PX[type][6][1], type).toBeLessThanOrEqual(highest(2, 1));
      expect(TOP_PX[type].at(-1)![1], type).toBeLessThanOrEqual(highest(3, 2));
    }
    for (const towers of [SKYSCRAPER_PX, HOME_TOWER_PX]) {
      // What stands less than 3 deep may be on land of 3 by 2.
      for (const [w, h] of [[2, 1], [3, 1], [2, 2], [3, 2]]) expect(towers[skyscraperClass(w, h)][1]).toBeLessThanOrEqual(highest(3, 2));
      expect(towers[skyscraperClass(3, 3)][1]).toBeLessThanOrEqual(highest(3, 3));
    }
  });

  it('skyscrapers stand clear above anything else, and higher on more tiles', () => {
    const others = Math.max(...TYPES.flatMap((type) => TOP_PX[type].map(([, high]) => high)));
    expect(SKYSCRAPER_PX[0][0]).toBeGreaterThan(others * 1.15);
    expect(SKYSCRAPER_PX[1][0]).toBeGreaterThan(others * 1.4);
    for (let i = 1; i < SKYSCRAPER_PX.length; i++) expect(SKYSCRAPER_PX[i][0]).toBeGreaterThan(SKYSCRAPER_PX[i - 1][1]);
  });

  it('a tower of homes is higher than any other home and lower than the office tower on a lot of the same size', () => {
    HOME_TOWER_PX.forEach(([low, high], size) => {
      expect(low).toBeGreaterThan(TOP_PX.residential[7][1]);
      expect(high).toBeLessThan(SKYSCRAPER_PX[size][0]);
    });
    expect(silhouetteTopPx(look({ density: 2 }))).toBeLessThan(HOME_TOWER_PX[0][0]);
    [[2, 1], [1, 3], [2, 2], [3, 2], [3, 3]].forEach(([w, h], size) => {
      const top = silhouetteTopPx(look({ w, h, density: 2 }));
      expect(top).toBeGreaterThanOrEqual(HOME_TOWER_PX[size][0]);
      expect(top).toBeLessThanOrEqual(HOME_TOWER_PX[size][1]);
    });
  });

  it('a house with something of its own ends as high as its state says', () => {
    for (const charm of CHARMS) for (const level of [3, 4]) for (const form of numbers(FORMS)) for (const variant of numbers(LOOK_VARIANTS)) {
      const home = look({ charm, level, form, variant });
      expect(drawZoneBuilding(home).top, `${charm} ${level} ${form} ${variant}`).toBeCloseTo(silhouetteTopPx(home));
    }
  });

  it('neighbours of the same state differ in height', () => {
    for (const type of TYPES) for (const state of STATES) {
      const tops = numbers(FORMS).map((form) => silhouetteTopPx(look({ type, ...state, form })));
      expect(new Set(tops).size, `${type} ${state.level} ${state.density}`).toBeGreaterThanOrEqual(3);
    }
  });
});

describe('every size, state, form and condition', () => {
  it('stays inside the lot and below the culling limit, and has a drawing of its own', () => {
    const problems = new Set<string>();
    for (const kind of KINDS) for (let w = 1; w <= 4; w++) for (let h = 1; h <= 4; h++) for (const state of statesOf(kind)) for (const street of streetsOf(kind)) {
      if (kind.charm && w * h > 1) continue;
      const type = nameOf(kind);
      const outlines = new Set<string>();
      for (const form of numbers(FORMS)) for (const variant of numbers(LOOK_VARIANTS)) {
        const kit = draw({ ...kind, w, h, ...state, form, variant, street, quarter: variant % QUARTERS, condition: CONDITIONS[variant % 3] });
        const name = `${type} ${w}x${h} L${state.level} D${state.density} form ${form}`;
        if (kit.top > MAX_BUILDING_LIFT_PX) problems.add(`${name}: too tall ${Math.round(kit.top)}`);
        for (const { x, y } of kit.shapes.flatMap((s) => s.points)) {
          // Below the two front edges of the lot, or beside it. NaN fails too.
          const inside = x <= w * 32 && x >= -h * 32 && x / 2 + y <= w * 32 + 0.5 && y - x / 2 <= h * 32 + 0.5;
          if (!inside) problems.add(`${name}: outside`);
        }
        if (variant === 0) outlines.add(JSON.stringify(kit.shapes.map((s) => s.points)));
      }
      // Of a trade, only the height differs.
      if (!kind.trade && outlines.size !== FORMS) problems.add(`${type} ${w}x${h} L${state.level} D${state.density}: two forms are one`);
    }
    expect([...problems]).toEqual([]);
  });

  it('no lawn hides the shadow of tall homes on their own lot', () => {
    const flat = vi.spyOn(BuildingKit.prototype, 'flat');
    for (const density of [1, 2] as const) for (let w = 1; w <= 4; w++) for (let h = 1; h <= 4; h++) for (const form of numbers(FORMS)) draw({ w, h, density, form });
    expect(flat.mock.calls.filter(([, z]) => z === 0)).toEqual([]);
    expect(flat).toHaveBeenCalled();
    flat.mockRestore();
  });

  it('a factory on one tile has one stack at most, a full-grown larger one has two or more', () => {
    for (const form of numbers(FORMS)) for (const state of STATES) {
      const stacks = (w: number) => draw({ type: 'industrial', w, form, ...state }).chimneys.length;
      expect(stacks(1)).toBe(state.level < 3 ? 0 : 1);
      if (state.level === 5) expect(stacks(2)).toBeGreaterThanOrEqual(2);
    }
  });

  it('the one stack of a small factory tells its level: one pair of rings at level 3, two after that', () => {
    // Not `chimney`: a column is none.
    const round = vi.spyOn(BuildingKit.prototype, 'round');
    const rings = (level: number, form: number, variant: number) => {
      round.mockClear();
      draw({ type: 'industrial', level, form, variant });
      return round.mock.calls[0][2].length - 2;
    };
    for (const form of numbers(FORMS)) for (const variant of numbers(LOOK_VARIANTS)) {
      expect([3, 4, 5].map((level) => rings(level, form, variant))).toEqual([2, 4, 4]);
    }
    round.mockRestore();
  });

  it('few stacks are red and white: one at most on a lot, and in no more than a quarter of the looks', () => {
    const round = vi.spyOn(BuildingKit.prototype, 'round');
    for (const state of STATES.filter(({ level }) => level >= 3)) for (const [w, h] of [[1, 1], [2, 1], [2, 2], [4, 4]]) {
      const loud = numbers(LOOK_VARIANTS).map((variant) => {
        round.mockClear();
        draw({ type: 'industrial', w, h, variant, ...state });
        return round.mock.calls.filter(([, , sections]) => sections.some(([, , color]) => color === STACKS[0][1])).length;
      });
      expect(Math.max(...loud)).toBe(1);
      expect(loud.filter(Boolean).length).toBeLessThanOrEqual(LOOK_VARIANTS / 4);
    }
    round.mockRestore();
  });

  it('a block of flats covers about half of its tiles, a house and a small tower less, and most of the room round flats lies towards the viewer', () => {
    for (const [level, density, most, sizes] of [[4, 0, 0.43, [[1, 1], [2, 1], [1, 3]]], [5, 0, 0.62, [[1, 1], [2, 1], [1, 3], [2, 2]]], [5, 1, 0.62, [[1, 1], [2, 1], [1, 3], [2, 2]]], [5, 2, 0.5, [[1, 1]]]] as const) for (const form of numbers(FORMS)) for (const place of placesOf(level, density, form)) for (const variant of [0, 1]) for (const [w, h] of sizes) {
      if (place.charm && w * h > 1) continue;
      const { masses } = draw({ level, density, form, ...place, variant, w, h });
      const free = numbers(400 * w * h).map((i) => ({ x: ((i % (20 * w)) + 0.5) / 20, y: (Math.floor(i / (20 * w)) + 0.5) / 20 }))
        .filter(({ x, y }) => !masses.some(({ rect }) => x > rect.x0 && x < rect.x1 && y > rect.y0 && y < rect.y1));
      const name = `L${level} D${density} quarter ${place.quarter} ${place.street ?? place.charm ?? ''} form ${form} v${variant} ${w}x${h}`;
      const covered = 1 - free.length / (400 * w * h);
      expect(covered, name).toBeGreaterThan(level < 5 ? 0.3 : 0.35);
      expect(covered, name).toBeLessThan(most);
      if (level === 5) expect(free.filter(({ x, y }) => x / w + y / h > 1).length / free.length, name).toBeGreaterThan(0.5);
    }
  });

  it('only dense homes have a column of balconies up the wall', () => {
    const balconies = (l: Partial<ZoneLook>) => draw(l).shapes.filter(({ color, alpha }) => color === SHADOW_COLOR && alpha).length;
    for (const form of numbers(FORMS)) {
      expect(balconies({ form }), `${form}`).toBe(0);
      expect(balconies({ form, density: 1 }), `${form}`).toBeGreaterThanOrEqual(6);
    }
  });

  it('weeds round an abandoned building are not covered with dust', () => {
    for (const type of TYPES) expect(draw({ type, condition: 'derelict' }).shapes.some(({ color }) => color === WILD.light)).toBe(true);
  });

  it('a badge stands on a roof, clear of every stack, silo and kettle', () => {
    const problems = new Set<string>();
    const [round, chimney] = (['round', 'chimney'] as const).map((part) => vi.spyOn(BuildingKit.prototype, part));
    for (const kind of KINDS) for (let w = 1; w <= 4; w++) for (let h = 1; h <= 4; h++) for (const state of statesOf(kind)) {
      if (kind.charm && w * h > 1) continue;
      for (const form of numbers(FORMS)) for (const variant of [0, 3, 6, 13]) {
        round.mockClear();
        chimney.mockClear();
        const { badge, shapes } = draw({ ...kind, w, h, ...state, form, variant });
        const name = `${nameOf(kind)} ${w}x${h} L${state.level} D${state.density} form ${form} look ${variant}`;
        const stacks = new BuildingKit('normal', 0);
        // The round parts of offices are houses, and a badge may stand on those.
        for (const args of [...(kind.type === 'industrial' ? round : chimney).mock.calls]) stacks.round(args[0], args[1], args[2], args[3], args[4]);
        const stackShapes = new Set(stacks.shapes.map((s) => JSON.stringify(s.points)));
        const seenAt = (x: number, y: number) => shapes.findLast((s) => s.line === undefined && contains(s.points, { x, y }));
        if (!seenAt(badge.x, badge.y + 1.5)) problems.add(`${name}: off the building`);
        // The glyph is 6 px wide and reaches 14 px above the badge point.
        for (const dx of [-3, 0, 3]) for (let dy = -14; dy <= 2; dy += 2) {
          const seen = seenAt(badge.x + dx, badge.y + dy);
          if (seen && stackShapes.has(JSON.stringify(seen.points))) problems.add(`${name}: on a stack`);
        }
      }
    }
    round.mockRestore();
    chimney.mockRestore();
    expect([...problems]).toEqual([]);
  });
});

describe('factories of five trades', () => {
  const GROWN = STATES.filter(({ level }) => level >= 4);
  const SIZES = [1, 2, 3, 4].flatMap((w) => [1, 2, 3, 4].map((h) => [w, h] as const));

  it('from level 4 each has the thing that tells what it makes, on every lot, and none has that of another', () => {
    const things = [METAL_DARK, KETTLE.body, LOG.end, WHEAT, SOLAR.cell];
    for (const state of GROWN) for (const [w, h] of SIZES) for (const form of numbers(FORMS)) for (const variant of [0, 5]) {
      const { shapes } = draw({ type: 'industrial', ...state, w, h, form, variant });
      const found = things.map((color, i) => shapes.some((shape) => [color, inShade(color, LIGHT.left)].includes(shape.color) && shape.line === undefined && (i > 0 || shape.points.length === 20)));
      expect(found, `${JSON.stringify(state)} ${w}x${h}`).toEqual(things.map((_, i) => i === form));
    }
  });

  it('a loading door is seen on every street wall, whatever stands before it', () => {
    const doors = [LOADING_DOOR, inShade(LOADING_DOOR, LIGHT.left)];
    const hidden: string[] = [];
    for (const state of GROWN) for (const [w, h] of SIZES) for (const form of numbers(FORMS)) for (const variant of [0, 5]) for (const side of ['SW', 'SE'] as const) {
      const shapes = draw({ type: 'industrial', ...state, w, h, form, variant }).shapes.filter(({ front }) => !front || front.includes(side));
      const seen = shapes.map(({ front, color, points }, i) => {
        if (!front || !doors.includes(color)) return 0;
        const later = shapes.slice(i + 1).filter((shape) => shape.line === undefined && !shape.alpha);
        const spots = numbers(64).map((n) => { const [u, v] = [(n % 8 + 0.5) / 8, (Math.floor(n / 8) + 0.5) / 8]; return { x: points[0].x + (points[1].x - points[0].x) * u, y: points[0].y + (points[1].y - points[0].y) * u + (points[3].y - points[0].y) * v }; });
        return spots.filter((spot) => !later.some((shape) => contains(shape.points, spot))).length / spots.length;
      });
      if (Math.max(...seen) < 1 / 3) hidden.push(`L${state.level}D${state.density} form ${form} v${variant} ${w}x${h} ${side}: ${Math.max(...seen).toFixed(2)}`);
    }
    expect(hidden).toEqual([]);
  });
});

describe('conditions', () => {
  it.each(KINDS)('$type $trade $charm: losing power or people changes colours, never the shape', (kind) => {
    for (const state of kind.trade || kind.charm ? statesOf(kind) : [STATES[4]]) for (const form of numbers(FORMS)) {
      const [normal, unpowered, derelict] = CONDITIONS.map((condition) => draw({ ...kind, ...state, form, w: kind.charm ? 1 : 2, condition }));
      const colours = (kit: typeof normal) => kit.shapes.map((s) => s.color).join();
      const byDay = (kit: typeof normal) => kit.shapes.flatMap((s) => (s.lamp === undefined ? [s.points] : []));
      expect(new Set([normal, unpowered, derelict].map(colours)).size).toBe(3);
      expect(byDay(unpowered)).toEqual(byDay(normal));
      expect([unpowered.top, derelict.top]).toEqual([normal.top, normal.top]);
    }
  });

  it('without power no crown of a skyscraper is lit', () => {
    const litCrowns = (condition: Condition, quarter: number) => numbers(FORMS).filter((form) => (
      draw({ type: 'commercial', w: 2, h: 2, density: 2, form, quarter, condition }).shapes.some(({ color }) => color === 0xffe27a)));
    for (const quarter of numbers(QUARTERS)) {
      expect(litCrowns('normal', quarter)).toEqual([0, 2, 3, 4]); // The slanted glass tower has none.
      expect(litCrowns('unpowered', quarter)).toEqual([]);
    }
  });

  it('a shop with a trade shines at night by its sign, its dome or its coin, from every side, and not without power', () => {
    for (const kind of KINDS.filter(({ trade }) => trade)) for (const state of statesOf(kind)) for (const street of ['away', 'SW', 'SE', 'SW+SE'] as const) {
      const shining = (condition: Condition) => draw({ ...kind, ...state, condition }).shapes.filter(({ front, lit }) => lit && (!front || front.includes(street))).length;
      // The market hall has only the lamps behind its glass.
      if (kind.trade !== 'store' || state.level > 3) expect(shining('normal'), `${kind.trade} ${state.level} ${street}`).toBeGreaterThan(0);
      expect(shining('unpowered')).toBe(0);
    }
  });

  it.each(TYPES)('%s: without power every window that changes goes dark', (type) => {
    for (const state of STATES.slice(1)) for (const form of numbers(FORMS)) { // a level 1 factory shed has no glass
      const lit = draw({ type, ...state, form }).shapes.filter(({ lamp }) => lamp === undefined);
      const glass = draw({ type, ...state, form, condition: 'unpowered' }).shapes.filter((shape, i) => shape.color !== lit[i].color);
      expect(glass.length, `${type} ${state.level} ${state.density} ${form}`).toBeGreaterThan(0);
      expect(Math.max(...glass.flatMap(({ color }) => [color >> 16, (color >> 8) & 255, color & 255]))).toBeLessThan(0x68);
    }
  });

  it('without power the glass of an office mirrors nothing: one tone on each wall', () => {
    const dark = [LIGHT.left, LIGHT.right].map((light) => glassInShade(NO_POWER_GLASS, light));
    for (const level of [2, 3, 4, 5]) for (const form of numbers(FORMS)) for (const quarter of numbers(QUARTERS)) {
      const [lit, unpowered] = (['normal', 'unpowered'] as const).map((condition) => draw({ type: 'commercial', level, form, quarter, condition }).shapes.filter(({ lamp }) => lamp === undefined));
      const glass = unpowered.filter(({ color }, i) => color !== lit[i].color);
      expect(glass.filter(({ color }) => !dark.includes(color)), `${level} ${form} ${quarter}`).toEqual([]);
    }
  });
});
