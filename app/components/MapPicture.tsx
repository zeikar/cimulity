'use client';

import { useEffect, useRef } from 'react';

/**
 * The map as the diamond the game shows, cut like it at its lower edge: a canvas turned 45 degrees and halved in height.
 * It takes the width of its parent. The canvas is sized in percent so that the diamond, or the longer shape of a map that is not
 * square, fills the 2:1 box at any width: that is as wide as both sides of the canvas together, divided by sqrt(2).
 */
export function MapPicture({ rgba, width }: {
  /** One pixel per tile. */
  rgba: Uint8ClampedArray<ArrayBuffer>;
  /** Tiles from west to east. */
  width: number;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const height = rgba.length / 4 / width;
  /** Of the box, in percent. */
  const [across, down] = [width, height].map((side, i) => (100 * Math.SQRT2 * side * (i + 1)) / (width + height));
  useEffect(() => {
    ref.current?.getContext('2d')?.putImageData(new ImageData(rgba, width, height), 0, 0);
  }, [rgba, width, height]);
  return (
    <div aria-hidden className="relative aspect-[2/1] w-full overflow-hidden drop-shadow-[0_3px_0_var(--color-rim)]">
      <canvas
        ref={ref}
        width={width}
        height={height}
        className="absolute"
        style={{
          left: `${50 - across / 2}%`,
          top: `${50 - down / 2}%`,
          width: `${across}%`,
          height: `${down}%`,
          maxWidth: 'none',
          transform: 'scaleY(0.5) rotate(45deg)',
        }}
      />
    </div>
  );
}
