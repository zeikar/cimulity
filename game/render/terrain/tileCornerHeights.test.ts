import { describe, it, expect } from "vitest";
import { Terrain } from "@/game/core/Terrain";
import { heightOn, isGroundHidden, tileCornerHeights } from "./tileCornerHeights";

describe("tileCornerHeights — vertex-smooth direct reads", () => {
  it("maps tile corners directly to shared vertices", () => {
    const terrain = new Terrain(4, 4);
    terrain.unsafeSetVertexHeight(2, 3, 2);
    terrain.unsafeSetVertexHeight(3, 3, 4);
    terrain.unsafeSetVertexHeight(3, 4, 5);
    terrain.unsafeSetVertexHeight(2, 4, 1);

    expect(tileCornerHeights(terrain, 2, 3)).toEqual({
      topH: 2,
      rightH: 4,
      bottomH: 5,
      leftH: 1,
    });
  });

  it("adjacent tiles share identical corner values by reading the same vertices", () => {
    const terrain = new Terrain(4, 4);
    terrain.unsafeSetVertexHeight(2, 1, 6);
    terrain.unsafeSetVertexHeight(2, 2, 3);

    const west = tileCornerHeights(terrain, 1, 1);
    const east = tileCornerHeights(terrain, 2, 1);

    expect(west.rightH).toBe(east.topH);
    expect(west.bottomH).toBe(east.leftH);
  });

  it("raising a single tile's four vertices is visible on that tile", () => {
    const terrain = new Terrain(4, 4);
    for (const [vx, vy] of [[1, 1], [2, 1], [2, 2], [1, 2]] as const) {
      terrain.unsafeSetVertexHeight(vx, vy, 2);
    }

    expect(tileCornerHeights(terrain, 1, 1)).toEqual({
      topH: 2,
      rightH: 2,
      bottomH: 2,
      leftH: 2,
    });
    expect(tileCornerHeights(terrain, 0, 1).rightH).toBe(2);
  });
});

describe("isGroundHidden", () => {
  const POINTS = [0.1, 0.3, 0.5, 0.7, 0.9].flatMap((u) => [0.1, 0.5, 0.9].map((v) => [u, v] as const));
  /** Of 15 points of a tile. */
  const hidden = (height: (x: number, y: number) => number) => POINTS.filter(([u, v]) => isGroundHidden(height, u, v)).length;

  it("is ground that falls away from the viewer by 3 steps in a tile, and no gentler one", () => {
    for (const along of [(x: number) => x, (_: number, y: number) => y]) {
      expect([0, 1, 2, 3, 6].map((steps) => hidden((x, y) => Math.max(0, along(x, y)) * steps))).toEqual([0, 0, 0, 15, 15]);
      // The same slopes, seen from below.
      expect([1, 2, 3, 6].map((steps) => hidden((x, y) => -along(x, y) * steps))).toEqual([0, 0, 0, 0]);
    }
    expect([0, 1, 2].map((steps) => hidden((x, y) => (x + y) * steps))).toEqual([0, 0, 15]);
  });

  it("is level ground behind a steep hill, too, as far as the hill covers it", () => {
    const behind = (tiles: number, high: number) => hidden((x) => (x > tiles ? high : 0));
    expect(behind(0, 3)).toBe(15);
    expect(behind(1, 2)).toBe(0);
    expect(behind(1, 6)).toBe(15);
    expect(behind(2, 7)).toBe(9);
    expect(behind(3, 8)).toBe(0);
  });

  it("reads the height between the corners, also of the tiles beside", () => {
    const height = (x: number, y: number) => 2 * x + y;
    for (const [u, v] of [[0, 0], [0.25, 0.5], [1, 1], [-0.5, 1.75]]) expect(heightOn(height, u, v)).toBeCloseTo(2 * u + v);
  });
});
