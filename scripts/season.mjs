/** For the scripts that draw public/textures: the season to draw, from `node <script> winter`. Without one the script runs for each of the four. */

import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as groundColors from '../game/render/visuals/style/groundColors.ts';
import { SEASON_FILES, SEASON_GROUND } from '../game/render/visuals/style/seasonGround.ts';
import * as sharedColors from '../game/render/visuals/style/sharedColors.ts';
import * as yardColors from '../game/render/visuals/style/yardColors.ts';

const SEASONS = ['summer', ...Object.keys(SEASON_GROUND)];
export const season = process.argv[2];
if (season === undefined) {
  for (const one of SEASONS) execFileSync(process.execPath, [process.argv[1], one], { stdio: 'inherit' });
  process.exit();
}
if (!SEASONS.includes(season)) throw new Error(`no season '${season}': ${SEASONS.join(', ')}`);

export const colors = { ...groundColors, ...sharedColors, ...yardColors, ...SEASON_GROUND[season] };

/** Where the picture goes, or null if this season has none of its own. */
export const fileOf = (name) => {
  if (season !== 'summer' && !SEASON_FILES[season].includes(name)) return null;
  return fileURLToPath(new URL(`../public/textures/${season === 'summer' ? '' : `${season}/`}${name}.png`, import.meta.url));
};
