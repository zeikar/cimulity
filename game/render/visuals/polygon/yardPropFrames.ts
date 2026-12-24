/** Written by scripts/yardProps.mjs, not by hand: where each thing is in public/textures/yard-props.png. */

/** Pixels of the picture per world px. */
export const PROP_SCALE = 4;

/** Left, top, width and height in the picture, and from the thing's place on the ground to its left and top edge. In pixels of the picture. */
export const PROP_FRAMES = {
  'hedge-x': [16, 97, 81, 61, -5, -16],
  'hedge-short-x': [16, 174, 57, 49, -5, -16],
  'trough-x': [16, 16, 91, 65, -45, -40],
  'hedge-y': [113, 97, 79, 61, -69, -16],
  'hedge-short-y': [89, 174, 55, 49, -45, -16],
  'trough-y': [123, 16, 90, 65, -44, -40],
} as const satisfies Record<string, readonly [number, number, number, number, number, number]>;

export type Prop = keyof typeof PROP_FRAMES;
