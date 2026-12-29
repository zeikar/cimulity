import { Glyph } from './icons';

/** Shared look of every button in the game and on the home screen; size and padding are the caller's. */
export const BUTTON = 'key cursor-pointer touch-manipulation rounded-lg active:translate-y-px';
/** Added to BUTTON: the chosen tool, the active speed, an open panel. */
export const ON = 'on';
/** Added to BUTTON: the main action of a screen, and Play while the city is paused. */
export const GO = 'go';

/** Every panel over the map. `className` places it; the body scrolls once the panel cannot grow further. */
export function Panel({ ref, title, note, className, onClose, children, foot }: {
  /** For the focus. */
  ref?: React.Ref<HTMLElement>;
  title: string;
  note?: string;
  className: string;
  /** Without it the children have a button of their own to leave. */
  onClose?: () => void;
  children: React.ReactNode;
  /** Below the body, and always in view. */
  foot?: React.ReactNode;
}) {
  return (
    <aside ref={ref} tabIndex={ref ? -1 : undefined} aria-label={title} className={`pointer-events-auto sheet flex min-h-0 flex-col rounded-xl text-[13px] outline-none! ${className}`}>
      {/* In front of the body, which reaches 4px under it for the focus ring of its first button. */}
      <div className="relative flex shrink-0 items-start justify-between gap-2 pl-3">
        <div className="min-w-0 py-2">
          <h2 className="text-[16px] font-bold">{title}</h2>
          {note && <p className="text-[12px] text-pretty text-dim">{note}</p>}
        </div>
        {onClose && (
          <button className="flex size-11 shrink-0 cursor-pointer touch-manipulation items-center justify-center rounded-xl hover:bg-button-hover" aria-label="Close" title="Close" onClick={onClose}>
            <Glyph name="close" />
          </button>
        )}
      </div>
      <div className="-mt-1 min-h-0 touch-pan-y goes-on scroll-pt-1 overflow-y-auto overscroll-contain rounded-b-xl px-3 pt-1 pb-3">{children}</div>
      {foot && <div className="shrink-0 px-3 pb-3">{foot}</div>}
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
