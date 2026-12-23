import { Glyph } from './icons';

/** Shared look of every button in the game and on the home screen; size and padding are the caller's. */
export const BUTTON = 'cursor-pointer touch-manipulation rounded border-2 border-transparent bg-button hover:bg-button-hover';
/** Added to BUTTON: the chosen tool, the active speed, an open panel. */
export const ON = 'bg-on! font-bold hover:bg-on-hover!';

/** Tile info, Data and Stats. `className` places it; the body scrolls once the panel cannot grow further. */
export function Panel({ title, note, className, onClose, children }: {
  title: string;
  note?: string;
  className: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <aside aria-label={title} className={`pointer-events-auto flex min-h-0 flex-col rounded-md bg-panel text-[13px] ${className}`}>
      <div className="flex shrink-0 items-start justify-between gap-2 pl-3">
        <div className="min-w-0 py-2">
          <h2 className="text-[16px] font-bold">{title}</h2>
          {note && <p className="text-[12px] text-dim">{note}</p>}
        </div>
        <button className={`${BUTTON} flex size-11 shrink-0 items-center justify-center bg-transparent`} aria-label="Close" title="Close" onClick={onClose}>
          <Glyph name="close" />
        </button>
      </div>
      <div className="min-h-0 touch-pan-y overflow-y-auto overscroll-contain px-3 pb-3">{children}</div>
    </aside>
  );
}

/** A label and its value. */
export function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-3 py-[2px]">
      <span className="shrink-0 text-dim">{label}</span>
      <span className="min-w-0 text-right">{children}</span>
    </div>
  );
}
