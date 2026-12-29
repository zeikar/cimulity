/**
 * The city seen from afar: over the roofs lies a light that is warm on homes, dull on plants and bright on downtown, and at night
 * a glow on the ground of downtown and of the busy streets. Two meshes over the land with one picture of a pixel for each tile. Zoom,
 * hour and snow are numbers for the card, so only a change of the city paints that picture again, and the old one passes into it.
 */

import { BufferImageSource, Geometry, GlProgram, Mesh, Shader, Texture, UniformGroup, type Container } from 'pixi.js';
import type { CityView } from './cityView';
import { districtPixels, passing } from './districtPixels';
import { landMesh } from './StreetGlow';
import { lowSun, type Daylight } from './visuals/style/daylight';

const VERTEX = `
in vec2 aPosition;
in vec2 aUV;
out vec2 vTile;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
void main() {
  vTile = aUV;
  gl_Position = vec4((uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
}`;

const HEAD = `precision highp float;
in vec2 vTile;
out vec4 finalColor;
uniform sampler2D uBefore;
uniform sampler2D uCity;
uniform vec2 uTile;
uniform float uPassed;
uniform float uFar;
uniform float uNight;
uniform float uLow;
uniform float uSnow;
vec4 cityAt(vec2 tile) { return mix(texture(uBefore, tile), texture(uCity, tile), uPassed); }
`;

/** Multiplied with what is below: at half the cover a colour of one half leaves it as it is, and a lighter one brightens it. */
const LIGHT = `${HEAD}
void main() {
  vec4 city = cityAt(vTile);
  // A tower covers the land behind it, so the light of its own land reaches so many tiles back.
  city.b = max(city.b, cityAt(vTile + 1.5 * uTile).b);
  vec3 light = mix(vec3(1.0), mix(mix(vec3(1.04, 0.96, 0.84), vec3(1.01, 0.98, 0.93), uSnow), vec3(0.93, 0.85, 0.84), uNight), city.r);
  light = mix(light, mix(vec3(0.93, 0.83, 0.77), vec3(0.78, 0.74, 0.82), uNight), city.g);
  // Less green, or lawns would be loud. Snow is nearly white already, and by a low sun all walls are golden.
  vec3 day = mix(mix(vec3(1.14, 1.11, 1.15), vec3(1.08, 1.12, 1.14), uLow), vec3(1.04), uSnow);
  light = mix(light, mix(day, vec3(1.30, 1.18, 1.10), uNight), mix(city.b, min(city.b, city.a), uNight));
  // A tower at the back stands before the sky, where no light lies: at the edge of the map it has to be plain.
  light = 1.0 + (light - 1.0) * uFar * smoothstep(0.0, 0.05, min(vTile.x, vTile.y));
  finalColor = vec4(light - 0.5, 0.5);
}`;

/** It covers a part of the ground too: added to violet asphalt alone, amber would be pink. */
const GLOW = `${HEAD}
void main() {
  finalColor = vec4(0.36, 0.215, 0.10, 0.45) * cityAt(vTile).a * uNight * min(1.0, uFar);
}`;

/** Seconds in which the light of one city passes into that of the next: a new tower changes it in quarters where nothing was built. */
const PASSING = 1.5;

export class DistrictLight {
  private readonly light = new UniformGroup({
    uTile: { value: [0, 0], type: 'vec2<f32>' },
    ...Object.fromEntries(['uPassed', 'uFar', 'uNight', 'uLow', 'uSnow'].map((name) => [name, { value: 0, type: 'f32' as const }])),
  });
  private meshes: Mesh<Geometry, Shader>[] = [];
  /** What the city was like and what it is like. */
  private textures: Texture<BufferImageSource>[] = [];
  private passed = 1;
  private city: CityView | null = null;
  private drawnFor = '';
  private laidFor = -1;

  /** `ground` below all that is built, `above` over it. */
  constructor(private readonly ground: Container, private readonly above: Container) {}

  /** `revision` of the city, `far` as `farAt` says it, `snow` 0..1, and the seconds since the last frame. */
  render(city: CityView, revision: number, far: number, daylight: Daylight, snow: number, seconds: number): void {
    this.passed = Math.min(1, this.passed + seconds / PASSING);
    const drawnFor = `${revision} ${city.getTerrainRevision()}`;
    if (far > 0 && drawnFor !== this.drawnFor) {
      this.drawnFor = drawnFor;
      this.paint(city);
    }
    Object.assign(this.light.uniforms, { uTile: [1 / city.getMap().getWidth(), 1 / city.getMap().getHeight()], uPassed: this.passed, uFar: far, uNight: daylight.street, uLow: lowSun(daylight), uSnow: snow });
    this.meshes.forEach((mesh, i) => { mesh.visible = far > 0 && (i === 0 || daylight.street > 0); });
  }

  private paint(city: CityView): void {
    const [width, height] = [city.getMap().getWidth(), city.getMap().getHeight()];
    const now = districtPixels(city);
    const [before, after] = this.textures.map(({ source }) => source.resource as Uint8Array);
    // After a turn of the map the old picture lies on other tiles.
    const pictures = [city === this.city ? passing(before, after, this.passed) : now, now];
    this.passed = city === this.city ? 0 : 1;
    this.city = city;
    // Unlike StreetGlow not at every change of the city: that a new bridge lies above its water does not show in so soft a light.
    const isLaid = this.laidFor === city.getTerrainRevision();
    this.laidFor = city.getTerrainRevision();
    if (this.textures.length > 0) {
      this.textures.forEach(({ source }, i) => {
        source.resource = pictures[i];
        // Seen from the next side, a map that is longer than it is wide changes places.
        source.resize(width, height);
        source.update();
      });
      if (!isLaid) {
        const [{ geometry }, { positions, uvs, indices }] = [this.meshes[0], landMesh(city, width, height)];
        geometry.getBuffer('aPosition').data = positions;
        geometry.getBuffer('aUV').data = uvs;
        geometry.indexBuffer.data = indices;
      }
      return;
    }
    const { positions, uvs, indices } = landMesh(city, width, height);
    this.textures = pictures.map((resource) => new Texture({ source: new BufferImageSource({ resource, width, height, alphaMode: 'no-premultiply-alpha', scaleMode: 'linear' }) }));
    const [uBefore, uCity] = this.textures.map(({ source }) => source);
    const geometry = new Geometry({ attributes: { aPosition: { buffer: positions, format: 'float32x2' }, aUV: { buffer: uvs, format: 'float32x2' } }, indexBuffer: indices });
    this.meshes = ([['district-light', LIGHT, this.above], ['district-glow', GLOW, this.ground]] as const).map(([name, fragment, parent]) =>
      parent.addChild(new Mesh({ geometry, shader: new Shader({ glProgram: GlProgram.from({ name, vertex: VERTEX, fragment }), resources: { light: this.light, uBefore, uCity } }) })));
    this.meshes[0].blendMode = 'multiply';
  }

  destroy(): void {
    const geometry = this.meshes[0]?.geometry;
    for (const mesh of this.meshes) {
      mesh.shader?.destroy();
      mesh.destroy();
    }
    geometry?.destroy(true);
    for (const texture of this.textures) texture.destroy(true);
  }
}
