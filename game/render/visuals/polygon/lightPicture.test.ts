import { afterAll, beforeAll, expect, it } from 'vitest';
import { Matrix, Rectangle, generateTextureMatrix, type Texture } from 'pixi.js';
import { BINS, GLASSES, HOME_DOORS, HOME_WALLS, NO_POWER_GLASS } from '../style/buildingColors';
import { GRASS, HEATH, MEADOW, PAVEMENT, ROAD, WATER } from '../style/groundColors';
import { LAWN, LEAF, LEAF_2, PARK_COLORS, POOL } from '../style/sharedColors';
import { LAMP_GROUPS, NOON, blockLight, daylightAt, isLeafy, plateLight, times } from '../style/daylight';
import { FLATS, LOOKS, SNOW_GROUPS, SUMMER, lookOf, onSnow, type SeasonNow } from '../style/seasons';
import { LIGHT, glassInShade, ink, inShade } from '../style/tone';
import type { Shape } from './buildingKit';
import { drawCivicBuilding, formCount } from './civicBuildings';
import { drawLandmark } from './landmarks';
import { byLamp, groundPaint, inDaylight, inSnow, isOverlay, onLowBlock, onOpenWater, showDaylight, showSeason, summerFill, unlit } from './lightPicture';
import { BLOCK_LOOKS } from './parkPlan';
import { FREEZE } from '../../frozenLakes';
import { SIDES } from '../../streetSides';
import { FORMS, LOOK_VARIANTS, QUARTERS, canHaveTrade, drawZoneBuilding } from './zoneBuildings';

type Fill = { color: number; texture?: Texture; matrix?: Matrix };

/** The pixel [r, g, b, a] that a fill with this style is multiplied with at a point of the drawing, found the way Pixi does. */
function lightOn(style: Fill, x: number, y: number): number[] {
  if (!style.texture) return [255, 255, 255, 255];
  const { source } = style.texture;
  const u = generateTextureMatrix(new Matrix(), style as unknown as Parameters<typeof generateTextureMatrix>[1], new Rectangle(), new Matrix()).apply({ x, y }).x;
  const pixel = Math.floor(u * source.width);
  return [...(source.resource as Uint8Array).slice(pixel * 4, pixel * 4 + 4)];
}

/** What one sees of a fill, before the light that its container has. */
const seen = (style: Fill): number => times(style.color, lightOn(style, 0, 0).slice(0, 3).reduce((sum, c) => sum * 256 + c, 0));

const WALL = 0xffeecc;
const [BUILT, GROUND, SHADE] = [0x102030, 0x405060, 0x203050];
const LAMPS = Array.from({ length: LAMP_GROUPS }, (_, group) => (group + 1) / 20);

beforeAll(() => showDaylight({ ...NOON, built: BUILT, ground: GROUND, shade: SHADE, lamps: LAMPS }));
afterAll(() => showDaylight(NOON));

it.each([[0, 0], [-400, -900], [400, 300]])('gives every fill the pixel of its own light, at %d, %d of the drawing', (x, y) => {
  const [built, ground] = [[0x10, 0x20, 0x30, 255], [0x40, 0x50, 0x60, 255]];
  const leaf = times(LEAF.light, GROUND);
  expect(lightOn(inDaylight(WALL), x, y)).toEqual(built);
  expect(lightOn(inDaylight(LEAF.light), x, y)).toEqual([leaf >> 16, (leaf >> 8) & 255, leaf & 255, 255]);
  expect(lightOn(inDaylight(WALL, true), x, y)).toEqual(ground);
  expect(LAMPS.map((_, group) => lightOn(byLamp(WALL, group), x, y))).toEqual(LAMPS.map((on) => Array(4).fill(Math.round(on * 255))));
});

it('shows every colour in its light, also of what takes all of it from a pixel', () => {
  for (const wall of [WALL, HOME_WALLS[0][0], POOL, WATER.base]) expect([wall, seen(inDaylight(wall))]).toEqual([wall, times(wall, BUILT)]);
  for (const color of [LEAF.light, LEAF.shade, BINS[0]]) expect([color, seen(inDaylight(color))]).toEqual([color, times(color, GROUND)]);
  expect(seen(inDaylight(POOL, true))).toBe(times(POOL, GROUND));
  // The light of the ground is on its container.
  for (const color of [...FLATS, WALL]) expect([color, seen(groundPaint(color))]).toEqual([color, color]);
  expect(seen(groundPaint(ROAD.asphalt, 0xc0c0c0))).toBe(times(ROAD.asphalt, 0xc0c0c0));
  expect(seen(groundPaint(WALL, 0xc0c0c0))).toBe(times(WALL, 0xc0c0c0));
});

it('has a light of its own for walls away from the sun, but not for plants and parks there', () => {
  expect(seen(inDaylight(WALL, false, true))).toBe(times(WALL, SHADE));
  expect(seen(inDaylight(LEAF.light, false, true))).toBe(times(LEAF.light, GROUND));
  expect(seen(inDaylight(WALL, true, true))).toBe(times(WALL, GROUND));
});

it('turns glass towards a low sun to gold and leaves that in the shade, and has it plain again after it', () => {
  const [pane, curtain] = [0x4a7a9c, GLASSES[3][0]];
  const [towards, tower, away] = [inDaylight(pane, false, false, true), inDaylight(curtain), inDaylight(curtain, false, true)];
  const now = () => [towards, tower, away].map(seen);
  const blue = (color: number) => (color & 255) - (color >> 16);
  expect(now()).toEqual([times(pane, BUILT), times(curtain, BUILT), times(curtain, SHADE)]);
  const before = now();
  showDaylight(daylightAt(19.3));
  const [gold, goldTower, shaded] = now();
  expect([blue(gold) < -50, blue(goldTower) < -50, blue(shaded) > 0]).toEqual([true, true, true]);
  // One that is first drawn then is right at once.
  expect(seen(inDaylight(pane + 1, false, false, true)) >> 16).toBeGreaterThan(gold >> 17);
  showDaylight({ ...NOON, built: BUILT, ground: GROUND, shade: SHADE, lamps: LAMPS });
  expect(now()).toEqual(before);
  // In a view without colours, and for one that shines at night but not in a preview.
  expect(summerFill(towards)).toEqual({ ...inDaylight(WALL), color: pane });
  expect(unlit(towards)).toEqual(towards);
});

it('gives panes without power, asphalt and paving the lights that keep them apart at night', () => {
  const night = daylightAt(0);
  showDaylight(night);
  for (const shade of [1, LIGHT.left]) {
    const pane = glassInShade(NO_POWER_GLASS, shade);
    for (const away of [false, true]) expect(seen(inDaylight(pane, false, away))).toBe(times(pane, times(night.built, night.pane)));
  }
  expect([ROAD.asphalt, PAVEMENT.base, LAWN].map((color) => seen(groundPaint(color)))).toEqual([times(ROAD.asphalt, night.road), times(PAVEMENT.base, night.paved), LAWN]);
  showDaylight({ ...NOON, built: BUILT, ground: GROUND, shade: SHADE, lamps: LAMPS });
});

it('leaves pebbles on the heath a dim grey at night, a little paler than the ground and by far not as blue as its light', () => {
  const night = daylightAt(0);
  showDaylight(night);
  const [r, g, b] = [16, 8, 0].map((shift) => (times(seen(groundPaint(HEATH.stone)), night.ground) >> shift) & 255);
  expect(b - r).toBeGreaterThan(0);
  expect(b - r).toBeLessThan(0.35 * ((night.ground & 255) - (night.ground >> 16)));
  const grass = times(GRASS.base, night.ground);
  expect(r + g + b).toBeGreaterThan((grass >> 16) + ((grass >> 8) & 255) + (grass & 255));
  // On snow, whose light is less blue, they are no khaki.
  const { ground, stone } = onSnow(night, 1);
  expect(times(times(HEATH.stone, stone), ground) & 255).toBeGreaterThan(times(times(HEATH.stone, stone), ground) >> 16);
  showDaylight({ ...NOON, built: BUILT, ground: GROUND, shade: SHADE, lamps: LAMPS });
});

it('gives low blocks the light of the ground by day and that of what is built at night, and more to those with a sign', () => {
  const [block, plate] = [onLowBlock(WALL, 'block'), onLowBlock(WALL, 'plate')];
  for (const hour of [12, 19.3, 21, 0]) {
    const light = daylightAt(hour);
    showDaylight(light);
    expect([seen(block), seen(plate)]).toEqual([times(WALL, blockLight(light)), times(WALL, plateLight(light))]);
    if (light.street === 0) expect([blockLight(light), plateLight(light)]).toEqual([light.ground, light.ground]);
  }
  expect(blockLight(daylightAt(0))).toBe(daylightAt(0).built);
  expect(unlit(block)).toEqual(block);
  showDaylight({ ...NOON, built: BUILT, ground: GROUND, shade: SHADE, lamps: LAMPS });
});

it('has the colour of plants, pools and flat ground in pixels, but not that of green paint', () => {
  for (const fill of [inDaylight(LEAF.light), inDaylight(POOL), inDaylight(POOL, true), groundPaint(ROAD.asphalt)]) expect(fill.color).toBe(0xffffff);
  for (const paint of [...BINS, ...HOME_DOORS].flatMap((color) => [color, inShade(color, LIGHT.left)])) expect(inDaylight(paint).color).toBe(paint);
});

it('gives a pixel to the plants of all buildings, in every condition, and to nothing else that is green', () => {
  const colors = new Set<number>();
  const add = ({ shapes }: { shapes: Shape[] }) => { for (const { color, outline } of shapes) for (const drawn of outline ? [color, ink(color)] : [color]) colors.add(drawn); };
  for (const type of ['residential', 'commercial', 'industrial'] as const) for (const condition of ['normal', 'unpowered', 'derelict'] as const) for (const [level, density] of [[1, 0], [2, 0], [3, 0], [4, 0], [5, 0], [5, 1], [5, 2]] as const)
    for (const [w, h] of [[1, 1], [2, 1], [2, 2], [4, 3]]) for (let form = 0; form < FORMS; form++) for (let variant = 0; variant < LOOK_VARIANTS; variant++)
      for (const trade of canHaveTrade({ type, level, density }) ? [undefined, 'cinema', 'hotel', 'store', 'bank'] as const : [undefined])
        add(drawZoneBuilding({ type, level, density, w, h, form, variant, quarter: variant % QUARTERS, condition, trade }));
  for (const type of ['police_station', 'fire_station', 'hospital', 'school', 'power_plant', 'water_tower', 'park'] as const) for (let form = 0; form < formCount(type); form++) for (const street of ['SW+SE', 'away'] as const)
    for (let variant = 0; variant < 16; variant++) add(drawCivicBuilding(type, variant, street, undefined, form));
  for (const look of BLOCK_LOOKS) for (let i = 0; i < 4; i++) add(drawCivicBuilding('park', 0, 'away', { look, joins: [false, false, false, false], part: { x: i & 1, y: i >> 1, size: 2 } }));
  for (const type of ['botanical_garden', 'sky_tower'] as const) for (const front of SIDES) for (const dark of [false, true]) add(drawLandmark(type, { front, dark }));
  const plants = [LAWN, LEAF.light, LEAF.shade, LEAF.line, inShade(LEAF.shade, 0.85), LEAF_2.light, LEAF_2.shade, LEAF_2.line, PARK_COLORS.mown, PARK_COLORS.surround, ...Object.values(PARK_COLORS.yew)];
  const withPixel = [...colors].filter((color) => isLeafy(color) && inDaylight(color).color === 0xffffff);
  expect(withPixel.sort()).toEqual(plants.sort());
});

it('shows a season in its pixels, and then the summer again', () => {
  const winter: SeasonNow = { from: 'winter', to: 'winter', t: 0 };
  const snow = () => Array.from({ length: SNOW_GROUPS }, (_, group) => lightOn(inSnow(WALL, group), 0, 0));
  const [leaf, road, wall, garden, park] = [inDaylight(LEAF.light), groundPaint(ROAD.asphalt), inDaylight(WALL), inDaylight(POOL), inDaylight(WATER.base, true)];
  const now = () => [leaf, road, wall, garden, park].map(seen);
  const summer = now();
  expect(snow()).toEqual(Array(SNOW_GROUPS).fill([0, 0, 0, 0]));
  showSeason(winter);
  const { flat } = LOOKS.winter;
  // Ice in a garden has the light of what is built, as its water, and a pond in a park that of the ground.
  expect(now()).toEqual([times(lookOf(winter).leaf(LEAF.light), GROUND), flat.get(ROAD.asphalt), times(WALL, BUILT), times(flat.get(POOL)!, BUILT), times(flat.get(WATER.base)!, GROUND)]);
  expect(snow()).toEqual(Array(SNOW_GROUPS).fill([0x40, 0x50, 0x60, 255]));
  showSeason(SUMMER);
  expect(now()).toEqual(summer);
  expect(snow()).toEqual(Array(SNOW_GROUPS).fill([0, 0, 0, 0]));
});

it('lets what swims on the lakes of parks go before the first ice', () => {
  const afloat = () => lightOn(onOpenWater(WALL), 0, 0);
  expect(afloat()).toEqual([0x40, 0x50, 0x60, 255]);
  showSeason({ from: 'autumn', to: 'winter', t: FREEZE.from / 2 });
  expect(afloat()).toEqual([0x20, 0x28, 0x30, 127]);
  for (const t of [FREEZE.from, 0.6, 1]) {
    showSeason({ from: 'autumn', to: 'winter', t });
    expect(afloat()).toEqual([0, 0, 0, 0]);
  }
  showSeason(SUMMER);
  // Not one of the things that a data view leaves out, or the lake would lose its boats there.
  expect(isOverlay(onOpenWater(WALL))).toBe(false);
});

it('tells the colour of a plant, and which fills lie over the look of a summer day', () => {
  expect(summerFill(inDaylight(LEAF.light))).toEqual({ ...inDaylight(WALL, true), color: LEAF.light });
  expect(summerFill(inDaylight(POOL))).toEqual({ ...inDaylight(WALL), color: POOL });
  expect(summerFill(inDaylight(WALL))).toEqual(inDaylight(WALL));
  expect([byLamp(WALL, 0), byLamp(WALL, LAMP_GROUPS - 1), inSnow(WALL, 0), inSnow(WALL, SNOW_GROUPS - 1)].map(isOverlay)).toEqual([true, true, true, true]);
  expect([inDaylight(WALL), inDaylight(LEAF.light), groundPaint(ROAD.asphalt), { color: WALL }].map(isOverlay)).toEqual([false, false, false, false]);
});

it('lets the flowers of the meadows go with the snow, and leaves the dry stalks', () => {
  const cover = (color: number) => lightOn(groundPaint(color), 0, 0)[3];
  const flowers = [...MEADOW.flowers, MEADOW.heart, MEADOW.darkHeart];
  for (const [now, share] of [[{ from: 'winter', to: 'winter', t: 0 }, 0], [{ from: 'winter', to: 'spring', t: 0.5 }, 127], [SUMMER, 255]] as const) {
    showSeason(now);
    for (const color of flowers) expect([color, cover(color)]).toEqual([color, share]);
    expect([cover(MEADOW.tall), cover(MEADOW.gold)]).toEqual([255, 255]);
  }
});
