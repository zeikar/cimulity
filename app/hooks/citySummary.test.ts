import { describe, expect, it } from 'vitest';
import { World } from '@/game/core/World';
import { citySummary } from './citySummary';

describe('citySummary', () => {
  it('describes a saved city', () => {
    const world = new World(64, 64, { regenerate: false });
    world.setMilestone(2);
    world.setElapsedDays(360 + 30 * 3);
    const s = citySummary({ number: 2, world, seed: 0xc15a1e11, opened: new Date(2026, 11, 23).getTime() });
    expect(s.title).toBe('City 2 · Town');
    expect(s.stats).toBe('Population 0 · Year 2, Month 4');
    expect(s.origin).toBe('Seed C15A1E11 · Opened 23 Dec 2026');
    expect(s.deleteQuestion).toBe('Delete City 2 (Town, population 0)? This cannot be undone.');
  });

  it('leaves out what is not known', () => {
    const world = new World(64, 64, { regenerate: false });
    expect(citySummary({ number: 1, world, seed: null, opened: null }).origin).toBe('');
    expect(citySummary({ number: 1, world: null, seed: 5, opened: 5 })).toMatchObject({ title: 'City 1', stats: 'This city is damaged and cannot be loaded.', origin: '' });
  });
});
