import { describe, expect, it } from 'vitest';
import { World } from '@/game/core/World';
import { citySummary } from './citySummary';

describe('citySummary', () => {
  it('describes a saved city', () => {
    const world = new World(64, 64, { regenerate: false });
    world.setMilestone(2);
    world.setElapsedDays(360 + 30 * 3);
    const s = citySummary({ number: 2, world, seed: 0xc15a1e11, kind: 'river', opened: new Date(2026, 11, 23).getTime() });
    expect(s.title).toBe('City 2');
    // The only spaces that a line can break at are those after a dot.
    expect(s.stats.split(' ').map((part) => part.replaceAll('\u00a0', ' '))).toEqual(['Town, population 0 ·', 'Year 2, Month 4']);
    expect(s.origin.split(' ').map((part) => part.replaceAll('\u00a0', ' '))).toEqual(['River ·', 'Seed C15A1E11 ·', 'Opened 23 Dec 2026']);
    expect(s.deleteQuestion).toBe('Delete City 2 (Town, population 0)? This cannot be undone.');
  });

  it('says so when the map is large', () => {
    const world = new World(96, 96, { regenerate: false });
    expect(citySummary({ number: 1, world, seed: null, kind: 'coast', opened: null }).origin.replaceAll('\u00a0', ' ')).toBe('Large · Coast');
  });

  it('calls no map large that is large on one side only', () => {
    for (const [w, h] of [[96, 64], [64, 96]]) {
      const world = new World(w, h, { regenerate: false });
      expect(citySummary({ number: 1, world, seed: null, kind: 'coast', opened: null }).origin).toBe('Coast');
    }
  });

  it('leaves out what is not known', () => {
    const world = new World(64, 64, { regenerate: false });
    expect(citySummary({ number: 1, world, seed: null, kind: null, opened: null }).origin).toBe('');
    expect(citySummary({ number: 1, world: null, seed: 5, kind: 'lakes', opened: 5 })).toMatchObject({ title: 'City 1', stats: 'This city is damaged or from a newer version. Reload the page first.', origin: '' });
  });
});
