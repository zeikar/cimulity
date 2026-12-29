import { afterEach, expect, it, vi } from 'vitest';
import { Assets, ImageSource, Texture } from 'pixi.js';
import { preloadFaceTextures } from './faceTexture';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('no renderer throws away a ground texture that it has not drawn for a while: the next city paints into it', async () => {
  const sources: ImageSource[] = [];
  vi.stubGlobal('window', {});
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => null }) });
  vi.spyOn(Assets, 'load').mockImplementation(async () => {
    const source = new ImageSource({ resource: { width: 8, height: 8 } as ImageBitmap });
    sources.push(source);
    return new Texture({ source }) as never;
  });
  await preloadFaceTextures();
  expect(sources.length).toBeGreaterThan(20);
  expect(sources.some(({ autoGarbageCollect }) => autoGarbageCollect)).toBe(false);
});
