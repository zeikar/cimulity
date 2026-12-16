/**
 * Thin bottom bar: what the game is, where its source lives, and the hub credit.
 * Its height is --status-bar-h (globals.css); fixed bottom panels sit above it.
 * The intro is dropped below 640px so the bar stays one line on a phone. The bar lets the
 * pointer through (only its links take it), since the camera pans when the pointer nears
 * the canvas's bottom edge.
 */

const linkClass =
  'pointer-events-auto text-inherit underline-offset-2 hover:text-white hover:underline';

export function StatusBar() {
  return (
    <footer
      className="fixed inset-x-0 bottom-0 flex items-center justify-between gap-4 overflow-hidden whitespace-nowrap px-4 font-mono text-[11px]"
      style={{
        height: 'var(--status-bar-h)',
        backgroundColor: 'rgba(0, 0, 0, 0.8)',
        borderTop: '1px solid rgba(255,255,255,0.12)',
        color: 'rgba(255,255,255,0.6)',
        pointerEvents: 'none',
        zIndex: 1000,
      }}
    >
      <span className="hidden min-[360px]:inline">
        Cimulity
        <span className="hidden sm:inline"> · SimCity-style city builder in the browser</span>
      </span>
      <span className="flex gap-4">
        <a className={linkClass} href="https://github.com/zeikar/cimulity">
          GitHub
        </a>
        <span>
          Made by{' '}
          <a className={linkClass} href="https://zeikar.dev/">
            Singular Gadget Lab
          </a>
        </span>
      </span>
    </footer>
  );
}
