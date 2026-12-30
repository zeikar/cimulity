/** Colours of the ground. `scripts/groundTiles.mjs` draws the tiles in public/textures from the same numbers. No imports. */

/** Pixels of a ground texture per tile. */
export const TEXTURE_PX_PER_TILE = 64;

export const GRASS = { base: 0xb1cb66, light: 0xbcd573, dark: 0xa6bf59 } as const;
/** Base of parks; the lawn of a yard is LAWN in sharedColors.ts. */
export const PARK = { base: 0x9ec24e, light: 0xadce5d, dark: 0x90b444 } as const;
export const WATER = { base: 0x63b4d1, light: 0x9bd9e6, dark: 0x4fa3c4 } as const;
/** What lies over water by its depth, and how much it covers: along the shore `to` so many tiles from it, and `from` so many tiles on ever deeper. */
export const SHALLOW = { color: 0x78d8da, cover: 0.44, to: 2 } as const;
export const DEEP = { color: 0x2262a0, cover: 0.56, from: 1.2 } as const;
/** The same in winter: grey and dark. */
export const COLD = { shallow: { color: 0x748898, cover: 0.72, to: 4 }, deep: { color: 0x324e74, cover: 0.6, from: 0 } } as const;
/** On lakes: where the wind has swept it, and under the snow. */
export const LAKE_ICE = { clear: 0xa4c0da, snow: 0xd6e2f0, cover: 0.96 } as const;
/** Cracks in it and their dark side, and the shine on it. */
export const ICE_MARK = { light: 0xffffff, dark: 0x7fa8c4 } as const;
/** The line where a beach meets the water. */
export const FOAM = 0xfffaee;
/** Of a bridge; `under` lies over the water or the ice below it and covers so much of it, so that it is darker than any other water at every hour. */
export const BRIDGE = { wall: 0xd9bf9b, cap: 0xfff7e6, joint: 0xb99a74, under: { color: 0x0c2634, cover: 0.62 } } as const;
/** The same of a long bridge, whose slim deck lies on piers. */
export const LONG_BRIDGE = { wall: 0xc9ccd0, cap: 0xf1ece2, joint: 0x9aa0aa } as const;
/** On slopes: what lies over the ground in the shade and in the sun, and how strongly, per step of brightness. */
export const SLOPE = {
  grass: { shade: 0x4a8a3c, sun: 0xe3f285, strength: [3, 5.5] },
  neutral: { shade: 0x6a4c46, sun: 0xfff3d6, strength: [1.5, 1.8] },
} as const;
/** Blades at the upper edge of a slope, in px round their foot. */
export const TUFT = { color: 0x89ad42, shape: [[-2.2, 0], [-2.8, -2.7], [-1.1, -1.3], [0, -4], [1, -1.3], [2.7, -2.9], [2.2, 0]] } as const;
const PETALS = Array.from({ length: 15 }, (_, i) => {
  const [turn, r] = [((i / 3 | 0) + [-0.24, 0.24, 0.5][i % 3]) * Math.PI * 0.4, i % 3 === 2 ? 1.3 : 2.5];
  return [Math.sin(turn) * r, -Math.cos(turn) * r] as const;
});
/** Of open land: what lies over the grass where it is dry and where it is deep green, and under a drift of flowers, how much of it at most, and what grows there. */
export const MEADOW = {
  dry: 0xf2d25a, dryCover: 0.34, lush: 0x3a8c4a, lushCover: 0.31, drift: 0xdcf08c, driftCover: 0.24,
  tall: 0x86aa45, gold: 0xe6d56c, flowers: [0xfffaf0, 0xffd84a, 0xf47a4c, 0xf7a8bd, 0xa79be0],
  /** In the middle of the flowers: of the poppies, which are number 2, and of all others. */
  darkHeart: 0x93402f, heart: 0xf0a236,
  /** In px round their foot. */
  blades: [[-1.9, -0.4], [-3, -4.2], [-1.2, -2], [-0.3, -6], [0.8, -2.2], [2.8, -4.9], [1.9, -0.4], [0, 0]],
  /** Five round petals. */
  bloom: PETALS, heartShape: [[0, -0.8], [0.76, -0.25], [0.47, 0.65], [-0.47, 0.65], [-0.76, -0.25]],
} as const;
/** Leaves of conifers, as LEAF in sharedColors.ts. */
export const PINE = { light: 0x63a65c, shade: 0x458550, glow: 0x86bf6f, line: 0x33693c } as const;
export const PINE_BARK = 0xb9764e;
/** Leaves of the trees of open land that have no blossom. */
export const OAK = { light: 0x7fa83c, shade: 0x55802a, glow: 0x9cc457, line: 0x3f6420 } as const;
export const BIRCH = { light: 0xb4cf55, shade: 0x86a83a, glow: 0xd0e480, line: 0x5f7f2c } as const;
export const BIRCH_BARK = 0xeaddba;
export const POPLAR = { light: 0x79ad55, shade: 0x4f8543, glow: 0x9bc873, line: 0x3a6a35 } as const;
export const WILLOW = { light: 0xa2c650, shade: 0x6c9238, glow: 0xc9e07c, line: 0x48692a } as const;
export const SAND = { base: 0xf2dfa9, light: 0xf9ebc8, dark: 0xe5cd98 } as const;
/** Of boulders and outcrops. */
export const ROCK = { light: 0xd3cbc8, dark: 0xaca2a4 } as const;
/** The heath of the heights: `straw` and `ochre` lie over the grass and cover so much of it, no more than a hint, `relief` is the light of its slopes, per step of brightness, and the others lie and grow on it. */
export const HEATH = {
  straw: 0xe0cf97, ochre: 0xd2b985, cover: 0.32, relief: 1.8,
  gravel: 0xc9bd8d, stone: 0xddd3c9, stoneShade: 0x9d9390, stalk: 0xa8944f, tuft: 0xe6d88f,
  cushion: 0xa3b358, cushionShade: 0x86994a, heath: 0x9aa35c, heather: 0xca8db4, gentian: 0x6f86cf,
} as const;
export const DIRT = { base: 0xcfa87e, light: 0xdbb890, dark: 0xbc9268 } as const;

export const ROAD = { asphalt: 0xaa9585, mark: 0xfbf3e3, kerb: 0xd6bd9e } as const;
export const LAMP_POST = 0x5c5668;
/** Along roads through developed land. */
export const PAVEMENT = { base: 0xf4dcc0, joint: 0xe0c3a0 } as const;
/** The same of concrete, in streets of factories. */
export const PLANT_PAVEMENT = { base: 0xd3cdc4, joint: 0xb8b1a9 } as const;
/** In the middle of a crossing where shops meet. */
export const SQUARE = { stone: 0xe8c9a4, tile: 0xc98f6d } as const;

/** An empty zone: this near-white ground, with a line round every tile, times the colour of its type. */
export const PLOT = { base: 0xeae6dc, light: 0xffffff, dark: 0xeae5d8 } as const;
/** Also of the previews of the zone tools. */
export const ZONES = { zone_residential: 0x74d08e, zone_commercial: 0x74b8ea, zone_industrial: 0xf3a845 } as const;

/** The line round a zone, and how strongly the sign of its use shows on every tile. */
export const ZONE_MARK = { color: 0xfdf6e4, sign: 0.75 } as const;

/** Behind the map. */
export const BACKGROUND = 0xa9c3cc;
/** The cut through the land at the map's edge: the side in the light, and the other one. */
export const EARTH = {
  light: 0xcda274, dark: 0xaf8259,
  /** Two layers below, each a little darker, so that the cut is not one large flat band. */
  lower: { light: 0xbb8c5f, dark: 0x9c7049 }, lowest: { light: 0xa57650, dark: 0x865d3d },
  /** Below the grass that hangs over it. */
  soil: { light: 0x8d6440, dark: 0x745034 },
  line: { light: 0x7d5538, dark: 0x64432d },
  root: { light: 0x8a5f3e, dark: 0x6f4a31 },
} as const;
export const EDGE_STONE = { base: { light: 0xc6b49e, dark: 0xa39079 }, glow: { light: 0xddcdb4, dark: 0xb8a68e }, line: { light: 0x83654e, dark: 0x694f3e } } as const;
/** The bed of water and the foot of a beach, cut open. */
export const SAND_CUT = { light: 0xecd49c, dark: 0xccb07c } as const;
/** The grass that hangs over the edge. */
export const TURF = { light: 0x93bc56, dark: 0x779f46 } as const;
/** The same of the heath. */
export const HEATH_TURF = { light: 0xa5b85d, dark: 0x88994b } as const;
export const WATER_CUT = { light: 0x4f9fc0, dark: 0x3d87a9 } as const;
