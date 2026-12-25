import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { MilestoneStatus } from '@/app/hooks/milestoneStatus';
import { GoalCard } from './GoalCard';

const NOTHING_LEFT: MilestoneStatus = { tier: 'Megacity', goal: { name: null, progress: null, count: '41,230 people' }, notice: null, needs: null, advice: null };
const card = (unsaved: boolean, reached: number | null = null, status = NOTHING_LEFT) => renderToStaticMarkup(createElement(GoalCard, {
  status, unsaved, reached, skyscraper: null, population: 0, onDismiss: () => {}, onShow: () => {}, panelOpen: false,
}));

describe('GoalCard', () => {
  it('says that the city could not be saved, also past the last goal and above the message for a new tier', () => {
    const line = 'Not saved: storage full or blocked.';
    expect(card(false)).not.toContain(line);
    expect(card(true)).toContain(line);
    expect(card(true, 1)).toContain(line);
  });

  it('has a title and the number of people past the last goal, but no bar', () => {
    const bar = 'overflow-hidden rounded-full';
    expect(card(false)).toMatch(/<strong>Megacity<\/strong><span>41,230 people<\/span>/);
    expect(card(false)).not.toContain(bar);
    const next = card(false, null, { ...NOTHING_LEFT, goal: { name: '40,000 people', progress: 0.9, count: '36,000' } });
    expect(next).toContain('<strong>Next: 40,000 people</strong>');
    expect(next).toContain(bar);
  });
});
