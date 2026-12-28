/** The subway as its map shows it: where the trains are, and the dashes of a tunnel to come. Pure. */

import type { ScreenCoord } from '../types/coordinates';

/** Tiles a second, and seconds at each end. */
const TRAIN_SPEED = 3;
const HALT = 1;

/** How many tiles along its tunnel a train is: there and back, for as long as the tunnel stands. */
export function trainAt(tiles: number, seconds: number): number {
  const way = HALT + tiles / TRAIN_SPEED;
  const [round, since] = [Math.floor(seconds / way), seconds % way];
  const gone = Math.max(0, since - HALT) * TRAIN_SPEED;
  return round % 2 === 0 ? gone : tiles - gone;
}

/** The dashes of a line of dashes, as long as the gaps between them. `length` in px; the last one can be shorter. */
export function dashes(points: readonly ScreenCoord[], length: number): ScreenCoord[][] {
  const out: ScreenCoord[][] = [];
  let [isOn, left] = [true, length];
  let dash: ScreenCoord[] = [points[0]];
  points.slice(1).forEach((to, i) => {
    const from = points[i], way = Math.hypot(to.x - from.x, to.y - from.y);
    let at = 0;
    while (way - at > left) {
      at += left;
      const point = { x: from.x + ((to.x - from.x) * at) / way, y: from.y + ((to.y - from.y) * at) / way };
      if (isOn) out.push([...dash, point]);
      dash = [point];
      [isOn, left] = [!isOn, length];
    }
    left -= way - at;
    dash.push(to);
  });
  if (isOn && points.length > 1) out.push(dash);
  return out;
}
