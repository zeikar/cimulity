/** Draws a feast over all that is built: a mesh of balloons in the light of the hour, and one of fireworks, which have their own. */

import type { Container, Texture } from 'pixi.js';
import type { World } from '../../core/World';
import type { TileCoord } from '../../types/coordinates';
import { surfaceOf, turnOf, type CityView } from '../cityView';
import { ISO_CONFIG, tileToScreenWithHeight } from '../IsoTransform';
import type { Daylight } from '../visuals/style/daylight';
import type { View } from './carTraffic';
import { FEAST_SECONDS, FEAST_SWATCHES, HEIGHT, LIFE, drawBalloon, drawRocket, launchesOf, placeOf, streetsOf, type Feast, type Launch } from './feast';
import { SwatchMesh, swatchTexture } from './LifeRenderer';

/** Of its own size on the screen, a balloon has at least this much, however far away the city is. */
const LEAST = 0.7;

export class FeastRenderer {
  private readonly texture: Texture = swatchTexture(FEAST_SWATCHES);
  private readonly layers = { balloon: new SwatchMesh(this.texture, FEAST_SWATCHES), rocket: new SwatchMesh(this.texture, FEAST_SWATCHES) };
  /** Those still to come, at first, and those in the air: with the street of core they went up from, or null if the window showed none then. */
  private launches: (Launch & { street?: TileCoord | null })[] = [];
  private streets: TileCoord[] = [];
  private clock = 0;
  private feast: { kind: Feast; began: number } | null = null;
  /** The light that those still to come were chosen for, or null if none are yet. */
  private isDay: boolean | null = null;

  constructor(parent: Container) {
    parent.addChild(this.layers.balloon.mesh, this.layers.rocket.mesh);
  }

  /** Seconds of play since the last feast began, or since the city was opened. */
  get rested(): number {
    return this.clock - (this.feast?.began ?? 0);
  }

  /** Takes the place of the one that runs, unless that would last longer. */
  start(world: World, kind: Feast): void {
    if (this.feast && this.feast.began + FEAST_SECONDS[this.feast.kind] > this.clock + FEAST_SECONDS[kind]) return;
    this.streets = streetsOf(world);
    this.feast = { kind, began: this.clock };
    this.isDay = null;
  }

  /** What is in the air already stays there. */
  private plan({ kind, began }: { kind: Feast; began: number }, isDay: boolean): void {
    const toCome = launchesOf(kind, isDay).map((launch) => ({ ...launch, at: began + launch.at })).filter(({ at }) => at > this.clock);
    this.launches = [...this.launches.filter(({ at }) => at <= this.clock), ...toCome];
    this.isDay = isDay;
  }

  /** `seconds` since the last frame, 0 while the game is paused. While it is not `shown`, it goes on unseen. */
  render(city: CityView, { left, top, right, bottom, zoom }: View, seconds: number, shown: boolean, light: Daylight, isDay: boolean): void {
    const { balloon, rocket } = this.layers;
    for (const { writer } of [balloon, rocket]) writer.begin();
    if (this.feast && this.isDay !== isDay) this.plan(this.feast, isDay);
    this.clock += seconds;
    this.launches = this.launches.filter(({ kind, at }) => this.clock - at < LIFE[kind]);
    if (shown && this.launches.length > 0) {
      const turn = turnOf(city), surface = surfaceOf(city), scale = Math.max(1, LEAST / zoom);
      const middle = (street: TileCoord) => {
        const { x, y } = turn.tile(street);
        const at = tileToScreenWithHeight({ x, y }, surface.getRenderHeight(x, y));
        return { x: at.x, y: at.y + ISO_CONFIG.TILE_HEIGHT / 2 };
      };
      for (const launch of this.launches) {
        const { kind, n, at } = launch, age = this.clock - at;
        if (age < 0) continue;
        if (launch.street === undefined) {
          const places = this.streets.map(middle).map(({ x, y }) => ({ x: (x - left) * zoom, y: (y - top) * zoom }));
          const found = placeOf(n, places, { width: (right - left) * zoom, height: (bottom - top) * zoom }, (scale * zoom * HEIGHT) / 2);
          launch.street = found === null ? null : this.streets[found];
        }
        if (launch.street === null) continue;
        const { x, y } = middle(launch.street);
        if (kind === 'balloon') drawBalloon(balloon.writer, n, age, x, y, scale);
        else drawRocket(rocket.writer, n, age, x, y, scale, light.street);
      }
      balloon.mesh.tint = light.built;
    }
    for (const layer of [balloon, rocket]) layer.upload();
  }

  destroy(): void {
    for (const layer of Object.values(this.layers)) layer.destroy();
    this.texture.destroy(true);
  }
}
