import { useEffect, useRef } from 'react';
import { MITER_LIMIT, OUTLINE_PX } from '@/game/render/buildingPick';
import { sightShapes } from '@/game/render/sightPictures';
import type { Sight } from '@/game/render/sights';
import { mix, type Shape } from '@/game/render/visuals/polygon/buildingKit';
import { OUTLINE_ALPHA, ink } from '@/game/render/visuals/style/tone';

/** Of a sight to come: its lines, and what they enclose from black to white. The class makes both paler, on the paper of every hour. */
const TO_COME = { line: '#5f5048', dark: 0x8f8279, light: 0xe6ded6, px: 2.6, inside: 0.8 } as const;
/** Small things are not drawn larger than on the map at zoom 1.2. */
const MOST = 1.2;

const css = (color: number) => `#${color.toString(16).padStart(6, '0')}`;
/** Shades of one grey, or a pond and its island would be one plain face. */
const greyOf = (color: number) => css(mix(TO_COME.dark, TO_COME.light, ((color >> 16) * 2 + ((color >> 8) & 255) * 5 + (color & 255)) / (8 * 255)));

function trace(ctx: CanvasRenderingContext2D, { points, line }: Shape): void {
  ctx.beginPath();
  for (const { x, y } of points) ctx.lineTo(x, y);
  if (line === undefined) ctx.closePath();
}

function stroke(ctx: CanvasRenderingContext2D, color: string, width: number, alpha = 1): void {
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

function fill(ctx: CanvasRenderingContext2D, color: string, alpha = 1): void {
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.fill();
}

/** As `paintFaces` draws them on the map. */
function paint(ctx: CanvasRenderingContext2D, shapes: readonly Shape[]): void {
  ctx.miterLimit = MITER_LIMIT;
  for (const shape of shapes) {
    const { color, line, outline, alpha } = shape;
    trace(ctx, shape);
    if (line !== undefined) stroke(ctx, css(color), line, alpha);
    else {
      fill(ctx, css(color), alpha);
      if (outline) stroke(ctx, css(ink(color)), OUTLINE_PX, OUTLINE_ALPHA);
    }
  }
}

function paintToCome(ctx: CanvasRenderingContext2D, shapes: readonly Shape[], scale: number): void {
  ctx.lineJoin = 'round';
  for (const shape of shapes) {
    trace(ctx, shape);
    stroke(ctx, TO_COME.line, (shape.line ?? 0) + TO_COME.px / scale);
  }
  for (const shape of shapes) {
    const { line, outline, alpha = 1 } = shape;
    trace(ctx, shape);
    if (line === undefined) fill(ctx, greyOf(shape.color), alpha);
    // Only the lines round a face and between two let the light through.
    if (outline || (line !== undefined && alpha < 1)) stroke(ctx, TO_COME.line, TO_COME.inside / scale, OUTLINE_ALPHA);
    else if (line !== undefined) stroke(ctx, greyOf(shape.color), line);
  }
}

function draw(canvas: HTMLCanvasElement, sight: Sight, isThere: boolean): void {
  const ctx = canvas.getContext('2d')!;
  const shapes = sightShapes(sight, isThere);
  const [width, height] = [canvas.clientWidth, canvas.clientHeight];
  const points = shapes.flatMap((shape) => shape.points);
  const [xs, ys] = [points.map(({ x }) => x), points.map(({ y }) => y)];
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const scale = Math.min((width - 2 * TO_COME.px) / (right - left), (height - 2 * TO_COME.px) / (bottom - top), MOST);
  [canvas.width, canvas.height] = [width * devicePixelRatio, height * devicePixelRatio];
  ctx.scale(devicePixelRatio, devicePixelRatio);
  ctx.translate(width / 2 - ((left + right) / 2) * scale, height - TO_COME.px - bottom * scale);
  ctx.scale(scale, scale);
  if (isThere) paint(ctx, shapes);
  else paintToCome(ctx, shapes, scale);
}

/** Drawn once it scrolls into view, so that the page opens at once on a slow phone too. */
export function SightPicture({ sight, isThere, height }: { sight: Sight; isThere: boolean; height: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const seen = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      seen.disconnect();
      draw(canvas, sight, isThere);
    });
    seen.observe(canvas);
    return () => seen.disconnect();
  }, [sight, isThere]);
  return <canvas ref={ref} aria-hidden className={`w-full object-contain object-bottom ${isThere ? '' : 'opacity-50'}`} style={{ height }} />;
}
