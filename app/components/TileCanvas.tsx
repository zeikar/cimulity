'use client';

import { useEffect, useRef } from 'react';

/** A picture of a map with one pixel per tile, of whatever size its parent gives it. */
export function TileCanvas({ rgba, width, ...rest }: React.ComponentProps<'canvas'> & {
  rgba: Uint8ClampedArray<ArrayBuffer>;
  /** Tiles from west to east. */
  width: number;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const height = rgba.length / 4 / width;
  useEffect(() => {
    ref.current?.getContext('2d')?.putImageData(new ImageData(rgba, width, height), 0, 0);
  }, [rgba, width, height]);
  return <canvas ref={ref} width={width} height={height} {...rest} />;
}
