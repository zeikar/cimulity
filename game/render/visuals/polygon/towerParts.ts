/** Arches, tall windows and crowns of light that the recipes for skyscrapers share. Pure. */

import { hash01, mix, type BuildingKit, type Wall } from './buildingKit';
import type { Point } from './massingGeometry';
import type { Style } from './offices';
import { CROWN_LIGHT } from '../style/buildingColors';
import { WHITE } from '../style/sharedColors';
import { LIGHT, glassInShade, inShade } from '../style/tone';

/** It keeps its gold at night, whatever lamps the offices have. */
export function crownLight(k: BuildingKit, w: Wall, points: Point[]): void {
  k.shining(() => k.glassPoly(points, inShade(CROWN_LIGHT, w.shade), w.shade));
}

/** The outline of an opening or a wall with a round top: it stands on `z0`, its curve begins at `spring`. */
export function archOn(w: Wall, u0: number, u1: number, z0: number, spring: number, rise: number): Point[] {
  const curve = Array.from({ length: 9 }, (_, i) => w.at((u0 + u1) / 2 - ((u1 - u0) / 2) * Math.cos((i * Math.PI) / 8), spring + rise * Math.sin((i * Math.PI) / 8)));
  return [w.at(u0, z0), ...curve, w.at(u1, z0)];
}

/** Tall strips of glass in a wall of stone, from `foot` px above its lower edge to `head` px below the upper one, where they end `round` or straight. */
export function shafts(k: BuildingKit, w: Wall, { darkGlass: pane, lit }: Pick<Style, 'darkGlass' | 'lit'>, foot: number, head: number, round: 0 | 1, count = Math.max(2, Math.round(w.tiles * 3.2))): void {
  const half = 0.25 / count;
  const rise = round * half * w.tiles * 40;
  const spring = w.h - head - rise;
  const rows = Math.round((spring - foot) / 12.5);
  const zOf = (row: number): number => foot + ((spring - foot) * row) / rows;
  for (let i = 0; i < count; i++) {
    const u = 0.5 + (i - (count - 1) / 2) * (0.86 / count);
    const color = i === 1 ? mix(pane, lit, 0.35) : pane;
    if (round) k.glassPoly(archOn(w, u - half, u + half, foot, spring, rise), glassInShade(color, w.shade), w.shade);
    else k.pane(w, u - half, u + half, foot, spring, color, false);
    for (let row = 0; row < rows; row++) {
      const roll = hash01(k.seed, w.side === 'SW' ? 1 : 2, i, row, Math.round(w.h));
      const cell = [w.at(u - half, zOf(row + 1) - 1), w.at(u + half, zOf(row + 1) - 1), w.at(u + half, zOf(row) + 2), w.at(u - half, zOf(row) + 2)];
      if (k.hasLamp(roll)) k.lampPoly(cell, w.shade, roll);
      else if (k.condition === 'derelict') k.glassPoly(cell, pane, w.shade, roll);
      if (row > 0) k.poly([w.at(u - half, zOf(row) + 0.6), w.at(u + half, zOf(row) + 0.6), w.at(u + half, zOf(row) - 0.6), w.at(u - half, zOf(row) - 0.6)], glassInShade(mix(pane, WHITE, 0.4), w.shade));
    }
  }
}

/** Light on a wall that looks towards `angle`, where 0 is the lower right of the screen and a quarter turn the lower left. In few steps, or every pane would be a colour of its own. */
export function lightAt(angle: number): number {
  const part = (1 + Math.cos(angle) - Math.sin(angle)) / 2;
  return LIGHT.left + (LIGHT.right - LIGHT.left) * (Math.round(Math.min(1, Math.max(0, part)) * 4) / 4);
}

/** One floor of glass from its lower corners to its upper ones, both from left to right. People work side by side, so a lamp lights a run of it, and hides the `sheen` there. */
export function floorOf(k: BuildingKit, [a, b, c, d]: readonly [Point, Point, Point, Point], color: number, light: number, at: readonly number[], sheen = (): void => {}): void {
  const roll = hash01(k.seed, ...at);
  k.glassPoly([a, b, d, c], glassInShade(color, light), light, roll);
  sheen();
  if (!k.hasLamp(roll)) return;
  const wide = 0.35 + 0.65 * hash01(k.seed, 81, ...at);
  const from = (1 - wide) * hash01(k.seed, 82, ...at);
  k.lampPoly([between(a, b, from), between(a, b, from + wide), between(c, d, from + wide), between(c, d, from)], light, roll);
}

export const between = (p: Point, q: Point, part: number): Point => ({ x: p.x + (q.x - p.x) * part, y: p.y + (q.y - p.y) * part });
