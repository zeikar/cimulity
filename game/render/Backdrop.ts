/**
 * What lies behind the map: a soft gradient from the horizon to the foot of the window, on it stars or clouds, and the shadow of the map.
 *
 * One quad over the window with a shader of its own. The gradient stands still while the map moves, the shadow goes with the map, and
 * the clouds follow a little behind it. Over so many pixels the gradient and the shadow would show steps of colour at night: noise as
 * fine as a step hides them, which a stretched picture could not have.
 */

import { Geometry, GlProgram, Mesh, Shader, UniformGroup, type Container } from 'pixi.js';
import type { View } from './life/carTraffic';
import { cloudField } from './cloudField';
import { EDGE_DEPTH } from './mapEdge';
import { ISO_CONFIG } from './IsoTransform';
import type { BackdropLight } from './visuals/style/daylight';

/**
 * The shadow begins and ends in as many tiles from the two edges behind and the two in front. Almost none of it is seen behind the
 * map, or the map would have a dark halo instead of resting on something.
 */
const [BEHIND, FRONT] = [[-4, 8], [-2, 18]];

/** `uView`: the window in world px, left, top, right and bottom. `vTile`: a place on the level of the lower edge of the map. */
const VERTEX = `
in vec2 aPosition;
out float vDown;
out vec2 vTile;
out vec2 vAt;
out vec2 vCloud;
uniform vec4 uView;
uniform vec4 uClouds;
uniform vec4 uSky;
void main() {
  vDown = aPosition.y;
  vAt = aPosition;
  vec2 at = (mix(uView.xy, uView.zw, aPosition) - vec2(0.0, ${EDGE_DEPTH}.0)) / vec2(${ISO_CONFIG.TILE_WIDTH}.0, ${ISO_CONFIG.TILE_HEIGHT}.0);
  vTile = vec2(at.y + at.x, at.y - at.x);
  vCloud = uClouds.xy + (aPosition - 0.5) * uSky.yz / uClouds.zw;
  gl_Position = vec4(aPosition.x * 2.0 - 1.0, 1.0 - aPosition.y * 2.0, 0.0, 1.0);
}`;

/** The squares meet in the middle without an edge that the eye would find. */
const FRAGMENT = `precision highp float;
in float vDown;
in vec2 vTile;
in vec2 vAt;
in vec2 vCloud;
out vec4 finalColor;
uniform vec3 uTop;
uniform vec3 uUpper;
uniform vec3 uMiddle;
uniform vec3 uFoot;
uniform vec3 uShadow;
uniform vec2 uMap;
uniform vec4 uGlow;
uniform vec4 uSky;
uniform vec4 uClouds;
uniform vec3 uWind;
uniform vec3 uCloud;
uniform vec3 uCloudShade;
uniform vec3 uCloudLine;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

/** More than one square in four has a star. They stand still, as the sky does. */
float star(vec2 at) {
  vec2 cell = floor(at / 46.0);
  float roll = hash(cell);
  vec2 place = (cell + 0.2 + 0.6 * vec2(hash(cell + 7.0), hash(cell + 13.0))) * 46.0;
  float size = 0.7 + 1.1 * hash(cell + 29.0);
  return step(0.72, roll) * (0.35 + 0.65 * hash(cell + 3.0)) * (1.0 - smoothstep(size * 0.5, size * 1.5, length(at - place)));
}

/** The nearer of two shapes; between them, no deeper than 'soft' px, the corner is rounded. */
float join(float a, float b, float soft) {
  float near = max(soft - abs(a - b), 0.0) / soft;
  return min(a, b) - near * near * soft * 0.25;
}

/** Colour of the cloud here, and how much of the sky it covers: puffs in a row on a level foot, the largest near the middle. */
vec4 cloud() {
  if (uWind.z == 0.0) return vec4(0.0);
  float soft = 0.5 / uSky.w;
  float row = floor(vCloud.y);
  vec2 place = vec2(vCloud.x + hash(vec2(row, 5.0)) - uWind.x * (0.8 + 0.4 * hash(vec2(row, 11.0))), vCloud.y);
  vec2 cell = floor(place);
  float roll = hash(cell) - 0.55;
  float cover = uWind.z * (roll < 0.0 ? 1.0 : clamp((0.5 * uWind.y - roll) / 0.05, 0.0, 1.0));
  if (cover == 0.0) return vec4(0.0);
  bool large = hash(cell + 17.0) < 0.5;
  float wide = (large ? 0.27 : 0.15) * (0.9 + 0.2 * hash(cell + 23.0)) * uClouds.z;
  float puffs = large ? 6.0 : 5.0;
  // So that all of it is in the cell.
  vec2 room = vec2(0.5 - wide * 1.46 / uClouds.z, large ? 0.42 : 0.58);
  vec2 foot = vec2(0.5 + room.x * (2.0 * hash(cell + 31.0) - 1.0), 0.97 - room.y * hash(cell + 37.0)) * uClouds.zw;
  vec2 at = (fract(place) * uClouds.zw - foot) * vec2(1.0, -1.0);
  if (at.y < -1.0 || at.y > 1.2 * wide || abs(at.x) > 1.5 * wide) return vec4(0.0);
  float top = 0.9 * (hash(cell + 41.0) - 0.5);
  float body = 1e5;
  float light = 1e5;
  for (float i = 0.0; i < 6.0; i++) {
    if (i == puffs) break;
    float along = i / (puffs - 1.0) * 2.0 - 1.0;
    bool last = abs(along) == 1.0;
    float near = (along - top) / 0.5;
    float size = wide * (last ? 0.28 : mix(0.38, large ? 0.48 : 0.56, exp(-near * near))) * (0.88 + 0.26 * hash(cell + 43.0 + i));
    // Those at the ends lie on the foot, the others reach below it, where they are cut.
    vec2 middle = vec2((along + 0.1 * (hash(cell + 53.0 + i) - 0.5)) * wide, size * (last ? 1.0 : 0.72));
    body = join(body, length(at - middle) - size, 0.04 * wide);
    light = join(light, length(at - middle - vec2(0.12, 0.3) * size) - 0.84 * size, 0.16 * wide);
    if (!last) continue;
    // From the end to beyond the middle nothing is open above the foot.
    vec2 slab = abs(at - vec2(middle.x * 0.4, size * 0.5)) - vec2(abs(middle.x) * 0.6, size * 0.5);
    body = min(body, max(slab.x, slab.y));
  }
  body = max(body, -at.y);
  float line = 0.6 + 0.0014 * uClouds.z;
  vec3 color = mix(uCloud, uCloudShade, smoothstep(-soft, soft, light));
  color = mix(color, uCloudLine, smoothstep(-line - soft, -line + soft, body));
  // What rain and snow fall from is greyer.
  return vec4(color * (1.0 - 0.08 * uWind.y), cover * (1.0 - smoothstep(-soft, soft, body)));
}

void main() {
  vec2 far = max(1.0 - 2.0 * vec2(vDown, 1.0 - vDown), 0.0);
  // A curve from the middle to the top that leans towards the colour between them.
  vec3 above = mix(mix(uMiddle, uUpper, far.x), mix(uUpper, uTop, far.x), far.x);
  vec3 color = above + (uFoot - uMiddle) * far.y * far.y;
  // Wide along the horizon and brightest where the sun is: to the right, where the light walls look.
  float along = (vAt.x - 0.8) * 1.1;
  float low = vDown * vDown;
  color = mix(color, uGlow.rgb, uGlow.a * (0.62 * exp(-6.0 * low) * exp(-0.9 * along * along) + 0.38 * exp(-9.0 * (along * along + 1.6 * low))));
  vec4 clouds = cloud();
  color = mix(color, clouds.rgb, clouds.a);
  float shine = star(vAt * uSky.yz);
  // Through a cloud only the brightest are seen.
  color += vec3(0.95, 0.95, 0.85) * uSky.x * (clouds.a > 0.0 ? shine * shine : shine) * (1.0 - smoothstep(0.35, 0.85, vDown));
  vec2 behind = smoothstep(${BEHIND[0]}.0, ${BEHIND[1]}.0, vTile);
  vec2 front = 1.0 - smoothstep(${FRONT[0]}.0, ${FRONT[1]}.0, vTile - uMap);
  float shadow = behind.x * behind.y * front.x * front.y;
  color *= mix(vec3(1.0), uShadow, shadow * sqrt(shadow));
  float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  finalColor = vec4(color + (noise - 0.5) / 255.0, 1.0);
}`;

const channels = (color: number) => Float32Array.from([16, 8, 0], (shift) => ((color >> shift) & 255) / 255);

export class Backdrop {
  private readonly colors = new UniformGroup({
    // Far from the map, until it is drawn: no shadow lies there without it.
    uView: { value: new Float32Array(4).fill(1e5), type: 'vec4<f32>' },
    uMap: { value: new Float32Array(2), type: 'vec2<f32>' },
    uTop: { value: new Float32Array(3), type: 'vec3<f32>' },
    uUpper: { value: new Float32Array(3), type: 'vec3<f32>' },
    uMiddle: { value: new Float32Array(3), type: 'vec3<f32>' },
    uFoot: { value: new Float32Array(3), type: 'vec3<f32>' },
    uShadow: { value: new Float32Array(3), type: 'vec3<f32>' },
    /** Colour and strength. */
    uGlow: { value: new Float32Array(4), type: 'vec4<f32>' },
    /** Strength of the stars, the size of the window in px, and how many pixels of the screen are in one px. */
    uSky: { value: new Float32Array(4).fill(1), type: 'vec4<f32>' },
    /** The place of the middle of the window in the grid of the clouds, and the size of a cell in px. */
    uClouds: { value: new Float32Array(4).fill(1), type: 'vec4<f32>' },
    /** Cells that they have drifted, how overcast the sky is, and how much of it each of them covers. */
    uWind: { value: new Float32Array(3), type: 'vec3<f32>' },
    uCloud: { value: new Float32Array(3), type: 'vec3<f32>' },
    uCloudShade: { value: new Float32Array(3), type: 'vec3<f32>' },
    uCloudLine: { value: new Float32Array(3), type: 'vec3<f32>' },
  });
  private readonly mesh: Mesh<Geometry, Shader>;

  /** `parent` may have any place and scale: the quad always covers the window. */
  constructor(parent: Container) {
    const geometry = new Geometry({ attributes: { aPosition: [0, 0, 1, 0, 1, 1, 0, 1] }, indexBuffer: [0, 1, 2, 0, 2, 3] });
    const shader = new Shader({ glProgram: GlProgram.from({ name: 'backdrop', vertex: VERTEX, fragment: FRAGMENT }), resources: { backdrop: this.colors } });
    this.mesh = parent.addChild(new Mesh({ geometry, shader }));
  }

  /** `colorOf`: what a data view makes of each colour. It has no clouds. */
  showLight({ top, upper, middle, foot, shadow, glow, glowing, stars, cloud, cloudShade, cloudLine, cloudy }: BackdropLight, colorOf?: (color: number) => number): void {
    const { uniforms } = this.colors;
    [uniforms.uTop, uniforms.uUpper, uniforms.uMiddle, uniforms.uFoot, uniforms.uShadow, uniforms.uCloud, uniforms.uCloudShade, uniforms.uCloudLine] =
      [top, upper, middle, foot, shadow, cloud, cloudShade, cloudLine].map((color) => channels(colorOf?.(color) ?? color));
    uniforms.uGlow = Float32Array.from([...channels(colorOf?.(glow) ?? glow), glowing]);
    uniforms.uSky[0] = stars;
    uniforms.uWind[2] = colorOf ? 0 : cloudy;
  }

  /** `width` and `height` of the map in tiles, as it is turned. `overcast`: 0..1. `drifted`: how many cells of their grid the clouds have. */
  render(view: View, width: number, height: number, screen: { width: number; height: number }, resolution: number, drifted: number, overcast: number): void {
    const { left, top, right, bottom } = view;
    const field = cloudField(view, screen);
    this.colors.uniforms.uClouds.set([field.middle.x, field.middle.y, field.width, field.height]);
    this.colors.uniforms.uWind.set([drifted, overcast]);
    this.colors.uniforms.uSky.set([screen.width, screen.height, resolution], 1);
    this.colors.uniforms.uView.set([left, top, right, bottom]);
    this.colors.uniforms.uMap.set([width, height]);
  }

  destroy(): void {
    this.mesh.geometry.destroy(true);
    this.mesh.shader?.destroy();
    this.mesh.destroy();
  }
}
