/** The time of day over the city, apart from the calendar, in which a day is a second. Pure. */

import type { Daytime } from '@/game/storedChoice';

/** Seconds of an hour at a pace of 1: ten minutes from one morning to the next. */
export const HOUR_SECONDS = 25;
/** A city opens in the morning, so that a newcomer sees almost five minutes of day first. */
export const START_HOUR = 8;
/** The dusk or dawn that a choice asks for: hours in a second, and more for a longer one, so that none takes over 2 s. */
const RUSH = 1.5;
const RUSH_SECONDS = 2;

/** The hours in which the light stands still. */
const DAY = { from: 7.2, to: 19.4 } as const;
const NIGHT = { from: 22.4, to: 5 } as const;

const isDay = (hour: number): boolean => hour >= DAY.from && hour <= DAY.to;
const isNight = (hour: number): boolean => hour >= NIGHT.from || hour <= NIGHT.to;

/** What the button shows: the sun, the sun at the horizon, or the moon. */
export type Phase = 'day' | 'low' | 'night';

export class DayClock {
  hour = START_HOUR;
  private daytime: Daytime = 'passes';
  /** The choice before which time passed. */
  private first: Daytime | null = null;
  /** The hour to run to: forwards, or back from the middle of a dusk or dawn. */
  private goal: number | null = null;
  private rush = RUSH;

  get phase(): Phase {
    const { hour } = this;
    return hour >= 6.5 && hour < 20.2 ? 'day' : hour >= 21.6 || hour < 5.9 ? 'night' : 'low';
  }

  /** `atOnce`: without the run, as at the start and with reduced motion. */
  choose(daytime: Daytime, atOnce = false): void {
    this.daytime = daytime;
    // A run back to the day goes on to the morning, or time would pass from the end of the day and the dusk begin at once.
    if (daytime !== 'passes' || this.goal !== DAY.to) this.goal = null;
    // The same where night was asked for in this very frame.
    if (daytime === 'day' && this.hour === DAY.to) this.hour = DAY.from;
    const { hour } = this;
    // Where it is that light already, the clock just stands.
    if (daytime === 'passes' || (daytime === 'day' ? isDay(hour) : isNight(hour))) return;
    if (atOnce) this.hour = (daytime === 'day' ? DAY : NIGHT).from;
    // Hours that look the same are left out. Before midnight they do not: windows go dark one group after the other, so the day comes back from there.
    else if (isDay(hour)) [this.hour, this.goal] = [DAY.to, NIGHT.from];
    else if (hour > DAY.to) this.goal = daytime === 'day' ? DAY.to : NIGHT.from;
    else if (hour <= NIGHT.to) [this.hour, this.goal] = [NIGHT.to, DAY.from];
    else this.goal = daytime === 'day' ? DAY.from : NIGHT.to;
    this.rush = Math.max(RUSH, Math.abs((this.goal ?? this.hour) - this.hour) / RUSH_SECONDS);
  }

  /** The next choice of the button: first the one that changes what is seen, then the other, then time passes again. */
  next(atOnce = false): Daytime {
    const { daytime, first } = this;
    const other = (of: Daytime): Daytime => (of === 'day' ? 'night' : 'day');
    const next = daytime === 'passes' ? (this.hour >= 21 || this.hour < 5.9 ? 'day' : 'night') : daytime === first ? other(daytime) : 'passes';
    if (daytime === 'passes') this.first = next;
    this.choose(next, atOnce);
    return next;
  }

  /** `pace`: of all that moves in the city, 0 while the game is paused. A run goes on then, too. */
  step(seconds: number, pace: number): void {
    if (this.goal === null) {
      if (this.daytime === 'passes') this.hour = (this.hour + (seconds * pace) / HOUR_SECONDS) % 24;
      return;
    }
    const left = this.goal - this.hour;
    const run = seconds * this.rush;
    if (Math.abs(left) > run) this.hour += Math.sign(left) * run;
    // Back in the same light of the morning, so that a whole day is left when time passes again.
    else [this.hour, this.goal] = [this.goal === DAY.to ? DAY.from : this.goal, null];
  }
}
