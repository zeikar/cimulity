/**
 * The pictures of all that stands on the ground, in the light of the day, on one sheet that the card paints again when the light
 * changes. A tint on every tree instead would send the points of the whole city to the card.
 */

import { Container, Rectangle, RenderTexture, Sprite, Texture, type Renderer } from 'pixi.js';
import { mixColor, times, type Daylight } from './visuals/style/daylight';

/** World px for each picture. In picture px it can be halved four times, so the smaller copies of the sheet are those of the files. */
const PLACE = 80;
const COLUMNS = 7;
/** Picture px per world px, as in the files. */
const RESOLUTION = 3;

type Light = 'ground' | 'stone' | 'crown' | 'lamp' | 'glow' | 'fir' | 'fir-glow';

export class LitPictures<Name extends string> {
  private readonly sheet: RenderTexture;
  private readonly all = new Container();
  private readonly sprites: { sprite: Sprite; light: Light }[] = [];
  private readonly pictures = new Map<Name, Texture>();
  /** The sprites of each picture: the season that goes, and once a passage began the one that comes. */
  private readonly places = new Map<Name, { below: Sprite; light: Light; above?: Sprite }>();
  /** Lights on the firs, and blossom on the crowns, 0..1. */
  private firs = 0;
  private blossom = 0;

  /**
   * `light`: that of the ground, that of stones, that of the ground until the street lamps are on, or only there with them. `crown`: blossom has the
   * light of what is built, or it would be blue at night. `fir`: only there in winter, and its glow only with the street lamps too.
   */
  constructor(private readonly renderer: Renderer, list: readonly { name: Name; texture: Texture; light: Light }[]) {
    this.sheet = RenderTexture.create({
      width: COLUMNS * PLACE, height: Math.ceil(list.length / COLUMNS) * PLACE, resolution: RESOLUTION, scaleMode: 'linear', autoGenerateMipmaps: true, maxAnisotropy: 4, autoGarbageCollect: false,
    });
    list.forEach(({ name, texture, light }, i) => {
      const [x, y] = [(i % COLUMNS) * PLACE, Math.floor(i / COLUMNS) * PLACE];
      const sprite = new Sprite({ texture, x, y });
      this.all.addChild(sprite);
      this.sprites.push({ sprite, light });
      this.places.set(name, { below: sprite, light });
      this.pictures.set(name, new Texture({ source: this.sheet.source, frame: new Rectangle(x, y, texture.width, texture.height) }));
    });
  }

  get(name: Name): Texture | null {
    return this.pictures.get(name) ?? null;
  }

  /** Call it only when one of the two or the season changes: it paints the sheet and all its smaller copies. */
  show({ ground, built, stone, street }: Pick<Daylight, 'ground' | 'built' | 'stone' | 'street'>): void {
    const crowns = mixColor(ground, built, this.blossom);
    for (const { sprite, light } of this.sprites) {
      if (light === 'glow') sprite.alpha = street;
      else if (light === 'fir') sprite.alpha = this.firs;
      else if (light === 'fir-glow') sprite.alpha = street * this.firs;
      else sprite.tint = light === 'crown' ? crowns : light === 'stone' ? times(ground, stone) : light === 'lamp' && street > 0.5 ? 0xffffff : ground;
    }
    this.renderer.render({ container: this.all, target: this.sheet, clear: true, clearColor: [0, 0, 0, 0] });
    this.sheet.source.updateMipmaps();
  }

  /** One picture goes while the other comes. Only the next `show` paints it. */
  cross(name: Name, from: Texture, to: Texture, t: number): void {
    const place = this.places.get(name);
    // Its summer file did not load.
    if (!place) return;
    place.below.texture = from;
    place.below.alpha = Math.min(1, 2 - 2 * t);
    if (t > 0 && !place.above) {
      place.above = new Sprite({ x: place.below.x, y: place.below.y });
      this.all.addChild(place.above);
      this.sprites.push({ sprite: place.above, light: place.light });
    }
    if (!place.above) return;
    place.above.texture = to;
    place.above.alpha = Math.min(1, 2 * t);
  }

  showBlossom(share: number): void {
    this.blossom = share;
  }

  lightFirs(picture: Texture, share: number): void {
    for (const { sprite, light } of this.sprites) if (light === 'fir') sprite.texture = picture;
    this.firs = share;
  }

  destroy(): void {
    this.all.destroy({ children: true });
    for (const picture of this.pictures.values()) picture.destroy();
    this.sheet.destroy(true);
  }
}
