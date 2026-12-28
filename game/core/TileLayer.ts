/** One bit per tile, over the tile types: what lies there changes nothing about the tile. It takes any tile, so the rules are for whoever sets one. */
export class TileLayer {
  private readonly tiles: Uint8Array;
  private total = 0;
  private changes = 0;

  constructor(readonly width: number, readonly height: number) {
    this.tiles = new Uint8Array(width * height);
  }

  /** Rises with every change. */
  get revision(): number {
    return this.changes;
  }

  has(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height && this.tiles[y * this.width + x] === 1;
  }

  set(x: number, y: number, on: boolean): void {
    if (this.has(x, y) === on) return;
    this.tiles[y * this.width + x] = on ? 1 : 0;
    this.total += on ? 1 : -1;
    this.changes++;
  }

  count(): number {
    return this.total;
  }

  /** Cell indices (`y * width + x`), ascending. */
  cells(): number[] {
    const cells: number[] = [];
    this.tiles.forEach((on, cell) => {
      if (on === 1) cells.push(cell);
    });
    return cells;
  }

  clear(): void {
    this.tiles.fill(0);
    this.total = 0;
    this.changes++;
  }
}
