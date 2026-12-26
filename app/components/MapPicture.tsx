'use client';

import { useEffect, useRef } from 'react';

/**
 * The map as the diamond the game shows, cut like it at its lower edge: a square canvas turned 45 degrees and halved in height.
 * It takes the width of its parent. The canvas is sized in percent so the diamond fills the 2:1 box at
 * any width: its side is width / sqrt(2), which is 70.711% of the box width and 141.421% of its height.
 */
export function MapPicture({ rgba }: { rgba: Uint8ClampedArray<ArrayBuffer> }) {
  const ref = useRef<HTMLCanvasElement>(null);
  /** Tiles along each side of the map: one pixel each. */
  const size = Math.sqrt(rgba.length / 4);
  useEffect(() => {
    ref.current?.getContext('2d')?.putImageData(new ImageData(rgba, size, size), 0, 0);
  }, [rgba, size]);
  return (
    <div aria-hidden className="relative aspect-[2/1] w-full overflow-hidden drop-shadow-[0_3px_0_var(--color-rim)]">
      <canvas
        ref={ref}
        width={size}
        height={size}
        className="absolute"
        style={{
          left: '14.645%',
          top: '-20.711%',
          width: '70.711%',
          height: '141.421%',
          maxWidth: 'none',
          transform: 'scaleY(0.5) rotate(45deg)',
        }}
      />
    </div>
  );
}
