import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { contrast, over } from '@/game/render/groundTestColors';
import { BACKGROUND, EARTH, ZONES } from '@/game/render/visuals/style/groundColors';
import { NOON, daylightAt, onPaper, times } from '@/game/render/visuals/style/daylight';
import { PAPER } from '@/game/render/visuals/style/sharedColors';
import { onSnow } from '@/game/render/visuals/style/seasons';

const read = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8');
const source = read('./globals.css');

/** A colour token: its colour and how much it covers. */
function token(name: string): { color: number; alpha: number } {
  const value = source.match(new RegExp(`--color-${name}: ([^;]+);`))?.[1] ?? '';
  const hex = value.match(/^#([0-9a-f]{6})$/)?.[1];
  if (hex) return { color: parseInt(hex, 16), alpha: 1 };
  const [r, g, b, alpha] = value.match(/[\d.]+/g)!.map(Number);
  return { color: r * 65536 + g * 256 + b, alpha };
}
const flat = (name: string) => token(name).color;
const laid = (name: string, under: number) => over(token(name).color, token(name).alpha, under);

const HOURS = Array.from({ length: 96 }, (_, i) => i / 4);
/** The paper at every hour, also over snow, whose light is another one. */
const PAPERS = [...new Set(HOURS.flatMap((hour) => [daylightAt(hour), onSnow(daylightAt(hour), 1)]).map((light) => times(PAPER, onPaper(light))))];
/** What is said at most hours, so that a failure names the pair and not only a number. */
const worst = (pairs: Record<string, (paper: number) => [number, number]>, papers = PAPERS) =>
  Object.entries(pairs).map(([name, of]) => ({ name, ratio: Math.min(...papers.map((paper) => contrast(...of(paper)))) }));
const tooLow = (least: number, pairs: Parameters<typeof worst>[0], papers?: number[]) => worst(pairs, papers).filter(({ ratio }) => ratio < least).map(({ name, ratio }) => `${name} ${ratio.toFixed(2)}`);

describe('the colours of the interface', () => {
  it('are those of the map where they mean the same', () => {
    expect(flat('panel')).toBe(PAPER);
    expect(flat('rim')).toBe(EARTH.dark);
    expect(flat('ground')).toBe(BACKGROUND);
    expect([flat('zone-r'), flat('zone-c'), flat('zone-i')]).toEqual([ZONES.zone_residential, ZONES.zone_commercial, ZONES.zone_industrial]);
  });

  it('are those of the browser around the page, which cannot read the tokens', () => {
    const paper = `#${PAPER.toString(16)}`;
    expect(read('./layout.tsx')).toContain(`themeColor: "${paper}"`);
    expect(read('./manifest.ts')).toContain(`theme_color: "${paper}"`);
  });

  it('stay as they are by day, and dim by night', () => {
    expect(onPaper(NOON)).toBe(0xffffff);
    expect(contrast(times(PAPER, onPaper(daylightAt(0))), PAPER)).toBeGreaterThan(1.4);
  });

  it('can be read at every hour: 4.5 for text', () => {
    const texts = ['ink', 'dim', 'good', 'warn', 'bad'];
    expect(tooLow(4.5, Object.fromEntries(texts.flatMap((text) => [
      [`${text} on paper`, (paper: number) => [flat(text), paper] as [number, number]],
      [`${text} on a button`, (paper: number) => [flat(text), laid('button', paper)] as [number, number]],
      [`${text} on a button under the mouse`, (paper: number) => [flat(text), laid('button-hover', paper)] as [number, number]],
    ])))).toEqual([]);
    // The rows of saved cities, only on the home screen, which has no night.
    expect(tooLow(4.5, Object.fromEntries(['ink', 'dim'].map((text) => [`${text} on a well`, (paper) => [flat(text), laid('well', paper)]])), [PAPER])).toEqual([]);
    expect(tooLow(4.5, {
      'white on green': () => [0xffffff, flat('on')],
      'white on green under the mouse': () => [0xffffff, flat('on-hover')],
      'ink on amber': () => [flat('ink'), flat('held')],
      'amber on amber': () => [flat('warn'), flat('held')],
      'ink on a new tool': () => [flat('ink'), flat('fresh')],
      'red on a new tool': () => [flat('bad'), flat('fresh')],
      'dim on a new tool': () => [flat('dim'), flat('fresh')],
    })).toEqual([]);
  });

  it('show what must be seen at every hour: 3 for lines and states', () => {
    expect(tooLow(3, {
      'edge on paper': (paper) => [flat('edge'), paper],
      'edge on a well': (paper) => [flat('edge'), laid('well', paper)],
      'green on paper': (paper) => [flat('on'), paper],
      'green on a button': (paper) => [flat('on'), laid('button', paper)],
      'amber line on amber': () => [flat('warn'), flat('held')],
      'focus on paper': (paper) => [flat('blue'), paper],
      ...Object.fromEntries(['good', 'blue', 'warn', 'bad', 'violet'].map((name) => [`chart ${name}`, (paper: number) => [flat(name), laid('well', paper)] as [number, number]])),
    })).toEqual([]);
  });
});
