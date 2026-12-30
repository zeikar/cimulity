/**
 * Where the deer, the sheep and the mountain goats are, and what they do. They only decorate: nothing of them is saved, and a city has the same each time it is opened.
 *
 * Open land is cut into squares by place (see `Turn.place`), and every second one has a herd on a block of 2x2 clear, flat tiles: deer
 * beside a wood, sheep on dry grass, and goats instead of either on the heath of the heights. Whether a block will do depends on its own square alone, so land that opens beside a city moves none.
 */

import { TileType } from '../../core/Tile';
import type { World } from '../../core/World';
import type { ScreenCoord, TileCoord } from '../../types/coordinates';
import { tileToScreen } from '../IsoTransform';
import { greenAt } from '../meadows';
import { isEmptyLand, startTile } from '../startTile';
import { decoHash, landTreesForCell } from '../visuals/polygon/decorationPlacement';
import { HEATH_MIN_HEIGHT } from '../visuals/polygon/shoreLine';
import { HERD_STRIDE, type Animal, type Pose } from './herdShape';
import { clamp01 } from './quadWriter';

/** Tiles along a side of a square. A map that a city can begin on is whole squares. */
export const HERD_SQUARE = 16;
/** Of 100 squares, how many have a herd as long as they have room. */
const HERDS = 50;
/** Blocks that are tried in a square. */
const TRIES = 40;
const SALT = 41;
/** Tiles with trees round a block of deer, of twelve, and how dry the grass of sheep is, see `greenAt`. */
const WOOD = 3, DRY = -0.4;
/** On empty land one herd stands in the first view, about so many px from its middle, where the first street goes, and never farther to the side or up and down: a phone shows little more. */
const ASIDE = 110, IN_VIEW = { x: 140, y: 180 } as const;
const FADE_SECONDS = 1;
/** The shares of the winter between which the sheep go: in a few seconds and while there is hardly any snow, because half faded they are grey ghosts. */
const STABLE = { from: 0.15, to: 0.18 } as const;

/** Tiles from the middle of the block to the place of an animal, and how far it strays from there. */
const ROUND = 0.56, STRAY = 0.19;
const TILES_PER_SECOND = 0.16;
/** To lower or lift the head. */
const NOD_SECONDS = 0.7;

export interface Herd {
  kind: 'deer' | 'sheep' | 'goats';
  /** The place of the first tile of its block. */
  place: TileCoord;
  /** Its square. */
  square: string;
  age: number;
  /** Seconds since its land was taken from it, 0 before. */
  leaving: number;
}

/** In a wood by its place alone, so that no building nearby changes whether a herd stands there. */
const hasTree = (x: number, y: number): boolean => landTreesForCell(x, y, () => false, () => true, () => false, () => false).length > 0;

/** For whom the block at a place is good, or null. `anyone`: deer also far from a wood. */
function herdFor(world: World, { x, y }: TileCoord, anyone = false): Herd['kind'] | null {
  const { x: ox, y: oy } = world.getOrigin();
  const [map, terrain] = [world.getMap(), world.getTerrain()];
  let trees = 0;
  // From the middle out, which most often says no.
  for (let dy = 2; dy >= -1; dy--) for (let dx = 2; dx >= -1; dx--) {
    const [cx, cy] = [x + dx + ox, y + dy + oy];
    // A street or a house beside them would hide them, or they it.
    if (map.getTile(cx, cy)?.type !== TileType.GRASS || world.getStructureMap().getStructureAt(cx, cy) !== null || world.getRails().has(cx, cy)) return null;
    const isInside = dx >= 0 && dy >= 0 && dx < 2 && dy < 2;
    if (isInside && !terrain.isFlatTile(cx, cy, (wx, wy) => world.isWater(wx, wy))) return null;
    if (!hasTree(x + dx, y + dy)) continue;
    if (isInside) return null;
    trees++;
  }
  const isWood = trees >= WOOD, isDry = greenAt(x + 1, y + 1) < DRY;
  if (!isWood && !isDry && !anyone) return null;
  if (terrain.getVertexHeight(x + 1 + ox, y + 1 + oy) > HEATH_MIN_HEIGHT) return 'goats';
  return isDry && !isWood ? 'sheep' : 'deer';
}

export class Herds {
  herds: Herd[] = [];
  private first: string | null = null;
  private isNew = true;

  /** The city has changed. A herd stays as long as its block is clear and as much heath or meadow as before, or fades away while another one appears in its square. */
  plan(world: World): void {
    for (const herd of this.herds) if (herdFor(world, herd.place, true) !== herd.kind) herd.leaving ||= 1e-3;
    const origin = world.getOrigin();
    const add = (kind: Herd['kind'], place: TileCoord, square: string) => this.herds.push({ kind, place, square, age: this.isNew ? FADE_SECONDS : 0, leaving: 0 });
    // Only there: the view of a city can be anywhere, and its herds would not be the same when it is opened again.
    if (this.isNew && isEmptyLand(world)) {
      const middle = startTile(world);
      const near = nearest(world, { x: middle.x + 0.5 - origin.x, y: middle.y + 0.5 - origin.y });
      if (near) add(near.kind, near.place, (this.first = [near.place.x, near.place.y].map((n) => Math.floor(n / HERD_SQUARE)).join()));
    }
    const taken = new Set(this.herds.filter(({ leaving }) => leaving === 0).map(({ square }) => square));
    const [from, to] = [origin, { x: world.getMap().getWidth() - origin.x, y: world.getMap().getHeight() - origin.y }];
    for (let gy = Math.floor(-from.y / HERD_SQUARE); gy * HERD_SQUARE < to.y; gy++) for (let gx = Math.floor(-from.x / HERD_SQUARE); gx * HERD_SQUARE < to.x; gx++) {
      const square = `${gx},${gy}`;
      if (taken.has(square) || (decoHash(gx, gy, SALT) % 100 >= HERDS && square !== this.first)) continue;
      for (let i = 0; i < TRIES; i++) {
        const pick = decoHash(gx, gy, i, SALT);
        // The block and all round it lie in the square.
        const place = { x: gx * HERD_SQUARE + 1 + (pick % (HERD_SQUARE - 3)), y: gy * HERD_SQUARE + 1 + ((pick >>> 12) % (HERD_SQUARE - 3)) };
        const kind = herdFor(world, place);
        if (kind === null) continue;
        add(kind, place, square);
        break;
      }
    }
    this.isNew = false;
  }

  /** `seconds` is 0 while the game is paused, when nothing would ever fade: a herd without its land is gone at once. */
  step(seconds: number): void {
    for (const herd of this.herds) {
      herd.age += seconds;
      if (herd.leaving > 0) herd.leaving += seconds;
    }
    this.herds = this.herds.filter(({ leaving }) => leaving === 0 || (seconds > 0 && leaving < FADE_SECONDS));
  }
}

/** The best block near a point: with a wood or dry grass if there is one in view, and else any. */
function nearest(world: World, middle: ScreenCoord): Pick<Herd, 'kind' | 'place'> | null {
  let best: { kind: Herd['kind']; place: TileCoord; cost: number } | null = null;
  const reach = Math.ceil(IN_VIEW.x / 64 + IN_VIEW.y / 32);
  for (let y = Math.floor(middle.y) - reach; y <= middle.y + reach; y++) for (let x = Math.floor(middle.x) - reach; x <= middle.x + reach; x++) {
    const px = tileToScreen({ x: x + 1 - middle.x, y: y + 1 - middle.y });
    if (Math.abs(px.x) > IN_VIEW.x || Math.abs(px.y) > IN_VIEW.y) continue;
    const own = herdFor(world, { x, y });
    const kind = own ?? herdFor(world, { x, y }, true);
    const cost = Math.abs(Math.hypot(px.x, px.y) - ASIDE) + (own === null ? 1000 : 0);
    if (kind !== null && (best === null || cost < best.cost)) best = { kind, place: { x, y }, cost };
  }
  return best;
}

/** 0..1. `snow`: how much of the winter is there, in which the sheep are in their stable. */
export const herdOpacity = ({ kind, age, leaving }: Herd, snow: number): number =>
  clamp01(Math.min(age, FADE_SECONDS - leaving) / FADE_SECONDS) * (kind === 'sheep' ? clamp01((STABLE.to - snow) / (STABLE.to - STABLE.from)) : 1);

export interface Grazer { animal: Animal; at: ScreenCoord; dir: ScreenCoord; pose: Pose }

/** `dice`: 0..1. */
function animalsOf(kind: Herd['kind'], dice: number): Animal[] {
  if (kind === 'deer') return dice < 0.6 ? ['stag', 'doe', 'fawn'] : ['doe', 'fawn'];
  if (kind === 'goats') return dice < 0.5 ? ['billy', 'nanny', 'kid'] : ['billy', 'nanny', 'nanny', 'kid'];
  return [...Array<Animal>(2 + Math.floor(dice * 3)).fill('sheep'), 'lamb'];
}

/** All of a herd after `seconds` of a clock, at places: each has its own part of the block, grazes, looks up now and then and takes a few steps. */
export function grazers({ kind, place }: Herd, seconds: number): Grazer[] {
  const part = (...of: number[]) => (decoHash(place.x, place.y, ...of, SALT) % 1000) / 1000;
  const animals = animalsOf(kind, part(1));
  return animals.map((animal, i) => {
    const turn = (part(2) + i / animals.length) * 2 * Math.PI;
    const home = { x: place.x + 1 + ROUND * Math.cos(turn), y: place.y + 1 + ROUND * Math.sin(turn) };
    /** From one side of its home to the other, never twice the same way. */
    const spot = (n: number): ScreenCoord => {
      const angle = (part(3, i) * 2 + n + (part(4, i, n) - 0.5) * 0.6) * Math.PI;
      return { x: home.x + STRAY * Math.cos(angle), y: home.y + STRAY * Math.sin(angle) };
    };
    const round = 10 + 9 * part(5, i), clock = seconds + round * part(6, i);
    const n = Math.floor(clock / round), since = clock - n * round;
    const [from, to] = [spot(n), spot(n + 1)];
    const way = Math.hypot(to.x - from.x, to.y - from.y), dir = { x: (to.x - from.x) / way, y: (to.y - from.y) / way };
    const walked = Math.min(way, since * TILES_PER_SECOND);
    const at = { x: from.x + dir.x * walked, y: from.y + dir.y * walked };
    if (walked < way) return { animal, at, dir, pose: { down: 0, phase: walked / HERD_STRIDE } };
    /** 1 between two moments, and on the way there before and after. */
    const during = (start: number, end: number) => clamp01(Math.min(since - start, end - since) / NOD_SECONDS);
    const arrived = way / TILES_PER_SECOND, look = arrived + (round - arrived) * (0.25 + 0.4 * part(7, i, n));
    const nod = during(arrived, round) * (1 - during(look, look + (kind === 'sheep' ? 2 : 3.5)));
    return { animal, at, dir, pose: { down: nod * nod * (3 - 2 * nod), phase: null } };
  });
}
