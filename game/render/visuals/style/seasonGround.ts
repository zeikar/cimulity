/**
 * Colours of the pictures of ground, trees and yards in each season but summer, whose colours are in the files beside this one.
 * A season names only what differs from it, under the same names. `scripts/groundTiles.mjs` and `scripts/yardProps.mjs` draw
 * public/textures/<season> from them. No imports.
 */

export const SEASON_GROUND = {
  spring: {
    GRASS: { base: 0xb2d068, light: 0xc2de7c, dark: 0xa2c25a },
    PARK: { base: 0xa8cb54, light: 0xb8d865, dark: 0x98bd48 },
    HOME_YARD: { base: 0xafcf6b, light: 0xbbd978, dark: 0xa3c45d },
    // Hedges and beds are green; only the trees flower.
    LEAF: { light: 0xa9d35c, shade: 0x79a83f, glow: 0xc8e686, line: 0x56842e },
    LEAF_2: { light: 0xa9d35c, shade: 0x79a83f, glow: 0xc8e686, line: 0x56842e },
    CROWN: { light: 0xf9c0d0, shade: 0xe695b0, glow: 0xfee6ec, line: 0xa55f7c },
    TALL_CROWN: { light: 0xfdf6ee, shade: 0xd9c0c6, glow: 0xffffff, line: 0x8f6f74 },
    OAK: { light: 0xa6c848, shade: 0x789a34, glow: 0xc6df70, line: 0x577528 },
    BIRCH: { light: 0xd3e272, shade: 0xa3be4c, glow: 0xeaf3a4, line: 0x6f8a36 },
    POPLAR: { light: 0x9fd05c, shade: 0x6fa544, glow: 0xc0e484, line: 0x4c7d34 },
    WILLOW: { light: 0xd6da62, shade: 0xa8ae40, glow: 0xecee96, line: 0x787a30 },
    /** A redder pink: trees in yards lie in the light of the ground, which is blue at night. */
    YARD_CROWN: { light: 0xffb0b6, shade: 0xe88a9a, glow: 0xffd8d6, line: 0xa55868 },
    FLOWERS: [0xf08a9c, 0xf9d65a, 0xf7b9cb, 0xffffff],
    /** Flowers in place of the fruit. */
    FRUIT: 0xffffff,
  },
  autumn: {
    GRASS: { base: 0xbcc668, light: 0xd0d07a, dark: 0xa5ad50 },
    PARK: { base: 0xafba55, light: 0xc2c566, dark: 0x9ba446 },
    HOME_YARD: { base: 0xb5c05d, light: 0xc5c96c, dark: 0xa3ae4d },
    LEAF: { light: 0xeda23a, shade: 0xc97526, glow: 0xfbcf66, line: 0x8a4f1c },
    LEAF_2: { light: 0xd9663a, shade: 0xa84428, glow: 0xf0955c, line: 0x74301a },
    PINE: { light: 0x5f9a5a, shade: 0x427c50, glow: 0x7fb068, line: 0x2f633c },
    OAK: { light: 0xc6713a, shade: 0x984c26, glow: 0xe0965a, line: 0x66331b },
    BIRCH: { light: 0xf0c53e, shade: 0xcb972a, glow: 0xfbe07a, line: 0x8a651c },
    POPLAR: { light: 0xe6c344, shade: 0xb9942c, glow: 0xf6de7c, line: 0x7c611c },
    WILLOW: { light: 0xcda545, shade: 0x9f7b2e, glow: 0xe6c874, line: 0x6c521f },
    FLOWERS: [0xd9683a, 0xe9a63c, 0xc9853a, 0xe0b25a],
  },
  winter: {
    GRASS: { base: 0xe9ebf5, light: 0xfff8ec, dark: 0xbccbee },
    PARK: { base: 0xe6e9f4, light: 0xfbf6ee, dark: 0xbccaec },
    HOME_YARD: { base: 0xe8eaf3, light: 0xfcf7ee, dark: 0xc9d5ee },
    SAND: { base: 0xe4dacd, light: 0xf6f3f0, dark: 0xcfc6c0 },
    ROCK: { light: 0xf3f1f0, dark: 0xa2a0ae },
    DIRT: { base: 0xd6c2ae, light: 0xf1e9e0, dark: 0xbda28a },
    SHOP_YARD: { base: 0xe9dfd6, light: 0xf6f0e9, joint: 0xcfc4bb },
    PLANT_YARD: { base: 0xbbb1b0, light: 0xd9d2d0, joint: 0xa0969a },
    LEAF: { light: 0xfbf7f0, shade: 0x8b9c86, glow: 0xffffff, line: 0x6d7466 },
    LEAF_2: { light: 0xf4f3f3, shade: 0x7f9484, glow: 0xffffff, line: 0x62705f },
    PINE: { light: 0x6f9f7c, shade: 0x4c7d66, glow: 0xffffff, line: 0x2f5b4c },
    /** Its bare twigs hang below the snow. */
    WILLOW: { light: 0xcdbfae, shade: 0xa99a8e, glow: 0xf1ece4, line: 0x6b6480 },
    WILD: { light: 0xf1ece4, shade: 0xa5967c, glow: 0xffffff },
    FLOWERS: [0xf4f1ec, 0xe4e9f2, 0xf4f1ec, 0xffffff],
    YEW: { light: 0xa9c2ab, shade: 0x7d9c84, dark: 0x5f7d6c },
    /** On trees, stones and benches. */
    SNOW: { light: 0xfbf8f2, shade: 0xc3d2ea, line: 0x6b6480 },
    /** The snow on a bare crown, which has twigs in sight below it. */
    CAP: { shade: 0xbccbe6, lobe: 0xc9d6ec, glow: 0xffffff, twig: 0x9a7a66 },
    /** On what stands in yards: lids and roofs, their slopes in the shade, and beds. */
    LID: { light: 0xfaf6ef, shade: 0xdde4f0, bed: 0xeef0f4 },
    ICE: { light: 0xd3e7f1, shade: 0xa9c6dc },
    /** On the firs of the parks: [halo, lamp] of four colours. */
    FIR_LIGHTS: [[0xffd56a, 0xffc93c], [0xff8a6a, 0xf2553d], [0x8fd0ff, 0x4fa8f0], [0xffe9a8, 0xfff0b0]],
    FIR_LAMP_GLINT: 0xfffbe8,
    FIR_STAR: { light: 0xffd23f, line: 0xa8701c },
  },
} as const;

const PLANTS = ['grass', 'park', 'yard-residential', 'yard-props', 'tree-0', 'tree-1', 'tree-oak', 'tree-birch', 'tree-poplar', 'tree-willow', 'wood-clump', 'tree-street', 'bush', 'planter', 'reeds'] as const;
/** Files in public/textures/<season>; anything else looks as in summer. */
export const SEASON_FILES: Record<keyof typeof SEASON_GROUND, readonly string[]> = {
  spring: PLANTS,
  autumn: [...PLANTS, 'tree-2', 'tree-pine', 'dwarf-pine'],
  winter: [...PLANTS, 'tree-2', 'tree-pine', 'dwarf-pine', 'outcrop', 'crag', 'sand', 'dirt', 'yard-commercial', 'yard-industrial', 'boulders', 'bench', 'fir-lights'],
};
