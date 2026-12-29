/** The picture of each sight: the building itself, as its recipe draws it for the map. Pure. */

import { roadHeight, ELEVATION_HEIGHT } from '../core/Terrain';
import type { LongBridge } from '../core/bridgeSpans';
import { bridgePieces } from './bridgeGeometry';
import { SIGNATURE_TOWERS, LARGE_TOWERS, type Sight } from './sights';
import { NOT_TURNED } from './turn';
import { drawAirport } from './visuals/polygon/airportBuilding';
import { BuildingKit, type Shape } from './visuals/polygon/buildingKit';
import { drawCivicBuilding } from './visuals/polygon/civicBuildings';
import { drawFerryTerminal } from './visuals/polygon/ferryBuilding';
import { drawHarbour } from './visuals/polygon/harbourBuilding';
import { drawLandmark } from './visuals/polygon/landmarks';
import { fracToLocal } from './visuals/polygon/massingGeometry';
import type { BlockLook } from './visuals/polygon/parkPlan';
import { drawZoneBuilding, FORMS, GARDEN_TOWER, SIGNATURE, TWINS, type Trade, type ZoneLook } from './visuals/polygon/zoneBuildings';
import { LONG_BRIDGE, PAVEMENT, ROAD, WATER } from './visuals/style/groundColors';

const shop = (look: Partial<ZoneLook>): Shape[] =>
  drawZoneBuilding({ type: 'commercial', level: 5, density: 2, w: 3, h: 3, form: 0, quarter: 0, variant: 0, street: 'x', condition: 'normal', ...look }).shapes;
const trade = (kind: Trade): Shape[] => shop({ trade: kind, density: 0, w: 2, h: 2 });

/** A scene of the park, `size` tiles long and wide. */
function scene(look: BlockLook, size: number): Shape[] {
  return Array.from({ length: size * size }, (_, i) => {
    const [x, y] = [i % size, Math.floor(i / size)];
    const { shapes } = drawCivicBuilding('park', 0, 'away', { look, part: { x, y, size }, joins: [true, true, true, true] });
    const at = fracToLocal(x, y, 0);
    return shapes.map((shape) => ({ ...shape, points: shape.points.map((p) => ({ x: p.x + at.x, y: p.y + at.y })) }));
  }).flat();
}

/** Short for its kind: at its least length, a bridge would be all length in a small square. */
const BRIDGE_TILES: Record<LongBridge, number> = { truss: 4, 'cable-stayed': 6, suspension: 8 };
const DECK = roadHeight(0) * ELEVATION_HEIGHT;

function bridge(kind: LongBridge, isOverWater: boolean): Shape[] {
  const length = BRIDGE_TILES[kind];
  const pieces = bridgePieces({ kind, tiles: Array.from({ length }, (_, x) => ({ x, y: 0 })), from: { x: 0, y: 0.5 }, to: { x: length, y: 0.5 } }, NOT_TURNED);
  const water = new BuildingKit('normal', 0);
  if (isOverWater) water.flat({ x0: -0.2, y0: -1.6, x1: length + 0.2, y1: 1.9 }, 0, WATER.base);
  const deck = new BuildingKit('normal', 0);
  deck.box({ x0: 0, y0: 0, x1: length, y1: 1 }, DECK - 4, 4, LONG_BRIDGE.wall, PAVEMENT.base);
  deck.flat({ x0: 0, y0: 0.2, x1: length, y1: 0.8 }, DECK, ROAD.asphalt);
  for (let x = 0; x < length; x++) deck.flat({ x0: x + 0.3, y0: 0.48, x1: x + 0.7, y1: 0.52 }, DECK, ROAD.mark);
  return [...water.shapes, ...pieces.flatMap(({ back }) => back), ...deck.shapes, ...pieces.flatMap(({ front }) => front)];
}

function drawn(sight: Sight, isThere: boolean): Shape[] {
  switch (sight) {
    case 'cinema': case 'hotel': case 'store': case 'bank': return trade(sight);
    case 'fair': return scene('fair', 2);
    case 'lake': return scene('lake', 3);
    case 'truss': case 'cable-stayed': case 'suspension': return bridge(sight, isThere);
    case 'harbour': return drawHarbour(0, 'SW').shapes;
    case 'ferry_terminal': return drawFerryTerminal(0, 'SW').shapes;
    case 'airport': return drawAirport(0, 'SW').shapes;
    case 'botanical_garden': case 'sky_tower': return drawLandmark(sight).shapes;
    case 'fusion_plant': return drawCivicBuilding(sight, 0, 'away').shapes;
    case 'twins': return shop({ form: TWINS, w: 4 });
    case 'garden_tower': return shop({ form: GARDEN_TOWER, w: 4 });
  }
  const quarter = SIGNATURE_TOWERS.findIndex((tower) => tower === sight);
  return quarter >= 0 ? shop({ form: SIGNATURE, quarter, h: 2 }) : shop({ form: FORMS + LARGE_TOWERS.findIndex((tower) => tower === sight), quarter: 1 });
}

/** By day, in summer, with the street at the lower left. A bridge `isThere` lies over water, for its stays are as pale as the paper; the outline of one to come would be that of the water. */
export const sightShapes = (sight: Sight, isThere: boolean): Shape[] => drawn(sight, isThere).filter(({ lamp, snow, front }) => lamp === undefined && snow === undefined && (!front || front.includes('SW')));
