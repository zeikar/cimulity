import { describe, expect, it } from 'vitest';
import { METROPOLIS, MILESTONES } from '@/game/core/milestones';
import type { DataView } from '@/game/render/dataView';
import { Tool } from '@/game/tools';
import { offersView, shownView } from './dataViews';

const VIEWS: DataView[] = ['none', 'traffic', 'jobs', 'utilities', 'services', 'land', 'subway'];

describe('the data views', () => {
  it('has the one of the subway from Metropolis on, and all others always', () => {
    for (const view of VIEWS) expect(MILESTONES.map((_, tier) => offersView(view, tier))).toEqual(MILESTONES.map((_, tier) => view !== 'subway' || tier >= METROPOLIS));
  });

  it('shows the subway while it is in hand and unlocked, and goes back to the city after that', () => {
    expect(shownView('none', Tool.SUBWAY, METROPOLIS)).toBe('subway');
    expect(shownView('none', Tool.SUBWAY, METROPOLIS - 1)).toBe('none');
    for (const tool of Object.values(Tool)) if (tool !== Tool.SUBWAY) expect(shownView('none', tool, METROPOLIS)).toBe('none');
  });

  it('never takes a view away that the player chose', () => {
    for (const view of VIEWS.slice(1)) for (const tool of [Tool.SELECT, Tool.SUBWAY, Tool.BUS_STOP]) expect(shownView(view, tool, METROPOLIS)).toBe(view);
  });
});
