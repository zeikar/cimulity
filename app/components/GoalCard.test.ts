import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { MilestoneStatus } from '@/app/hooks/milestoneStatus';
import { Tool } from '@/game/tools';
import { GoalCard } from './GoalCard';
import type { GoalCardProps } from './GoalCard';

const NOTHING_LEFT: MilestoneStatus = { tier: 'Megacity', goal: { name: null, progress: null, count: '41,230 people' }, notice: null, needs: null, advice: null };
const CITY: GoalCardProps['city'] = { mapTiles: 64 * 64, centralStations: 5, milestone: 5, population: 41_230, landmarks: [], landmarkProgress: { skyscraperJobs: 400, parkResidents: 2000 }, subwayEntrances: 0, railRiders: 0 };
const card = (props: Partial<GoalCardProps> = {}) => renderToStaticMarkup(createElement(GoalCard, {
  status: NOTHING_LEFT, unsaved: false, reached: null, land: null, people: null, skyscraper: null, landmark: null, city: CITY, paused: false, onDismiss: () => {}, onChooseLand: () => {}, onShow: () => {}, panelOpen: false, ...props,
}));

describe('GoalCard', () => {
  it('says that the city could not be saved, also past the last goal and above the message for a new tier', () => {
    const line = 'Not saved: storage full or blocked.';
    expect(card()).not.toContain(line);
    expect(card({ unsaved: true })).toContain(line);
    expect(card({ unsaved: true, reached: 1 })).toContain(line);
  });

  it('has a title and the number of people past the last goal, but no bar', () => {
    const bar = 'overflow-hidden rounded-full';
    expect(card()).toMatch(/<strong>Megacity<\/strong><span>41,230 people<\/span>/);
    expect(card()).not.toContain(bar);
    const next = card({ status: { ...NOTHING_LEFT, goal: { name: '40,000 people', progress: 0.9, count: '36,000' } } });
    expect(next).toContain('<strong>Next: 40,000 people</strong>');
    expect(next).toContain(bar);
  });

  it('has a button to the land that its advice speaks of, but not beside a message, which hides the advice', () => {
    const status = { ...NOTHING_LEFT, advice: 'Some Commercial land needs a road beside it.' };
    const place = { x: 1, y: 1 };
    expect(card({ status })).not.toContain('Show');
    expect(card({ status: { ...status, place } })).toContain('Show');
    expect(card({ status: { ...status, place }, landmark: Tool.SKY_TOWER })).not.toContain('Show');
  });

  it('has the button in one row with the sentence that names the place, and none beside another sentence', () => {
    const at = { x: 1, y: 1 };
    const [needs, advice, text] = ['Draw a road.', 'A park here helps 11.', 'No power in 9 of 20 buildings.'];
    const lines = (status: Partial<MilestoneStatus>) => [...card({ status: { ...NOTHING_LEFT, ...status } }).matchAll(/<div[^>]*><p[^>]*>([^<]+)<\/p>(<button[^>]*>Show<\/button>)?<\/div>/g)].map(([, line, button]) => [line, button !== undefined]);
    expect(lines({ needs, place: at })).toEqual([[needs, true]]);
    expect(lines({ needs, advice, place: at })).toEqual([[needs, false], [advice, true]]);
    expect(lines({ needs, advice, parkAt: at })).toEqual([[needs, false], [advice, true]]);
    expect(lines({ notice: { tone: 'bad', text, at }, needs })).toEqual([[text, true], [needs, false]]);
  });

  it('keeps the way to the next tier above a message', () => {
    const status = { ...NOTHING_LEFT, goal: { name: 'Town', progress: 0.5, count: '150 / 300' }, needs: 'Town also needs: School.' };
    expect(card({ status, reached: 1 })).toMatch(/<strong>Next: Town<\/strong><span>150 \/ 300<\/span>.*Village!/);
    expect(card({ status, reached: 1 })).not.toContain('also needs');
  });

  it('shows one message at a time: a new tier, then new land, then a number of people, then the first skyscraper, then a landmark just earned', () => {
    const titles = (props: Partial<GoalCardProps>) => ['Metropolis!', 'New land!', '16,000 people!', 'Skyscraper!', 'Garden'].filter((title) => card(props).includes(title));
    const landmark = Tool.BOTANICAL_GARDEN, skyscraper = { x: 1, y: 1 };
    expect(titles({ reached: 4, land: 'offer', people: 16_000, skyscraper, landmark })).toEqual(['Metropolis!', 'Garden']); // The tier names what it unlocks.
    expect(titles({ land: 'offer', people: 16_000, skyscraper, landmark })).toEqual(['New land!']);
    expect(titles({ people: 16_000, skyscraper, landmark })).toEqual(['16,000 people!']);
    expect(titles({ skyscraper, landmark })).toEqual(['Skyscraper!']);
    expect(titles({ landmark })).toEqual(['Garden']);
    expect(titles({})).toEqual([]);
  });

  it('asks about new land with two answers, where other messages have one button', () => {
    const buttons = (props: Partial<GoalCardProps>) => [...card(props).matchAll(/<button[^>]*>([^<]+)/g)].map(([, text]) => text);
    expect(buttons({ land: 'offer' })).toEqual(['Choose', 'Later']);
    expect(buttons({ people: 16_000 })).toEqual(['Dismiss']);
    expect(buttons({ land: 'opened' })).toEqual(['Dismiss']);
    expect(card({ land: 'opened' })).toMatch(/New land!.*Build roads into it.*50,000 people/);
  });
});
