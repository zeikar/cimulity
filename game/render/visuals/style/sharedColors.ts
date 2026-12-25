/** Colours that ground, buildings and yards have in common. No imports. */

/** Leaves of round trees, bushes and hedges: in the light, their own shade, a small highlight, and the outline, a clear green because the ink turns to olive. */
export const LEAF = { light: 0x9ac23a, shade: 0x6c9626, glow: 0xb8d852, line: 0x4f7824 } as const;
/** Of every second tree or hedge, a little deeper. */
export const LEAF_2 = { light: 0x84b442, shade: 0x578a30, glow: 0xa2cc5e, line: 0x436e2a } as const;
/** Strength of that outline. */
export const LEAF_LINE_ALPHA = 0.7;
export const TRUNK = 0x96643f;

/** Mown grass: yards, parks, roof gardens. */
export const LAWN = 0xa8cc50;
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

/** On the roads and in the bays behind shops. */
export const CAR_COLORS = [0xfcf8f1, 0xe8604c, 0x5d93d4, 0xf6bf4a, 0x4fb0a8, 0x9a9fae] as const;
export const CAR_GLASS = 0x5f7f98;

/** Glass that a lamp is on behind; the round head of a street lamp by day. */
export const LAMP_GLASS = 0xfff0b8;
