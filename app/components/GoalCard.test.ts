import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { MilestoneStatus } from '@/app/hooks/milestoneStatus';
import { GoalCard } from './GoalCard';

const NOTHING_LEFT: MilestoneStatus = { tier: 'Megacity', goal: null, notice: null, needs: null, advice: null };
const card = (unsaved: boolean, reached: number | null = null) => renderToStaticMarkup(createElement(GoalCard, {
  status: NOTHING_LEFT, unsaved, reached, skyscraper: null, population: 0, onDismiss: () => {}, onShow: () => {}, panelOpen: false,
}));

describe('GoalCard', () => {
  it('says that the city could not be saved, also past the last goal and above the message for a new tier', () => {
    const line = 'Not saved: storage full or blocked.';
    expect(card(false)).not.toContain(line);
    expect(card(true)).toContain(line);
    expect(card(true, 1)).toContain(line);
  });
});
