/** Cracks in the ice of the lakes and the shine on it: thin lines over the ground that are there once the ice is thick, and drawn again only with the city. */

import { Graphics, type Container } from 'pixi.js';
import { SEA_LEVEL } from '../core/Terrain';
import { TileType } from '../core/Tile';
import type { ScreenCoord } from '../types/coordinates';
import { turnOf, type CityView } from './cityView';
import { FREEZE, frozenCorners } from './frozenLakes';
import { tileToScreenWithHeight } from './IsoTransform';
import { hash01 } from './visuals/polygon/buildingKit';
import { ICE_MARK } from './visuals/style/groundColors';

/** In world px. */
export interface IceMark { kind: 'crack' | 'shine'; points: ScreenCoord[] }

/** Of the tiles with room: up to where in their dice they have a crack, and from there a shine. */
const SHARE = { crack: 0.13, shine: 0.23 } as const;
const SALT = 43;
/** Of a crack, in tiles: how long one of its pieces is, and how far it turns at most, in radians. */
const PIECE = 0.3;
const TURN = 0.75;
/** Px: always up to the right, as the light falls. */
const SHINE = [[[-9, 3], [1, -2]], [[-2, 4], [9, -1.5]], [[7, 3], [11, 1]]] as const;

/** Which there are follows from the place, so all sides of the city and opened land show the same. Pure. */
export function iceMarks(city: CityView): IceMark[] {
  const terrain = city.getTerrain(), turn = turnOf(city), frozen = frozenCorners(terrain);
  const [w, h] = [terrain.getWidth(), terrain.getHeight()];
  const marks: IceMark[] = [];
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const core = turn.coreTile({ x, y }), place = turn.place(core);
    const roll = hash01(place.x, place.y, SALT);
    if (roll >= SHARE.shine) continue;
    // Ice all round, and no bridge.
    let hasRoom = true;
    for (let vy = y - 1; vy <= y + 2; vy++) for (let vx = x - 1; vx <= x + 2; vx++) {
      hasRoom &&= frozen[vy * (w + 1) + vx] === 1 && (vx > x + 1 || vy > y + 1 || city.getMap().getTile(vx, vy)?.type !== TileType.ROAD);
    }
    if (!hasRoom) continue;
    const dice = (n: number) => hash01(place.x, place.y, SALT + 1 + n);
    if (roll >= SHARE.crack) {
      const middle = tileToScreenWithHeight({ x: x + 0.5, y: y + 0.5 }, SEA_LEVEL);
      for (const line of SHINE) marks.push({ kind: 'shine', points: line.map(([dx, dy]) => ({ x: middle.x + dx, y: middle.y + dy })) });
      continue;
    }
    /** Pieces from a point on, in tiles of core. */
    const crack = (from: ScreenCoord, way: number, pieces: number, first: number): ScreenCoord[] => {
      const line = [from];
      for (let i = 0; i < pieces; i++) {
        const angle = way + (dice(first + i) - 0.5) * 2 * TURN;
        const { x: lastX, y: lastY } = line[i];
        line.push({ x: lastX + PIECE * Math.cos(angle), y: lastY + PIECE * Math.sin(angle) });
      }
      return line;
    };
    const way = dice(0) * 2 * Math.PI;
    const main = crack({ x: core.x + 0.5 - 2 * PIECE * Math.cos(way), y: core.y + 0.5 - 2 * PIECE * Math.sin(way) }, way, 4, 1);
    for (const line of [main, crack(main[2], way + (dice(9) < 0.5 ? 1 : -1), 2, 5)]) {
      marks.push({ kind: 'crack', points: line.map((point) => tileToScreenWithHeight(turn.point(point), SEA_LEVEL)) });
    }
  }
  return marks;
}

export class IceMarks {
  private readonly graphics = new Graphics();
  /** The city that they are drawn for. */
  private revision = -1;

  constructor(parent: Container) {
    parent.addChild(this.graphics);
  }

  /** `revision` changes with the city; `winter`: how much of it is there. */
  render(city: CityView, revision: number, winter: number): void {
    this.graphics.alpha = Math.max(0, (winter - FREEZE.to) / (1 - FREEZE.to));
    this.graphics.visible = this.graphics.alpha > 0;
    if (!this.graphics.visible || revision === this.revision) return;
    this.revision = revision;
    this.graphics.clear();
    const line = (points: ScreenCoord[], down: number) => points.forEach(({ x, y }, i) => (i === 0 ? this.graphics.moveTo(x, y + down) : this.graphics.lineTo(x, y + down)));
    const marks = iceMarks(city);
    const cracks = marks.filter(({ kind }) => kind === 'crack');
    if (cracks.length > 0) {
      for (const { points } of cracks) line(points, 0.9);
      this.graphics.stroke({ color: ICE_MARK.dark, width: 0.9, alpha: 0.7 });
      for (const { points } of cracks) line(points, 0);
      this.graphics.stroke({ color: ICE_MARK.light, width: 1, alpha: 0.9 });
    }
    if (marks.length > cracks.length) {
      for (const { kind, points } of marks) if (kind === 'shine') line(points, 0);
      this.graphics.stroke({ color: ICE_MARK.light, width: 1.8, alpha: 0.75, cap: 'round' });
    }
  }

  destroy(): void {
    this.graphics.destroy();
  }
}
