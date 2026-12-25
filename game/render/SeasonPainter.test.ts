import { afterEach, expect, it, vi } from 'vitest';
import type { DecorationRenderer } from './DecorationRenderer';
import type { GridRenderer } from './GridRenderer';
import type { MapEdgeRenderer } from './MapEdgeRenderer';
import type { SeasonNow } from './visuals/style/seasons';

/** A canvas of one colour: that of the last picture drawn on it, multiplied by each fill. */
class Canvas {
  width = 64;
  height = 64;
  color = [0, 0, 0];
  fillStyle = '';
  readonly canvas = this;
  getContext() { return this; }
  drawImage({ color }: { color: number[] }): void { this.color = color; }
  fillRect(): void {
    this.color = this.color.map((c, i) => Math.round((c * parseInt(this.fillStyle.slice(1 + 2 * i, 3 + 2 * i), 16)) / 255));
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.resetModules();
});

it.each([false, true])('leaves rock as it is by day after a night, also if the pictures of the opening season did not load: %s', async (isBlocked) => {
  vi.stubGlobal('window', {});
  vi.stubGlobal('document', { createElement: () => new Canvas() });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  // The textures live in modules, for as long as the page.
  vi.resetModules();
  const { Assets, Texture, TextureSource } = await import('pixi.js');
  const [DAY, SPRING] = [[180, 180, 180], [170, 200, 90]];
  vi.spyOn(Assets, 'load').mockImplementation((async ({ src }: { src: string }) => {
    const color = /\/textures\/(rock|grass)\.png$/.test(src) ? DAY : src.includes('/spring/') && !isBlocked ? SPRING : null;
    if (!color) throw new Error('blocked');
    return new Texture({ source: new TextureSource({ resource: { color }, width: 64, height: 64 }) });
  }) as never);
  const { getGrassTexture, getRockTexture, preloadFaceTextures, showOwnLights } = await import('./visuals/polygon/faceTexture');
  const { loadSeason } = await import('./visuals/polygon/seasonPictures');
  const { SeasonPainter } = await import('./SeasonPainter');
  const { NOON, daylightAt } = await import('./visuals/style/daylight');
  await Promise.all([preloadFaceTextures(), loadSeason('spring')]);
  const rock = () => (getRockTexture()!.source.resource as { color: number[] }).color;
  const grass = () => (getGrassTexture()!.source.resource as { color: number[] }).color;
  const other = { showSeason: () => {} };
  const spring: SeasonNow = { from: 'spring', to: 'spring', t: 0 };
  for (let visit = 0; visit < 2; visit++) {
    const painter = new SeasonPainter(other as unknown as DecorationRenderer, other as unknown as MapEdgeRenderer, other as unknown as GridRenderer);
    painter.show(spring, true);
    expect(grass()).toEqual(isBlocked ? DAY : SPRING);
    showOwnLights(daylightAt(23));
    expect(rock()).not.toEqual(DAY);
    painter.destroy();
    showOwnLights(NOON);
    expect([rock(), grass()]).toEqual([DAY, DAY]);
  }
});
