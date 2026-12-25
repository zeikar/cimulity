import { describe, expect, it } from 'vitest';
import {
  CIVIC_WINDOWS, DUST, DUSTY_GLASS, FIRE, GLASSES, GLASS_LIT, HOME_ROOFS, HOME_WALLS, HOME_WINDOWS, NO_POWER_GLASS, PLANT_ROOFS, PLANT_WALLS, POLICE, SCHOOL, SHOP_ROOFS, SHOP_WALLS, SHOP_WINDOWS,
} from './buildingColors';
import { LAMPLIGHT, daylightAt, isLeafy, times } from './daylight';
import { DIRT, GRASS, PARK, PAVEMENT, PLOT, ROAD, ROCK, SAND, WATER, ZONES, ZONE_MARK } from './groundColors';
import { GLOW } from '../../StreetGlow';
import { LIGHT, OUTLINE_ALPHA, SHADOW_ALPHA, SHADOW_COLOR, glassInShade, inShade, ink } from './tone';
import { HOME_YARD, PLANT_YARD, SHOP_YARD } from './yardColors';

/** Normal sight and the two kinds of red-green blindness, after Machado 2009, severity 1. */
const SIGHTS = [
  [1, 0, 0, 0, 1, 0, 0, 0, 1],
  [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
  [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
];
const channels = (color: number) => [(color >> 16) & 255, (color >> 8) & 255, color & 255];
const pack = (rgb: number[]) => rgb.reduce((sum, c) => sum * 256 + Math.round(c), 0);
const linear = (color: number) => channels(color).map((c) => c / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));

function oklab(color: number, sight: number[]): number[] {
  const rgb = linear(color);
  const [r, g, b] = [0, 3, 6].map((row) => Math.max(0, rgb.reduce((sum, v, i) => sum + v * sight[row + i], 0)));
  const [l, m, s] = [0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b, 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b, 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b].map(Math.cbrt);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}

/** OKLab distance x 100 in the worst of the three sights: 2 can just be seen side by side, 5 is clear, 10 is another colour. */
const apart = (a: number, b: number) => Math.min(...SIGHTS.map((sight) => {
  const [p, q] = [oklab(a, sight), oklab(b, sight)];
  return 100 * Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}));
const worst = (as: readonly number[], bs: readonly number[]) => Math.min(...as.flatMap((a) => bs.map((b) => apart(a, b))));

const over = (top: number, alpha: number, under: number) => pack(channels(top).map((c, i) => c * alpha + channels(under)[i] * (1 - alpha)));
const zone = (type: keyof typeof ZONES) => pack(channels(ZONES[type]).map((c, i) => (c * channels(PLOT.base)[i]) / 255));
const light = (color: number) => { const [r, g, b] = linear(color); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const [home, shop, plant] = [zone('zone_residential'), zone('zone_commercial'), zone('zone_industrial')];
const glass = GLASSES.map(([pane]) => pane);
const walls = [HOME_WALLS, SHOP_WALLS, PLANT_WALLS].flat(2);
/** Every quarter hour in which street lamps can be on. */
const DARK = Array.from({ length: 96 }, (_, i) => i / 4).filter((hour) => daylightAt(hour).street > 0);

describe('colours that must be told apart, also without red and green', () => {
  it.each<[string, readonly number[], readonly number[], number]>([
    ['road and pavement', [ROAD.asphalt], [PAVEMENT.base], 15],
    ['road and its marks', [ROAD.asphalt], [ROAD.mark], 20],
    ['road and open ground', [ROAD.asphalt], [GRASS.base, DIRT.base, SAND.base, ROCK.base, PLANT_YARD.base], 5],
    ['pavement and grass', [PAVEMENT.base], [GRASS.base], 10],
    ['water and land', [WATER.base], [GRASS.base, SAND.base], 10],
    ['grass and other ground', [GRASS.base], [SAND.base, ROCK.base, DIRT.base], 5],
    ['a park and grass', [PARK.base], [GRASS.base], 2],
    ['an empty zone and grass', [home, shop, plant], [GRASS.base], 5],
    ['a home zone and the other two', [home], [shop, plant], 5],
    ['a shop zone and a plant zone', [shop], [plant], 5],
    ['an empty zone and its line and signs', [home, shop, plant], [ZONE_MARK.color], 10],
    // Close: the line round a zone and its signs tell them apart.
    ['a shop zone and water', [shop], [WATER.base], 2],
    ['the yards of homes and of others', [HOME_YARD.base], [SHOP_YARD.base, PLANT_YARD.base], 10],
    ['the yards of shops and of plants', [SHOP_YARD.base], [PLANT_YARD.base], 10],
    // Closer still: homes have pitched roofs and small windows, plants flat or round ones and stacks.
    ['the roofs of homes and of plants', HOME_ROOFS.flat(), PLANT_ROOFS, 1.5],
    ['the roofs of shops and of others', SHOP_ROOFS, [...HOME_ROOFS.flat(), ...PLANT_ROOFS], 8],
    ['the roofs of police, fire station and school', [POLICE.blue], [FIRE.darkRed, SCHOOL.roof], 5],
    ['a pane without power and any other', [NO_POWER_GLASS], [...glass, GLASS_LIT, ...[HOME_WINDOWS, SHOP_WINDOWS, CIVIC_WINDOWS].flatMap(({ lit, dark }) => [lit, dark])], 15],
    ['a pane without power and any wall', [NO_POWER_GLASS], walls, 15],
    ['a dusty pane and the glass of an office', [DUSTY_GLASS], glass, 8],
    ['a dusty pane and one without power', [DUSTY_GLASS], [NO_POWER_GLASS], 15],
    ['the same two in the shade', [inShade(DUSTY_GLASS, LIGHT.left)], [glassInShade(NO_POWER_GLASS, LIGHT.left)], 15],
  ])('%s', (_, a, b, least) => {
    expect(worst(a, b)).toBeGreaterThan(least);
  });

  it.each(DARK)('at %d o\'clock', (hour) => {
    const { built, ground, water, rock, street } = daylightAt(hour);
    const [onWall, onGround] = [(color: number) => times(color, isLeafy(color) ? ground : built), (color: number) => times(color, ground)];
    const zones = [home, shop, plant].map(onGround);
    // A window with a lamp and any other, or any wall, but not while the first ones come on; one without power and any wall.
    if (hour >= 21 || hour < 5.9) {
      expect(worst([LAMPLIGHT], [NO_POWER_GLASS, DUSTY_GLASS, ...glass, HOME_WINDOWS.dark, SHOP_WINDOWS.dark, CIVIC_WINDOWS.dark].map(onWall))).toBeGreaterThan(15);
      expect(worst([LAMPLIGHT], walls.map(onWall))).toBeGreaterThan(10);
    }
    expect(worst([onWall(NO_POWER_GLASS)], walls.map(onWall))).toBeGreaterThan(11);
    // What the player builds on.
    expect(worst(zones, [onGround(GRASS.base)])).toBeGreaterThan(5);
    expect(worst(zones, [onGround(ZONE_MARK.color)])).toBeGreaterThan(10);
    const lake = times(onGround(WATER.base), water);
    expect(worst([zones[1]], [lake])).toBeGreaterThan(2);
    expect(worst([lake], [GRASS.base, SAND.base].map(onGround))).toBeGreaterThan(10);
    // A hilltop of rock is no lake: it stays a warm grey. In the dusk both are as light as each other, so without red and green they are close.
    const rocks = [ROCK.base, ROCK.light, ROCK.dark].map((color) => times(onGround(color), rock));
    expect(worst(rocks, [lake])).toBeGreaterThan(hour >= 22.4 || hour <= 5 ? 7.5 : 3.7);
    expect(worst(rocks.slice(0, 1), [onGround(GRASS.base)])).toBeGreaterThan(5);
    for (const [r, , b] of rocks.map(channels)) expect(r).toBeGreaterThan(b);
    expect(worst([onGround(ROAD.asphalt)], [onGround(PAVEMENT.base)])).toBeGreaterThan(13);
    expect(apart(onGround(GRASS.base), times(onGround(GRASS.base), 0xe0e0e0))).toBeGreaterThan(4.9);
    // On a straight street and a wide one, whose light is added up from more tiles.
    for (const [share, least] of [[0.5, 13], [0.75, 12]]) {
      const lit = (color: number) => pack(channels(onGround(color)).map((c, i) => Math.min(255, c * (1 - GLOW.cover * share * street) + GLOW.color[i] * share * street)));
      expect(apart(lit(ROAD.asphalt), lit(PAVEMENT.base))).toBeGreaterThan(least);
    }
  });

  it('a wall and the same wall in the shade, or abandoned', () => {
    expect(Math.min(...walls.map((wall) => apart(wall, inShade(wall, LIGHT.left))))).toBeGreaterThan(6);
    expect(Math.min(...walls.map((wall) => apart(wall, inShade(over(DUST, 0.72, wall), 0.82))))).toBeGreaterThan(7);
  });

  it('a shadow and the ground it lies on', () => {
    for (const ground of [GRASS.base, PAVEMENT.base]) expect(apart(ground, over(SHADOW_COLOR, SHADOW_ALPHA, ground))).toBeGreaterThan(8);
  });

  it('an outline and its own face, by lightness alone', () => {
    for (const face of [...walls, ...HOME_ROOFS.flat(), ...PLANT_ROOFS]) {
      expect((light(face) + 0.05) / (light(over(ink(face), OUTLINE_ALPHA, face)) + 0.05)).toBeGreaterThan(1.6);
    }
  });
});
