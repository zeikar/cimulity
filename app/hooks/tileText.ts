// tileText: what the panel for a clicked tile says, by kind of tile, and the strip of the Services view. Pure, so the wording stays under test.

import { isSkyscraper, type BuildingType } from '@/game/core/Building';
import { BUS_JOIN, BUS_RIDE } from '@/game/core/buses';
import { SUBWAY_RIDE } from '@/game/core/subway';
import { CENTRAL_STATION_RADIUS, SKY_TOWER_RADIUS } from '@/game/core/downtown';
import { NOISE_RADIUS } from '@/game/core/airport';
import { HIGH_NEEDS } from '@/game/core/landAllowance';
import { HARBOUR_RADIUS } from '@/game/core/harbour';
import { VISITOR_SPENDING } from '@/game/core/visitors';
import { landValueForNextStep } from '@/game/core/growthBlockers';
import type { GrowthBlocker } from '@/game/core/growthBlockers';
import { GIANT, GIANT_RADIUS, JOINED_MAX_TILES, ZONE_MAX_LEVEL, landValueNeeded } from '@/game/core/growthConstants';
import { GARDEN_PARK_RADIUS, PARK_RADIUS, SERVICE_WEIGHT, WATER_RADIUS, WORKPLACE_EFFECT_BESIDE, WORKPLACE_RADIUS, ZONE_KIND_GAIN, parkEffect } from '@/game/core/LandValueMap';
import { plantHarmRadius } from '@/game/core/powerPlants';
import { SERVICE_COVERAGE_THRESHOLD } from '@/game/core/ServiceCoverageMap';
import { isLandmark, type PlantType, type StructureType } from '@/game/core/StructureMap';
import { TileType } from '@/game/core/Tile';
import { BRIDGE_UPKEEP, BUS_STOP_UPKEEP, ROAD_UPKEEP, SUBWAY_UPKEEP, structureUpkeep } from '@/game/core/World';
import type { BusChange, TileBuildingInfo, TileInfo } from '@/game/engine';
import type { BeachScene } from '@/game/render/beachShapes';
import { Tool } from '@/game/tools';
import type { StripText } from './actionText';
import { toolLockedUntil } from './milestoneStatus';
import { DEMAND_NOUNS, TOOL_INFO, ZONE_NAMES, formatNumber, listNames, percentDown, powerText, serviceReach } from './toolInfo';

export interface TileCheck {
  label: string;
  value: string;
  /** Null when nothing depends on it. */
  passed: boolean | null;
}

export interface TileText {
  title: string;
  note: string;
  lines: { tone: 'good' | 'warn' | 'plain'; text: string }[];
  /** What a building needs; empty for everything else. */
  checks: { utilities: TileCheck[]; servicesHeading: string; services: TileCheck[]; landValue: TileCheck } | null;
  facts: { label: string; value: string }[];
}

/** Thresholds are whole percents, but 0.57 * 100 is not 57. */
function neededPercent(threshold: number): string {
  return `${Math.round(threshold * 100)}%`;
}

const NEEDED_COVER = neededPercent(SERVICE_COVERAGE_THRESHOLD);

const SERVICES = ['police', 'fire', 'hospital', 'school'] as const satisfies readonly GrowthBlocker[];
const SERVICE_NAMES: Record<(typeof SERVICES)[number], string> = {
  police: TOOL_INFO[Tool.POLICE_STATION].name,
  fire: TOOL_INFO[Tool.FIRE_STATION].name,
  hospital: TOOL_INFO[Tool.HOSPITAL].name,
  school: TOOL_INFO[Tool.SCHOOL].name,
};

/**
 * The strip while Select is held in the Services view, whose colours only count: about the building under the pointer,
 * else the selected one. A phone 390 px wide has room for 46 characters; a second line would move the sheet above it.
 */
export function servicesStrip(pointed: TileInfo | null, selected: TileInfo | null): StripText {
  const info = pointed?.building ? pointed : selected;
  if (!info?.building) return { tone: 'plain', text: 'Services Select a building to check them.' };
  const covered = [info.serviceCovered, info.fireServiceCovered, info.hospitalServiceCovered, info.schoolServiceCovered];
  if (!covered.includes(true)) return { tone: 'warn', text: 'Services No police, fire, hospital or school.' };
  const missing = SERVICES.filter((_, i) => !covered[i]).map((service) => `no ${SERVICE_NAMES[service].toLowerCase()}`).join(', ');
  return missing === '' ? { tone: 'plain', text: 'Services All 4 reach this building.' } : { tone: 'warn', text: `Services N${missing.slice(1)}.` };
}

const DENSITY_NAMES = ['Low', 'Medium', 'High'] as const;
/** The land of a skyscraper, or of any building at High density. */
const HIGH_LAND = `${HIGH_NEEDS.long} by ${HIGH_NEEDS.short} tiles or more`;

function serviceEffect(milestone: number): string {
  return `Buildings need ${NEEDED_COVER} cover from it to grow. Cover runs along roads and fades: it is enough up to ${serviceReach(milestone)} tiles away.`;
}

const plantEffect = (type: PlantType) => (): string => {
  const harm = plantHarmRadius(type);
  return `Powers buildings beside every road connected to it.${harm === 0 ? '' : ` Homes within ${harm} tiles lose land value, most right beside it.`}`;
};

/** `parks` is TileInfo.parkRadius. */
const STRUCTURE_EFFECTS: Record<StructureType, (milestone: number, parks: number) => string> = {
  power_plant: plantEffect('power_plant'),
  wind_turbine: () => 'Powers buildings beside every road connected to it. The higher it stands, the more it makes.',
  solar_farm: plantEffect('solar_farm'),
  nuclear_plant: plantEffect('nuclear_plant'),
  fusion_plant: plantEffect('fusion_plant'),
  water_tower: () => 'Brings water to buildings beside every road connected to it.',
  police_station: serviceEffect,
  fire_station: serviceEffect,
  hospital: serviceEffect,
  school: serviceEffect,
  park: (_, parks) => `Raises land value within ${parks} tiles, most right beside it. Buildings need high land value for levels 4 and 5.`,
  central_station: () => `Within ${CENTRAL_STATION_RADIUS} tiles it halves traffic and fully grown buildings can grow denser on ordinary demand, shops on ${HIGH_LAND} even into skyscrapers. It also raises land value there like a park.`,
  harbour: () => `Within ${HARBOUR_RADIUS} tiles fully grown industry can grow denser on ordinary demand.`,
  ferry_terminal: () => `Ferries bring visitors, and now and then a cruise ship does. Every month they spend ${VISITOR_SPENDING} for each job in shops with power within ${HARBOUR_RADIUS} tiles. A shop near two terminals counts once.`,
  airport: () => `Fully grown shops in the whole city can grow denser on ordinary demand, on ${HIGH_LAND} even into skyscrapers. One airport is enough for all. Its noise takes land value from homes within ${NOISE_RADIUS} tiles, most right beside it.`,
  botanical_garden: () => `Every park in the city reaches ${GARDEN_PARK_RADIUS} tiles instead of ${PARK_RADIUS}.`,
  sky_tower: () => `Within ${SKY_TOWER_RADIUS} tiles fully grown buildings can grow denser on ordinary demand, shops on ${HIGH_LAND} even into skyscrapers.`,
};

/** What they do reaches a distance, or in the case of the Botanical Garden the whole city; everything else works through a road. */
const WORKS_WITHOUT_ROAD: ReadonlySet<StructureType> = new Set<StructureType>(['park', 'central_station', 'botanical_garden', 'sky_tower']);

/** Null when traffic takes nothing. Never "0%", which would say so. */
function trafficLoss({ congestionPenalty }: TileInfo): string | null {
  return congestionPenalty > 0 ? percentDown(Math.max(0.01, congestionPenalty)) : null;
}

/** What workplaces and water nearby do to this land, rounded to nearest: stored as 32-bit floats, a full step can be just below its percent. */
const nearbyPercent = (share: number): string => neededPercent(Math.max(0.01, share));

function nearbyFacts({ waterGain, shopGain, industryLoss, plantLoss, airportLoss }: TileInfo): TileText['facts'] {
  const worst = Math.max(industryLoss, plantLoss, airportLoss);
  const by = industryLoss === worst ? 'industry' : plantLoss === worst ? 'a power plant' : 'an airport';
  return [
    ...(waterGain > 0 ? [{ label: 'Gained from the shore', value: nearbyPercent(waterGain) }] : []),
    ...(shopGain > 0 ? [{ label: 'Gained from shops', value: nearbyPercent(shopGain) }] : []),
    // Only the largest one counts, and more lines would read as their sum.
    ...(worst > 0 ? [{ label: `Lost to ${by}`, value: nearbyPercent(worst) }] : []),
  ];
}

/** What a shop or industry does to homes, for its building and its empty zone; the tool says it in fewer words. */
function workplaceLines(type: BuildingType): TileText['lines'] {
  if (type === 'residential') return [];
  const text = type === 'commercial'
    ? `Raises the land value of homes within ${WORKPLACE_RADIUS} tiles, most right beside it.`
    : `Lowers the land value of homes within ${WORKPLACE_RADIUS} tiles. It needs less land value than they do.`;
  return [{ tone: 'plain', text }];
}

/** Kept over what is needed, or it would not be enough after all: a new building shifts the traffic a little. */
const SPARE = 0.01;
/** Tiles by road. Nearer than this hardly anyone finds a place for a service. */
const LEAST_WAY = 4;

/** Which service covers this building worst, and how far away another one can stand to add `gain`; null where it would have to be too near, or no land that near is free (`site`). */
function nearerService({ coverage, fireCoverage, hospitalCoverage, schoolCoverage, serviceRange }: TileInfo, site: number | null, gain: number): { name: string; upTo: string } | null {
  const covers = [coverage, fireCoverage, hospitalCoverage, schoolCoverage], weakest = Math.min(...covers);
  const way = Math.floor((1 - weakest - (gain * covers.length) / SERVICE_WEIGHT) * serviceRange);
  const service = SERVICES[covers.indexOf(weakest)];
  return site === null || way < Math.max(LEAST_WAY, site) ? null : { name: `nearer ${SERVICE_NAMES[service]}${service === 'police' || service === 'fire' ? ' station' : ''}`, upTo: `up to ${way} tiles away by road` };
}

/** What is enough by itself, then what is only together, then what helps. tileTextTown.test.ts builds what it names. */
function landValueHint(info: TileInfo, { type, land, roomForShop, parkBeside, serviceSite }: TileBuildingInfo, needed: number, milestone: number): string {
  // Industry right beside a home also adds to its mix of zones, which goes away with it. That the jobs may then be a
  // longer drive past this home cannot be known here; where that costs too much, the next hint names the traffic.
  const lostMix = info.industryLoss > WORKPLACE_EFFECT_BESIDE - 0.01 ? ZONE_KIND_GAIN : 0;
  // Only the largest of these losses counts, so without it the next one is still there.
  const { industryLoss, plantLoss, airportLoss } = info;
  if (info.landValue + industryLoss - Math.max(plantLoss, airportLoss) - lostMix >= needed) return `Industry within ${WORKPLACE_RADIUS} tiles takes ${nearbyPercent(info.industryLoss)} of it: zone that land for homes, or drag Bulldoze over all of it.`;
  if (info.landValue + airportLoss - Math.max(industryLoss, plantLoss) >= needed) return `The noise of an airport takes ${nearbyPercent(airportLoss)} of it: zone shops here instead.`;
  if (info.landValue + plantLoss - Math.max(industryLoss, airportLoss) >= needed) {
    const tier = toolLockedUntil(Tool.WIND_TURBINE, milestone);
    return `A coal or nuclear plant nearby takes ${nearbyPercent(info.plantLoss)} of it: ${tier === null ? 'build a clean one instead' : `a clean one unlocks at ${tier}`}.`;
  }
  const gap = needed - info.landValue + SPARE;
  // Said only where no other land would do, or the player tries the buildings beside the door and is told to bulldoze one.
  const park = `park${parkBeside?.onYard ? ' on a yard' : ''} right beside its door`;
  if (parkBeside !== null && parkBeside.gain >= gap) return `A ${park} is enough.`;
  const service = nearerService(info, serviceSite, gap);
  if (service !== null) return `A ${service.name} is enough, ${service.upTo}.`;
  if (info.landValue + info.congestionPenalty >= needed) return `Traffic takes ${trafficLoss(info)} of it: add a second road.`;
  // Only where one is enough by itself: for most homes it is not. It must stand beside the street corner, where land value
  // is measured: at the far end of a wide lot it gives next to nothing. Without free ground there, a neighbour would have to go for it.
  if (type === 'residential' && land.width === 1 && roomForShop && info.landValue + WORKPLACE_EFFECT_BESIDE - info.shopGain >= needed) return 'A shop right beside it raises it.';
  const both = parkBeside !== null && parkBeside.gain > 0 ? nearerService(info, serviceSite, gap - parkBeside.gain) : null;
  if (both !== null) return `It takes a ${park} and a ${both.name}, ${both.upTo}.`;
  // Right beside water or another park it would add next to nothing.
  const helps = info.amenityGain < parkEffect(1, info.parkRadius) - 0.02;
  if (helps && toolLockedUntil(Tool.PARK, milestone) === null) return `A park within ${info.parkRadius} tiles raises it.`;
  return 'Better service cover raises it.';
}

/** The first thing in the way of the next step. */
function growthLine(info: TileInfo, building: TileBuildingInfo, milestone: number): TileText['lines'][number] {
  const { type, level, density, allowed, abandoned, besideRoad, largest, joins, blockers } = building;
  const warn = (text: string) => ({ tone: 'warn' as const, text });
  const plain = (text: string) => ({ tone: 'plain' as const, text });
  // Joining asks for less than the next step in density, so it can come while that is held back.
  const mayJoin = joins && !blockers.includes('demand') ? ' It can already join fully grown neighbours of the same zone, if their lots together fill a rectangle.' : '';
  const held = joins ? 'Not getting denser' : 'Not growing';
  // Without power it also pays less, so that comes first, and a fully grown building must say it too.
  switch (abandoned || info.powered ? blockers[0] : 'power') {
    case undefined: return { tone: 'good', text: 'Growing. The next step comes by itself.' };
    case 'abandoned': return warn(`Abandoned. Level ${level} needs ${neededPercent(landValueNeeded(type, level))} land value. It fills again when the value recovers.`);
    // The rule, not whether this one will join: its neighbours can have joined into other shapes.
    case 'full': {
      if (largest) return plain('Fully grown. It gets no larger.');
      const next = isSkyscraper(building) ? ` Two skyscrapers can become one of ${GIANT.short} by ${GIANT.long} tiles, if no other that large stands within ${GIANT_RADIUS} tiles.`
        : density === 2 || allowed.density === 2 ? '' : ` On land of ${HIGH_LAND} it can ${type === 'commercial' ? 'become a skyscraper' : 'grow to High density'}.`;
      return plain(`Fully grown. With fully grown neighbours of the same zone it can become one building of up to ${JOINED_MAX_TILES} by ${JOINED_MAX_TILES} tiles, if their lots together fill a rectangle.${next}`);
    }
    case 'road': return warn('Not growing. It has no road in front.');
    // Of plant and tower it cannot be known here whether one stands: "join" would send the player to look for it.
    case 'power': return warn(besideRoad ? 'No power: it pays half its tax and does not grow. Its road must lead to a Power Plant.' : 'No road beside it, so no power: it pays half its tax and does not grow.');
    case 'shortage': return warn('Not growing. The city is short of power: it needs another plant beside a road.');
    case 'unpaid': return warn("Not growing. Last month's upkeep was not fully paid.");
    case 'water': {
      const tier = toolLockedUntil(Tool.WATER_TOWER, milestone);
      return warn(tier === null ? 'Not growing. Its road must lead to a water tower.' : `Buildings need water to grow. ${TOOL_INFO[Tool.WATER_TOWER].name} unlocks at ${tier}.`);
    }
    case 'police':
    case 'fire':
    case 'hospital':
    case 'school':
      return warn(`${held}. Needs more ${listNames(SERVICES.filter((service) => blockers.includes(service)).map((service) => SERVICE_NAMES[service]))} cover.${mayJoin}`);
    case 'land-value': {
      const needed = landValueForNextStep(type, level);
      return warn(`${held}. ${level < ZONE_MAX_LEVEL ? `Level ${level + 1}` : 'It'} needs ${neededPercent(needed)} land value. ${landValueHint(info, building, needed, milestone)}${mayJoin}`);
    }
    case 'demand': return plain(`Not growing. There is no demand for more ${DEMAND_NOUNS[type]} now.`);
    case 'density-demand': {
      const airport = type === 'commercial' && toolLockedUntil(Tool.AIRPORT, milestone) === null ? ', or once the city has a working Airport' : '';
      const near = ['a Central Station', ...(toolLockedUntil(Tool.SKY_TOWER, milestone) === null ? ['the Sky Tower'] : []), ...(type === 'industrial' ? ['a Harbour'] : [])];
      return plain(`Fully grown for now. It gets denser when demand is high, or near ${near.slice(0, -1).join(', ')}${near.length > 1 ? ' or ' : ''}${near.at(-1)}${airport}.${isSkyscraper({ type, density: allowed.density }) ? ' At High density it is a skyscraper.' : ''}${mayJoin}`);
    }
  }
}

function buildingText(info: TileInfo, building: TileBuildingInfo, milestone: number, losesName: boolean): Omit<TileText, 'title' | 'note'> {
  const { type, level, density, land, allowed, abandoned, tax, upkeep, blockers } = building;
  const needed = abandoned ? landValueNeeded(type, level) : landValueForNextStep(type, level);
  const yesNo = (label: string, passed: boolean): TileCheck => ({ label, value: passed ? 'yes' : 'no', passed });
  // A fully grown building can still merge with its neighbours, which takes power and water, but no service and
  // no land value. What would empty it is the land value before its losses, which is not the one shown.
  const full = blockers[0] === 'full';
  const graded = (label: string, share: number, passed: boolean): TileCheck => ({ label, value: percentDown(share), passed: full ? null : passed });
  const loss = trafficLoss(info);
  const densityName = isSkyscraper(building) ? 'High, a skyscraper' : DENSITY_NAMES[density];
  return {
    lines: [
      growthLine(info, building, milestone),
      // The line above may ask for a park, which nobody who loves the boat on the roof would build.
      ...(losesName ? [{ tone: 'plain' as const, text: 'The next step takes this look away.' }] : []),
      // Of an older city, or a new street took land behind it.
      ...(density > allowed.density ? [{ tone: 'plain' as const, text: 'It is higher than this land allows now, but it may stay.' }] : []),
      ...workplaceLines(type),
    ],
    checks: {
      utilities: [yesNo('Power', info.powered), yesNo('Water', info.watered)],
      servicesHeading: full ? 'Services' : `Services, ${NEEDED_COVER} needed`,
      services: [
        graded(SERVICE_NAMES.police, info.coverage, info.serviceCovered),
        graded(SERVICE_NAMES.fire, info.fireCoverage, info.fireServiceCovered),
        graded(SERVICE_NAMES.hospital, info.hospitalCoverage, info.hospitalServiceCovered),
        graded(SERVICE_NAMES.school, info.schoolCoverage, info.schoolServiceCovered),
      ],
      landValue: graded(full ? 'Land value' : `Land value, ${neededPercent(needed)} needed`, info.landValue, info.landValue >= needed),
    },
    facts: [
      ...nearbyFacts(info),
      ...(loss === null ? [] : [{ label: 'Lost to traffic', value: loss }]),
      { label: 'Density', value: density < allowed.density ? `${densityName}, up to ${DENSITY_NAMES[allowed.density]}` : densityName },
      { label: 'Land', value: `${land.width} x ${land.depth} tile${land.width * land.depth === 1 ? '' : 's'}` },
      { label: 'Floors allowed', value: `${allowed.floors}` },
      { label: 'Floor area ratio', value: `up to ${allowed.floorAreaRatio}%` },
      { label: 'Tax income', value: `${formatNumber(tax)} a month${abandoned || info.powered ? '' : ' (half: no power)'}` },
      { label: 'Upkeep', value: `${formatNumber(upkeep)} a month` },
    ],
  };
}

function emptyZoneLine(state: NonNullable<TileInfo['emptyZone']>, type: BuildingType): TileText['lines'][number] {
  switch (state) {
    case 'road': return { tone: 'warn', text: 'No road reaches this zone.' };
    case 'power': return { tone: 'warn', text: 'No power. Its road must lead to a power plant.' };
    case 'slope': return { tone: 'warn', text: 'Too steep to build on from this road. A road closer to its height can help.' };
    case 'shortage': return { tone: 'warn', text: 'The city is short of power. It needs another plant beside a road.' };
    case 'demand': return { tone: 'plain', text: `There is no demand for more ${DEMAND_NOUNS[type]} now.` };
    case 'soon': return { tone: 'plain', text: 'A building will start here soon.' };
  }
}

/** What the buses do at this stop, or what they wait for. */
function busStopLines({ joined, usable, slow, joins }: NonNullable<TileInfo['busStop']>): TileText['lines'] {
  if (!usable) return [{ tone: 'warn', text: `No bus yet. It needs another stop ${BUS_RIDE} to ${BUS_JOIN} tiles along the road.` }];
  return [
    { tone: 'good', text: `Joined to ${joined} other stop${joined === 1 ? '' : 's'}${joins === null ? '' : ` and the ${joins.line}`}.` },
    ...(slow ? [{ tone: 'plain' as const, text: 'Traffic keeps people off the bus here.' }] : []),
  ];
}

/** Beside an entrance or a station without a bus stop: nothing else there says that one would be joined. */
function busAdvice(bus: BusChange | null): TileText['lines'] {
  return bus?.stops === 0 ? [{ tone: 'plain', text: 'A bus stop beside it brings people from farther out.' }] : [];
}

const changeFact = (n: number) => ({ label: 'Change here', value: formatNumber(n) });

/** Where one can ride from this entrance, or what it waits for. */
function entranceLines({ entrances, stations, usable, bus }: NonNullable<TileInfo['entrance']>): TileText['lines'] {
  if (!usable) return [{ tone: 'warn', text: `Nobody can ride from here yet. The next entrance must be ${SUBWAY_RIDE} or more tiles away.` }];
  const others = [
    ...(entrances > 0 ? [`${formatNumber(entrances)} other entrance${entrances === 1 ? '' : 's'}`] : []),
    ...(stations > 0 ? [`${stations} ${TOOL_INFO[Tool.CENTRAL_STATION].name}${stations === 1 ? '' : 's'}`] : []),
    ...(bus !== null && bus.stops > 0 ? [`${bus.stops} bus stop${bus.stops === 1 ? '' : 's'}`] : []),
  ];
  return [{ tone: 'good', text: `Joined to ${listNames(others)}.` }, ...busAdvice(bus)];
}

/** What the trains and the subway do for a station, or the trains could do. */
function stationLines({ rail, subway, bus }: NonNullable<TileInfo['structure']>): TileText['lines'] {
  const joined = [...(rail?.joined ? ['rail'] : []), ...(subway ? ['subway'] : []), ...(bus && bus.stops > 0 ? ['bus'] : [])];
  if (joined.length > 0) return [{ tone: 'good', text: `Joined by ${listNames(joined)}.${rail?.across ? ' The next stop is across the street.' : ''}` }, ...busAdvice(bus)];
  if (!rail?.others) return [];
  return [{ tone: 'plain', text: `Join it to another station with ${TOOL_INFO[Tool.RAIL].name}: people who live near one and work near the other take the train.` }];
}

function structureText(structure: NonNullable<TileInfo['structure']>, milestone: number, parks: number): Omit<TileText, 'note'> {
  const { type, connected, rail, subway, bus, plant, ships, visitors } = structure;
  return {
    title: TOOL_INFO[type].name,
    lines: [
      ...(connected || WORKS_WITHOUT_ROAD.has(type) ? [] : [{ tone: 'warn' as const, text: 'Not connected. Put a road next to it.' }]),
      ...(ships === false || ships === 'dry' ? [{ tone: 'warn' as const, text: `${ships === 'dry' ? 'The sea has gone. The captain is still waiting. ' : ''}No ship can reach it, so it does nothing. Open a way for them to the edge of the map, three tiles wide.` }] : []),
      { tone: 'plain', text: STRUCTURE_EFFECTS[type](milestone, parks) },
      ...stationLines(structure),
      ...(isLandmark(type) && !connected ? [{ tone: 'plain' as const, text: 'Dark at night: no road with power beside it.' }] : []),
    ],
    checks: null,
    facts: [
      ...(rail?.joined ? [{ label: 'Take the train here', value: formatNumber(rail.riders) }] : []),
      ...(subway ? [{ label: 'Take the subway here', value: formatNumber(subway.riders) }] : []),
      ...(bus && bus.stops > 0 ? [changeFact(bus.changes)] : []),
      ...(plant ? [{ label: 'Makes', value: `${formatNumber(plant.output)} MW` }, { label: 'City uses', value: powerText(plant.city) }] : []),
      ...(visitors === null ? [] : [{ label: 'Visitors spend', value: `${formatNumber(visitors)} a month` }]),
      { label: 'Upkeep', value: isLandmark(type) ? 'none' : `${formatNumber(structureUpkeep(type))} a month` },
    ],
  };
}

const BRIDGE_NAMES = { stone: 'Bridge', truss: 'Truss bridge', 'cable-stayed': 'Cable-stayed bridge', suspension: 'Suspension bridge' } as const;

function groundText(info: TileInfo, milestone: number): Omit<TileText, 'note'> {
  if (info.type === TileType.ROAD) {
    const isBridge = info.ground === 'water', { busStop, entrance } = info;
    const helps = toolLockedUntil(Tool.BUS_STOP, milestone) === null ? ', or bus stops where people live and work' : '';
    return {
      title: busStop !== null ? TOOL_INFO[Tool.BUS_STOP].name : entrance !== null ? 'Subway Entrance' : isBridge ? BRIDGE_NAMES[info.bridge ?? 'stone'] : TOOL_INFO[Tool.ROAD].name,
      lines: [
        ...(busStop !== null ? busStopLines(busStop) : entrance !== null ? entranceLines(entrance) : info.traffic >= 0.5 ? [{ tone: 'plain' as const, text: `Busy. Traffic lowers land value nearby; a second road helps${helps}.` }] : []),
        ...(info.rail === null ? [] : [{ tone: 'plain' as const, text: 'A track runs above it.' }]),
      ],
      checks: null,
      facts: [
        ...(busStop === null ? [] : [{ label: 'Take the bus here', value: formatNumber(busStop.riders) }, ...(typeof busStop.joins?.changes === 'number' ? [changeFact(busStop.joins.changes)] : [])]),
        ...(entrance === null ? [] : [{ label: 'Take the subway here', value: formatNumber(entrance.riders) }, ...(entrance.bus !== null && entrance.bus.stops > 0 ? [changeFact(entrance.bus.changes)] : [])]),
        { label: 'Traffic', value: percentDown(info.traffic) },
        { label: 'Power', value: info.powered ? 'yes' : 'no' },
        { label: 'Water', value: info.watered ? 'yes' : 'no' },
        { label: 'Upkeep', value: `${(isBridge ? BRIDGE_UPKEEP : ROAD_UPKEEP) + (busStop === null ? 0 : BUS_STOP_UPKEEP) + (entrance === null ? 0 : SUBWAY_UPKEEP)} a month` },
      ],
    };
  }
  if (info.rail !== null) {
    const { name, upkeep } = TOOL_INFO[Tool.RAIL];
    return {
      title: name,
      lines: [info.rail.trains ? { tone: 'good', text: 'A train runs here.' } : { tone: 'warn', text: 'No train yet. The track must join two Central Stations.' }],
      checks: null,
      facts: [{ label: 'Upkeep', value: `${upkeep} a month` }],
    };
  }
  if (info.ground === 'water') return { title: 'Water', lines: [{ tone: 'plain', text: `Raises land value within ${WATER_RADIUS} tiles, like a park. Roads and tracks cross it; for all else, raise the ground first.` }], checks: null, facts: [] };
  // Workplaces nearby change nothing on land zoned for them, so its value is not what a home there would get.
  const forWork = info.type === TileType.ZONE_COMMERCIAL || info.type === TileType.ZONE_INDUSTRIAL;
  const facts = [{ label: forWork ? 'Land value' : 'Land value for homes', value: percentDown(info.landValue) }, ...nearbyFacts(info)];
  if (info.emptyZone !== null) {
    const type = info.type.replace('zone_', '') as BuildingType;
    return { title: `${ZONE_NAMES[type]} zone`, lines: [emptyZoneLine(info.emptyZone, type), ...workplaceLines(type)], checks: null, facts };
  }
  return {
    title: info.type === TileType.DIRT ? 'Cleared ground' : 'Open land',
    lines: info.ground === 'slope' ? [{ tone: 'plain', text: 'A slope. Zones stand on walls here, from a road of about its height. Roads, parks and other buildings flatten it where the ground beside it allows. All of them cost extra.' }] : [],
    checks: null,
    facts,
  };
}

/** Who or what is on a beach: its name, and a line that asks for nothing. */
const BEACH_TEXT: Record<BeachScene, readonly [name: string, line: string]> = {
  parasol: ['Parasol', 'Two towels, both taken.'],
  castle: ['Sandcastle', 'No tax, no upkeep.'],
  sunbather: ['Sunbather', 'Busy doing nothing.'],
  swimmer: ['Swimmer', 'Not looking for work.'],
  snowman: ['Snowman', 'Will be water in spring.'],
};

/**
 * `milestone` is the current tier: a sentence must not send the player to a tool that is still locked, and it decides how far services reach. `name`: what one can call the building by its look.
 * `losesName`: the next step makes something else of it. `beach`: what shows on this tile of the shore now; whoever sees it means that, and not the water.
 */
export function tileText(info: TileInfo, milestone: number, name?: string, beach: BeachScene | null = null, losesName = false): TileText {
  const { building, structure } = info;
  const at = `Tile ${info.x}, ${info.y}`;
  // For the frame after another tile was selected `beach` is still that of the last one.
  if (beach !== null && info.ground === 'water') {
    const { title, lines, ...rest } = groundText(info, milestone), [who, line] = BEACH_TEXT[beach];
    return { ...rest, title: who, note: `${title}. ${at}`, lines: [{ tone: 'plain', text: line }, ...lines] };
  }
  if (building === null) return { note: at, ...(structure === null ? groundText(info, milestone) : structureText(structure, milestone, info.parkRadius)) };
  // An abandoned building keeps its capacity, but nobody is in it.
  const people = `${formatNumber(building.abandoned ? 0 : building.capacity)} ${building.type === 'residential' ? 'residents' : 'jobs'}`;
  const kind = `${ZONE_NAMES[building.type]}, level ${building.level} of ${ZONE_MAX_LEVEL}`;
  return { title: name ?? kind, note: `${name === undefined ? '' : `${kind}. `}${at}. ${people}`, ...buildingText(info, building, milestone, losesName) };
}
