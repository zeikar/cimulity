/**
 * What each sound is, as plain numbers. Pure: no Web Audio and no game state, so the
 * levels and lengths can be tested without a browser. SoundPlayer turns these into nodes.
 */

export type SoundName = 'place' | 'structure' | 'demolish' | 'milestone' | 'firstBuilding' | 'warning';

/** One tone or one burst of noise. Times are in seconds, frequencies in Hz. */
export interface Voice {
  /** A tone is a sine wave; noise is white noise behind a low-pass filter. */
  readonly kind: 'tone' | 'noise';
  /** Start, counted from the start of the sound. */
  readonly at: number;
  /** Time from silence to `gain`. Shorter than about 2 ms is heard as a click. */
  readonly attack: number;
  /** Whole length, attack included. */
  readonly duration: number;
  readonly gain: number;
  /** Pitch of a tone, or cutoff of the noise filter, sliding from `from` to `to`. */
  readonly from: number;
  readonly to: number;
}

const SOUNDS: Record<SoundName, readonly Voice[]> = {
  // A soft tap. Heard most, so it is the shortest and quietest.
  place: [
    { kind: 'tone', at: 0, attack: 0.004, duration: 0.09, gain: 0.12, from: 420, to: 260 },
    { kind: 'noise', at: 0, attack: 0.002, duration: 0.035, gain: 0.16, from: 1400, to: 700 },
  ],
  // The tap, lower, then two rising notes: a building costs far more than a road tile.
  structure: [
    { kind: 'tone', at: 0, attack: 0.004, duration: 0.14, gain: 0.14, from: 300, to: 170 },
    { kind: 'noise', at: 0, attack: 0.002, duration: 0.05, gain: 0.16, from: 1100, to: 500 },
    { kind: 'tone', at: 0.06, attack: 0.008, duration: 0.2, gain: 0.07, from: 392, to: 392 },
    { kind: 'tone', at: 0.13, attack: 0.008, duration: 0.26, gain: 0.07, from: 587, to: 587 },
  ],
  // Falling, where building rises: rubble with a drop under it.
  demolish: [
    { kind: 'noise', at: 0, attack: 0.005, duration: 0.26, gain: 0.32, from: 1300, to: 260 },
    { kind: 'tone', at: 0, attack: 0.005, duration: 0.18, gain: 0.12, from: 260, to: 110 },
  ],
  // C major going up, last note longest. For what a city gets only a few times.
  milestone: [
    { kind: 'tone', at: 0, attack: 0.01, duration: 0.45, gain: 0.09, from: 523, to: 523 },
    { kind: 'tone', at: 0.11, attack: 0.01, duration: 0.45, gain: 0.09, from: 659, to: 659 },
    { kind: 'tone', at: 0.22, attack: 0.01, duration: 0.5, gain: 0.09, from: 784, to: 784 },
    { kind: 'tone', at: 0.33, attack: 0.01, duration: 0.8, gain: 0.1, from: 1047, to: 1047 },
  ],
  // Knuckles on wood, twice. Once per city.
  firstBuilding: [
    { kind: 'tone', at: 0, attack: 0.003, duration: 0.1, gain: 0.13, from: 330, to: 200 },
    { kind: 'noise', at: 0, attack: 0.002, duration: 0.03, gain: 0.16, from: 1200, to: 600 },
    { kind: 'tone', at: 0.15, attack: 0.003, duration: 0.12, gain: 0.14, from: 300, to: 180 },
    { kind: 'noise', at: 0.15, attack: 0.002, duration: 0.03, gain: 0.16, from: 1200, to: 600 },
  ],
  // Two notes down, D and A. They wait for the rubble of the road whose loss put out the lights.
  warning: [
    { kind: 'tone', at: 0.12, attack: 0.015, duration: 0.35, gain: 0.08, from: 587, to: 587 },
    { kind: 'tone', at: 0.34, attack: 0.015, duration: 0.5, gain: 0.08, from: 440, to: 440 },
  ],
};

/** Pitch factors taken in turn, so repeats do not sound mechanical. No randomness needed. */
const PITCH_STEPS = [1, 1.05, 0.97, 1.03, 0.95] as const;

/** The voices of the `nth` sound played. Only the milestone tune keeps a fixed pitch. */
export function soundVoices(name: SoundName, nth: number): readonly Voice[] {
  if (name === 'milestone') return SOUNDS.milestone;
  const pitch = PITCH_STEPS[nth % PITCH_STEPS.length];
  return SOUNDS[name].map((v) => ({ ...v, from: v.from * pitch, to: v.to * pitch }));
}
