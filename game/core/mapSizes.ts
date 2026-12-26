/** How large the map of a new city can be: tiles along each side. */
export const MAP_SIZES = { normal: 64, large: 96 } as const;
export type MapSize = keyof typeof MAP_SIZES;
