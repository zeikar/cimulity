/** Colours that ground, buildings and yards have in common. No imports. */

/** Leaves of round trees, bushes and hedges: in the light, their own shade, a small highlight, and the outline, a clear green because the ink turns to olive. */
export const LEAF = { light: 0x94b94a, shade: 0x6b9232, glow: 0xb1ce61, line: 0x4f7824 } as const;
/** Of every second tree or hedge, a little deeper. */
export const LEAF_2 = { light: 0x82ae4a, shade: 0x588636, glow: 0xa2cc5e, line: 0x436e2a } as const;
/** Strength of that outline. */
export const LEAF_LINE_ALPHA = 0.7;
export const TRUNK = 0x96643f;

/** Mown grass: yards, parks, roof gardens. */
export const LAWN = 0xaac85a;
export const SOIL = 0xb07d52;
export const FLOWERS = [0xf08a7c, 0xf7c95a, 0xf5b3c4, 0xfdf3e2] as const;

export const WOOD = 0xc4935e;
export const WOOD_DARK = 0x8a6143;
export const CRATE = 0xeec46e;
export const METAL = 0xaeb4bd;
export const METAL_DARK = 0x6f7482;
export const CONCRETE = 0xd9d0c8;

/** Of the signs on the map and of all panels: `--color-panel` in app/globals.css. */
export const PAPER = 0xfdf6e4;

/** Trim, frames and stripes. */
export const WHITE = 0xfdf5e2;
export const CREAM = 0xfdedcb;
export const POOL = 0x6fcbe4;

/** Of what stands and lies in parks. */
export const PARK_COLORS = {
  roses: [0xd9485a, 0xf5a3bd, 0xf7c95a, 0xfdf3e2], play: 0xf2d79a, slide: 0x4f8fd0, climb: 0xf2b632, roof: 0xe0574a,
  court: 0xc9694f, track: 0xc8705c, tile: 0xe0a888, gravel: 0xeadbb8,
  // Mown grass and clipped yew do not turn in autumn, as the leaves of trees do.
  mown: 0x8dbb42, surround: 0x5e9038, yew: { light: 0x77ab48, shade: 0x4d8238, dark: 0x416f31 },
} as const;

/** On the roads and in the bays behind shops. */
export const CAR_COLORS = [0xfcf8f1, 0xe8604c, 0x5d93d4, 0xf6bf4a, 0x4fb0a8, 0x9a9fae] as const;
export const CAR_GLASS = 0x5f7f98;

/** Glass that a lamp is on behind; the round head of a street lamp by day. */
export const LAMP_GLASS = 0xfff0b8;

/**
 * Where the garden of a home falls away from its floor, and the bushes on it. In the sun it is lighter than the lawn above it,
 * or it would look like a lawn cut off with scissors. No colour is that of another plant, because the seasons go by the colour.
 */
export const BANK = { sun: 0xc0d66e, shade: 0x86aa48, line: 0x4f7825, leafLight: 0x95bb4b, leaf: 0x82ab43, leafShade: 0x5f8a33 } as const;
/** Of walls that hold up a lot: warm, `plain` below plants, and the light stones along the top. */
export const WALL_STONE = { base: 0xdcc6a6, plain: 0xd4c1a8, cap: 0xf4e8d0 } as const;
