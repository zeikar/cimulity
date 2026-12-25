import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { SEASON_FILES, SEASON_GROUND } from './seasonGround';

const TEXTURES = resolve(__dirname, '../../../../public/textures');
/** Width and height, which stand at the head of every PNG. */
const sizeOf = (file: string): number[] => {
  const png = readFileSync(resolve(TEXTURES, `${file}.png`));
  return [png.readUInt32BE(16), png.readUInt32BE(20)];
};

it.each(Object.keys(SEASON_GROUND) as (keyof typeof SEASON_FILES)[])('has every picture of %s, each of the size of the one in summer whose place it takes', (season) => {
  expect(readdirSync(resolve(TEXTURES, season)).sort()).toEqual(SEASON_FILES[season].map((file) => `${file}.png`).sort());
  // The lights lie over the fir.
  for (const file of SEASON_FILES[season]) expect([file, sizeOf(`${season}/${file}`)]).toEqual([file, sizeOf(file === 'fir-lights' ? 'tree-2' : file)]);
});
