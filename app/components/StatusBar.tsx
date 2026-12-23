/** Thin bottom bar: what the game is, where its source lives, and the hub credit. The intro is dropped below 640px so the bar stays one line on a phone. */

const linkClass = 'text-inherit underline-offset-2 hover:text-white hover:underline';

export function StatusBar({ className }: { className: string }) {
  return (
    <footer className={`h-6 shrink-0 items-center justify-between gap-4 overflow-hidden border-t border-white/12 bg-black/80 px-4 font-mono text-[11px] whitespace-nowrap text-white/60 ${className}`}>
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
