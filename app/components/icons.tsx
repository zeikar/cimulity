import { Tool } from '@/game/tools';
import { OUTLINE_ALPHA, ink } from '@/game/render/visuals/style/tone';
import { MINIATURE_VIEW, toolMiniature } from './toolMiniatures';

const stroke = { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinejoin: 'round', strokeLinecap: 'round' } as const;

/** Signs for controls and figures, on a 20x20 grid, in the colour of the text around them. */
const GLYPHS = {
  people: <path {...stroke} d="M10 3a3 3 0 0 1 0 6a3 3 0 0 1 0-6zM4 17c0-4 2.5-6 6-6s6 2 6 6" />,
  money: <path {...stroke} d="M10 3a7 7 0 0 1 0 14a7 7 0 0 1 0-14zM12.5 7.5c-.6-.9-1.5-1.2-2.5-1.2-1.4 0-2.5.7-2.5 1.9 0 2.7 5 1.1 5 3.7 0 1.2-1.1 1.9-2.5 1.9-1.1 0-2-.4-2.6-1.3M10 5v10" />,
  happy: <path {...stroke} d="M10 3a7 7 0 0 1 0 14a7 7 0 0 1 0-14zM7 11.5c.7 1.3 1.7 2 3 2s2.3-.7 3-2M7.5 8v.1M12.5 8v.1" />,
  unhappy: <path {...stroke} d="M10 3a7 7 0 0 1 0 14a7 7 0 0 1 0-14zM7 13.5c.7-1.3 1.7-2 3-2s2.3.7 3 2M7.5 8v.1M12.5 8v.1" />,
  pause: <path fill="currentColor" d="M5 4h3.5v12H5zM11.5 4H15v12h-3.5z" />,
  play: <path fill="currentColor" d="M6 3.5l10 6.5-10 6.5z" />,
  data: <path {...stroke} d="M10 3l7 3.5-7 3.5-7-3.5zM3 10l7 3.5 7-3.5M3 13.5L10 17l7-3.5" />,
  stats: <path {...stroke} d="M3 3v14h14M6.5 13l3-4 2.5 2 4-6" />,
  sound: <path {...stroke} d="M3 8v4h3l4 3.5v-11L6 8zM13 7.5c1.3 1.5 1.3 3.5 0 5M15.5 5c2.6 3 2.6 7 0 10" />,
  muted: <path {...stroke} d="M3 8v4h3l4 3.5v-11L6 8zM13 8l4 4M17 8l-4 4" />,
  menu: <path {...stroke} d="M3 9.5L10 4l7 5.5M5 8.5V16h10V8.5M8.5 16v-4h3v4" />,
  // The ground with an arrow round it: a bare curved arrow reads as undo.
  turnLeft: <path {...stroke} strokeWidth={1.8} d="M10 7.5l6 3.7-6 3.7-6-3.7zM18.5 9.5C18 4.5 14 2 9.5 2 6 2 3.5 3.5 1.8 6M1.5 1.8v4.4h4.4" />,
  turnRight: <path {...stroke} strokeWidth={1.8} d="M10 7.5l6 3.7-6 3.7-6-3.7zM1.5 9.5C2 4.5 6 2 10.5 2 14 2 16.5 3.5 18.2 6M18.5 1.8v4.4h-4.4" />,
  low: <path {...stroke} strokeWidth={1.8} d="M10 10.5l7.5 3.5v1.8L10 19.2 2.5 15.8V14zM10 1v6.5M7 5l3 3 3-3M2.7 14.2L10 17.5l7.3-3.3" />,
  sun: <path {...stroke} strokeWidth={1.8} d="M10 6.2a3.8 3.8 0 0 1 0 7.6a3.8 3.8 0 0 1 0-7.6zM10 1.2v1.9M10 16.9v1.9M1.2 10h1.9M16.9 10h1.9M3.8 3.8l1.3 1.3M14.9 14.9l1.3 1.3M3.8 16.2l1.3-1.3M14.9 5.1l1.3-1.3" />,
  // Its upper half on the horizon, for dusk and dawn.
  lowSun: <path {...stroke} strokeWidth={1.8} d="M1.5 15h17M5.5 15a4.5 4.5 0 0 1 9 0M10 5.2v2.2M3.2 8.2l1.6 1.6M16.8 8.2l-1.6 1.6" />,
  moon: <path {...stroke} strokeWidth={1.8} d="M16.5 12.2A7.2 7.2 0 1 1 8 3.3a5.8 5.8 0 0 0 8.5 8.9z" />,
  sights: <path {...stroke} strokeWidth={1.8} d="M5.5 10.5a3.7 3.7 0 0 1 0 7.4a3.7 3.7 0 0 1 0-7.4zM14.5 10.5a3.7 3.7 0 0 1 0 7.4a3.7 3.7 0 0 1 0-7.4zM2 13L4.2 4.5q.4-1.5 2-1.5 1.8 0 1.8 1.8V11M18 13l-2.2-8.5q-.4-1.5-2-1.5-1.8 0-1.8 1.8V11M8 7h4M9.2 13.5h1.6" />,
  // The city, and new land on one side of it.
  land: <><path {...stroke} strokeWidth={1.8} d="M7.7 9.2l6 3.8-6 3.8-6-3.8z" /><path fill="currentColor" stroke="currentColor" strokeWidth={1} strokeLinejoin="round" d="M10.3 7.1l3.2-2 5.8 3.7-3.2 2z" /></>,
  close: <path {...stroke} d="M5 5l10 10M15 5L5 15" />,
  yes: <path {...stroke} d="M4 10.5l4 4 8-9" />,
  lock: <><path fill="currentColor" d="M5 9h10v8H5z" /><path {...stroke} d="M7 9V6.5a3 3 0 0 1 6 0V9" /></>,
  unlock: <><path fill="currentColor" d="M5 9h10v8H5z" /><path {...stroke} d="M7 9V5.5a3 3 0 0 1 5.6-1.5" /></>,
};

export type GlyphName = keyof typeof GLYPHS;

export function Glyph({ name, className = 'size-5' }: { name: GlyphName; className?: string }) {
  return <svg aria-hidden viewBox="0 0 20 20" className={`shrink-0 ${className}`}>{GLYPHS[name]}</svg>;
}

const css = (color: number) => `#${color.toString(16).padStart(6, '0')}`;

const MINIATURES = new Map(Object.values(Tool).map((tool) => [tool, toolMiniature(tool).map(({ points, color, line, outline, alpha }, i) => {
  const at = points.map(({ x, y }) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  return line === undefined
    ? <polygon key={i} points={at} fill={css(color)} {...(outline && { stroke: css(ink(color)), strokeOpacity: OUTLINE_ALPHA })} />
    : <polyline key={i} points={at} fill="none" stroke={css(color)} strokeWidth={line} strokeOpacity={alpha} />;
})]));

export function ToolIcon({ tool, className = '' }: { tool: Tool; className?: string }) {
  const { x, y, size } = MINIATURE_VIEW;
  return <svg aria-hidden viewBox={`${x} ${y} ${size} ${size}`} className={`size-8 shrink-0 ${className}`}>{MINIATURES.get(tool)}</svg>;
}
