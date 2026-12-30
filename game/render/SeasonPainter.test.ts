import { afterEach, expect, it, vi } from 'vitest';
import type { DecorationRenderer } from './DecorationRenderer';
import type { GridRenderer } from './GridRenderer';
import type { MapEdgeRenderer } from './MapEdgeRenderer';
import type { SeasonNow } from './visuals/style/seasons';

/** A canvas of one colour: that of the last picture drawn on it, multiplied by each fill. */
class Canvas {
  static all: Canvas[] = [];
  width = 64;
  height = 64;
  color = [0, 0, 0];
  fillStyle = '';
  readonly canvas = this;
  constructor() { Canvas.all.push(this); }
  getContext() { return this; }
  private readonly listeners = new Map<string, () => void>();
  addEventListener(type: string, listener: () => void): void { this.listeners.set(type, listener); }
  dispatch(type: string): void { this.listeners.get(type)?.(); }
  drawImage({ color }: { color: number[] }): void { this.color = color; }
  fillRect(): void {
    this.color = this.color.map((c, i) => Math.round((c * parseInt(this.fillStyle.slice(1 + 2 * i, 3 + 2 * i), 16)) / 255));
  }
  getImageData() { return { data: Uint8ClampedArray.from({ length: this.width * this.height * 4 }, (_, i) => this.color[i % 4] ?? 255) }; }
  putImageData({ data }: { data: Uint8ClampedArray }): void { this.color = [...data.subarray(0, 3)]; }
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.resetModules();
});

/** The modules of the ground with pictures of one colour each; one without a colour does not load. */
async function loadGround(colorOf: (src: string) => number[] | null) {
  vi.stubGlobal('window', {});
  vi.stubGlobal('document', { createElement: () => new Canvas() });
  vi.stubGlobal('ImageData', class { constructor(readonly data: Uint8ClampedArray) {} });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  Canvas.all = [];
  // The textures live in modules, for as long as the page.
  vi.resetModules();
  const { Assets, Texture, TextureSource } = await import('pixi.js');
  vi.spyOn(Assets, 'load').mockImplementation((async ({ src }: { src: string }) => {
    const color = colorOf(src);
    if (!color) throw new Error('blocked');
    return new Texture({ source: new TextureSource({ resource: { color }, width: 64, height: 64 }) });
  }) as never);
  const faces = await import('./visuals/polygon/faceTexture');
  const { loadSeason } = await import('./visuals/polygon/seasonPictures');
  const { SeasonPainter } = await import('./SeasonPainter');
  const daylight = await import('./visuals/style/daylight');
  await Promise.all([faces.preloadFaceTextures(), loadSeason('spring')]);
  const other = { showSeason: () => {} };
  const shown = (get: () => InstanceType<typeof Texture> | null) => (get()!.source.resource as { color: number[] }).color;
  return {
    ...faces, ...daylight,
    plot: () => shown(faces.getPlotTexture), grass: () => shown(faces.getGrassTexture), water: () => shown(faces.getWaterTexture),
    newPainter: () => new SeasonPainter(other as unknown as DecorationRenderer, other as unknown as MapEdgeRenderer, other as unknown as GridRenderer),
  };
}

const [DAY, SPRING] = [[180, 180, 180], [170, 200, 90]];
const isGround = (src: string) => /\/textures\/(plot|grass|water)\.png$/.test(src);

it.each([false, true])('leaves an empty zone as it is by day after a night, also if the pictures of the opening season did not load: %s', async (isBlocked) => {
  const { NOON, daylightAt, showOwnLights, plot, grass, newPainter } = await loadGround((src) => (isGround(src) ? DAY : src.includes('/spring/') && !isBlocked ? SPRING : null));
  const spring: SeasonNow = { from: 'spring', to: 'spring', t: 0 };
  for (let visit = 0; visit < 2; visit++) {
    const painter = newPainter();
    painter.show(spring, true);
    expect(grass()).toEqual(isBlocked ? DAY : SPRING);
    showOwnLights(daylightAt(23));
    expect(plot()).not.toEqual(DAY);
    painter.destroy();
    showOwnLights(NOON);
    expect([plot(), grass()]).toEqual([DAY, DAY]);
  }
});

it('paints its pictures again after such a reset while the menu stands, where no map can ask for it', async () => {
  const { showWaterFrame, water } = await loadGround((src) => (isGround(src) ? DAY : null));
  for (const canvas of Canvas.all) canvas.color = [0, 0, 0];
  for (const canvas of Canvas.all) canvas.dispatch('contextrestored');
  showWaterFrame(2);
  expect(water()).not.toEqual([0, 0, 0]);
});

it('paints water, empty zones and the ground again after a reset of the graphics process, which empties every canvas', async () => {
  const { daylightAt, showOwnLights, showWaterFrame, repaintPictures, plot, grass, water, newPainter } = await loadGround((src) => (isGround(src) ? DAY : src.includes('/spring/') ? SPRING : null));
  const painter = newPainter();
  const passage: SeasonNow = { from: 'spring', to: 'summer', t: 0.5 };
  for (const hour of [12, 23]) {
    painter.show(passage, true);
    showOwnLights(daylightAt(hour));
    showWaterFrame(1);
    const before = [plot(), grass(), water()];
    for (const canvas of Canvas.all) canvas.color = [0, 0, 0];
    expect([grass(), water()]).toEqual([[0, 0, 0], [0, 0, 0]]);
    // As PixiApp does.
    repaintPictures();
    painter.repaint();
    painter.show(passage, true);
    showOwnLights(daylightAt(hour));
    expect([plot(), grass(), water()]).toEqual(before);
    // The other steps of the swell too.
    showWaterFrame(2);
    expect(water()).not.toEqual([0, 0, 0]);
  }
});
