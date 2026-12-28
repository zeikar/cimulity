import { describe, expect, it, vi } from 'vitest';
import { Container, GraphicsContext, type Graphics, type Matrix } from 'pixi.js';
import { TileType, createTile } from '../core/Tile';
import { World } from '../core/World';
import { seenFrom } from './cityView';
import { Turn, type Direction } from './turn';
import type { DataView } from './dataView';
import { NO_DATA_COLOR } from './dataViewColors';
import { DepthOrder } from './depthOrder';
import { Construction } from './life/construction';
import { StructureRenderer } from './StructureRenderer';
import { silhouetteOf } from './buildingPick';
import { ghostsOf } from './structureLook';
import { centralStationShapes, stationMasses, type StationTower } from './visuals/polygon/centralStationGeometry';
import { drawCentralStation } from './visuals/polygon/drawCentralStation';
import * as paintKit from './visuals/polygon/paintKit';
import { SHADOW_Z, paintShadow } from './visuals/polygon/paintKit';
import { byLamp, isOverlay, inDaylight, onLowBlock, summerFill } from './visuals/polygon/lightPicture';
import { LAMP_GROUPS } from './visuals/style/daylight';
import { DATA_VIEW_SHADOW_TINT } from './visuals/style/tone';

describe('StructureRenderer', () => {
  it('redraws when a reset hands an id to another type', () => {
    const world = new World(4, 4, { regenerate: false });
    const container = new Container();
    const renderer = new StructureRenderer(container);
    const depth = new DepthOrder();
    const place = (type: 'water_tower' | 'park') => {
      world.getStructureMap().clear();
      world.getStructureMap().addStructure({ type, footprint: [{ x: 1, y: 1 }], anchor: { x: 1, y: 1 } });
      depth.update(world);
      renderer.render(world, depth);
      return [...container.children] as Graphics[];
    };

    const tower = place('water_tower');
    expect(place('water_tower')).toEqual(tower);
    const park = place('park');
    expect(park).toHaveLength(2);
    expect(tower.every((g) => g.destroyed)).toBe(true);
    renderer.destroy();
  });

  it('turns the blades of a wind turbine at the pace it is given, and lets them stand in the drawing itself where nothing moves', () => {
    const world = new World(8, 8, { regenerate: false });
    const { id } = world.getStructureMap().addStructure({ type: 'wind_turbine', footprint: [{ x: 1, y: 1 }], anchor: { x: 1, y: 1 } })!;
    const container = new Container();
    const renderer = new StructureRenderer(container);
    const depth = new DepthOrder();
    const draw = (seconds: number | null, low = false) => {
      renderer.turnRotors(seconds);
      depth.update(world);
      renderer.render(world, depth, undefined, 'none', low);
      const [, body, rotor] = container.children as Graphics[];
      return { rotor, context: body.context, angle: rotor.rotation, turns: rotor.visible };
    };
    const [still, before] = [draw(null), draw(0)];
    expect([still.turns, before.turns]).toEqual([false, true]);
    expect(still.context.instructions.length).toBeGreaterThan(before.context.instructions.length);
    expect(draw(0.1).angle).not.toBe(before.angle);
    expect(draw(0).angle).toBe(draw(0).angle);
    expect(draw(0, true).turns).toBe(false);
    const { rotor } = draw(0);
    world.getStructureMap().removeStructure(id);
    depth.update(world);
    renderer.render(world, depth);
    expect(rotor.destroyed).toBe(true);
    renderer.destroy();
  });

  it('lets what people walk round in a park stand between those behind it and those before it, and in the drawing itself where nobody walks', () => {
    for (const direction of [0, 1, 2, 3] as const) {
      const world = new World(12, 12, { regenerate: false });
      for (let x = 0; x < 12; x++) world.getMap().setTile(x, 1, createTile(x, 1, TileType.ROAD));
      const ids = Array.from({ length: 36 }, (_, i) => ({ x: 2 + (i % 6), y: 2 + Math.floor(i / 6) })).map((tile) => world.getStructureMap().addStructure({ type: 'park', footprint: [tile], anchor: tile })!.id);
      const city = seenFrom(world, new Turn(direction, 12, 12));
      const container = new Container();
      const renderer = new StructureRenderer(container);
      const depth = new DepthOrder();
      const draw = (seconds: number | null) => {
        renderer.turnRotors(seconds);
        depth.update(city);
        renderer.render(city, depth);
        return (container.children as Graphics[]).filter((g) => g.visible && !Number.isInteger(g.zIndex) && g.zIndex > 0);
      };
      expect(draw(null)).toEqual([]);
      const standing = draw(0);
      expect(standing.length).toBeGreaterThan(2);
      const ranks = Array.from({ length: 144 }, (_, i) => depth.zIndexAt(i % 12, Math.floor(i / 12)));
      for (const { zIndex, rotation } of standing) {
        expect(rotation).toBe(0);
        // On its own tile, and never on a rank itself: that is where trees are.
        expect(Math.min(...ranks.map((rank) => Math.abs(rank - zIndex)))).toBeLessThan(0.2);
      }
      renderer.hide(new Set(ids));
      expect(standing.some((g) => g.visible)).toBe(false);
      for (const id of ids) world.getStructureMap().removeStructure(id);
      draw(0);
      expect(standing.every((g) => g.destroyed)).toBe(true);
      renderer.destroy();
    }
  });

  it('keeps the drawings of parks only as long as they are seen in the city or in a preview', () => {
    const world = new World(12, 12, { regenerate: false });
    const map = world.getStructureMap();
    const renderer = new StructureRenderer(new Container());
    const depth = new DepthOrder();
    const draw = () => { depth.update(world); renderer.render(world, depth); };
    const { id } = map.addStructure({ type: 'park', footprint: [{ x: 1, y: 1 }], anchor: { x: 1, y: 1 } })!;
    draw();
    const alone = (renderer.drawn(id)!.body as Graphics).context;
    const ghosts = ghostsOf(world, { type: 'park', anchors: [{ x: 2, y: 1 }], refused: false }, [], renderer.parks);
    expect(ghosts).toHaveLength(2);
    renderer.hide(new Set([id]));
    const planned = ghosts.map((ghost) => renderer.ghostFaces(ghost, false, false));
    // The city changes while the preview is there, and then again without it.
    draw();
    expect([alone, ...planned].map(({ destroyed }) => destroyed)).toEqual([false, false, false]);
    renderer.hide(new Set());
    draw();
    expect([alone, ...planned].map(({ destroyed }) => destroyed)).toEqual([false, true, true]);
    renderer.destroy();
  });

  it('shares a drawing among structures of one type and variant, and keeps it when one of them goes', () => {
    const world = new World(8, 8, { regenerate: false });
    const map = world.getStructureMap();
    // Ids follow each other, and every second one has the same variant.
    for (let x = 0; x < 5; x++) map.addStructure({ type: 'water_tower', footprint: [{ x, y: 1 }], anchor: { x, y: 1 } });
    const renderer = new StructureRenderer(new Container());
    const depth = new DepthOrder();
    const draw = () => {
      depth.update(world);
      renderer.render(world, depth);
    };
    const [first, second, , , last] = Array.from(map.iterStructures(), ({ id }) => id);
    const contextOf = (id: number) => (renderer.drawn(id)!.body as Graphics).context;
    draw();
    const shared = contextOf(first);
    expect(contextOf(last)).toBe(shared);
    expect(contextOf(second)).not.toBe(shared);
    map.removeStructure(first);
    draw();
    expect(renderer.drawn(first)).toBeNull();
    expect(contextOf(last)).toBe(shared);
    expect(shared.destroyed).toBe(false);
    renderer.destroy();
    expect(shared.destroyed).toBe(true);
  });

  it('paints nothing for a structure that was prepared before it came into view', () => {
    const world = new World(8, 8, { regenerate: false });
    world.getStructureMap().addStructure({ type: 'water_tower', footprint: [{ x: 6, y: 6 }], anchor: { x: 6, y: 6 } });
    const renderer = new StructureRenderer(new Container());
    const depth = new DepthOrder();
    depth.update(world);
    const paint = vi.spyOn(paintKit, 'paintFaces');
    const here = { minX: 0, maxX: 4, minY: 0, maxY: 4 };
    renderer.render(world, depth, { terrain: here, buildings: here });
    expect(paint).not.toHaveBeenCalled();
    renderer.prepare(world, Infinity);
    expect(paint).toHaveBeenCalled();
    paint.mockClear();
    renderer.render(world, depth);
    expect([...renderer.pickTargets(world)]).toHaveLength(1);
    expect(paint).not.toHaveBeenCalled();
    paint.mockRestore();
    renderer.destroy();
  });

  it('gives stations with the same windows and street each their own tower, in the picture, the outline and the shadow, also when it changes', () => {
    const world = new World(12, 12, { regenerate: false });
    const map = world.getStructureMap();
    // Every fourth id has the same windows, so only the tower tells these apart.
    const ids = [4, 8, 12];
    ids.forEach((id, i) => {
      const x = 1 + 4 * i;
      map.addExistingStructure({ id, type: 'central_station', footprint: [{ x, y: 4 }, { x: x + 1, y: 4 }, { x, y: 5 }, { x: x + 1, y: 5 }], anchor: { x, y: 4 } });
    });
    const container = new Container();
    const renderer = new StructureRenderer(container);
    const depth = new DepthOrder();
    // Not the bounds: the shadow of the hall reaches beyond that of the tower.
    const pathsOf = ({ instructions }: GraphicsContext) => instructions.flatMap(({ action, data }) => (action === 'texture' ? [] : data.path.instructions));
    const expectTowers = (towers: readonly StationTower[]) => {
      depth.update(world);
      renderer.render(world, depth);
      const shadows = container.children.filter(({ zIndex }) => zIndex === SHADOW_Z) as Graphics[];
      towers.forEach((tower, i) => {
        const { body, silhouette } = renderer.drawn(ids[i])!;
        const faces = new GraphicsContext();
        drawCentralStation(faces, 0, 'SW', tower);
        expect(pathsOf((body as Graphics).context), tower).toEqual(pathsOf(faces));
        expect(silhouette, tower).toEqual(silhouetteOf(centralStationShapes(tower)));
        expect(pathsOf(shadows[i].context), tower).toEqual(pathsOf(paintShadow(stationMasses(tower))));
      });
    };
    expectTowers(['clock', 'dome', 'spire']);
    map.removeStructure(ids.shift()!);
    expectTowers(['clock', 'dome']);
    renderer.destroy();
  });

  it('shows another drawing when a turn or a road brings the street to another wall, and goes on with the same building', () => {
    const world = new World(8, 8, { regenerate: false });
    const block = [{ x: 3, y: 3 }, { x: 4, y: 3 }, { x: 3, y: 4 }, { x: 4, y: 4 }];
    const { id } = world.getStructureMap().addStructure({ type: 'fire_station', footprint: block, anchor: block[0] })!;
    const renderer = new StructureRenderer(new Container());
    const depth = new DepthOrder();
    const draw = (direction: Direction) => {
      const city = seenFrom(world, new Turn(direction, 8, 8));
      depth.update(city);
      renderer.render(city, depth);
      const body = renderer.drawn(id)!.body as Graphics;
      return { body, context: body.context };
    };
    // Without any road the front is the south side.
    const lonely = draw(0);
    world.getMap().setTile(3, 5, createTile(3, 5, TileType.ROAD));
    expect(draw(0).context).toBe(lonely.context);
    world.getMap().setTile(5, 3, createTile(5, 3, TileType.ROAD));
    const sides = ([0, 1, 2, 3] as const).map(draw);
    expect(new Set(sides.map(({ context }) => context)).size).toBe(4);
    expect(sides.every(({ body }) => body === lonely.body)).toBe(true);
    expect(draw(0).context).toBe(sides[0].context);
    renderer.destroy();
  });

  it('turns a landmark with the map, and darkens it while no tile beside it has power', () => {
    const world = new World(12, 12, { regenerate: false });
    const place = (type: 'sky_tower' | 'power_plant', x: number, y: number, size: number) => {
      const footprint = Array.from({ length: size * size }, (_, i) => ({ x: x + (i % size), y: y + Math.floor(i / size) }));
      return world.getStructureMap().addStructure({ type, footprint, anchor: footprint[0] })!.id;
    };
    const id = place('sky_tower', 3, 3, 3);
    const renderer = new StructureRenderer(new Container());
    const depth = new DepthOrder();
    const draw = (direction: Direction = 0) => {
      const city = seenFrom(world, new Turn(direction, 12, 12));
      depth.update(city);
      renderer.render(city, depth);
      return (renderer.drawn(id)!.body as Graphics).context;
    };
    const dark = draw();
    expect(new Set(([0, 1, 2, 3] as const).map(draw)).size).toBe(4);
    place('power_plant', 7, 6, 2);
    for (let x = 3; x < 7; x++) world.getMap().setTile(x, 6, createTile(x, 6, TileType.ROAD));
    world.markPowerDirty();
    world.recomputePowerIfDirty();
    const lit = draw();
    expect(lit).not.toBe(dark);
    const overlays = (context: GraphicsContext) => context.instructions.filter(({ action, data }) => action !== 'texture' && isOverlay(data.style)).length;
    expect(overlays(lit)).toBeGreaterThan(overlays(dark) + 20);
    renderer.destroy();
  });

  it('draws a landmark also where the window does not show its ground, unlike anything else', () => {
    const world = new World(12, 12, { regenerate: false });
    const nine = Array.from({ length: 9 }, (_, i) => ({ x: 8 + (i % 3), y: 8 + Math.floor(i / 3) }));
    const tower = world.getStructureMap().addStructure({ type: 'sky_tower', footprint: nine, anchor: nine[0] })!;
    const other = world.getStructureMap().addStructure({ type: 'water_tower', footprint: [{ x: 6, y: 9 }], anchor: { x: 6, y: 9 } })!;
    const renderer = new StructureRenderer(new Container());
    const depth = new DepthOrder();
    depth.update(world);
    const corner = { minX: 0, maxX: 2, minY: 0, maxY: 2 };
    renderer.render(world, depth, { terrain: corner, buildings: corner });
    expect([renderer.drawn(tower.id), renderer.drawn(other.id)].map(Boolean)).toEqual([true, false]);
    renderer.destroy();
  });

  it('builds a landmark behind scaffolding in 4.5 s, and without a shadow beyond its own ground', () => {
    const place = (type: 'botanical_garden' | 'sky_tower' | 'power_plant', size: number) => {
      const world = new World(8, 8, { regenerate: false });
      const footprint = Array.from({ length: size * size }, (_, i) => ({ x: 2 + (i % size), y: 2 + Math.floor(i / size) }));
      world.getStructureMap().addStructure({ type, footprint, anchor: footprint[0] });
      const container = new Container();
      const construction = new Construction();
      construction.step(0, true);
      const renderer = new StructureRenderer(container, construction);
      const depth = new DepthOrder();
      depth.update(world);
      renderer.markTilesChanged(footprint);
      renderer.render(world, depth);
      const [{ seconds, lifts }] = construction.underWay();
      const hasShadow = (container.children[0] as Graphics).context.instructions.length > 0;
      renderer.destroy();
      return { seconds, hasScaffolding: lifts.length > 0, hasShadow };
    };
    for (const type of ['botanical_garden', 'sky_tower'] as const) expect(place(type, 3)).toEqual({ seconds: 4.5, hasScaffolding: true, hasShadow: false });
    const plant = place('power_plant', 2);
    expect(plant).toMatchObject({ hasScaffolding: true, hasShadow: true });
    expect(plant.seconds).toBeLessThanOrEqual(2);
  });

  it.each(['fire_station', 'central_station'] as const)('gives a %s lamps for the night, and a park the light of the ground', (type) => {
    const world = new World(8, 8, { regenerate: false });
    const block = [{ x: 3, y: 3 }, { x: 4, y: 3 }, { x: 3, y: 4 }, { x: 4, y: 4 }];
    const { id } = world.getStructureMap().addStructure({ type, footprint: block, anchor: block[0] })!;
    const park = world.getStructureMap().addStructure({ type: 'park', footprint: [{ x: 1, y: 1 }], anchor: { x: 1, y: 1 } })!;
    const renderer = new StructureRenderer(new Container());
    const depth = new DepthOrder();
    depth.update(world);
    renderer.render(world, depth);
    const styles = (of: number) => (renderer.drawn(of)!.body as Graphics).context.instructions.flatMap(({ action, data }) => (action === 'texture' ? [] : [data.style]));
    expect(styles(id).filter(isOverlay).length).toBeGreaterThan(2);
    expect(new Set(styles(park.id).filter((style) => !isOverlay(style)).map((style) => summerFill(style).matrix))).toEqual(new Set([inDaylight(0xffffff, true).matrix]));
    renderer.destroy();
  });

  it('gives a preview the drawing of the building without its lights, red where it is refused, and the low block in low views', () => {
    const world = new World(8, 8, { regenerate: false });
    const renderer = new StructureRenderer(new Container());
    const stylesOf = (context: GraphicsContext) => context.instructions.flatMap(({ action, data }) => (action === 'texture' ? [] : [data.style]));
    const lamps = Array.from({ length: LAMP_GROUPS }, (_, group) => byLamp(0, group).matrix);
    const isLamp = ({ matrix }: { matrix?: Matrix | null }) => lamps.some((lamp) => lamp === matrix);
    for (const type of ['police_station', 'fire_station', 'central_station'] as const) {
      const [ghost] = ghostsOf(world, { type, anchors: [{ x: 3, y: 3 }], refused: false });
      const faces = renderer.ghostFaces(ghost, false, false);
      expect(renderer.ghostFaces({ ...ghost, id: ghost.id + 4 }, false, false)).toBe(faces);
      const block = [{ x: 3, y: 3 }, { x: 4, y: 3 }, { x: 3, y: 4 }, { x: 4, y: 4 }];
      const { id } = world.getStructureMap().addStructure({ type, footprint: block, anchor: block[0] })!;
      const depth = new DepthOrder();
      depth.update(world);
      renderer.render(world, depth);
      const real = stylesOf((renderer.drawn(id)!.body as Graphics).context);
      const own = stylesOf(faces);
      expect(own).toHaveLength(real.filter((style) => !isLamp(style)).length);
      expect(own.length).toBeLessThan(real.length);
      // Snow is the other overlay.
      expect(own.some(isLamp)).toBe(false);
      expect(own.some(isOverlay)).toBe(true);
      // What shines by itself has no picture of the light of the day.
      expect(own.every(({ matrix }) => matrix)).toBe(true);

      const red = stylesOf(renderer.ghostFaces(ghost, false, true));
      expect(red.every(({ color }) => (color >> 16) > 3 * (color & 255))).toBe(true);
      expect(stylesOf(renderer.ghostFaces(ghost, true, false)).length).toBeLessThan(own.length);
      expect(renderer.ghostFaces(ghost, true, true)).not.toBe(renderer.ghostFaces(ghost, true, false));
      world.getStructureMap().removeStructure(id);
    }
    const [park] = ghostsOf(world, { type: 'park', anchors: [{ x: 1, y: 1 }], refused: false });
    expect(renderer.ghostFaces(park, true, false)).toBe(renderer.ghostFaces(park, false, false));
    renderer.destroy();
  });

  it('hides the parks that a preview shows as part of a large one, also through a redraw, and brings them back', () => {
    const world = new World(8, 8, { regenerate: false });
    const ids = [[1, 1], [2, 1], [1, 2], [5, 5]].map(([x, y]) => {
      world.getMap().setTile(x, y, createTile(x, y, TileType.PARK));
      return world.getStructureMap().addStructure({ type: 'park', footprint: [{ x, y }], anchor: { x, y } })!.id;
    });
    const renderer = new StructureRenderer(new Container());
    const shown = () => {
      const now = ids.map((id) => renderer.drawn(id)!.body.visible);
      const depth = new DepthOrder();
      depth.update(world);
      renderer.render(world, depth);
      expect(ids.map((id) => renderer.drawn(id)!.body.visible)).toEqual(now);
      return now;
    };
    const depth = new DepthOrder();
    depth.update(world);
    renderer.render(world, depth);
    const standing = ghostsOf(world, { type: 'park', anchors: [{ x: 2, y: 2 }], refused: false }).filter(({ id }) => ids.includes(id));
    renderer.hide(new Set(standing.map(({ id }) => id)));
    expect(shown()).toEqual([false, false, false, true]);
    renderer.hide(new Set());
    expect(shown()).toEqual([true, true, true, true]);
    renderer.destroy();
  });

  it('draws a park again when another one comes beside it, and gives it the same look from every side', () => {
    const world = new World(8, 8, { regenerate: false });
    const place = (x: number, y: number) => {
      world.getMap().setTile(x, y, createTile(x, y, TileType.PARK));
      return world.getStructureMap().addStructure({ type: 'park', footprint: [{ x, y }], anchor: { x, y } })!.id;
    };
    /** Shapes of each park, by its place in the picture. */
    const draw = (direction: Direction, renderer = new StructureRenderer(new Container())) => {
      const city = seenFrom(world, new Turn(direction, 8, 8));
      const depth = new DepthOrder();
      depth.update(city);
      renderer.render(city, depth);
      return Array.from(city.getStructureMap().iterStructures()).sort((a, b) => a.anchor.y - b.anchor.y || a.anchor.x - b.anchor.x)
        .map(({ id }) => (renderer.drawn(id)!.body as Graphics).context);
    };
    const shapes = (contexts: ReturnType<typeof draw>) => contexts.map(({ instructions }) => instructions.length);
    // One alone, then a row, then a large park, whose scene is the same from every side.
    place(2, 2);
    const renderer = new StructureRenderer(new Container());
    const [alone] = draw(0, renderer);
    for (const direction of [1, 2, 3] as const) expect(shapes(draw(direction))).toEqual(shapes([alone]));
    place(3, 2);
    const [joined] = draw(0, renderer);
    expect(joined).not.toBe(alone);
    place(2, 3);
    place(3, 3);
    const large = draw(0, renderer);
    expect(large[0]).not.toBe(joined);
    expect(new Set(large).size).toBe(4);
    for (const direction of [1, 2, 3] as const) expect(shapes(draw(direction))).toEqual(shapes(large));
  });

  it('greys every structure in a data view except those it is about', () => {
    const world = new World(6, 6, { regenerate: false });
    world.getStructureMap().addStructure({ type: 'water_tower', footprint: [{ x: 1, y: 1 }], anchor: { x: 1, y: 1 } });
    const block = [{ x: 3, y: 3 }, { x: 4, y: 3 }, { x: 3, y: 4 }, { x: 4, y: 4 }];
    world.getStructureMap().addStructure({ type: 'police_station', footprint: block, anchor: block[0] });
    const container = new Container();
    const renderer = new StructureRenderer(container);
    const depth = new DepthOrder();
    depth.update(world);
    const drawn = (view: DataView) => {
      renderer.render(world, depth, undefined, view);
      return (container.children.filter((c) => c.zIndex !== SHADOW_Z) as Graphics[]).map(({ context, tint }) => ({ context, tint }));
    };
    const [tower, police] = drawn('none');
    const utilities = drawn('utilities');
    expect(utilities[0]).toEqual(tower);
    expect(utilities[1].context).not.toBe(police.context);
    const services = drawn('services');
    expect(services[0].context).not.toBe(tower.context);
    expect(services[1]).toEqual(police);
    expect(drawn('land').some(({ context }) => context === tower.context || context === police.context)).toBe(false);
    expect(drawn('none')).toEqual([tower, police]);
    // A blue one would look like data.
    const shadowTints = () => (container.children.filter((c) => c.zIndex === SHADOW_Z) as Graphics[]).map(({ tint }) => tint);
    expect(shadowTints()).toEqual([0xffffff, 0xffffff]);
    drawn('jobs');
    expect(shadowTints()).toEqual([DATA_VIEW_SHADOW_TINT, DATA_VIEW_SHADOW_TINT]);
    renderer.destroy();
  });

  it('is a low block in the views about the ground, also for the pointer, and a park stays as it is', () => {
    const world = new World(6, 6, { regenerate: false });
    world.getStructureMap().addStructure({ type: 'water_tower', footprint: [{ x: 1, y: 1 }], anchor: { x: 1, y: 1 } });
    world.getStructureMap().addStructure({ type: 'park', footprint: [{ x: 3, y: 3 }], anchor: { x: 3, y: 3 } });
    const renderer = new StructureRenderer(new Container());
    const depth = new DepthOrder();
    depth.update(world);
    const tops = (view: DataView) => {
      renderer.render(world, depth, undefined, view);
      return [...renderer.pickTargets(world)].map(({ silhouette }) => -silhouette.minY);
    };
    const [tower, park] = tops('jobs');
    expect(tower).toBeGreaterThan(60);
    for (const view of ['traffic', 'land'] as const) {
      const [low, same] = tops(view);
      expect(low).toBeLessThan(20);
      expect(same).toBe(park);
    }
    expect(tops('none')).toEqual([tower, park]);
    renderer.destroy();
  });

  it('is a low block on request too, white without a data view and grey in one that is not about it', () => {
    const world = new World(6, 6, { regenerate: false });
    world.getStructureMap().addStructure({ type: 'water_tower', footprint: [{ x: 1, y: 1 }], anchor: { x: 1, y: 1 } });
    const renderer = new StructureRenderer(new Container());
    const depth = new DepthOrder();
    depth.update(world);
    const tints = (['none', 'jobs', 'utilities', 'jobs', 'none'] as const).map((view) => {
      renderer.render(world, depth, undefined, view, true);
      const [{ silhouette, resize }] = renderer.pickTargets(world);
      expect(-silhouette.minY).toBeLessThan(20);
      expect(resize).not.toBeNull();
      return (renderer.drawn(world.getStructureMap().getStructureAt(1, 1)!.id)!.body as Graphics).tint;
    });
    expect(tints).toEqual([0xffffff, NO_DATA_COLOR, 0xffffff, NO_DATA_COLOR, 0xffffff]);
    // In a light of its own, or the sunset would take its colours and the night its white.
    const { instructions } = (renderer.drawn(world.getStructureMap().getStructureAt(1, 1)!.id)!.body as Graphics).context;
    expect(new Set(instructions.flatMap(({ action, data }) => (action === 'texture' ? [] : [data.style.matrix])))).toEqual(new Set([onLowBlock(0xffffff, 'plate').matrix]));
    renderer.destroy();
  });

  it('fades the shadow with its structure, hides it under a low block, and leaves both to the scaffolding during construction', () => {
    const world = new World(6, 6, { regenerate: false });
    const container = new Container();
    const construction = new Construction();
    const renderer = new StructureRenderer(container, construction);
    const depth = new DepthOrder();
    const frame = (seconds: number, view: DataView = 'none') => {
      construction.step(seconds, true);
      depth.update(world);
      renderer.render(world, depth, undefined, view);
      return [...renderer.pickTargets(world)][0].resize;
    };
    world.getStructureMap().addStructure({ type: 'water_tower', footprint: [{ x: 1, y: 1 }], anchor: { x: 1, y: 1 } });
    renderer.markTilesChanged([{ x: 1, y: 1 }]);
    expect(frame(0)).toBeNull();
    const resize = frame(9)!;
    const [shadow, body] = container.children;
    resize(1, 0.25);
    expect([body.alpha, shadow.alpha]).toEqual([0.25, 0.25]);
    frame(0, 'traffic');
    expect(shadow.visible).toBe(false);
    frame(0);
    expect(shadow.visible).toBe(true);
    renderer.destroy();
  });

  it('sorts a structure by the depth of its anchor, and a park just above the shadows', () => {
    const world = new World(6, 6, { regenerate: false });
    const add = (type: 'water_tower' | 'park', at: number) =>
      world.getStructureMap().addStructure({ type, footprint: [{ x: at, y: at }], anchor: { x: at, y: at } });
    add('water_tower', 1);
    add('water_tower', 3);
    add('park', 4);
    add('park', 5);
    const container = new Container();
    const renderer = new StructureRenderer(container);
    const depth = new DepthOrder();
    depth.update(world);
    renderer.render(world, depth);

    const [back, front, ...parks] = container.children.filter((c) => c.zIndex !== SHADOW_Z).map((c) => c.zIndex);
    expect([back, front]).toEqual([depth.zIndexAt(1, 1), depth.zIndexAt(3, 3)]);
    expect(front).toBeGreaterThan(back);
    // Back to front, and all below the light of street lamps.
    expect(parks[0]).toBeGreaterThan(SHADOW_Z + 1);
    expect(parks[1]).toBeGreaterThan(parks[0]);
    expect(parks[1]).toBeLessThan(SHADOW_Z + 2);
    renderer.destroy();
  });
});
