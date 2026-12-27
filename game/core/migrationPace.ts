// How happiness reaches the simulation: it scales how long a home waits between growth steps.
// It never decides WHETHER a home may grow, so an unhappy city fills slowly but cannot get stuck.

/** Happiness at which homes grow at exactly the base cooldown. */
export const NEUTRAL_HAPPINESS = 0.7;
/** Pace change per point of happiness: 0.05 happiness is 10% pace. */
export const MIGRATION_PACE_SLOPE = 2;
/** Reached at happiness 0.45. Must stay above 0: it is what keeps the longest wait finite. */
export const MIGRATION_PACE_MIN = 0.5;
/** Reached at happiness 0.95. */
export const MIGRATION_PACE_MAX = 1.5;

/**
 * `monthlyNet` is next month's tax income, fares and visitors' money minus upkeep. While it is negative, homes are never
 * slower than the base cooldown: small towns outgrow the upkeep through them, and a treasury that
 * runs out first freezes all growth until the player demolishes something. That reason ends
 * at level 3, because a taller home earns less (buildingUpkeep in World.ts); small towns still need the rule.
 * A high tax halves the speed of every building even then (ageStep in taxes.ts): only a City can choose one.
 */
export function migrationPace(happiness: number, monthlyNet: number): number {
  const pace = 1 + MIGRATION_PACE_SLOPE * (happiness - NEUTRAL_HAPPINESS);
  const min = monthlyNet < 0 ? 1 : MIGRATION_PACE_MIN;
  return Math.min(MIGRATION_PACE_MAX, Math.max(min, pace));
}

/** Rounded to nearest, so a small step above neutral shortens the wait as readily as one below lengthens it. */
export function homeCooldown(baseCooldown: number, pace: number): number {
  return Math.round(baseCooldown / pace);
}
