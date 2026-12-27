/** Shows a season, or the way from one to the next, on all of the map: some pictures, pixels and tints change, and nothing is drawn again. */

import { showSeason } from './visuals/polygon/lightPicture';
import { showGrassShade } from './visuals/polygon/faceTexture';
import { GROUND_FILES, hasSeason, keepSummer, loadSeason, paintGround } from './visuals/polygon/seasonPictures';
import { SEASONS, SUMMER, lookOf, type SeasonNow } from './visuals/style/seasons';
import { showMeadows } from './meadows';
import type { DecorationRenderer } from './DecorationRenderer';
import type { GridRenderer } from './GridRenderer';
import type { MapEdgeRenderer } from './MapEdgeRenderer';

/** So many looks lie between two seasons: each step is too small to be seen, and not every frame paints. */
const STEPS = 120;

export class SeasonPainter {
  /** What is on the map; null before the first one. */
  shown: SeasonNow | null = null;
  private asked = '';
  /** Ground pictures that are not yet as `shown`, and the one whose turn it is. */
  private due = 0;
  private turn = 0;

  /** Call it when the pictures are loaded. */
  constructor(private readonly decorations: DecorationRenderer, private readonly edge: MapEdgeRenderer, private readonly grid: GridRenderer) {
    keepSummer();
  }

  /** True if the pictures of the trees have to be painted again. `atOnce`: all ground in this frame and not one picture a frame, as before the first frame and for a data view. */
  show({ from, to, t }: SeasonNow, atOnce: boolean): boolean {
    if (this.asked !== from) {
      this.asked = from;
      // The next one too, so that it is there when its passage begins.
      for (const season of [from, SEASONS[(SEASONS.indexOf(from) + 1) % 4]]) void loadSeason(season);
    }
    const step = Math.round(t * STEPS) / STEPS;
    const old = this.shown;
    const isNew = hasSeason(from) && hasSeason(to) && (old === null || old.from !== from || old.to !== to || old.t !== step);
    if (isNew) {
      const now = (this.shown = { from, to, t: step });
      const look = lookOf(now);
      showSeason(now);
      showGrassShade(look.slope);
      showMeadows(look.flat);
      this.decorations.showSeason(now);
      this.edge.showSeason(look.flat);
      this.grid.showSeason(look.grid);
      this.due = GROUND_FILES.length;
      // Most of the map: in its turn alone it would go by jerks while a choice runs.
      if (!atOnce) paintGround('grass', from, to, step);
    }
    for (; this.due > 0; this.due--) {
      const now = this.shown!;
      paintGround(GROUND_FILES[this.turn], now.from, now.to, now.t);
      this.turn = (this.turn + 1) % GROUND_FILES.length;
      if (!atOnce) {
        this.due--;
        break;
      }
    }
    return isNew;
  }

  /** The canvases of the ground are empty: the next `show` paints what was on them. */
  repaint(): void {
    if (this.shown !== null) this.due = GROUND_FILES.length;
  }

  /** The textures of the ground outlive a city: they go back to the summer, or a hot reload would take what is in them for it. */
  destroy(): void {
    for (const file of GROUND_FILES) paintGround(file, 'summer', 'summer', 0);
    showGrassShade(lookOf(SUMMER).slope);
    showMeadows(lookOf(SUMMER).flat);
    showSeason(SUMMER);
  }
}
