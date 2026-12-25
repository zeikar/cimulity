/** Thin bar at the foot of the home screen: what the game is, where its source lives, and the hub credit. The intro is dropped below 640px so the bar stays one line on a phone. */

const linkClass = 'text-inherit underline underline-offset-2 hover:text-ink';

export function StatusBar() {
  return (
    <footer className="relative flex h-6 shrink-0 items-center justify-between gap-4 overflow-hidden border-t-2 border-edge bg-panel px-4 text-[11px] whitespace-nowrap text-dim">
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
