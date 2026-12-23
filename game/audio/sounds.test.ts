import { describe, expect, it } from 'vitest';
import { soundVoices } from './sounds';
import type { SoundName } from './sounds';

const NAMES: SoundName[] = ['place', 'structure', 'demolish', 'milestone'];
const lengthOf = (name: SoundName) => Math.max(...soundVoices(name, 0).map((v) => v.at + v.duration));

describe('soundVoices', () => {
  it.each(NAMES)('%s only has values Web Audio accepts, and fades in and out without a click', (name) => {
    for (let nth = 0; nth < 5; nth++) {
      for (const v of soundVoices(name, nth)) {
        expect(v.at).toBeGreaterThanOrEqual(0);
        expect(v.attack).toBeGreaterThanOrEqual(0.002);
        expect(v.duration).toBeGreaterThan(v.attack * 4);
        // Exponential ramps throw on 0 and below.
        expect(v.gain).toBeGreaterThan(0);
        // Nothing limits the output, and the headroom test below leaves noise out.
        expect(v.gain).toBeLessThanOrEqual(0.35);
        expect(Math.min(v.from, v.to)).toBeGreaterThan(0);
        expect(Math.max(v.from, v.to)).toBeLessThan(2000);
      }
    }
  });

  it('stays short: tool sounds under 0.4 s, the milestone under 1.2 s', () => {
    expect(lengthOf('place')).toBeLessThan(0.1);
    expect(lengthOf('structure')).toBeLessThan(0.4);
    expect(lengthOf('demolish')).toBeLessThan(0.4);
    expect(lengthOf('milestone')).toBeLessThan(1.2);
  });

  it('leaves headroom: the tones of all four sounds together stay below full scale', () => {
    // Noise is left out: its filter removes most of it, so its gain says little about its level.
    const tones = NAMES.flatMap((name) => soundVoices(name, 0)).filter((v) => v.kind === 'tone');
    expect(tones.reduce((sum, v) => sum + v.gain, 0)).toBeLessThan(1);
  });

  it('varies the pitch of repeated tool sounds by at most 5%, never twice the same in a row', () => {
    for (const name of ['place', 'structure', 'demolish'] as const) {
      const base = soundVoices(name, 0)[0].from;
      const pitches = Array.from({ length: 11 }, (_, nth) => soundVoices(name, nth)[0].from / base);
      pitches.forEach((p, i) => {
        expect(Math.abs(p - 1)).toBeLessThanOrEqual(0.0501);
        if (i > 0) expect(p).not.toBe(pitches[i - 1]);
      });
    }
  });

  it('never transposes the milestone tune', () => {
    expect(soundVoices('milestone', 3)).toEqual(soundVoices('milestone', 0));
  });
});
