import { describe, expect, it } from 'vitest';
import { STEP_COLORS, TRAFFIC_RAMP, greyGround } from './dataViewColors';
import { Container, Polygon, type Graphics } from 'pixi.js';
import type { VertexWrite } from '../core/Terrain';
import { TileLayer } from '../core/TileLayer';
import { tileToScreenWithHeight } from './IsoTransform';
import { ARROW, HOVER_COLOR, PREVIEW_OUTLINE, SELECTED_COLOR, SelectionRenderer } from './SelectionRenderer';
import { Turn, type Direction } from './turn';
import { LOT_ALPHA } from './overlays/DataViewOverlay';
import { contrast, GROUND, groundOf, over } from './groundTestColors';
import { BRIGHTEST, DARKEST } from './visuals/lighting';
import { WATER_COLOR } from './visuals/palette';
import { shadeColor } from './visuals/polygon/cubePalette';
import { BUS_STOP, SUBWAY } from './visuals/style/buildingColors';

describe('SelectionRenderer', () => {
  it('has stripes over refused tiles and a line of their colour round them, so that nobody needs to see the red', () => {
    const container = new Container();
    const renderer = new SelectionRenderer(container);
    /** Of all that is drawn, how many fills and strokes have that colour. */
    const dark = (rejectedTiles: { x: number; y: number }[], affectedFootprintTiles: { x: number; y: number }[] = []) => {
      renderer.setDragPreview({ standardTiles: [{ x: 1, y: 1 }], rejectedTiles, affectedFootprintTiles, ground: [], toWater: [], toLand: [], isRoad: false, muted: false, standardColor: 0x00ff00, buildings: null });
      const drawn = (container.children as Graphics[]).flatMap(({ context }) => context?.instructions ?? [])
        .filter(({ action, data }) => action !== 'texture' && data.style.color === 0x8c1d18);
      return ['fill', 'stroke'].map((action) => drawn.filter((instruction) => instruction.action === action).length);
    };
    expect(dark([])).toEqual([0, 0]);
    const [stripes, lines] = dark([{ x: 2, y: 1 }]);
    expect(stripes).toBeGreaterThan(2);
    expect(lines).toBe(1);
    // What the action would tear down has only the line: it is not refused.
    expect(dark([], [{ x: 2, y: 1 }])).toEqual([0, 1]);
    expect(dark([{ x: 2, y: 1 }], [{ x: 2, y: 1 }, { x: 3, y: 1 }])).toEqual([stripes, 1]);
    renderer.destroy();
  });

  it('marks the bus stops that stand while it has them, and follows each one that comes or goes', () => {
    const container = new Container();
    const renderer = new SelectionRenderer(container);
    const stops = new TileLayer(5, 4);
    const marks = () => {
      renderer.setStops(stops);
      return (container.children as Graphics[]).flatMap(({ context }) => context?.instructions ?? [])
        .filter(({ action, data }) => action === 'fill' && data.style.color === BUS_STOP.sign).length;
    };
    expect(marks()).toBe(0);
    stops.set(1, 1, true);
    stops.set(3, 2, true);
    expect(marks()).toBe(2);
    stops.set(1, 1, false);
    expect(marks()).toBe(1);
    renderer.setStops(null);
    expect((container.children as Graphics[]).flatMap(({ context }) => context?.instructions ?? [])).toEqual([]);
    expect(marks()).toBe(1);
    renderer.destroy();
  });

  it('marks every tile of what a bus stop can join, each entrance and station for itself, until it gets another list', () => {
    const container = new Container();
    const renderer = new SelectionRenderer(container);
    const marks = (kind: 'fill' | 'stroke') => (container.children as Graphics[]).flatMap(({ context }) => context?.instructions ?? [])
      .filter(({ action, data }) => action === kind && data.style.color === SUBWAY.line).length;
    // Side by side.
    renderer.setChangePlaces([{ x: 1, y: 2, w: 1, h: 1 }, { x: 2, y: 2, w: 2, h: 2 }]);
    expect([marks('fill'), marks('stroke')]).toEqual([5, 2]);
    renderer.setChangePlaces([]);
    expect([marks('fill'), marks('stroke')]).toEqual([0, 0]);
    renderer.destroy();
  });
});

describe('the ground as it will be', () => {
  const SIZE = { width: 5, height: 4 };
  const TOOL = 0x00ff00;
  /** Level ground at 2, and what a renderer draws on it from one side. */
  const onGround = (direction: Direction, zoom = 1) => {
    const container = new Container();
    const renderer = new SelectionRenderer(container);
    const turn = new Turn(direction, SIZE.width, SIZE.height);
    renderer.refreshIfDirty(1, zoom, () => ({ topH: 2, rightH: 2, bottomH: 2, leftH: 2 }), turn);
    const drawn = () => (container.children as Graphics[]).flatMap(({ context }) => context?.instructions ?? []).flatMap((instruction) => {
      if (instruction.action === 'texture') return [];
      const { style, path } = instruction.data;
      return [{ action: instruction.action, color: style.color, shapes: path.shapePath.shapePrimitives.map(({ shape }) => shape) }];
    });
    /** Every point of the polygons of a colour. */
    const points = (color: number, action = 'fill') => drawn().filter((d) => d.color === color && d.action === action)
      .flatMap(({ shapes }) => shapes).flatMap((shape) => (shape instanceof Polygon ? [shape.points] : []))
      .flatMap((flat) => flat.flatMap((x, i) => (i % 2 === 0 ? [`${x},${flat[i + 1]}`] : [])));
    const at = (vx: number, vy: number, height: number) => {
      const { x, y } = tileToScreenWithHeight(turn.point({ x: vx, y: vy }), height);
      return `${x},${y}`;
    };
    return { renderer, turn, drawn, points, at };
  };
  const preview = (ground: VertexWrite[], standardTiles = [{ x: 1, y: 1 }]) =>
    ({ standardTiles, rejectedTiles: [], affectedFootprintTiles: [], ground, toWater: [], toLand: [], isRoad: false, muted: false, standardColor: TOOL, buildings: null });
  const UP = { vx: 2, vy: 1, height: 4 };
  const DOWN = { vx: 1, vy: 2, height: 1 };

  it.each([0, 1, 2, 3] as const)('lies under fill, outline and arrows, seen from side %i', (direction) => {
    const { renderer, points, at, drawn } = onGround(direction);
    renderer.setDragPreview(preview([UP, DOWN]));
    const corners = [at(1, 1, 2), at(2, 1, 4), at(2, 2, 2), at(1, 2, 1)].sort();
    expect(points(TOOL).sort()).toEqual(corners);
    expect([...new Set(points(PREVIEW_OUTLINE[1].color, 'stroke'))].sort()).toEqual(corners);
    // An arrow ends at the new height of its corner, in the colour of its way.
    expect(points(ARROW.up)).toContain(at(2, 1, 4));
    expect(points(ARROW.up)).not.toContain(at(1, 2, 1));
    expect(points(ARROW.down)).toContain(at(1, 2, 1));
    // The six tiles beside the action that share those corners.
    const beside = drawn().filter(({ action, shapes }) => action === 'stroke' && shapes.length === 1).length - PREVIEW_OUTLINE.length;
    expect(beside).toBe(6);
    renderer.destroy();
  });

  it.each([0, 1, 2, 3] as const)('has the blue of water and the brown of earth where land and water change, in place of the tint of the tool, seen from side %i', (direction) => {
    const { renderer, points, at } = onGround(direction);
    const corners = (x: number) => [at(x, 1, 2), at(x + 1, 1, 2), at(x + 1, 2, 2), at(x, 2, 2)].sort();
    const [water, land, other] = [{ x: 1, y: 1 }, { x: 2, y: 1 }, { x: 3, y: 1 }];
    renderer.setDragPreview({ ...preview([], [water, land, other]), toWater: [water], toLand: [land] });
    expect(points(WATER_COLOR).sort()).toEqual(corners(1));
    expect(points(0xd9a55b).sort()).toEqual(corners(2));
    expect(points(TOOL).sort()).toEqual(corners(3));
    renderer.destroy();
  });

  it('has the tint of the road on top of the blue where a road will cross water', () => {
    const { renderer, points } = onGround(0);
    const [water, land] = [{ x: 1, y: 1 }, { x: 2, y: 1 }];
    renderer.setDragPreview({ ...preview([], [water, land]), toWater: [water], isRoad: true });
    expect(points(WATER_COLOR)).toHaveLength(4);
    expect(points(TOOL)).toHaveLength(8);
    renderer.destroy();
  });

  it('is not that of the hovered and the selected tile', () => {
    const { renderer, points, at } = onGround(0);
    renderer.setDragPreview(preview([UP, DOWN]));
    renderer.setHover({ x: 1, y: 1 });
    renderer.setSelected({ x: 1, y: 1 });
    const now = [at(1, 1, 2), at(2, 1, 2), at(2, 2, 2), at(1, 2, 2)];
    expect(points(SELECTED_COLOR, 'stroke')).toEqual(now);
    expect(points(HOVER_COLOR, 'stroke')).toEqual(expect.arrayContaining(now));
    renderer.destroy();
  });

  it('has no arrow and no earth where nothing moves, and none are left when it goes', () => {
    const { renderer, points, drawn } = onGround(0);
    renderer.setDragPreview(preview([]));
    expect(points(ARROW.up)).toEqual([]);
    expect(drawn()).toHaveLength(1 + PREVIEW_OUTLINE.length);
    renderer.setDragPreview(preview([UP]));
    renderer.clearDragPreview();
    expect(drawn()).toEqual([]);
    renderer.destroy();
  });

  it('has the buildings of a preview over the area and under the arrows', () => {
    const container = new Container();
    const renderer = new SelectionRenderer(container);
    renderer.refreshIfDirty(1, 1, () => ({ topH: 2, rightH: 2, bottomH: 2, leftH: 2 }), new Turn(0, SIZE.width, SIZE.height));
    renderer.setDragPreview(preview([UP]));
    const place = container.children.indexOf(renderer.ghostLayer);
    const drawn = (children: Container[]) => (children as Graphics[]).flatMap(({ context }) => context?.instructions ?? []);
    const colors = (children: Container[]) => drawn(children).map(({ action, data }) => (action === 'texture' ? null : data.style.color));
    expect(colors(container.children.slice(0, place))).toContain(TOOL);
    expect(colors(container.children.slice(place + 1))).toEqual([ARROW.edge, ARROW.up]);
    renderer.destroy();
  });

  it('is told by three fills, however many corners move: strokes would hold up the first frame', () => {
    const { renderer, drawn } = onGround(0);
    const every = Array.from({ length: 30 }, (_, i) => ({ vx: i % 6, vy: Math.floor(i / 6), height: i % 2 ? 1 : 3 }));
    renderer.setDragPreview(preview(every, Array.from({ length: 20 }, (_, i) => ({ x: i % 5, y: Math.floor(i / 5) }))));
    expect(drawn().filter(({ action }) => action === 'stroke')).toHaveLength(PREVIEW_OUTLINE.length);
    expect(drawn().slice(-3).map(({ action, color, shapes }) => [action, color, shapes.length])).toEqual([
      ['fill', ARROW.edge, 60], ['fill', ARROW.up, 30], ['fill', ARROW.down, 30],
    ]);
    renderer.destroy();
  });

  it('from far has one arrow for its neighbours: the longest, and one for each way', () => {
    const { renderer, points, at } = onGround(0, 0.25);
    renderer.setDragPreview(preview([{ vx: 2, vy: 2, height: 3 }, { vx: 3, vy: 2, height: 5 }, { vx: 3, vy: 3, height: 1 }]));
    expect(points(ARROW.up)).toHaveLength(3);
    expect(points(ARROW.up)).toContain(at(3, 2, 5));
    expect(points(ARROW.down)).toContain(at(3, 3, 1));
    renderer.destroy();
  });

  it.each([['up', ARROW.up], ['down', ARROW.down]])('shows an arrow %s on its dark edge', (_, color) => {
    expect(contrast(color, ARROW.edge)).toBeGreaterThanOrEqual(3);
  });
});

describe('PREVIEW_OUTLINE', () => {
  const [edge, line] = PREVIEW_OUTLINE;
  const grounds: [string, number][] = [
    ...Object.entries(GROUND),
    ...Object.entries(GROUND).flatMap(([name, color]) =>
      [DARKEST, BRIGHTEST].map((brightness): [string, number] => [`${name} on a slope at ${brightness}`, shadeColor(color, brightness)])),
    ...(['autumn', 'winter'] as const).flatMap((season) => Object.entries(groundOf(season)).flatMap(([name, color]) =>
      [DARKEST, 1, BRIGHTEST].map((brightness): [string, number] => [`${name} in ${season} at ${brightness}`, shadeColor(color, brightness)]))),
    ...Object.entries(GROUND).map(([name, color]): [string, number] => [`${name} in a data view`, greyGround(color)]),
    ...TRAFFIC_RAMP.map((color): [string, number] => [`road in the traffic view ${color.toString(16)}`, color]),
    ...STEP_COLORS.flatMap((color) =>
      [GROUND.yardResidential, GROUND.yardCommercial, GROUND.yardIndustrial].map((yard): [string, number] =>
        [`lot in the jobs view ${color.toString(16)}`, over(color, LOT_ALPHA, greyGround(yard))])),
  ];

  it.each(grounds)('stands out from %s, by its dark edge or by its light line', (_, ground) => {
    const dark = over(edge.color, edge.alpha, ground);
    const light = over(line.color, line.alpha, dark);
    expect(Math.max(contrast(dark, ground), contrast(light, ground))).toBeGreaterThanOrEqual(3);
    // The two lie side by side, so the line shows on any ground.
    expect(contrast(light, dark)).toBeGreaterThanOrEqual(3);
  });
});
