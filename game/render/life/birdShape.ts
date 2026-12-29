/** What the birds look like that cross the sky: a round body between two wings, in the clear colours and the outline of all that moves. */

import type { ScreenCoord } from '../../types/coordinates';
import { fracToLocal } from '../visuals/polygon/massingGeometry';
import { DARK_INK } from '../visuals/style/tone';
import { drawLimb, type QuadWriter } from './quadWriter';

const WHITE = 0xfdfaf4, PEARL = 0xd5dae4, BEAK = 0xf0a03c;
const GOOSE = 0xf4e8d6, GOOSE_WING = 0xd8c0a6, NECK = 0x574a51;
const CROW = 0x5f5a6e, CROW_WING = 0x524d60;
export const BIRD_SWATCHES: readonly number[] = [WHITE, PEARL, BEAK, GOOSE, GOOSE_WING, NECK, CROW, CROW_WING, DARK_INK];

export type BirdKind = 'gull' | 'goose' | 'crow';
/** Along the bird and across it in tiles, and how thick it is in px. Larger than true beside the people: they fly nearer to the viewer, and over a dense city smaller ones are lost. */
const BIRDS = {
  gull: { long: 0.095, thick: 2, neck: 0.04, head: 1.6, span: 0.35, chord: 0.145, body: WHITE, tail: WHITE, front: WHITE, wing: PEARL, tip: NECK, beak: BEAK },
  goose: { long: 0.14, thick: 3, neck: 0.165, head: 1.65, span: 0.43, chord: 0.2, body: GOOSE, tail: WHITE, front: NECK, wing: GOOSE_WING, tip: NECK, beak: NECK },
  crow: { long: 0.085, thick: 1.9, neck: 0.035, head: 1.5, span: 0.27, chord: 0.16, body: CROW, tail: CROW_WING, front: CROW, wing: CROW_WING, tip: CROW_WING, beak: NECK },
} as const;
const LINE = { width: 0.65, alpha: 0.75 };

/** `at`: on the screen. `dir`: where it flies in the tiles of the picture. `beat`: from -1 with the wings all the way down to 1. */
export function drawBird(out: QuadWriter, at: ScreenCoord, dir: ScreenCoord, beat: number, kind: BirdKind, opacity: number): void {
  const { long, thick, neck, head, span, chord, body, tail, front, wing, tip, beak } = BIRDS[kind];
  // The body goes up as the wings go down.
  const lift = -0.9 * beat;
  const spot = (along: number, right: number, z: number): ScreenCoord => {
    const { x, y } = fracToLocal(dir.x * along - dir.y * right, dir.y * along + dir.x * right, lift + z);
    return { x: at.x + x, y: at.y + y };
  };
  const lined = LINE.alpha * opacity;

  /** From the shoulder over the elbow to the tip, which lags behind: front and back edge at each. */
  const drawWing = (side: number) => {
    const bones = [[0, 0.55, -0.45, 0.6], [0.45, 0.72, -0.4, 1.8 + 3.2 * beat], [0.8, 0.42, -0.32, 1.4 + 7 * beat], [1, 0.02, -0.22, 0.7 + 9.2 * beat]] as const;
    const edges = bones.map(([across, ahead, behind, z]) => [spot(ahead * chord, side * across * span, z), spot(behind * chord, side * across * span, z)] as const);
    for (let i = 1; i < edges.length; i++) for (const j of [0, 1]) drawLimb(out, edges[i - 1][j], LINE.width, edges[i][j], LINE.width, DARK_INK, 1, lined);
    drawLimb(out, edges[3][0], LINE.width, edges[3][1], LINE.width, DARK_INK, 1, lined);
    for (let i = 1; i < edges.length; i++) out.quad([edges[i - 1][0], edges[i][0], edges[i][1], edges[i - 1][1]], i === 3 ? tip : wing, side * (dir.x - dir.y) > 0 ? 1 : 0.9, opacity);
  };
  const drawBody = () => {
    const [rump, breast, nape, crown] = [spot(-long * 0.8, 0, 0), spot(long * 0.7, 0, 0), spot(long + neck * 0.4, 0, 0.3), spot(long + neck, 0, 0.6)];
    const fan = [spot(-long * 2, 0.045, 0), spot(-long * 2, -0.045, 0)];
    const parts = [[rump, thick * 0.55, fan[0], 0.7, tail], [rump, thick * 0.55, fan[1], 0.7, tail], [crown, 0.75, spot(long + neck + 0.06, 0, 0.3), 0.3, beak],
      [breast, thick * 0.75, nape, head * 0.8, front], [nape, head * 0.8, crown, head, front], [rump, thick * 0.65, breast, thick, body]] as const;
    for (const [from, r0, to, r1] of parts) drawLimb(out, from, r0 + LINE.width, to, r1 + LINE.width, DARK_INK, 1, lined);
    for (const [from, r0, to, r1, color] of parts) drawLimb(out, from, r0, to, r1, color, 1, opacity);
  };
  /** The wing on the far side first. */
  const far = dir.x > dir.y ? -1 : 1;
  drawWing(far);
  drawBody();
  drawWing(-far);
}
