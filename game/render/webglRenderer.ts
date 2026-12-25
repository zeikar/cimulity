/** Alone in a file, so that `preload.ts` can import it before there is a map: Pixi itself does only when it makes a renderer. The bundler gives both the same scripts. */
export { WebGLRenderer } from 'pixi.js';
