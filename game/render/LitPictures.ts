/**
 * The pictures of all that stands on the ground, in the light of the day, on one sheet that the card paints again when the light
 * changes. A tint on every tree instead would send the points of the whole city to the card.
 */

import { Container, Rectangle, RenderTexture, Sprite, Texture, type Renderer } from 'pixi.js';
import type { Daylight } from './visuals/style/daylight';

/** World px for each picture. In picture px it can be halved four times, so the smaller copies of the sheet are those of the files. */
const PLACE = 80;
const COLUMNS = 7;
/** Picture px per world px, as in the files. */
const RESOLUTION = 3;

type Light = 'ground' | 'lamp' | 'glow';

export class LitPictures<Name extends string> {
  private readonly sheet: RenderTexture;
  private readonly all = new Container();
  private readonly sprites: { sprite: Sprite; light: Light }[] = [];
  private readonly pictures = new Map<Name, Texture>();

  /** `light`: that of the ground, that of the ground until the street lamps are on, or only there with them. */
  constructor(private readonly renderer: Renderer, list: readonly { name: Name; texture: Texture; light: Light }[]) {
    this.sheet = RenderTexture.create({
      width: COLUMNS * PLACE, height: Math.ceil(list.length / COLUMNS) * PLACE, resolution: RESOLUTION, scaleMode: 'linear', autoGenerateMipmaps: true, maxAnisotropy: 4, autoGarbageCollect: false,
    });
    list.forEach(({ name, texture, light }, i) => {
      const [x, y] = [(i % COLUMNS) * PLACE, Math.floor(i / COLUMNS) * PLACE];
      const sprite = new Sprite({ texture, x, y });
      this.all.addChild(sprite);
      this.sprites.push({ sprite, light });
      this.pictures.set(name, new Texture({ source: this.sheet.source, frame: new Rectangle(x, y, texture.width, texture.height) }));
    });
  }

  get(name: Name): Texture | null {
    return this.pictures.get(name) ?? null;
  }

  /** Call it only when one of the two changes: it paints the sheet and all its smaller copies. */
  show({ ground, street }: Pick<Daylight, 'ground' | 'street'>): void {
    for (const { sprite, light } of this.sprites) {
      if (light === 'glow') sprite.alpha = street;
      else sprite.tint = light === 'lamp' && street > 0.5 ? 0xffffff : ground;
    }
    this.renderer.render({ container: this.all, target: this.sheet, clear: true, clearColor: [0, 0, 0, 0] });
    this.sheet.source.updateMipmaps();
  }

  destroy(): void {
    this.all.destroy({ children: true });
    for (const picture of this.pictures.values()) picture.destroy();
    this.sheet.destroy(true);
  }
}
