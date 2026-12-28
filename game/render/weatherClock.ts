/**
 * The weather over the city, at the pace of the time of day: fair most of the time, a shower now and then, and fog on some mornings.
 * Looks only: no rule asks for it, and no save knows it. Pure.
 */

import { HOUR_SECONDS } from './dayClock';
import { SEASONS, shareOf, type Season, type SeasonNow } from './visuals/style/seasons';

/** Seconds from one shower to the next, and before the first one of a city, so that a newcomer sees it in fair weather. */
const BETWEEN = [480, 960] as const;
const FIRST = [200, 390] as const;
/** From the first cloud to the last. */
const SHOWER = [75, 130] as const;
/** The light goes first and comes back last; between them the drops. */
const CLOUD = { in: 14, out: 18 } as const;
const DROPS = { from: 8, in: 16, to: 6, out: 16 } as const;
/** Seconds in which streets get wet in hard rain, and in which they dry. */
const [WET, DRY] = [14, 75];
/** They wait half as long in the evening and early at night, when the wet streets mirror the lamps. */
const isEvening = (hour: number): boolean => hour >= 17 || hour < 2;

/** Hours in which fog comes, stands and goes, and the share of mornings that have it. */
const FOG = { from: 3.2, in: 1.3, to: 8.2, out: 1.8 } as const;
const FOGGY: Record<Season, number> = { spring: 0.35, summer: 0.15, autumn: 0.8, winter: 0.35 };
/** It lies no longer than all these hours take, or it would never lift where the player holds the night at one of them. */
const FOG_LASTS = (FOG.to - FOG.from) * HOUR_SECONDS;
/** At most so fast, also where the clock runs to a chosen hour. */
const FOG_SECONDS = 14;
/** No fog in a city that was opened so many seconds ago: a minute at the highest speed. */
const NEW = 100;

const ramp = (value: number, length: number): number => Math.min(1, Math.max(0, value / length));
/** Soft at both ends. */
const soft = (t: number): number => t * t * (3 - 2 * t);

export class WeatherClock {
  /** Each 0..1. The dull light of a shower. */
  cloud = 0;
  /** What falls: rain, and snow in winter. */
  falling = 0;
  /** Water on the streets. */
  wet = 0;
  fog = 0;
  /** Seconds since the city was opened, to the next shower, of the one now and into it. */
  private age = 0;
  private wait: number;
  private length = 0;
  private into = 0;
  private strength = 0;
  private isMorning = false;
  /** Seconds that the fog of this morning can still lie. */
  private fogLeft = 0;

  constructor(private readonly roll: () => number = Math.random) {
    this.wait = this.between(FIRST);
  }

  private between([from, to]: readonly [number, number]): number {
    return from + (to - from) * this.roll();
  }

  /** `pace`: of all that moves in the city, 0 while the game is paused. */
  step(seconds: number, pace: number, hour: number, season: SeasonNow): void {
    const passed = seconds * pace;
    this.age += passed;
    if (this.length > 0) {
      this.into += passed;
      if (this.into >= this.length) [this.length, this.wait] = [0, this.between(BETWEEN)];
    } else if ((this.wait -= passed * (isEvening(hour) ? 2 : 1)) <= 0) [this.into, this.length, this.strength] = [0, this.between(SHOWER), 0.55 + 0.45 * this.roll()];
    const left = this.length - this.into;
    this.cloud = soft(Math.min(ramp(this.into, CLOUD.in), ramp(left, CLOUD.out)));
    this.falling = this.strength * soft(Math.min(ramp(this.into - DROPS.from, DROPS.in), ramp(left - DROPS.to, DROPS.out)));

    // Snow is swept from the streets, and they stay dry.
    const rain = this.falling * (1 - snowShare(season));
    this.wet = Math.min(1, Math.max(0, this.wet + (rain > 0.1 ? (rain * passed) / WET : -passed / DRY)));

    const isMorning = hour >= FOG.from && hour < FOG.to;
    if (isMorning && !this.isMorning) this.fogLeft = this.age > NEW && this.roll() < SEASONS.reduce((sum, one) => sum + FOGGY[one] * shareOf(one, season), 0) ? FOG_LASTS : 0;
    this.fogLeft -= passed;
    this.isMorning = isMorning;
    // Rain washes it out of the air.
    const wanted = isMorning && this.fogLeft > 0 ? soft(Math.min(ramp(hour - FOG.from, FOG.in), ramp(FOG.to - hour, FOG.out))) * (1 - this.falling) : 0;
    // A chosen day comes in a paused game too, and the fog of the morning goes with it.
    const most = (isMorning ? passed : Math.max(seconds, passed)) / FOG_SECONDS;
    this.fog += Math.max(-most, Math.min(most, wanted - this.fog));
  }
}

/** The share of what falls that is snow: all of it once winter is half there. */
export const snowShare = (season: SeasonNow): number => ramp(shareOf('winter', season), 0.5);
