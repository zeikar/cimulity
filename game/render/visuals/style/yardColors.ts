/** Colours of the lots round buildings. `scripts/groundTiles.mjs` draws their ground from the same numbers. No imports. */

/** Lawn with mown stripes. */
export const HOME_YARD = { base: 0xaac85a, light: 0xb4d166, dark: 0xa0be50 } as const;
/** Paving slabs. */
export const SHOP_YARD = { base: 0xeddabe, light: 0xf5e6cf, joint: 0xd8c1a0 } as const;
/** Concrete apron, darker than any pavement and greyer than a road. */
export const PLANT_YARD = { base: 0xbcaaa0, light: 0xc7b6ab, joint: 0xa79488 } as const;
/** What shows of a yard without a texture. */
export const YARD_GROUND = { residential: HOME_YARD.base, commercial: SHOP_YARD.base, industrial: PLANT_YARD.base } as const;

/** Behind shops, a little lighter and warmer than a road, so that nobody takes it for one. */
export const PARKING = { base: 0xc8b6a8, bay: 0xbdaa9d, line: 0xfaf1e2 } as const;
/** Paths and terraces on a lawn. */
export const TERRACE = { base: 0xecdcc0, joint: 0xd8c3a2 } as const;
export const PLAYGROUND = 0xf6dda6;
/** Yellow lines round what stands on the apron of a plant. */
export const YARD_MARK = 0xe9c468;

/** Round an abandoned building: what grows there, the bare ground, and what is left of the paving. */
export const WILD = { light: 0xa3a45c, shade: 0x767a41, glow: 0xb9b872 } as const;
export const WILD_GROUND = { lawn: 0xa9a566, paving: 0xb9ab95, apron: 0x9a9184, bare: 0xb39a76 } as const;

export const PARASOLS = [0xe8604c, 0xf4b34e, 0x4fb0a8] as const;
/** Lorries and containers. */
export const CONTAINERS = [0x5b9bd0, 0xe9834f, 0x5fae8c] as const;

/** Behind shops: the awnings of a market, the planks of a cafe garden, and round the middle of a small square. */
export const AWNINGS = [0xe8604c, 0x4fb0a8, 0xf4b34e] as const;
export const DECK = { base: 0xdcb487, joint: 0xc79a6c } as const;
export const PLAZA = { base: 0xf0c3a2, ring: 0xdb9f7f } as const;
export const POT = 0xd98458;
export const GLASSHOUSE = { wall: 0xbfe4de, roof: 0xd3f0ea } as const;
export const SOLAR = { cell: 0x3f69b0, glint: 0x6f9bd8, line: 0xc9dcf2 } as const;

/** The bulbs between two posts, in tiles from the middle and px above the ground. The pictures hang them there, and at night they shine there. */
export const LAMP_STRING = { half: 0.28, high: 11, bulbs: [[-0.19, 7.8], [-0.095, 6.7], [0, 6.3], [0.095, 6.7], [0.19, 7.8]] } as const;
