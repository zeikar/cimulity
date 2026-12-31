/**
 * Z-index of what lies on the ground: x+y (back-to-front along the iso forward diagonal), then y, so that it is one order. Height
 * has no part in it: of two places that lie over each other on the screen the nearer one is seen, however low it is, and a bank
 * that is higher than the bridge before it would cover that. `screenToTileWithTerrain` finds the ground in the same order.
 */
export function computeTerrainZIndex(x: number, y: number): number {
  return (x + y) * 1_000 + y;
}
