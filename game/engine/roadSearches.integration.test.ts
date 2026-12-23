/**
 * The job search and the traffic pass stop their road searches early. These tests hold them to the
 * plain versions below, which search the whole network for every home and every job site.
 */

import { describe, expect, it } from 'vitest';
import { BuildingMap, type BuildingType } from '../core/Building';
import type { Frontage } from '../core/buildingFootprint';
import { buildingCapacity } from '../core/buildingCapacity';
import { computeLaborMarket, type CommuteFlow, type LaborResult } from '../core/laborMarket';
import { GameMap } from '../core/Map';
import { deserializeWorldInto, serializeWorld } from '../core/mapSerialization';
import { createRng } from '../core/prng';
import { ORTHOGONAL, accessNodeFor, buildStructureOwned, isRoadNode } from '../core/roadGraph';
import { StructureMap } from '../core/StructureMap';
import { TileType, createTile } from '../core/Tile';
import { assignTraffic, TRAFFIC_CAPACITY } from '../core/trafficAssignment';
import { World } from '../core/World';
import { Tool } from '../tools/Tool';
import { executeClick } from './CommandDispatcher';
import { BLOCKS, run, servicedTown } from './happinessTestTown';

/** Every road node a search from `start` finds, in the order it finds them, with its distance and the node it was found from. */
function searchAll(map: GameMap, owned: Uint8Array, start: number) {
  const w = map.getWidth();
  const found = new Map([[start, { dist: 0, from: -1 }]]);
  for (const [node, { dist }] of found) {
    const x = node % w;
    const y = (node - x) / w;
    for (const { dx, dy } of ORTHOGONAL) {
      if (map.getTile(x + dx, y + dy) === null) continue;
      const next = (y + dy) * w + x + dx;
      if (!found.has(next) && isRoadNode(map, owned, next)) found.set(next, { dist: dist + 1, from: node });
    }
  }
  return found;
}

function plainLaborMarket(map: GameMap, structures: StructureMap, buildings: BuildingMap): LaborResult {
  const owned = buildStructureOwned(map, structures);
  const standing = [...buildings.iterBuildings()]
    .filter((b) => !b.abandoned)
    .map((b) => ({ id: b.id, home: b.type === 'residential', size: buildingCapacity(b), node: accessNodeFor(map, b) }));
  const jobs = standing.filter((b) => !b.home);
  const homes = standing.filter((b) => b.home);
  const left = new Map<number, number>();
  for (const { node, size } of jobs) if (node >= 0) left.set(node, (left.get(node) ?? 0) + size);

  const flows: CommuteFlow[] = [];
  const reached = new Set<number>();
  let employed = 0;
  for (const home of homes.filter((b) => b.node >= 0 && b.size > 0).sort((a, b) => a.node - b.node || a.id - b.id)) {
    let workers = home.size;
    const jobNodes = [...searchAll(map, owned, home.node)].filter(([node]) => left.has(node));
    for (const [node] of jobNodes.sort(([a, { dist: da }], [b, { dist: db }]) => da - db || a - b)) {
      reached.add(node);
      const count = Math.min(workers, left.get(node)!);
      if (count === 0) continue;
      flows.push({ originNode: home.node, destNode: node, count });
      left.set(node, left.get(node)! - count);
      workers -= count;
      employed += count;
    }
  }
  const sum = (sizes: number[]) => sizes.reduce((a, b) => a + b, 0);
  return {
    flows,
    employed,
    unemployed: sum(homes.map((b) => b.size)) - employed,
    jobsCapacity: sum(jobs.map((b) => b.size)),
    jobsFilled: employed,
    reachableUnfilledJobs: sum([...reached].map((node) => left.get(node)!)),
  };
}

function plainTraffic(map: GameMap, structures: StructureMap, flows: readonly CommuteFlow[]): Uint8Array {
  const owned = buildStructureOwned(map, structures);
  const load = new Array<number>(map.getWidth() * map.getHeight()).fill(0);
  for (const { originNode, destNode, count } of flows) {
    const found = searchAll(map, owned, destNode);
    if (!found.has(originNode)) continue;
    for (let node = originNode; node !== -1; node = found.get(node)!.from) load[node] += count;
  }
  return Uint8Array.from(load, (trips) => Math.min(255, Math.round((255 * trips) / TRAFFIC_CAPACITY)));
}

function expectSameAsPlain(map: GameMap, structures: StructureMap, buildings: BuildingMap): LaborResult {
  const labor = computeLaborMarket(map, structures, buildings);
  expect(labor).toEqual(plainLaborMarket(map, structures, buildings));
  expect(assignTraffic(map, structures, labor.flows)).toEqual(plainTraffic(map, structures, labor.flows));
  return labor;
}

/** What the compared cities had in common with real ones, so that no case is missing by accident. */
function tally() {
  const seen = { commutes: 0, cities: 0, jobless: 0, vacancies: 0, unreachable: 0 };
  return {
    seen,
    add({ flows, unemployed, reachableUnfilledJobs, jobsCapacity, jobsFilled }: LaborResult) {
      seen.cities++;
      seen.commutes += flows.length;
      if (unemployed > 0) seen.jobless++;
      if (reachableUnfilledJobs > 0) seen.vacancies++;
      if (jobsCapacity - jobsFilled > reachableUnfilledJobs) seen.unreachable++;
    },
  };
}

describe('early-stopping road searches give the same answers as full ones', () => {
  it('in random cities with broken road networks', () => {
    const rand = createRng(3);
    const int = (n: number) => Math.floor(rand() * n);
    const { seen, add } = tally();
    for (let city = 0; city < 300; city++) {
      const w = 8 + int(16);
      const h = 8 + int(16);
      const map = new GameMap(w, h);
      const structures = new StructureMap(w, h);
      const buildings = new BuildingMap(w, h);
      const roads = 0.7 + rand() * 0.3;
      const homes = rand();
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const at = { x, y };
          // Streets two tiles apart with gaps, so that there are loops, detours and islands.
          if ((x % 3 === 0 || y % 3 === 0) && rand() < roads) {
            map.setTile(x, y, createTile(x, y, TileType.ROAD));
            if (rand() < 0.03) structures.addStructure({ type: 'park', footprint: [at], anchor: at });
          } else if (rand() < 0.7) {
            const type: BuildingType = rand() < homes ? 'residential' : rand() < 0.5 ? 'commercial' : 'industrial';
            buildings.addBuilding({
              type, level: int(6), density: int(3) as 0 | 1 | 2, age: 0, abandoned: rand() < 0.1,
              frontage: (['N', 'S', 'W', 'E'] as Frontage[])[int(4)],
              footprint: [at], anchor: at, structureRect: { x, y, w: 1, h: 1 },
            });
          }
        }
      }
      add(expectSameAsPlain(map, structures, buildings));
    }
    expect(seen.commutes).toBeGreaterThan(2000);
    for (const kind of ['jobless', 'vacancies', 'unreachable'] as const) expect(seen[kind]).toBeGreaterThan(50);
  });

  it('in a loaded town whose roads are cut and mended while it grows', () => {
    const saved = new World(26, 26, { regenerate: false });
    servicedTown(saved, BLOCKS.length);
    saved.setMoney(10_000_000);
    run(saved, 200);
    const world = new World(26, 26, { regenerate: false });
    expect(deserializeWorldInto(world, serializeWorld(saved))).toBe(true);

    const rand = createRng(4);
    const map = world.getMap();
    const roads = [...map.iterateTiles()].filter((tile) => tile.type === TileType.ROAD).map(({ x, y }) => ({ x, y }));
    const { seen, add } = tally();
    for (let step = 0; step < 60; step++) {
      // Mostly cuts at first, mostly repairs later.
      for (let i = 0; i < 4; i++) {
        executeClick(rand() * 60 > step ? Tool.BULLDOZE : Tool.ROAD, roads[Math.floor(rand() * roads.length)], world);
      }
      run(world, 4);
      add(expectSameAsPlain(map, world.getStructureMap(), map.getBuildings()));
    }
    expect(seen.commutes).toBeGreaterThan(1000);
    expect(seen.unreachable).toBeGreaterThan(5);
  });
});
