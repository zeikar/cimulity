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
  close: <path {...stroke} d="M5 5l10 10M15 5L5 15" />,
};

export type GlyphName = keyof typeof GLYPHS;

export function Glyph({ name }: { name: GlyphName }) {
  return <svg aria-hidden viewBox="0 0 20 20" className="size-5 shrink-0">{GLYPHS[name]}</svg>;
}
