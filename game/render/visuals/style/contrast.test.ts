import { describe, expect, it } from 'vitest';
import {
  ASSEMBLY_WALL, CIVIC_WINDOWS, DUST, DUSTY_GLASS, FIRE, GLASSES, HALL_ROOFS, HOME_PAINT, HOME_ROOFS, HOME_SLATE, HOME_TOWER_WALLS, HOME_TOWER_WINDOWS, HOME_WALLS, HOME_WINDOWS, HOSPITAL, NO_POWER_GLASS, OFFICE_GLASSES, PLANT_ROOFS, PLANT_WALLS, PLANT_WINDOWS, POLICE, SCHOOL, SHOP_ROOFS, SHOP_WALLS, SHOP_WINDOWS, SKYLIGHT,
} from './buildingColors';
import { LAMPLIGHT, LAMPLIGHTS, blockLight, daylightAt, inWeather, isLeafy, plateLight, sheenOf, times, type Daylight } from './daylight';
import { BRIDGE, DIRT, GRASS, LAKE_ICE, LEDGE, MEADOW, PARK, PAVEMENT, PLANT_PAVEMENT, PLOT, ROAD, ROCK, SAND, SQUARE, WATER, ZONES, ZONE_MARK } from './groundColors';
import { SEASON_GROUND } from './seasonGround';
import { LOOKS, SEASONS, onSnow, type Season } from './seasons';
import { WHITE } from './sharedColors';
import { mix } from '../polygon/buildingKit';
import { deeperShade } from '../polygon/slopeShade';
import { PAVED, ROADWAY } from '../polygon/lightPicture';
import { GLOW } from '../../StreetGlow';
import { DEEPEST, depthColor } from '../../waterDepth';
import { ABANDONED_COLOR, USE_COLORS } from '../polygon/ZoneBuildingVisual';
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
/** Of skyscrapers and of the lower ones, whose old brick and harbour have the same teal. */
const families = [GLASSES, OFFICE_GLASSES].map((glasses) => glasses.filter((one, i) => glasses.findIndex(([pane]) => pane === one[0]) === i));
const glass = families.map((glasses) => glasses.map(([pane]) => pane));
/** Both panes of every family, and those that mirror the sky. */
const allGlass = families.flat().flatMap(([pane, dark, lit]) => [pane, dark, lit]);
const walls = [HOME_WALLS, HOME_PAINT.map(({ wall }) => wall), HOME_TOWER_WALLS, SHOP_WALLS, PLANT_WALLS].flat(2);
const homeRoofs = [...HOME_ROOFS.flat(), HOME_SLATE];
const shopGlass = [SHOP_WINDOWS.dark, ...families.flat().flatMap(([pane, dark]) => [pane, dark])];
/** The lamps of public buildings with all panes and walls, and those of each use with its own. */
const lamps: [readonly number[], readonly number[], readonly number[]][] = [
  [[LAMPLIGHT], [...shopGlass, HOME_WINDOWS.dark, CIVIC_WINDOWS.dark], walls],
  [LAMPLIGHTS.residential, [HOME_WINDOWS.dark, HOME_TOWER_WINDOWS.dark], [...HOME_WALLS.flat(), ...HOME_PAINT.map(({ wall }) => wall), ...HOME_TOWER_WALLS.flat()]],
  [LAMPLIGHTS.commercial, shopGlass, SHOP_WALLS.flat()],
  [LAMPLIGHTS.industrial, [PLANT_WINDOWS.dark, SKYLIGHT], PLANT_WALLS.flat()],
];
/** Every quarter hour in which street lamps can be on. */
const QUARTERS = Array.from({ length: 96 }, (_, i) => i / 4);
const DARK = QUARTERS.filter((hour) => daylightAt(hour).street > 0);
/** The others: morning, noon and most of the sunset. */
const BRIGHT = QUARTERS.filter((hour) => daylightAt(hour).street === 0);

/** The light only: banks of fog leave empty zones clear (FogBanks.test.ts), and whatever else lies under one is paler. The begin of a shower, its middle, and the drying streets after it, also on a foggy morning. In winter snow falls out of a bright sky, and streets stay dry. */
const FAIR = { cloud: 0, fog: 0, wet: 0 };
const FOGS = [0.5, 1].map((fog) => ({ ...FAIR, fog }));
const SHOWERS = [[0.25, 0, 0], [0.5, 0, 0.1], [0.75, 0, 0.5], [1, 0, 0.5], [1, 0, 1], [0.5, 0.5, 1], [0, 0, 1], [0, 0, 0.75], [0, 0, 0.5], [0, 0, 0.25], [0, 1, 1], [0, 1, 0.5]].map(([cloud, fog, wet]) => ({ cloud, fog, wet }));
const WEATHERS = SEASONS.flatMap((season) => [FAIR, ...FOGS, ...(season === 'winter' ? [] : SHOWERS)].map((weather) => ({ season, ...weather })));

const SUMMER_GROUND = { GRASS, PARK, SAND, ROCK, DIRT, HOME_YARD, SHOP_YARD, PLANT_YARD };

/** The ground of a season in a light of the day. */
function groundIn(season: Season, daylight: Daylight) {
  const { ground, water, rock } = season === 'winter' ? onSnow(daylight, 1) : daylight;
  const pictures = { ...SUMMER_GROUND, ...(season === 'summer' ? {} : SEASON_GROUND[season]) };
  const { flat, slope } = LOOKS[season];
  const lit = (color: number) => times(color, ground);
  const { road, paved, plot } = daylight;
  const paint = (color: number) => times(lit(flat.get(color) ?? color), ROADWAY.includes(color) ? road : PAVED.includes(color) ? paved : 0xffffff);
  const empty = (type: keyof typeof ZONES) => times(lit(zone(type)), plot);
  const sheen = sheenOf(daylight);
  /** At the shore and far out. Between them the water passes the blue of a shop zone, but there it has water on all sides. */
  const winter = season === 'winter' ? 1 : 0;
  const lakes = [0, 2 * DEEPEST].map((away) => {
    const { color, cover } = depthColor(away, water, sheen, winter);
    return lit(over(color, cover, times(WATER.base, water)));
  });
  return {
    grass: lit(pictures.GRASS.base),
    meadows: ([[MEADOW.dry, MEADOW.dryCover], [MEADOW.lush, MEADOW.lushCover], [MEADOW.drift, MEADOW.driftCover]] as const).map(([color, cover]) => lit(over(flat.get(color) ?? color, cover, pictures.GRASS.base))),
    park: lit(pictures.PARK.base), sand: lit(pictures.SAND.base), dirt: lit(pictures.DIRT.base),
    rock: times(lit(pictures.ROCK.base), rock), rocks: Object.values(pictures.ROCK).map((color) => times(lit(color), rock)),
    ledge: [LEDGE.shade, LEDGE.sun].map((color) => times(paint(color), rock)),
    homeYard: lit(pictures.HOME_YARD.base), shopYard: lit(pictures.SHOP_YARD.base), plantYard: lit(pictures.PLANT_YARD.base),
    road: paint(ROAD.asphalt), mark: paint(ROAD.mark), pavement: paint(PAVEMENT.base), concrete: paint(PLANT_PAVEMENT.base), square: [SQUARE.stone, SQUARE.tile].map(paint), lakes,
    ice: [LAKE_ICE.clear, LAKE_ICE.snow].map(lit),
    /** Below a bridge, over all of `lakes` and `ice`. */
    under: (water: readonly number[]) => water.map((color) => over(paint(BRIDGE.under.color), BRIDGE.under.cover, color)),
    home: empty('zone_residential'), shop: empty('zone_commercial'), plant: empty('zone_industrial'), line: lit(ZONE_MARK.color),
    // As dark as the west side of a hill one step high.
    slope: lit(over(slope.shade, 0.36 * deeperShade(daylight.street), pictures.GRASS.base)),
  };
}
type Ground = ReturnType<typeof groundIn>;

/** [names, pair, least distance by day, least while street lamps are on, or null for what counts by day only]. */
const GROUND_PAIRS: readonly (readonly [string, (g: Ground) => readonly [readonly number[], readonly number[]], number, number | null])[] = [
  ['road and pavement', (g) => [[g.road], [g.pavement]], 15, 13],
  ['road and its marks', (g) => [[g.road], [g.mark]], 20, 20],
  ['road and open ground', (g) => [[g.road], [g.grass, g.dirt, g.sand, g.rock, g.plantYard]], 5, null],
  ['road and the pavement among factories', (g) => [[g.road], [g.concrete]], 15, 12],
  ['road and a square', (g) => [[g.road], [g.square[0]]], 15, 11],
  ['the two stones of a square', (g) => [[g.square[0]], [g.square[1]]], 10, 10],
  ['the pavement among factories, and grass', (g) => [[g.concrete], [g.grass]], 9, null],
  ['pavement and grass', (g) => [[g.pavement], [g.grass]], 10, 9.9],
  ['water and land', (g) => [g.lakes, [g.grass, g.sand]], 10, 10],
  ['grass and other ground', (g) => [[g.grass], [g.sand, g.rock, g.dirt]], 5, 5],
  ['the sides of a ledge, and its top and grass', (g) => [g.ledge, [g.rock, g.grass]], 6, 3.3],
  // Closer than plain grass, into which a meadow fades before it reaches a zone. The zone has its line and signs too.
  ['a meadow and an empty zone', (g) => [g.meadows, [g.home, g.shop, g.plant]], 3, 2.9],
  ['a meadow, and road or rock', (g) => [g.meadows, [g.road, g.rock]], 5, null],
  ['golden and deep green meadows', (g) => [[g.meadows[0]], [g.meadows[1]]], 4.5, null],
  ['a park and grass', (g) => [[g.park], [g.grass]], 2, 2],
  ['an empty zone and grass', (g) => [[g.home, g.shop, g.plant], [g.grass]], 5, 5],
  ['a home zone and the other two', (g) => [[g.home], [g.shop, g.plant]], 5, null],
  ['a shop zone and a plant zone', (g) => [[g.shop], [g.plant]], 5, null],
  ['an empty zone and its line and signs', (g) => [[g.home, g.shop, g.plant], [g.line]], 10, 10],
  // Close: the line round a zone and its signs tell them apart.
  ['a shop zone and water', (g) => [[g.shop], g.lakes], 2, 2],
  ['the yards of homes and of others', (g) => [[g.homeYard], [g.shopYard, g.plantYard]], 10, null],
  ['the yards of shops and of plants', (g) => [[g.shopYard], [g.plantYard]], 10, null],
  ['a slope and level ground', (g) => [[g.slope], [g.grass]], 4.9, 4.9],
];
/** The same for what there is only in winter. */
const WINTER_PAIRS: typeof GROUND_PAIRS = [
  // No lake has both once the winter is there.
  ['ice and open water', (g) => [g.ice, g.lakes], 10, 5.7],
  // A beach and the white line of the shore lie between them.
  ['ice that the wind has swept, and land', (g) => [g.ice.slice(0, 1), [g.grass, g.sand]], 7, 6],
];
/** What is closer in a season, and what tells it apart then. */
const CLOSER: Partial<Record<Season, Record<string, readonly [number, number | null]>>> = {
  autumn: {
    // The white line and the signs.
    'an empty zone and grass': [5, 4.4],
    // Only dirt, and only in the dark.
    'grass and other ground': [5, 4.8],
    // Fences, hedges, furniture and the buildings.
    'the yards of homes and of others': [9, null],
  },
  winter: {
    // The road beside it.
    'pavement and grass': [3.9, 3.9],
    // Only sand, and only in the dark. It has water beside it.
    'grass and other ground': [5, 4.7],
    // Hedge, paths and trees.
    'a park and grass': [0, 0],
    'the yards of homes and of others': [3.5, null],
    // The white line and the signs, in the dusk without red and green.
    'a shop zone and water': [2, 1.2],
  },
};

describe.each(WEATHERS)('the ground in $season, cloud $cloud, fog $fog, wet $wet', ({ season, ...weather }) => {
  const lightAt = (hour: number) => inWeather(daylightAt(hour), weather);
  const NOON = lightAt(12);

  const pairs = season === 'winter' ? [...GROUND_PAIRS, ...WINTER_PAIRS] : GROUND_PAIRS;

  it.each(pairs)('%s', (name, pair, day, dark) => {
    const [byDay, byLamps] = CLOSER[season]?.[name] ?? [day, dark];
    expect(worst(...pair(groundIn(season, NOON)))).toBeGreaterThan(byDay);
    if (byLamps !== null) for (const hour of DARK) expect(worst(...pair(groundIn(season, lightAt(hour)))), `at ${hour}`).toBeGreaterThan(byLamps);
  });

  it('all of them by a low sun, which leaves a little less between some', () => {
    for (const hour of BRIGHT) {
      const ground = groundIn(season, lightAt(hour));
      for (const [name, pair, day, dark] of pairs) {
        const byLamps = (CLOSER[season]?.[name] ?? [day, dark])[1];
        // Zones lie at the shore, not far out.
        const seen = name === 'a shop zone and water' ? { ...ground, lakes: ground.lakes.slice(0, 1) } : ground;
        if (byLamps !== null) expect(worst(...pair(seen)), `${name} at ${hour}`).toBeGreaterThanOrEqual(0.85 * byLamps);
      }
    }
  });

  it('a hilltop of rock and a lake: rock stays a warm grey, but in winter its snow is as blue at night as all snow', () => {
    for (const hour of QUARTERS) {
      const { rocks, lakes, ice, grass } = groundIn(season, lightAt(hour));
      const isNight = hour >= 22.4 || hour <= 5;
      const blueness = (color: number) => { const [r, , b] = channels(color); return b / r; };
      if (season === 'winter') {
        expect(worst(rocks, lakes), `at ${hour}`).toBeGreaterThan(isNight ? 15 : DARK.includes(hour) ? 4 : 2.6);
        // A lake has ice then. Even without its line and ledges rock is as far from it as by day.
        expect(worst(rocks.slice(0, 1), ice), `at ${hour}`).toBeGreaterThan(4.1);
        // From the first half of the dusk on. Any less, it is khaki among blue snow; any more, it is ice.
        if (lightAt(hour).street >= 0.5) {
          expect(blueness(rocks[0]), `at ${hour}`).toBeGreaterThan(1.1);
          expect(blueness(rocks[0]), `at ${hour}`).toBeLessThan(blueness(grass));
        }
        continue;
      }
      // In the dusk both are as light as each other, so without red and green they are close.
      expect(worst(rocks, lakes), `at ${hour}`).toBeGreaterThan(isNight ? 7.5 : 3.7);
      if (DARK.includes(hour)) expect(blueness(rocks[0]), `at ${hour}`).toBeLessThan(1);
      // Any warmer, it is olive brown among blue green meadows.
      if (isNight) expect(blueness(rocks[0]), `at ${hour}`).toBeGreaterThan(0.9);
    }
  });

  it('the water below a bridge is darker than any other, and the ice there than any other ice, but not black', () => {
    for (const hour of [12, ...DARK]) {
      const { under, lakes, ice } = groundIn(season, lightAt(hour));
      expect(Math.max(...under(lakes).map(light)), `at ${hour}`).toBeLessThan(0.95 * Math.min(...lakes.map(light)));
      expect(Math.max(...under(ice).map(light)), `at ${hour}`).toBeLessThan(0.95 * Math.min(...ice.map(light)));
      if (season === 'winter') expect(Math.min(...under(ice).map(light)), `at ${hour}`).toBeGreaterThan(0.2 * Math.min(...ice.map(light)));
    }
  });

  it('road and pavement in the light of street lamps', () => {
    for (const hour of DARK) {
      const { road, pavement } = groundIn(season, lightAt(hour));
      const { street } = lightAt(hour);
      // On a straight street and a wide one, whose light is added up from more tiles.
      for (const [share, least] of [[0.5, 13], [0.75, 12]]) {
        const lit = (color: number) => pack(channels(color).map((c, i) => Math.min(255, c * (1 - GLOW.cover * share * street) + GLOW.color[i] * share * street)));
        expect(apart(lit(road), lit(pavement)), `at ${hour}`).toBeGreaterThan(least);
      }
    }
  });

  it('a shadow and the ground it lies on', () => {
    const { grass, pavement } = groundIn(season, NOON);
    for (const ground of [grass, pavement]) expect(apart(ground, over(SHADOW_COLOR, SHADOW_ALPHA, ground))).toBeGreaterThan(8);
  });
});

describe('colours that must be told apart, also without red and green', () => {
  it.each<[string, readonly number[], readonly number[], number]>([
    // Closer still: homes have pitched roofs and small windows, plants flat or round ones and stacks.
    ['the roofs of homes and of plants', homeRoofs, [...PLANT_ROOFS, ...HALL_ROOFS], 1.5],
    ['the roofs of shops and of others', SHOP_ROOFS, [...homeRoofs, ...PLANT_ROOFS, ...HALL_ROOFS], 8],
    ['the roofs of police, fire station and school', [POLICE.blue], [FIRE.darkRed, SCHOOL.roof], 5],
    ['a pane without power and any other', [NO_POWER_GLASS], [...allGlass, ...[HOME_WINDOWS, SHOP_WINDOWS, CIVIC_WINDOWS].flatMap(({ lit, dark }) => [lit, dark])], 15],
    ['a pane without power and any wall', [NO_POWER_GLASS], walls, 15],
    ['a dusty pane and the glass of an office', [DUSTY_GLASS], glass.flat(), 8],
    ['a dusty pane and one without power', [DUSTY_GLASS], [NO_POWER_GLASS], 15],
    ['the same two in the shade', [inShade(DUSTY_GLASS, LIGHT.left)], [glassInShade(NO_POWER_GLASS, LIGHT.left)], 15],
  ])('%s', (_, a, b, least) => {
    expect(worst(a, b)).toBeGreaterThan(least);
  });

  it('the glass of the four quarters, and bronze and the cream wall it is in', () => {
    // Teal and jade are the closest pair without red and green, as seen on the shaded side too.
    for (const light of [LIGHT.right, LIGHT.left]) for (const panes of glass) panes.forEach((a, i) => { for (const b of panes.slice(i + 1)) expect(apart(glassInShade(a, light), glassInShade(b, light))).toBeGreaterThan(3); });
    expect(worst(GLASSES[0].slice(0, 2), [SHOP_WALLS[2][1], SHOP_WALLS[2][3]])).toBeGreaterThan(5);
  });

  it('glass of offices never takes the colour of a season', () => {
    for (const [pane, dark, lit, sky] of families.flat()) for (const color of [pane, dark, lit, sky, mix(pane, lit, 0.5), mix(dark, lit, 0.5), mix(pane, sky, 0.5)]) {
      for (const light of [LIGHT.right, LIGHT.left]) expect(isLeafy(glassInShade(color, light)), color.toString(16)).toBe(false);
    }
  });

  it('the roofs and walls of factories never take the colour of a season', () => {
    for (const color of [...HALL_ROOFS, ASSEMBLY_WALL]) for (const shade of [1, ...Object.values(LIGHT)]) expect(isLeafy(inShade(color, shade)), color.toString(16)).toBe(false);
  });

  it.each(DARK.flatMap((hour) => [FAIR, ...FOGS, ...SHOWERS].map((weather) => ({ hour, ...weather }))))('at $hour o\'clock, cloud $cloud, fog $fog', ({ hour, ...weather }) => {
    const { built, shade, ground, pane } = inWeather(daylightAt(hour), weather);
    // Walls that face the sun, and those that face away from it.
    for (const [side, face] of [[built, LIGHT.right], [shade, LIGHT.left]] as const) {
      const onWall = (color: number) => {
        if (color === NO_POWER_GLASS) return times(times(glassInShade(color, face), built), pane);
        const own = inShade(color, face);
        return times(own, isLeafy(own) ? ground : side);
      };
      // A window with a lamp and any other, or any wall, but not while the first ones come on; one without power and any wall.
      if (hour >= 21 || hour < 5.9) {
        for (const [tones, panes, own] of lamps) {
          expect(worst(tones, [NO_POWER_GLASS, DUSTY_GLASS, ...panes].map(onWall)), `at ${face}`).toBeGreaterThan(15);
          expect(worst(tones, own.map(onWall)), `at ${face}`).toBeGreaterThan(10);
        }
      }
      expect(worst([onWall(NO_POWER_GLASS)], walls.map(onWall)), `at ${face}`).toBeGreaterThan(11);
    }
  });

  it('the low blocks of homes, shops, factories and abandoned buildings, and the white ones with a sign, at every hour', () => {
    const uses = [...Object.values(USE_COLORS), ABANDONED_COLOR];
    for (const hour of QUARTERS) for (const weather of [FAIR, ...FOGS, ...SHOWERS]) {
      const light = inWeather(daylightAt(hour), weather);
      const blocks = uses.map((color) => times(color, blockLight(light)));
      expect(worst([times(WHITE, plateLight(light))], blocks), `a sign at ${hour}`).toBeGreaterThan(12);
      blocks.forEach((block, i) => expect(worst([block], blocks.slice(i + 1)), `at ${hour}`).toBeGreaterThan(7));
    }
  });

  it('a wall and the same wall in the shade, or abandoned', () => {
    expect(Math.min(...walls.map((wall) => apart(wall, inShade(wall, LIGHT.left))))).toBeGreaterThan(6);
    expect(Math.min(...walls.map((wall) => apart(wall, inShade(over(DUST, 0.72, wall), 0.82))))).toBeGreaterThan(7);
  });

  it('an outline and its own face, by lightness alone', () => {
    for (const face of [...walls, ...homeRoofs, ...PLANT_ROOFS, ...HALL_ROOFS]) {
      expect((light(face) + 0.05) / (light(over(ink(face), OUTLINE_ALPHA, face)) + 0.05)).toBeGreaterThan(1.6);
    }
  });

  it('the white cross of a hospital and the teal below it, by lightness alone', () => {
    expect((light(WHITE) + 0.05) / (light(HOSPITAL.sign) + 0.05)).toBeGreaterThan(3);
  });
});
