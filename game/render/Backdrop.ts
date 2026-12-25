/**
 * What lies behind the map: a soft gradient from the horizon to the foot of the window, and on it the shadow of the map.
 *
 * One quad over the window with a shader of its own. The gradient stands still while the map moves, the shadow goes with the map.
 * Over so many pixels either would show steps of colour at night: noise as fine as a step hides them, which a
 * stretched picture could not have.
 */

import { GlProgram, Mesh, MeshGeometry, Shader, UniformGroup, type Container } from 'pixi.js';
import type { View } from './life/carTraffic';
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
uniform vec4 uView;
void main() {
  vDown = aPosition.y;
  vec2 at = (mix(uView.xy, uView.zw, aPosition) - vec2(0.0, ${EDGE_DEPTH}.0)) / vec2(${ISO_CONFIG.TILE_WIDTH}.0, ${ISO_CONFIG.TILE_HEIGHT}.0);
  vTile = vec2(at.y + at.x, at.y - at.x);
  gl_Position = vec4(aPosition.x * 2.0 - 1.0, 1.0 - aPosition.y * 2.0, 0.0, 1.0);
}`;

/** The squares meet in the middle without an edge that the eye would find. */
const FRAGMENT = `precision highp float;
in float vDown;
in vec2 vTile;
out vec4 finalColor;
uniform vec3 uTop;
uniform vec3 uMiddle;
uniform vec3 uFoot;
uniform vec3 uShadow;
uniform vec2 uMap;
void main() {
  vec2 far = max(1.0 - 2.0 * vec2(vDown, 1.0 - vDown), 0.0);
  vec3 color = uMiddle + (uTop - uMiddle) * far.x * far.x + (uFoot - uMiddle) * far.y * far.y;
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
    uMiddle: { value: new Float32Array(3), type: 'vec3<f32>' },
    uFoot: { value: new Float32Array(3), type: 'vec3<f32>' },
    uShadow: { value: new Float32Array(3), type: 'vec3<f32>' },
  });
  private readonly mesh: Mesh<MeshGeometry, Shader>;

  /** `parent` may have any place and scale: the quad always covers the window. */
  constructor(parent: Container) {
    const geometry = new MeshGeometry({ positions: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), indices: new Uint32Array([0, 1, 2, 0, 2, 3]) });
    const shader = new Shader({ glProgram: GlProgram.from({ name: 'backdrop', vertex: VERTEX, fragment: FRAGMENT }), resources: { backdrop: this.colors } });
    this.mesh = parent.addChild(new Mesh({ geometry, shader }));
  }

  /** `colorOf`: what a data view makes of each colour. */
  showLight({ top, middle, foot, shadow }: BackdropLight, colorOf = (color: number) => color): void {
    const { uniforms } = this.colors;
    [uniforms.uTop, uniforms.uMiddle, uniforms.uFoot, uniforms.uShadow] = [top, middle, foot, shadow].map((color) => channels(colorOf(color)));
  }

  /** `width` and `height` of the map in tiles, as it is turned. */
  render({ left, top, right, bottom }: View, width: number, height: number): void {
    this.colors.uniforms.uView.set([left, top, right, bottom]);
    this.colors.uniforms.uMap.set([width, height]);
  }

  destroy(): void {
    this.mesh.geometry.destroy(true);
    this.mesh.shader?.destroy();
    this.mesh.destroy();
  }
}
