/**
 * Derived influence field: land value per tile.
 * NOT persisted — recomputed from the map on demand.
 *
 * THREE weighted inputs sum to a 1.0 base, PLUS two additive terms (amenity, shop) and two
 * subtractive ones (road congestion, industry), all clamped to [0,1]:
 *   - road proximity    (weight 0.40, Chebyshev distance within radius 6, normalised).
 *   - zone-mix diversity (weight 0.10, distinct zone types in 3×3, divided by 3).
 *   - service coverage   (weight 0.50, the AVERAGE of the four services' normalized
 *                         coverage — police, fire, hospital, school).
 *   - amenity proximity  (additive +PARK_BOOST_MAX = 0.25, Chebyshev distance to a park
 *                         within radius 4 (6 with a Botanical Garden), to water within radius 4 or to
 *                         a central station within CENTRAL_STATION_RADIUS = 8; the strongest one
 *                         wins, never a sum).
 *   - road congestion    (subtractive −CONGESTION_PENALTY_MAX = 0.20, the strongest
 *                         distance-weighted congestion among ROAD tiles within radius 6).
 *   - shop proximity     (additive +WORKPLACE_EFFECT_MAX = 0.10) and industry proximity
 *                        (subtractive, the same), Chebyshev distance to the nearest building of
 *                         that kind within radius 4; 0 on commercial and industrial zone tiles. A coal or
 *                        nuclear plant harms as industry does, as far as plantHarmRadius says, and an airport
 *                        within NOISE_RADIUS; the strongest of the three counts, never a sum.
 *   Final: clamp(0.40 * road + 0.10 * diversity + 0.50 * service + 0.25 * amenity + 0.10 * shop
 *                − 0.20 * congestion − 0.10 * industry, 0, 1).
 *   The two subtractive terms are the losses. The abandonment sweep reads the value before them.
 *
 * DUAL ROLE OF SERVICES: the four coverage services hard-gate level-up, structure-grow,
 * and the density bump at the street corner of a building in World (all four must be covered), AND
 * contribute to land value here via the combined serviceScore term.
 */

import type { GameMap } from './Map';
import type { Structure, StructureMap } from './StructureMap';
import type { ServiceCoverageMap } from './ServiceCoverageMap';
import type { FireCoverageMap } from './FireCoverageMap';
import type { HospitalCoverageMap } from './HospitalCoverageMap';
import type { SchoolCoverageMap } from './SchoolCoverageMap';
import type { TrafficMap } from './TrafficMap';
import type { BuildingType } from './Building';
import { lotBboxOf } from './buildingFootprint';
import type { Rect } from './buildingFootprint';
import { CENTRAL_STATION_RADIUS } from './downtown';
import { NOISE_RADIUS } from './airport';
import { plantHarmRadius } from './powerPlants';
import { TileType, isZoneType } from './Tile';

const ROAD_RADIUS = 6;
export const PARK_RADIUS = 4; // tunable
/** The same in a city with a Botanical Garden. */
export const GARDEN_PARK_RADIUS = 6;
/** How far water raises land value, as a park does: a river costs bridges, so its banks must be worth something. */
export const WATER_RADIUS = PARK_RADIUS;
const PARK_BOOST_MAX = 0.25; // tunable
const ROAD_WEIGHT = 0.40;      // tunable
const DIVERSITY_WEIGHT = 0.10; // tunable
const SERVICE_WEIGHT = 0.50;   // tunable
/**
 * Coefficient of the congestion penalty — the loss when a fully congested road sits on the
 * tile ITSELF. A building never stands on a road, so the largest loss actually reachable
 * at a level-up / density gate is 0.20 * 6/7 ≈ 0.171 (nearest road at Chebyshev 1).
 *
 * 0.20 matches the WIDEST LEVEL_THRESHOLDS step gap (0.25→0.45→0.65→0.85), so within those
 * bands full congestion pulls a marginal building down about one supported level — enough to
 * gate level-up, structure-grow, and the density bump. It cannot abandon anything: the
 * abandonment sweep reads getValueBeforeLosses, which omits this term entirely (why, once,
 * at the sweep in World.tick). The lower gaps are narrower (0.10 and 0.15), so at low land
 * value the same penalty can cross two. Either way it stays below ROAD_WEIGHT (0.40):
 * a congested road is still net-positive versus no road at all. That same inequality makes the
 * clamp's 0-floor unreachable through this term, since congestionScore ≤ roadScore on every tile.
 */
const CONGESTION_PENALTY_MAX = 0.20; // tunable
/** How far shops help homes and industry harms them. */
export const WORKPLACE_RADIUS = PARK_RADIUS;
/** Coefficient of both terms, for a workplace on the tile itself. A home is never nearer than 1 tile, so it gets at most 0.08. */
const WORKPLACE_EFFECT_MAX = 0.10; // tunable
/** What each kind of zone in the 3×3 around a tile adds. */
export const ZONE_KIND_GAIN = DIVERSITY_WEIGHT / 3;
/** What a shop right beside a home gives it, and industry there takes. */
export const WORKPLACE_EFFECT_BESIDE =WORKPLACE_EFFECT_MAX * (1 - 1 / (WORKPLACE_RADIUS + 1));
/** What a park `distance` tiles away gives, where parks reach `radius` tiles. */
export const parkEffect = (distance: number, radius: number): number => PARK_BOOST_MAX * Math.max(0, 1 - distance / (radius + 1));

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/**
 * The lots of one kind of workplace, for workplaceScores. Abandoned buildings count: the sweep reads
 * the shop term, so it must not depend on the flag that the sweep sets.
 */
export function workplaceLots(map: GameMap, type: BuildingType): Rect[] {
  return map.getBuildings().getAllBuildings().filter((building) => building.type === type).map(({ footprint }) => lotBboxOf(footprint));
}

/** Raises `scores` round `lot` to 1 on it, falling linearly to 1 / (radius + 1) at the edge of the radius. */
function spread(scores: Float32Array | Float64Array, lot: Rect, radius: number, w: number, h: number): void {
  const [right, bottom] = [lot.x + lot.w - 1, lot.y + lot.h - 1];
  for (let y = Math.max(0, lot.y - radius); y <= Math.min(h - 1, bottom + radius); y++) {
    for (let x = Math.max(0, lot.x - radius); x <= Math.min(w - 1, right + radius); x++) {
      const chebyshev = Math.max(lot.x - x, x - right, lot.y - y, y - bottom, 0);
      scores[y * w + x] = Math.max(scores[y * w + x], 1 - chebyshev / (radius + 1));
    }
  }
}

/** Per tile, what the nearest of these lots gives; 0 beyond WORKPLACE_RADIUS. */
export function workplaceScores(lots: Iterable<Rect>, w: number, h: number): Float32Array {
  const scores = new Float32Array(w * h);
  for (const lot of lots) spread(scores, lot, WORKPLACE_RADIUS, w, h);
  return scores;
}

/** The same of the plants that harm, each as far as plantHarmRadius says. */
export function plantHarmScores(structures: Iterable<Structure>, w: number, h: number): Float32Array {
  const scores = new Float32Array(w * h);
  for (const { type, footprint } of structures) {
    const radius = plantHarmRadius(type);
    if (radius > 0) spread(scores, lotBboxOf(footprint), radius, w, h);
  }
  return scores;
}

/** The same of airports, with or without a road. */
export function noiseScores(structures: Iterable<Structure>, w: number, h: number): Float32Array {
  const scores = new Float32Array(w * h);
  for (const { type, footprint } of structures) if (type === 'airport') spread(scores, lotBboxOf(footprint), NOISE_RADIUS, w, h);
  return scores;
}

/** How far every park of a city with these structures reaches. */
export function parkRadius(structures: Iterable<Structure>): number {
  for (const { type } of structures) if (type === 'botanical_garden') return GARDEN_PARK_RADIUS;
  return PARK_RADIUS;
}

/** Per tile, what the strongest single park, which reaches `parks` tiles, or central station gives; they never add up. 64 bits, because rounding would shift land value. */
export function amenityScores(structures: Iterable<Structure>, w: number, h: number, parks: number): Float64Array {
  const scores = new Float64Array(w * h);
  for (const { type, footprint } of structures) {
    if (type !== 'park' && type !== 'central_station') continue;
    const radius = type === 'park' ? parks : CENTRAL_STATION_RADIUS;
    for (const { x, y } of footprint) spread(scores, { x, y, w: 1, h: 1 }, radius, w, h);
  }
  return scores;
}

/** The same of water, a tile of which counts as a park does. */
export function waterScores(isWater: (x: number, y: number) => boolean, w: number, h: number): Float64Array {
  const scores = new Float64Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (isWater(x, y)) spread(scores, { x, y, w: 1, h: 1 }, WATER_RADIUS, w, h);
  return scores;
}

export class LandValueMap {
  private readonly width: number;
  private readonly height: number;
  private readonly values: Float32Array;
  private readonly congestionPenalties: Float32Array;
  private readonly industryLosses: Float32Array;
  private readonly plantLosses: Float32Array;
  private readonly airportLosses: Float32Array;
  private readonly shopGains: Float32Array;
  private readonly amenityGains: Float32Array;
  private readonly waterGains: Float32Array;
  private readonly valuesBeforeLosses: Float32Array;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.values = new Float32Array(width * height);
    this.congestionPenalties = new Float32Array(width * height);
    this.industryLosses = new Float32Array(width * height);
    this.plantLosses = new Float32Array(width * height);
    this.airportLosses = new Float32Array(width * height);
    this.shopGains = new Float32Array(width * height);
    this.amenityGains = new Float32Array(width * height);
    this.waterGains = new Float32Array(width * height);
    this.valuesBeforeLosses = new Float32Array(width * height);
  }

  /**
   * Recompute the entire influence field from the current map state.
   * Pure: no side-effects beyond writing to this map's backing arrays.
   *
   * `traffic` must already be a fresh snapshot — this reads it, it never drains it.
   */
  recompute(
    map: GameMap,
    structures: StructureMap,
    coverage: {
      police: ServiceCoverageMap;
      fire: FireCoverageMap;
      hospital: HospitalCoverageMap;
      school: SchoolCoverageMap;
    },
    traffic: TrafficMap,
    isWater: (x: number, y: number) => boolean = () => false,
  ): void {
    const w = this.width;
    const h = this.height;

    // Stage 1: road proximity score per tile.
    // For each tile, find Chebyshev distance to nearest ROAD within radius 6.
    // adjacent (dist=1) → score=1.0, radius edge (dist=6) → score ~0.167,
    // same tile (dist=0) → tile IS a road, score=1.0.
    // normalise: score = 1 - (dist / (ROAD_RADIUS + 1)); clamped to [0,1].
    //
    // The same scan also accumulates the congestion penalty score: each ROAD tile in the box
    // contributes its normalized congestion times the SAME distance weight, and the STRONGEST
    // contribution wins (max, not sum) — one jammed arterial two tiles away still hurts when
    // the nearest road is quiet, but two jammed roads do not stack into a double penalty.
    const roadScores = new Float32Array(w * h);
    const congestionScores = new Float32Array(w * h);

    for (let ty = 0; ty < h; ty++) {
      for (let tx = 0; tx < w; tx++) {
        let minDist = Infinity;
        let maxCongestion = 0;

        const r0 = Math.max(0, ty - ROAD_RADIUS);
        const r1 = Math.min(h - 1, ty + ROAD_RADIUS);
        const c0 = Math.max(0, tx - ROAD_RADIUS);
        const c1 = Math.min(w - 1, tx + ROAD_RADIUS);

        for (let ny = r0; ny <= r1; ny++) {
          for (let nx = c0; nx <= c1; nx++) {
            const tile = map.getTile(nx, ny);
            if (tile !== null && tile.type === TileType.ROAD) {
              const chebyshev = Math.max(Math.abs(nx - tx), Math.abs(ny - ty));
              if (chebyshev < minDist) minDist = chebyshev;
              const weighted =
                traffic.getCongestionNormalized(nx, ny) * (1 - chebyshev / (ROAD_RADIUS + 1));
              if (weighted > maxCongestion) maxCongestion = weighted;
            }
          }
        }

        let score = 0;
        if (minDist !== Infinity) {
          // dist=0 (road tile itself) → 1 - 0/(6+1) = 1.0
          // dist=6 → 1 - 6/7 ≈ 0.143
          score = Math.max(0, 1 - minDist / (ROAD_RADIUS + 1));
        }
        roadScores[ty * w + tx] = score;
        congestionScores[ty * w + tx] = maxCongestion;
      }
    }

    // Stage 3: proximity to amenities, water, shops and industry.
    const amenities = amenityScores(structures.iterStructures(), w, h, parkRadius(structures.iterStructures()));

    const shores = waterScores(isWater, w, h);

    const shopScores = workplaceScores(workplaceLots(map, 'commercial'), w, h);
    const industryScores = workplaceScores(workplaceLots(map, 'industrial'), w, h);
    const plantScores = plantHarmScores(structures.iterStructures(), w, h);
    const noise = noiseScores(structures.iterStructures(), w, h);

    // Stage 2: zone-mix diversity score per tile.
    // Count distinct zone types within 3×3 neighbourhood, divide by 3.
    for (let ty = 0; ty < h; ty++) {
      for (let tx = 0; tx < w; tx++) {
        const seen = new Set<TileType>();

        for (let ny = Math.max(0, ty - 1); ny <= Math.min(h - 1, ty + 1); ny++) {
          for (let nx = Math.max(0, tx - 1); nx <= Math.min(w - 1, tx + 1); nx++) {
            const tile = map.getTile(nx, ny);
            if (tile !== null && isZoneType(tile.type)) {
              seen.add(tile.type);
            }
          }
        }

        const diversityScore = Math.min(1, seen.size / 3);
        const roadScore = roadScores[ty * w + tx];
        const congestionScore = congestionScores[ty * w + tx];

        const serviceScore =
          (coverage.police.getCoverageNormalized(tx, ty) +
            coverage.fire.getCoverageNormalized(tx, ty) +
            coverage.hospital.getCoverageNormalized(tx, ty) +
            coverage.school.getCoverageNormalized(tx, ty)) /
          4;

        // Land for homes only, zoned or still open, so that open land shows what a home there would get.
        const type = map.getTile(tx, ty)?.type;
        const forHomes = type !== TileType.ZONE_COMMERCIAL && type !== TileType.ZONE_INDUSTRIAL;
        const shop = forHomes ? WORKPLACE_EFFECT_MAX * shopScores[ty * w + tx] : 0;
        const byIndustry = forHomes ? WORKPLACE_EFFECT_MAX * industryScores[ty * w + tx] : 0;
        const byPlant = forHomes ? WORKPLACE_EFFECT_MAX * plantScores[ty * w + tx] : 0;
        const byAirport = forHomes ? WORKPLACE_EFFECT_MAX * noise[ty * w + tx] : 0;

        const amenity = PARK_BOOST_MAX * Math.max(amenities[ty * w + tx], shores[ty * w + tx]);
        const base = ROAD_WEIGHT * roadScore + DIVERSITY_WEIGHT * diversityScore + SERVICE_WEIGHT * serviceScore + amenity + shop;
        const byWater = amenity - PARK_BOOST_MAX * amenities[ty * w + tx];
        const congested = base - CONGESTION_PENALTY_MAX * congestionScore;
        // All clamps run over the SAME base so the reported gain and losses can never disagree
        // with the stored value: on a tile whose base already exceeds 1 the upper clamp
        // absorbs part (or all) of a nominal term, and only the remainder is real.
        const beforeLosses = clamp01(base);
        const afterTraffic = clamp01(congested);
        const combined = clamp01(congested - Math.max(byIndustry, byPlant, byAirport));
        this.values[ty * w + tx] = combined;
        this.congestionPenalties[ty * w + tx] = beforeLosses - afterTraffic;
        this.industryLosses[ty * w + tx] = afterTraffic - clamp01(congested - byIndustry);
        this.plantLosses[ty * w + tx] = afterTraffic - clamp01(congested - byPlant);
        this.airportLosses[ty * w + tx] = afterTraffic - clamp01(congested - byAirport);
        this.shopGains[ty * w + tx] = beforeLosses - clamp01(base - shop);
        this.amenityGains[ty * w + tx] = amenity;
        this.waterGains[ty * w + tx] = beforeLosses - clamp01(base - byWater);
        this.valuesBeforeLosses[ty * w + tx] = beforeLosses;
      }
    }
  }

  /**
   * Returns the land value at (x, y) in [0, 1].
   * Returns 0 for out-of-bounds coordinates.
   */
  getValue(x: number, y: number): number {
    if (x < 0 || x >= this.width || y < 0 || y >= this.height) return 0;
    return this.values[y * this.width + x];
  }

  /**
   * Returns the land-value points the congestion term ACTUALLY subtracted at (x, y) —
   * `clamp01(sum without congestion) − clamp01(sum with congestion)`, in
   * [0, CONGESTION_PENALTY_MAX].
   *
   * This is the applied loss, not the nominal term: on a high-value tile whose inputs
   * already sum past 1 the upper clamp absorbs part of the penalty, so the result can be
   * smaller than the nominal term — and 0 when the clamp swallows it whole.
   *
   * Returns 0 for out-of-bounds coordinates.
   */
  getCongestionPenalty(x: number, y: number): number {
    if (x < 0 || x >= this.width || y < 0 || y >= this.height) return 0;
    return this.congestionPenalties[y * this.width + x];
  }

  /**
   * The land-value points that nearby industry actually takes at (x, y), after traffic has taken
   * its own. A plant or an airport nearby can take the same points: of the three only the largest loss counts. The applied loss, like getCongestionPenalty, and 0 out of bounds.
   */
  getIndustryLoss(x: number, y: number): number {
    if (x < 0 || x >= this.width || y < 0 || y >= this.height) return 0;
    return this.industryLosses[y * this.width + x];
  }

  /** The same of a coal or nuclear plant. */
  getPlantLoss(x: number, y: number): number {
    if (x < 0 || x >= this.width || y < 0 || y >= this.height) return 0;
    return this.plantLosses[y * this.width + x];
  }

  /** The same of an airport. */
  getAirportLoss(x: number, y: number): number {
    if (x < 0 || x >= this.width || y < 0 || y >= this.height) return 0;
    return this.airportLosses[y * this.width + x];
  }

  /** The land-value points that nearby shops actually add at (x, y), before any loss. 0 out of bounds. */
  getShopGain(x: number, y: number): number {
    if (x < 0 || x >= this.width || y < 0 || y >= this.height) return 0;
    return this.shopGains[y * this.width + x];
  }

  /** The points of the strongest park, water or station at (x, y), before the clamp: a new park only helps where it gives more. 0 out of bounds. */
  getAmenityGain(x: number, y: number): number {
    if (x < 0 || x >= this.width || y < 0 || y >= this.height) return 0;
    return this.amenityGains[y * this.width + x];
  }

  /** The land-value points that water actually adds at (x, y) to what parks and stations give, before any loss. 0 out of bounds. */
  getWaterGain(x: number, y: number): number {
    if (x < 0 || x >= this.width || y < 0 || y >= this.height) return 0;
    return this.waterGains[y * this.width + x];
  }

  /**
   * Returns the land value at (x, y) with the congestion and industry terms REMOVED — the value
   * the abandonment sweep reads. The harm of plants and airports is not in it either. Why the sweep must not read the losses is documented
   * once at the sweep in World.tick; do not restate it here.
   *
   * Stored separately rather than derived as the sum of `getValue(x, y)` and the two losses:
   * each of those is independently rounded to float32, so their sum drifts at the ulp level
   * across traffic states. The sweep needs this value to be byte-identical regardless of the
   * current congestion — that is what makes its verdict unable to alter its own next input —
   * and only a dedicated array guarantees it.
   *
   * Returns 0 for out-of-bounds coordinates.
   */
  getValueBeforeLosses(x: number, y: number): number {
    if (x < 0 || x >= this.width || y < 0 || y >= this.height) return 0;
    return this.valuesBeforeLosses[y * this.width + x];
  }

  /**
   * Raw backing array — exposed for tests and debug tooling.
   * Do not mutate.
   */
  getRaw(): Float32Array {
    return this.values;
  }
}
