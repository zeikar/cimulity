/** The seasons over the city, at the pace of the time of day and apart from the calendar, in which three months are 90 seconds. Pure. */

import { MONTHS_PER_YEAR } from '@/game/core/World';
import type { SeasonChoice } from '@/game/storedChoice';
import { HOUR_SECONDS } from './dayClock';
import { SEASONS, type SeasonNow } from './visuals/style/seasons';

/**
 * Hours of the time of day that a season takes. In the first year of a city autumn then stands by day, and winter through dusk and
 * night; a year is 44 hours, so that each season meets another part of the day every year, for six years.
 */
export const SEASON_HOURS = 11;
/** The last part of a season is the way into the next. */
const PASSAGE = 1 / 3;
/** Where a season is held: long after the last passage, and long before the next. */
const MIDDLE = 1 / 3;
/** What a choice takes to get there. */
const RUN_SECONDS = 2;

/** `year` in 0..4: the whole part is the season. */
export function seasonAt(year: number): SeasonNow {
  const season = Math.floor(year) % 4;
  const from = SEASONS[season];
  const t = (year - Math.floor(year) - (1 - PASSAGE)) / PASSAGE;
  return t <= 0 ? { from, to: from, t: 0 } : { from, to: SEASONS[(season + 1) % 4], t };
}

export class SeasonClock {
  /** 0..4, from spring. */
  year = 0;
  private choice: SeasonChoice = 'passes';
  /** What is left of the run to a choice, in passages, and its pace. */
  private left = 0;
  private run = 0;

  /** A city opens as the season of its month begins: the first three are spring. */
  static ofMonth(month: number): number {
    return Math.floor((month - 1) / (MONTHS_PER_YEAR / 4));
  }

  /** Whether a choice runs against the course of the year. */
  get isBack(): boolean {
    return this.left < 0;
  }

  /** `atOnce`: as at the start and with reduced motion. The run goes the shorter way round the year, and only through passages: nothing is seen of a season that stands. */
  choose(choice: SeasonChoice, atOnce = false): void {
    this.choice = choice;
    this.left = 0;
    if (choice === 'passes') return;
    const to = SEASONS.indexOf(choice);
    const ahead = (to - Math.floor(this.year) - seasonAt(this.year).t + 4) % 4;
    if (atOnce || ahead === 0) this.year = to + MIDDLE;
    else this.left = ahead > 2 ? ahead - 4 : ahead;
    this.run = Math.abs(this.left) / RUN_SECONDS;
  }

  /** `pace`: of all that moves in the city, 0 while the game is paused. A run goes on then, too. */
  step(seconds: number, pace: number): void {
    if (this.left !== 0) {
      const way = Math.sign(this.left) * Math.min(Math.abs(this.left), seconds * this.run);
      this.left = Math.abs(this.left - way) < 1e-6 ? 0 : this.left - way;
      const at = (SEASONS.indexOf(this.choice as SeasonNow['from']) - this.left + 4) % 4;
      const t = at % 1;
      this.year = Math.floor(at) + (t === 0 ? MIDDLE : 1 - PASSAGE + t * PASSAGE);
    } else if (this.choice === 'passes') this.year = (this.year + (seconds * pace) / (HOUR_SECONDS * SEASON_HOURS)) % 4;
  }
}
