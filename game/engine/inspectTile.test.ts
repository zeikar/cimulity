import { describe, it, expect, vi } from 'vitest';
import { World } from '../core/World';
import { TileType, createTile } from '../core/Tile';
import { inspectTile } from './inspectTile';
import { applyCommands, executeClick, executeDrag } from './CommandDispatcher';
import { Tool } from '../tools/Tool';
import { SERVICE_COVERAGE_THRESHOLD_RAW } from '../core/ServiceCoverageMap';
import { entranceId } from '../core/subway';
import { footprintCells } from '../core/zoneGrowth';

function makeWorld(size = 6): World {
  return new World(size, size, { regenerate: false });
}

/** A road along row 3 with a plant below it, so that buildings on row 2 have power. */
function powerRow(world: World): void {
  executeDrag(Tool.ROAD, { x: 0, y: 3 }, { x: 5, y: 3 }, world);
  executeClick(Tool.POWER_PLANT, { x: 0, y: 4 }, world);
}

describe('inspectTile', () => {
  it('names the kind of a long bridge on each of its tiles, and nothing on the road before it', () => {
    const world = new World(16, 16, { regenerate: false });
    for (let y = 0; y <= 16; y++) for (let x = 3; x <= 9; x++) world.getTerrain().unsafeSetVertexHeight(x, y, 0);
    for (let x = 0; x < 16; x++) world.getMap().setTile(x, 8, createTile(x, 8, TileType.ROAD));
    expect([1, 2, 9, 10].map((x) => inspectTile(world, { x, y: 8 })!.bridge)).toEqual([null, 'cable-stayed', 'cable-stayed', null]);
    expect(inspectTile(world, { x: 5, y: 3 })!.bridge).toBeNull();
    world.getMap().setTile(5, 9, createTile(5, 9, TileType.ROAD));
    expect(inspectTile(world, { x: 3, y: 8 })!.bridge).toBeNull();
  });

  it('returns null for out-of-bounds coordinates', () => {
    const world = makeWorld();
    expect(inspectTile(world, { x: -1, y: 0 })).toBeNull();
    expect(inspectTile(world, { x: 0, y: 99 })).toBeNull();
  });

  it('reports tile type and coordinates', () => {
    const world = makeWorld();
    world.getMap().setTile(2, 2, createTile(2, 2, TileType.ZONE_RESIDENTIAL));
    const info = inspectTile(world, { x: 2, y: 2 });
    expect(info).not.toBeNull();
    expect(info!.type).toBe(TileType.ZONE_RESIDENTIAL);
    expect(info!.x).toBe(2);
    expect(info!.y).toBe(2);
  });

  it('reports power state from the power map', () => {
    const world = makeWorld();
    const info = inspectTile(world, { x: 1, y: 1 });
    // A fresh flat world has no power source, so no tile is powered.
    expect(info!.powered).toBe(false);
  });

  it('reports a building as powered when any footprint cell is powered', () => {
    const world = makeWorld();
    // A 2x1 residential building spanning (2,2)-(3,2).
    world.getMap().setTile(2, 2, createTile(2, 2, TileType.ZONE_RESIDENTIAL));
    world.getMap().setTile(3, 2, createTile(3, 2, TileType.ZONE_RESIDENTIAL));
    world.getMap().getBuildings().addBuilding({
      type: 'residential',
      footprint: [
        { x: 2, y: 2 },
        { x: 3, y: 2 },
      ],
      anchor: { x: 2, y: 2 },
      level: 1,
      density: 0,
      age: 0,
      abandoned: false,
      frontage: 'S',
      structureRect: { x: 2, y: 2, w: 2, h: 1 },
    });
    // Power only the first footprint cell; the second stays raw-unpowered.
    const size = 6;
    world.getPowerMap().getRaw()[2 * size + 2] = 1;
    expect(world.getPowerMap().isPowered(3, 2)).toBe(false);

    // Clicking the raw-unpowered cell still reports the building powered,
    // matching isBuildingPowered (the predicate growth uses).
    expect(inspectTile(world, { x: 3, y: 2 })!.powered).toBe(true);
  });

  it('reports water state from the water map', () => {
    const world = makeWorld();
    const info = inspectTile(world, { x: 1, y: 1 });
    // A fresh flat world has no water source, so no tile is watered.
    expect(info!.watered).toBe(false);
  });

  it('reports a building as watered when any footprint cell is watered', () => {
    const world = makeWorld();
    // A 2x1 residential building spanning (2,2)-(3,2).
    world.getMap().setTile(2, 2, createTile(2, 2, TileType.ZONE_RESIDENTIAL));
    world.getMap().setTile(3, 2, createTile(3, 2, TileType.ZONE_RESIDENTIAL));
    world.getMap().getBuildings().addBuilding({
      type: 'residential',
      footprint: [
        { x: 2, y: 2 },
        { x: 3, y: 2 },
      ],
      anchor: { x: 2, y: 2 },
      level: 1,
      density: 0,
      age: 0,
      abandoned: false,
      frontage: 'S',
      structureRect: { x: 2, y: 2, w: 2, h: 1 },
    });
    // Water only the first footprint cell; the second stays raw-unwatered.
    const size = 6;
    world.getWaterMap().getRaw()[2 * size + 2] = 1;
    expect(world.getWaterMap().isWatered(3, 2)).toBe(false);

    // Clicking the raw-unwatered cell still reports the building watered,
    // matching isBuildingWatered (the predicate growth uses).
    expect(inspectTile(world, { x: 3, y: 2 })!.watered).toBe(true);
  });

  it('reports land value in [0, 1]', () => {
    const world = makeWorld();
    const info = inspectTile(world, { x: 1, y: 1 });
    expect(info!.landValue).toBeGreaterThanOrEqual(0);
    expect(info!.landValue).toBeLessThanOrEqual(1);
  });

  it('reports congestionPenalty 0 on a quiet map with no traffic', () => {
    const world = makeWorld();
    const info = inspectTile(world, { x: 1, y: 1 });
    expect(info!.congestionPenalty).toBe(0);
  });

  it('reports a nonzero congestionPenalty matching getLandValue().getCongestionPenalty when a road is jammed', () => {
    const size = 6;
    const world = makeWorld(size);
    world.getMap().setTile(2, 2, createTile(2, 2, TileType.ROAD));

    // Seed full congestion directly on the retained TrafficMap array — traffic is never
    // marked dirty, so this byte survives until land value reads it.
    world.getTrafficMap().getRaw()[2 * size + 2] = 255;
    world.markLandValueDirty();

    const info = inspectTile(world, { x: 2, y: 2 });
    expect(info!.congestionPenalty).toBeGreaterThan(0);
    expect(info!.congestionPenalty).toBe(world.getLandValue().getCongestionPenalty(2, 2));
  });

  it('drains the dirty land-value cache so a fresh edit is not reported stale', () => {
    const world = makeWorld();
    // Establish a baseline cache (flat grass → 0) with the dirty flag cleared.
    world.recomputeLandValue();
    expect(world.getLandValue().getValue(2, 2)).toBe(0);

    // Place a road and mark dirty WITHOUT recomputing — simulates building
    // while paused, before the next tick drains land value.
    world.getMap().setTile(2, 2, createTile(2, 2, TileType.ROAD));
    world.markLandValueDirty();

    // A road raises its own tile's land value; inspecting must reflect it.
    const info = inspectTile(world, { x: 2, y: 2 });
    expect(info!.landValue).toBeGreaterThan(0);
  });

  it('reports the land value at the STREET CORNER when another footprint cell is clicked', () => {
    // The growth gates read the street corner (World.tick: lv.getValue(door...)),
    // so the panel must report the same cell — otherwise a lot straddling a land-value
    // step shows a threshold as cleared that the deciding cell has not cleared.
    const world = new World(20, 20, { regenerate: false });
    world.getMap().setTile(2, 2, createTile(2, 2, TileType.ZONE_RESIDENTIAL));
    world.getMap().setTile(3, 2, createTile(3, 2, TileType.ZONE_RESIDENTIAL));
    // Road adjacent to the street corner only, so road proximity — and with it
    // land value — differs across the two footprint cells.
    world.getMap().setTile(4, 2, createTile(4, 2, TileType.ROAD));
    world.getMap().getBuildings().addBuilding({
      type: 'residential',
      footprint: [
        { x: 2, y: 2 },
        { x: 3, y: 2 },
      ],
      anchor: { x: 2, y: 2 },
      level: 1,
      density: 0,
      age: 0,
      abandoned: false,
      frontage: 'E',
      structureRect: { x: 2, y: 2, w: 2, h: 1 },
    });
    world.recomputeLandValue();

    const doorValue = world.getLandValue().getValue(3, 2);
    // Guard against a vacuous pass: if the fixture ever stops producing a spread,
    // the assertion below would hold for the wrong reason.
    expect(world.getLandValue().getValue(2, 2)).not.toBe(doorValue);

    expect(inspectTile(world, { x: 2, y: 2 })!.landValue).toBe(doorValue);
    expect(inspectTile(world, { x: 3, y: 2 })!.landValue).toBe(doorValue);
  });

  it('reports the congestion penalty at the STREET CORNER so it describes the same cell as landValue', () => {
    // landValue and congestionPenalty are shown adjacent in the panel and are two
    // halves of one figure (penalty = uncongested - value). Sourcing them from
    // different cells would make the pair incoherent.
    const size = 20;
    const world = new World(size, size, { regenerate: false });
    world.getMap().setTile(2, 2, createTile(2, 2, TileType.ZONE_RESIDENTIAL));
    world.getMap().setTile(3, 2, createTile(3, 2, TileType.ZONE_RESIDENTIAL));
    world.getMap().setTile(4, 2, createTile(4, 2, TileType.ROAD));
    world.getMap().getBuildings().addBuilding({
      type: 'residential',
      footprint: [
        { x: 2, y: 2 },
        { x: 3, y: 2 },
      ],
      anchor: { x: 2, y: 2 },
      level: 1,
      density: 0,
      age: 0,
      abandoned: false,
      frontage: 'E',
      structureRect: { x: 2, y: 2, w: 2, h: 1 },
    });
    // Jam the road so the penalty is nonzero, and distance-weighted differently at
    // each footprint cell (Chebyshev 1 from the street corner, 2 from the other one).
    world.getTrafficMap().getRaw()[2 * size + 4] = 255;
    world.markLandValueDirty();
    world.recomputeLandValueIfDirty();

    const doorPenalty = world.getLandValue().getCongestionPenalty(3, 2);
    // Non-vacuous: the two cells must genuinely disagree, and the penalty must be real.
    expect(doorPenalty).toBeGreaterThan(0);
    expect(world.getLandValue().getCongestionPenalty(2, 2)).not.toBe(doorPenalty);

    expect(inspectTile(world, { x: 2, y: 2 })!.congestionPenalty).toBe(doorPenalty);
  });

  it.each([[1, 0.08], [2, 0.06], [3, 0.04], [4, 0.02], [5, 0]])('reports what shops add and industry takes at the STREET CORNER, %i tiles from both, and no more once they are gone', (d, points) => {
    const world = new World(20, 6, { regenerate: false });
    // Both a row below the street corner (8, 3): right beside it, they are 2 tiles from the clicked cell.
    const [behind, shop, factory] = [{ x: 8, y: 2 }, { x: 8 - d, y: 4 }, { x: 8 + d, y: 4 }];
    // The base must be above the loss, or there is nothing to take it from.
    executeDrag(Tool.ROAD, { x: 0, y: 5 }, { x: 19, y: 5 }, world);
    for (const [type, at, footprint] of [['residential', behind, [behind, { x: 8, y: 3 }]], ['commercial', shop, [shop]], ['industrial', factory, [factory]]] as const) {
      for (const c of footprint) world.getMap().setTile(c.x, c.y, createTile(c.x, c.y, `zone_${type}` as TileType));
      world.getMap().getBuildings().addBuilding({ type, footprint: [...footprint], anchor: at, level: 1, density: 0, age: 0, abandoned: false, frontage: 'S', structureRect: { ...at, w: 1, h: footprint.length } });
    }
    world.markLaborDirty();
    const info = inspectTile(world, behind)!;
    expect([info.shopGain, info.industryLoss]).toEqual([expect.closeTo(points, 6), expect.closeTo(points, 6)]);
    expect(inspectTile(world, shop)).toMatchObject({ shopGain: 0, industryLoss: 0 });

    // Without a tick, as while paused.
    executeClick(Tool.BULLDOZE, shop, world);
    executeClick(Tool.BULLDOZE, factory, world);
    expect(inspectTile(world, behind)).toMatchObject({ shopGain: 0, industryLoss: 0 });
  });

  it('says what water nearby adds, at once when the player makes a lake or fills it up', () => {
    const world = new World(20, 6, { regenerate: false });
    executeDrag(Tool.ROAD, { x: 0, y: 5 }, { x: 19, y: 5 }, world);
    const at = () => inspectTile(world, { x: 9, y: 2 })!;
    const gain = () => at().waterGain;
    expect(gain()).toBe(0);
    executeClick(Tool.TERRAIN_DOWN, { x: 6, y: 2 }, world);
    const [wet] = [5, 6, 7, 8].filter((x) => world.isWater(x, 2)).slice(-1);
    const byWater = 0.25 * (1 - (9 - wet) / 5);
    expect([gain(), at().amenityGain]).toEqual([expect.closeTo(byWater, 6), expect.closeTo(byWater, 6)]);
    // A park farther off takes some of the credit, but not of what the strongest gives.
    const park = { x: 13, y: 2 };
    world.getStructureMap().addStructure({ type: 'park', anchor: park, footprint: [park] });
    world.markLandValueDirty();
    expect([gain(), at().amenityGain]).toEqual([expect.closeTo(byWater - 0.05, 6), expect.closeTo(byWater, 6)]);
    world.getStructureMap().removeStructure(world.getStructureMap().getStructureAt(13, 2)!.id);
    executeClick(Tool.TERRAIN_UP, { x: 6, y: 2 }, world);
    expect(gain()).toBe(0);
  });

  it('reports the service coverage at the STREET CORNER when another footprint cell is clicked', () => {
    // World.tick: "Graded fields (land value, coverage) gate at the STREET CORNER; binary fields
    // (power, water) scan the FOOTPRINT." All four coverage gates read that cell,
    // so another cell reading its own coverage could show green while the street corner
    // blocks growth — the same misleading wait state as the land-value case.
    const size = 20;
    const world = new World(size, size, { regenerate: false });
    world.getMap().setTile(2, 2, createTile(2, 2, TileType.ZONE_RESIDENTIAL));
    world.getMap().setTile(3, 2, createTile(3, 2, TileType.ZONE_RESIDENTIAL));
    world.getMap().getBuildings().addBuilding({
      type: 'residential',
      footprint: [
        { x: 2, y: 2 },
        { x: 3, y: 2 },
      ],
      anchor: { x: 2, y: 2 },
      level: 1,
      density: 0,
      age: 0,
      abandoned: false,
      frontage: 'S',
      structureRect: { x: 2, y: 2, w: 2, h: 1 },
    });

    // Cover the other cell only; the street corner (2, 2) stays at 0, so every gate is shut.
    const covered = 200;
    world.getServiceCoverageMap().getRaw()[2 * size + 3] = covered;
    world.getFireCoverageMap().getRaw()[2 * size + 3] = covered;
    world.getHospitalCoverageMap().getRaw()[2 * size + 3] = covered;
    world.getSchoolCoverageMap().getRaw()[2 * size + 3] = covered;

    // Non-vacuous: read the maps back, not the literal. A wrong stride would leave the
    // clicked cell at 0, and the assertions below would then hold for the wrong reason.
    for (const map of [
      world.getServiceCoverageMap(),
      world.getFireCoverageMap(),
      world.getHospitalCoverageMap(),
      world.getSchoolCoverageMap(),
    ]) {
      expect(map.getCoverage(3, 2)).toBeGreaterThanOrEqual(SERVICE_COVERAGE_THRESHOLD_RAW);
      expect(map.getCoverage(2, 2)).toBeLessThan(SERVICE_COVERAGE_THRESHOLD_RAW);
    }

    const info = inspectTile(world, { x: 3, y: 2 })!;
    // The street corner decides, so every gate reads shut and every number reads 0.
    expect(info.serviceCovered).toBe(false);
    expect(info.fireServiceCovered).toBe(false);
    expect(info.hospitalServiceCovered).toBe(false);
    expect(info.schoolServiceCovered).toBe(false);
    expect(info.coverage).toBe(0);
    expect(info.fireCoverage).toBe(0);
    expect(info.hospitalCoverage).toBe(0);
    expect(info.schoolCoverage).toBe(0);
  });

  it('reports the clicked cell service coverage when no building occupies the tile', () => {
    // The redirect to the street corner is building-scoped; bare land still describes itself.
    const size = 20;
    const world = new World(size, size, { regenerate: false });
    world.getServiceCoverageMap().getRaw()[2 * size + 3] = 200;

    const info = inspectTile(world, { x: 3, y: 2 })!;
    expect(info.serviceCovered).toBe(true);
    expect(info.coverage).toBeCloseTo(200 / 255);
  });

  it('reports the clicked cell land value when no building occupies the tile', () => {
    // The redirect applies to building cells only — a bare tile still
    // describes itself.
    const world = new World(20, 20, { regenerate: false });
    world.getMap().setTile(4, 2, createTile(4, 2, TileType.ROAD));
    world.recomputeLandValue();

    expect(inspectTile(world, { x: 3, y: 2 })!.landValue).toBe(
      world.getLandValue().getValue(3, 2),
    );
  });

  it('surfaces a grown building occupying the tile', () => {
    const world = makeWorld();
    powerRow(world);
    world.getMap().setTile(2, 2, createTile(2, 2, TileType.ZONE_RESIDENTIAL));
    // A 1-wide lot capped at density tier 1 (level 5, density 1) — the built-out
    // state a width-1 lot can actually reach.
    world.getMap().getBuildings().addBuilding({
      type: 'residential',
      footprint: [{ x: 2, y: 2 }],
      anchor: { x: 2, y: 2 },
      level: 5,
      density: 1,
      age: 5,
      abandoned: false,
      frontage: 'S',
      structureRect: { x: 2, y: 2, w: 1, h: 1 },
    });
    const info = inspectTile(world, { x: 2, y: 2 });
    // capacity = 1 * 1 * 5 * DENSITY_CAPACITY_UNITS[1] (7) = 35.
    expect(info!.building).toEqual({
      type: 'residential',
      level: 5,
      density: 1,
      abandoned: false,
      capacity: 35,
      tax: 1050,
      upkeep: 840,
      besideRoad: true,
      land: { width: 1, depth: 1 },
      allowed: { density: 1, floorAreaRatio: 500, floors: 8 },
      largest: false,
      joins: true,
      roomForShop: true,
      parkBeside: null,
      serviceSite: null,
      blockers: ['full'],
    });
    expect(info!.structure).toBeNull();
  });

  it.each([[3, 3, true], [3, 2, false], [2, 3, false]])('reports whether a building of %i by %i is as large as buildings get', (w, h, largest) => {
    const world = makeWorld();
    const footprint = Array.from({ length: w * h }, (_, i) => ({ x: i % w, y: Math.floor(i / w) }));
    world.getMap().getBuildings().addBuilding({ type: 'residential', footprint, anchor: { x: 0, y: 0 }, level: 5, density: 2, age: 0, abandoned: false, frontage: 'S', structureRect: { x: 0, y: 0, w, h } });
    expect(inspectTile(world, { x: 0, y: 0 })!.building!.largest).toBe(largest);
  });

  it('reports room for a shop right beside the street corner: free ground at a road, or the garden of a neighbour', () => {
    const world = new World(12, 8, { regenerate: false });
    executeDrag(Tool.ROAD, { x: 0, y: 5 }, { x: 11, y: 5 }, world);
    world.setMilestone(2);
    /** Homes on lots two tiles deep, each with a garden behind it. */
    const home = (x: number) => {
      const footprint = [{ x, y: 3 }, { x, y: 4 }];
      for (const c of footprint) world.getMap().setTile(c.x, c.y, createTile(c.x, c.y, TileType.ZONE_RESIDENTIAL));
      world.getMap().getBuildings().addBuilding({ type: 'residential', footprint, anchor: footprint[0], level: 3, density: 0, age: 0, abandoned: false, frontage: 'S', structureRect: { x, y: 4, w: 1, h: 1 } });
    };
    const hasRoom = (x: number) => inspectTile(world, { x, y: 4 })!.building!.roomForShop;
    for (const x of [4, 5, 6]) home(x);
    expect([4, 5, 6].map(hasRoom)).toEqual([true, false, true]);

    // A garden with a road behind it is enough, but not the own one.
    executeClick(Tool.ROAD, { x: 5, y: 2 }, world);
    expect(hasRoom(5)).toBe(false);
    executeClick(Tool.ROAD, { x: 4, y: 2 }, world);
    expect(hasRoom(5)).toBe(true);

    // What takes no shop is no room: a park, a track, a slope too steep for walls, water, and the road itself.
    executeDrag(Tool.BULLDOZE, { x: 4, y: 2 }, { x: 5, y: 2 }, world);
    executeClick(Tool.PARK, { x: 7, y: 4 }, world);
    expect(hasRoom(6)).toBe(false);
    executeClick(Tool.BULLDOZE, { x: 7, y: 4 }, world);
    expect(hasRoom(6)).toBe(true);
    world.getRails().set(7, 4, true);
    expect(hasRoom(6)).toBe(false);
    world.getRails().set(7, 4, false);
    world.getTerrain().unsafeSetVertexHeight(8, 4, 3);
    expect(hasRoom(6)).toBe(true);
    world.getTerrain().unsafeSetVertexHeight(8, 4, 4);
    expect(hasRoom(6)).toBe(false);
  });

  it('counts what a park beside the door adds at the worst place there that can take one', () => {
    const world = new World(16, 10, { regenerate: false });
    executeDrag(Tool.ROAD, { x: 0, y: 6 }, { x: 15, y: 6 }, world);
    const home = (x: number, w: number) => {
      const footprint = [...Array(w * 2).keys()].map((i) => ({ x: x + (i % w), y: 4 + Math.floor(i / w) }));
      for (const c of footprint) world.getMap().setTile(c.x, c.y, createTile(c.x, c.y, TileType.ZONE_RESIDENTIAL));
      world.getMap().getBuildings().addBuilding({ type: 'residential', footprint, anchor: { x, y: 4 }, level: 3, density: 0, age: 0, abandoned: false, frontage: 'S', structureRect: { x, y: 5, w, h: 1 } });
    };
    const beside = (x: number) => inspectTile(world, { x, y: 5 })!.building!.parkBeside;
    const adds = (x: number) => beside(x)!.gain;
    home(4, 1);
    home(8, 2);
    expect(beside(4), 'before parks unlock').toBeNull();
    world.setMilestone(2);
    expect(adds(4)).toBeCloseTo(0.2);
    // At its far end it stands two tiles from the corner where land value counts.
    expect(adds(8)).toBeCloseTo(0.15);
    // It could take the last shop land beside the door.
    home(13, 1);
    expect(adds(13)).toBeCloseTo(0.2);
    world.getMap().setTile(12, 5, createTile(12, 5, TileType.ZONE_COMMERCIAL));
    expect(adds(13)).toBeCloseTo(0.2 - 0.1 / 3);
    // Each promise is kept wherever the park goes: beside it, or on the garden of a home.
    for (const [x, at] of [[8, { x: 10, y: 5 }], [4, { x: 4, y: 4 }]] as const) {
      const before = inspectTile(world, { x, y: 5 })!;
      expect(executeClick(Tool.PARK, at, world).changedTiles).toEqual([at]);
      expect(inspectTile(world, { x, y: 5 })!.landValue).toBeCloseTo(before.landValue + before.building!.parkBeside!.gain);
    }
    expect(adds(4)).toBeCloseTo(0);
  });

  it('says whether a park beside the door would have to take a yard', () => {
    const world = new World(9, 4, { regenerate: false });
    executeDrag(Tool.ROAD, { x: 0, y: 3 }, { x: 8, y: 3 }, world);
    world.setMilestone(2);
    for (const x of [3, 4, 5]) {
      const footprint = [{ x, y: 1 }, { x, y: 2 }];
      for (const c of footprint) world.getMap().setTile(c.x, c.y, createTile(c.x, c.y, TileType.ZONE_RESIDENTIAL));
      world.getMap().getBuildings().addBuilding({ type: 'residential', footprint, anchor: footprint[0], level: 3, density: 0, age: 0, abandoned: false, frontage: 'S', structureRect: { x, y: 2, w: 1, h: 1 } });
    }
    expect([3, 4, 5].map((x) => inspectTile(world, { x, y: 2 })!.building!.parkBeside!.onYard)).toEqual([false, true, false]);
  });

  it('counts the tiles by road to the nearest place where a service can stand, as far as its cover', () => {
    const world = new World(40, 5, { regenerate: false });
    executeDrag(Tool.ROAD, { x: 0, y: 2 }, { x: 39, y: 2 }, world);
    world.setMilestone(2);
    // Zones take all the land, so nothing stands free.
    executeDrag(Tool.ZONE_RESIDENTIAL, { x: 0, y: 0 }, { x: 39, y: 1 }, world);
    executeDrag(Tool.ZONE_RESIDENTIAL, { x: 0, y: 3 }, { x: 39, y: 4 }, world);
    world.getMap().getBuildings().addBuilding({ type: 'residential', footprint: [{ x: 4, y: 1 }], anchor: { x: 4, y: 1 }, level: 3, density: 0, age: 0, abandoned: false, frontage: 'S', structureRect: { x: 4, y: 1, w: 1, h: 1 } });
    const site = () => inspectTile(world, { x: 4, y: 1 })!.building!.serviceSite;
    expect(site()).toBeNull();
    executeDrag(Tool.BULLDOZE, { x: 28, y: 3 }, { x: 29, y: 4 }, world);
    expect(site(), 'where the cover has faded to nothing').toBeNull();
    executeDrag(Tool.BULLDOZE, { x: 14, y: 3 }, { x: 14, y: 4 }, world);
    expect(site(), 'too narrow').toBeNull();
    executeDrag(Tool.BULLDOZE, { x: 15, y: 3 }, { x: 15, y: 4 }, world);
    expect(site()).toBe(10);
    // As its cover says once it stands there.
    expect(executeClick(Tool.HOSPITAL, { x: 14, y: 3 }, world).changedTiles).toHaveLength(4);
    expect(inspectTile(world, { x: 4, y: 1 })!.hospitalCoverage).toBeCloseTo(1 - 10 / world.serviceRange(), 2);
  });

  it('says of a bus stop how many others it is joined to, whether two of them are far enough apart for a bus, and who uses it', () => {
    const world = makeWorld(24);
    for (let x = 0; x < 24; x++) world.getMap().setTile(x, 5, createTile(x, 5, TileType.ROAD));
    const at = (x: number) => inspectTile(world, { x, y: 5 })!.busStop;
    const alone = { joined: 0, usable: false, riders: 0, joins: null, slow: false };
    expect(at(2)).toBeNull();
    world.getBusStops().set(2, 5, true);
    world.markTrafficDirty();
    expect(at(2)).toEqual(alone);
    world.getBusStops().set(5, 5, true);
    expect(at(2)).toEqual({ ...alone, joined: 1 });
    world.getBusStops().set(8, 5, true);
    // The one in the middle is too near both to ride to, but it can be what joins them, and their bus calls there.
    for (const x of [2, 5, 8]) expect(at(x)).toEqual({ ...alone, joined: 2, usable: true });
    world.getBusStops().set(8, 5, false);
    world.getBusStops().set(7, 5, true);
    for (const x of [2, 5, 7]) expect(at(x)).toEqual({ ...alone, joined: 2 });
    world.getBusStops().set(7, 5, false);
    world.getBusStops().set(8, 5, true);

    vi.spyOn(world, 'getBuses').mockReturnValue({ ...world.getBuses(), byStop: new Map([[5 * 24 + 8, 124]]) });
    const traffic = new Uint8Array(24 * 24).fill(127);
    vi.spyOn(world.getTrafficMap(), 'getUnrelieved').mockReturnValue(traffic);
    expect(at(8)).toEqual({ ...alone, joined: 2, usable: true, riders: 124 });
    traffic.fill(128);
    expect(at(8)!.slow).toBe(true);
  });

  it('says of a subway entrance how many it is joined to, whether one can ride from there, and who does', () => {
    const world = makeWorld(24);
    world.setMilestone(5);
    world.setMoney(10_000_000);
    for (let x = 0; x < 24; x++) world.getMap().setTile(x, 5, createTile(x, 5, TileType.ROAD));
    const at = (x: number) => inspectTile(world, { x, y: 5 })!.entrance;
    const alone = { entrances: 0, stations: 0, usable: false, riders: 0, bus: null };
    expect(at(2)).toBeNull();
    executeClick(Tool.SUBWAY, { x: 2, y: 5 }, world);
    expect(at(2)).toEqual(alone);
    executeClick(Tool.SUBWAY, { x: 7, y: 5 }, world);
    expect(at(2)).toEqual({ ...alone, entrances: 1 });
    executeClick(Tool.SUBWAY, { x: 8, y: 5 }, world);
    expect([2, 7, 8].map((x) => at(x)!.usable)).toEqual([true, false, true]);
    // Where one can ride, one can change.
    expect([2, 7, 8].map((x) => at(x)!.bus)).toEqual([{ stops: 0, changes: 0 }, null, { stops: 0, changes: 0 }]);

    vi.spyOn(world, 'getSubwayRiders').mockReturnValue({ ...world.getSubwayRiders(), byStop: new Map([[entranceId(5 * 24 + 8), 124]]) });
    expect(at(8)).toEqual({ ...alone, entrances: 2, usable: true, riders: 124, bus: { stops: 0, changes: 0 } });
  });

  it('says of a Central Station who takes the subway there, once an entrance is near and another stop is far enough away', () => {
    const world = makeWorld(24);
    world.setMilestone(5);
    world.setMoney(10_000_000);
    for (let x = 0; x < 24; x++) world.getMap().setTile(x, 5, createTile(x, 5, TileType.ROAD));
    executeClick(Tool.CENTRAL_STATION, { x: 2, y: 6 }, world);
    const subway = () => inspectTile(world, { x: 2, y: 6 })!.structure!.subway;
    expect(subway()).toBeNull();
    executeClick(Tool.SUBWAY, { x: 4, y: 5 }, world);
    expect(subway()).toBeNull();
    executeClick(Tool.SUBWAY, { x: 14, y: 5 }, world);
    expect(subway()).toEqual({ riders: 0 });
    expect(inspectTile(world, { x: 14, y: 5 })!.entrance).toMatchObject({ entrances: 1, stations: 1, usable: true });
  });

  it('reports capacity 300 and what the land allows for a built-out 3x2 lot at density tier 2', () => {
    const world = makeWorld();
    const footprint = footprintCells({ x: 1, y: 2, w: 3, h: 2 });
    for (const { x, y } of footprint) world.getMap().setTile(x, y, createTile(x, y, TileType.ZONE_RESIDENTIAL));
    world.getMap().getBuildings().addBuilding({
      type: 'residential',
      footprint,
      anchor: { x: 1, y: 2 },
      level: 5,
      density: 2,
      age: 5,
      abandoned: false,
      frontage: 'S',
      structureRect: { x: 1, y: 2, w: 3, h: 2 },
    });
    const info = inspectTile(world, { x: 2, y: 2 });
    // capacity = 3 * 2 * 5 * DENSITY_CAPACITY_UNITS[2] (10) = 300.
    expect(info!.building!.capacity).toBe(300);
    expect(info!.building!.land).toEqual({ width: 3, depth: 2 });
    expect(info!.building!.allowed).toEqual({ density: 2, floorAreaRatio: 800, floors: 20 });
  });

  it('reports a width of 2 for a W-frontage lot 1 wide x 2 tall (width measured along the depth-perpendicular axis)', () => {
    const world = makeWorld();
    world.getMap().setTile(2, 2, createTile(2, 2, TileType.ZONE_RESIDENTIAL));
    world.getMap().setTile(2, 3, createTile(2, 3, TileType.ZONE_RESIDENTIAL));
    // A 2-cell-along-the-width-axis footprint only exists after a merge (mergePolicy.ts),
    // which requires both parents at ZONE_MAX_LEVEL first — so level must be 5, not a
    // fresh-spawn 1. Density 1 is what each 1-wide parent had, and all that this land allows.
    world.getMap().getBuildings().addBuilding({
      type: 'residential',
      footprint: [{ x: 2, y: 2 }, { x: 2, y: 3 }],
      anchor: { x: 2, y: 2 },
      level: 5,
      density: 1,
      age: 0,
      abandoned: false,
      frontage: 'W',
      structureRect: { x: 2, y: 2, w: 1, h: 2 },
    });
    const info = inspectTile(world, { x: 2, y: 2 });
    // lot is 1 wide x 2 tall; for W/E frontage the width-along-frontage axis is
    // lot.h, not lot.w — so this must read 2, not 1 (the N/S-axis answer).
    // capacity = 1 * 2 * 5 * DENSITY_CAPACITY_UNITS[1] (7) = 70.
    expect(info!.building!.capacity).toBe(70);
    expect(info!.building!.land).toEqual({ width: 2, depth: 1 });
    expect(info!.building!.allowed.density).toBe(1);
  });

  it('surfaces abandoned:true for an abandoned building and abandoned:false for an active one', () => {
    const world = makeWorld();
    world.getMap().setTile(1, 1, createTile(1, 1, TileType.ZONE_RESIDENTIAL));
    world.getMap().getBuildings().addBuilding({
      type: 'residential',
      footprint: [{ x: 1, y: 1 }],
      anchor: { x: 1, y: 1 },
      level: 2,
      density: 0,
      age: 10,
      abandoned: true,
      frontage: 'S',
      structureRect: { x: 1, y: 1, w: 1, h: 1 },
    });
    const abandonedInfo = inspectTile(world, { x: 1, y: 1 });
    expect(abandonedInfo!.building).toMatchObject({ abandoned: true, tax: 0, upkeep: 0 });

    world.getMap().setTile(2, 2, createTile(2, 2, TileType.ZONE_COMMERCIAL));
    world.getMap().getBuildings().addBuilding({
      type: 'commercial',
      footprint: [{ x: 2, y: 2 }],
      anchor: { x: 2, y: 2 },
      level: 1,
      density: 0,
      age: 3,
      abandoned: false,
      frontage: 'S',
      structureRect: { x: 2, y: 2, w: 1, h: 1 },
    });
    const activeInfo = inspectTile(world, { x: 2, y: 2 });
    expect(activeInfo!.building!.abandoned).toBe(false);
  });

  it('tax and upkeep of all buildings add up to what the city settles, also when some or all are dark', () => {
    const world = makeWorld();
    powerRow(world);
    const others = world.monthlyUpkeep();
    for (const [x, level] of [[0, 1], [2, 3], [4, 5]] as const) {
      world.getMap().setTile(x, 2, createTile(x, 2, TileType.ZONE_RESIDENTIAL));
      world.getMap().getBuildings().addBuilding({
        type: 'residential', footprint: [{ x, y: 2 }], anchor: { x, y: 2 }, level, density: 0, age: 0,
        abandoned: false, frontage: 'S', structureRect: { x, y: 2, w: 1, h: 1 },
      });
    }
    const expectTax = (...taxes: number[]) => {
      const buildings = [0, 2, 4].map((x) => inspectTile(world, { x, y: 2 })!.building!);
      expect(buildings.map(({ tax }) => tax)).toEqual(taxes);
      expect(taxes.reduce((sum, tax) => sum + tax)).toBe(world.monthlyTaxIncome());
      return buildings;
    };
    const buildings = expectTax(150, 450, 750);
    expect(buildings.map(({ upkeep }) => upkeep)).toEqual([0, 180, 600]);
    expect(buildings.reduce((sum, { upkeep }) => sum + upkeep, others)).toBe(world.monthlyUpkeep());

    executeClick(Tool.BULLDOZE, { x: 3, y: 3 }, world);
    expectTax(150, 450, 375);
    // The road still touches the last building, but the plant does not reach that part of it.
    expect(inspectTile(world, { x: 4, y: 2 })!.building!.besideRoad).toBe(true);
    executeClick(Tool.BULLDOZE, { x: 0, y: 4 }, world);
    expectTax(75, 225, 375);
    executeClick(Tool.BULLDOZE, { x: 2, y: 3 }, world);
    expect(inspectTile(world, { x: 2, y: 2 })!.building!.besideRoad).toBe(false);
  });

  it('surfaces a placed structure occupying the tile', () => {
    const world = makeWorld();
    world.getStructureMap().addStructure({
      type: 'power_plant',
      footprint: [
        { x: 1, y: 1 },
        { x: 2, y: 1 },
        { x: 1, y: 2 },
        { x: 2, y: 2 },
      ],
      anchor: { x: 1, y: 1 },
    });
    const info = inspectTile(world, { x: 2, y: 2 });
    expect(info!.structure).toEqual({ type: 'power_plant', connected: false, rail: null, subway: null, bus: null, plant: { output: 400, city: { need: 0, supply: 0 } }, ships: null, visitors: null });
    expect(info!.building).toBeNull();
  });

  it('reports no building or structure on empty terrain', () => {
    const world = makeWorld();
    const info = inspectTile(world, { x: 0, y: 0 });
    expect(info!.building).toBeNull();
    expect(info!.structure).toBeNull();
  });

  describe('service coverage', () => {
    const SIZE = 6;

    it('reports coverage matching getCoverage/255 and serviceCovered true for a covered tile', () => {
      const world = makeWorld(SIZE);
      // Seed raw=128 at (2,2) — well above the threshold.
      world.getServiceCoverageMap().getRaw()[2 * SIZE + 2] = 128;
      const info = inspectTile(world, { x: 2, y: 2 })!;
      expect(info.coverage).toBeCloseTo(128 / 255);
      expect(info.serviceCovered).toBe(true);
    });

    it('reports serviceCovered false for a tile at raw 63 (one below threshold)', () => {
      const world = makeWorld(SIZE);
      // SERVICE_COVERAGE_THRESHOLD_RAW = 64; raw 63 must NOT be covered.
      world.getServiceCoverageMap().getRaw()[1 * SIZE + 1] = SERVICE_COVERAGE_THRESHOLD_RAW - 1;
      const info = inspectTile(world, { x: 1, y: 1 })!;
      expect(info.serviceCovered).toBe(false);
      expect(info.coverage).toBeCloseTo((SERVICE_COVERAGE_THRESHOLD_RAW - 1) / 255);
    });

    it('reports serviceCovered true for a tile exactly at threshold (raw 64)', () => {
      const world = makeWorld(SIZE);
      world.getServiceCoverageMap().getRaw()[1 * SIZE + 1] = SERVICE_COVERAGE_THRESHOLD_RAW;
      const info = inspectTile(world, { x: 1, y: 1 })!;
      expect(info.serviceCovered).toBe(true);
    });

    it('reports coverage 0 and serviceCovered false for an uncovered tile', () => {
      const world = makeWorld(SIZE);
      // Raw array defaults to 0 — no seeding needed.
      const info = inspectTile(world, { x: 3, y: 3 })!;
      expect(info.coverage).toBe(0);
      expect(info.serviceCovered).toBe(false);
    });
  });

  describe('fire coverage', () => {
    const SIZE = 6;

    it('reports fireCoverage matching getCoverage/255 and fireServiceCovered true for a covered tile', () => {
      const world = makeWorld(SIZE);
      // Seed raw=128 at (2,2) — well above the threshold.
      world.getFireCoverageMap().getRaw()[2 * SIZE + 2] = 128;
      const info = inspectTile(world, { x: 2, y: 2 })!;
      expect(info.fireCoverage).toBeCloseTo(128 / 255);
      expect(info.fireServiceCovered).toBe(true);
    });

    it('reports fireServiceCovered false for a tile at raw 63 (one below threshold)', () => {
      const world = makeWorld(SIZE);
      // SERVICE_COVERAGE_THRESHOLD_RAW = 64; raw 63 must NOT be covered.
      world.getFireCoverageMap().getRaw()[1 * SIZE + 1] = SERVICE_COVERAGE_THRESHOLD_RAW - 1;
      const info = inspectTile(world, { x: 1, y: 1 })!;
      expect(info.fireServiceCovered).toBe(false);
      expect(info.fireCoverage).toBeCloseTo((SERVICE_COVERAGE_THRESHOLD_RAW - 1) / 255);
    });

    it('reports fireServiceCovered true for a tile exactly at threshold (raw 64)', () => {
      const world = makeWorld(SIZE);
      world.getFireCoverageMap().getRaw()[1 * SIZE + 1] = SERVICE_COVERAGE_THRESHOLD_RAW;
      const info = inspectTile(world, { x: 1, y: 1 })!;
      expect(info.fireServiceCovered).toBe(true);
    });

    it('reports fireCoverage 0 and fireServiceCovered false for an uncovered tile', () => {
      const world = makeWorld(SIZE);
      // Raw array defaults to 0 — no seeding needed.
      const info = inspectTile(world, { x: 3, y: 3 })!;
      expect(info.fireCoverage).toBe(0);
      expect(info.fireServiceCovered).toBe(false);
    });
  });

  describe('hospital coverage', () => {
    const SIZE = 6;

    it('reports hospitalCoverage matching getCoverage/255 and hospitalServiceCovered true for a covered tile', () => {
      const world = makeWorld(SIZE);
      // Seed raw=128 at (2,2) — well above the threshold.
      world.getHospitalCoverageMap().getRaw()[2 * SIZE + 2] = 128;
      const info = inspectTile(world, { x: 2, y: 2 })!;
      expect(info.hospitalCoverage).toBeCloseTo(128 / 255);
      expect(info.hospitalServiceCovered).toBe(true);
    });

    it('reports hospitalServiceCovered false for a tile at raw 63 (one below threshold)', () => {
      const world = makeWorld(SIZE);
      // SERVICE_COVERAGE_THRESHOLD_RAW = 64; raw 63 must NOT be covered.
      world.getHospitalCoverageMap().getRaw()[1 * SIZE + 1] = SERVICE_COVERAGE_THRESHOLD_RAW - 1;
      const info = inspectTile(world, { x: 1, y: 1 })!;
      expect(info.hospitalServiceCovered).toBe(false);
      expect(info.hospitalCoverage).toBeCloseTo((SERVICE_COVERAGE_THRESHOLD_RAW - 1) / 255);
    });

    it('reports hospitalServiceCovered true for a tile exactly at threshold (raw 64)', () => {
      const world = makeWorld(SIZE);
      world.getHospitalCoverageMap().getRaw()[1 * SIZE + 1] = SERVICE_COVERAGE_THRESHOLD_RAW;
      const info = inspectTile(world, { x: 1, y: 1 })!;
      expect(info.hospitalServiceCovered).toBe(true);
    });

    it('reports hospitalCoverage 0 and hospitalServiceCovered false for an uncovered tile', () => {
      const world = makeWorld(SIZE);
      // Raw array defaults to 0 — no seeding needed.
      const info = inspectTile(world, { x: 3, y: 3 })!;
      expect(info.hospitalCoverage).toBe(0);
      expect(info.hospitalServiceCovered).toBe(false);
    });
  });

  describe('school coverage', () => {
    const SIZE = 6;

    it('reports schoolCoverage matching getCoverage/255 and schoolServiceCovered true for a covered tile', () => {
      const world = makeWorld(SIZE);
      // Seed raw=128 at (2,2) — well above the threshold.
      world.getSchoolCoverageMap().getRaw()[2 * SIZE + 2] = 128;
      const info = inspectTile(world, { x: 2, y: 2 })!;
      expect(info.schoolCoverage).toBeCloseTo(128 / 255);
      expect(info.schoolServiceCovered).toBe(true);
    });

    it('reports schoolServiceCovered false for a tile at raw 63 (one below threshold)', () => {
      const world = makeWorld(SIZE);
      // SERVICE_COVERAGE_THRESHOLD_RAW = 64; raw 63 must NOT be covered.
      world.getSchoolCoverageMap().getRaw()[1 * SIZE + 1] = SERVICE_COVERAGE_THRESHOLD_RAW - 1;
      const info = inspectTile(world, { x: 1, y: 1 })!;
      expect(info.schoolServiceCovered).toBe(false);
      expect(info.schoolCoverage).toBeCloseTo((SERVICE_COVERAGE_THRESHOLD_RAW - 1) / 255);
    });

    it('reports schoolServiceCovered true for a tile exactly at threshold (raw 64)', () => {
      const world = makeWorld(SIZE);
      world.getSchoolCoverageMap().getRaw()[1 * SIZE + 1] = SERVICE_COVERAGE_THRESHOLD_RAW;
      const info = inspectTile(world, { x: 1, y: 1 })!;
      expect(info.schoolServiceCovered).toBe(true);
    });

    it('reports schoolCoverage 0 and schoolServiceCovered false for an uncovered tile', () => {
      const world = makeWorld(SIZE);
      // Raw array defaults to 0 — no seeding needed.
      const info = inspectTile(world, { x: 3, y: 3 })!;
      expect(info.schoolCoverage).toBe(0);
      expect(info.schoolServiceCovered).toBe(false);
    });
  });

  it('reports whether a road touches a structure; a corner does not count', () => {
    const world = makeWorld(8);
    executeClick(Tool.POWER_PLANT, { x: 2, y: 2 }, world);
    executeClick(Tool.ROAD, { x: 4, y: 4 }, world);
    expect(inspectTile(world, { x: 2, y: 2 })!.structure!.connected).toBe(false);
    executeClick(Tool.ROAD, { x: 4, y: 3 }, world);
    expect(inspectTile(world, { x: 2, y: 2 })!.structure!.connected).toBe(true);
  });

  it('reports of a landmark whether a road with power touches it, which lights it, and how far parks reach', () => {
    const world = makeWorld(8);
    const at = { x: 2, y: 2 };
    const look = () => {
      const { structure, parkRadius } = inspectTile(world, at)!;
      return [structure?.connected, parkRadius];
    };
    expect(look()).toEqual([undefined, 4]);
    world.setMoney(1_000_000);
    applyCommands([{ kind: 'place-structure', ...at, structureType: 'botanical_garden' }], world);
    expect(look()).toEqual([false, 6]);
    executeDrag(Tool.ROAD, { x: 0, y: 5 }, { x: 7, y: 5 }, world);
    expect(look()).toEqual([false, 6]);
    executeClick(Tool.POWER_PLANT, { x: 0, y: 6 }, world);
    expect(look()).toEqual([true, 6]);
    executeClick(Tool.BULLDOZE, at, world);
    expect(look()).toEqual([undefined, 4]);
  });

  it('reports the congestion of a road tile and none beside it', () => {
    const world = makeWorld();
    world.getMap().setTile(2, 2, createTile(2, 2, TileType.ROAD));
    world.getTrafficMap().getRaw()[2 * 6 + 2] = 255;
    expect(inspectTile(world, { x: 2, y: 2 })!.traffic).toBe(1);
    expect(inspectTile(world, { x: 3, y: 2 })!.traffic).toBe(0);
  });

  it('tells flat ground, slopes and water apart', () => {
    const world = makeWorld(8);
    expect(inspectTile(world, { x: 2, y: 2 })!.ground).toBe('flat');
    executeClick(Tool.TERRAIN_UP, { x: 2, y: 2 }, world);
    expect(inspectTile(world, { x: 3, y: 2 })!.ground).toBe('slope');
    for (let i = 0; i < 3; i++) executeClick(Tool.TERRAIN_DOWN, { x: 5, y: 5 }, world);
    expect(inspectTile(world, { x: 5, y: 5 })!.ground).toBe('water');
  });

  describe('empty zones', () => {
    /** A road along y = 1 and homes zoned three deep below it. */
    function zoned(powered: boolean): World {
      const world = makeWorld(10);
      world.setMoney(9000);
      executeDrag(Tool.ROAD, { x: 0, y: 1 }, { x: 9, y: 1 }, world);
      executeDrag(Tool.ZONE_RESIDENTIAL, { x: 4, y: 2 }, { x: 6, y: 4 }, world);
      if (powered) executeClick(Tool.POWER_PLANT, { x: 0, y: 2 }, world);
      return world;
    }
    const state = (world: World, x: number, y: number) => inspectTile(world, { x, y })!.emptyZone;

    it('names a missing road, then missing power, then nothing', () => {
      const lonely = makeWorld();
      executeClick(Tool.ZONE_RESIDENTIAL, { x: 3, y: 3 }, lonely);
      expect(state(lonely, 3, 3)).toBe('road');
      expect(state(zoned(false), 5, 4)).toBe('power');
      expect(state(zoned(true), 5, 4)).toBe('soon');
    });

    it('says when nobody asks for the zone', () => {
      const world = zoned(true);
      vi.spyOn(world, 'getDemand').mockReturnValue({ residential: 0, commercial: 1, industrial: 1 });
      expect(state(world, 5, 4)).toBe('demand');
    });

    /** The zones with a rise along the row beside the road, so that the two rows behind lie flat but higher. */
    function risen(steps: number): World {
      const world = zoned(true);
      const terrain = world.getTerrain();
      const base = terrain.getVertexHeight(0, 0);
      for (let y = 3; y <= 10; y++) for (let x = 0; x <= 10; x++) terrain.unsafeSetVertexHeight(x, y, base + steps);
      return world;
    }

    it('names ground too steep for walls on the tile, and between it and the road, and the tick agrees', () => {
      const world = risen(3);
      expect(inspectTile(world, { x: 5, y: 4 })!.ground).toBe('flat');
      expect(state(world, 5, 2)).toBe('slope');
      expect(state(world, 5, 4)).toBe('slope');
      for (let i = 0; i < 80; i++) world.tick();
      expect(inspectTile(world, { x: 5, y: 4 })!.building).toBeNull();
    });

    it('names no slope that walls hold, and the tick agrees', () => {
      const world = risen(2);
      expect(inspectTile(world, { x: 5, y: 2 })!.ground).toBe('slope');
      for (const y of [2, 3, 4]) expect(state(world, 5, y)).toBe('soon');
      for (let i = 0; i < 80; i++) world.tick();
      expect(inspectTile(world, { x: 4, y: 2 })!.building).not.toBeNull();
    });

    it('is null once a building stands, and off zones', () => {
      const world = zoned(true);
      for (let i = 0; i < 8; i++) world.tick();
      // The tile in front of it has its turn in the first pass.
      expect(inspectTile(world, { x: 4, y: 4 })!.building).not.toBeNull();
      expect(state(world, 4, 4)).toBeNull();
      expect(state(world, 5, 1)).toBeNull();
      expect(state(world, 8, 8)).toBeNull();
    });
  });
});
