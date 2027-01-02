// actionText: every sentence about the tool in hand and what it would do. Pure, so the wording stays under test.

import type { ActionPlan, TickUpdate } from '@/game/engine';
import { CENTRAL_STATION_RADIUS } from '@/game/core/downtown';
import { BUS_JOIN, BUS_RIDE } from '@/game/core/buses';
import { SUBWAY_RIDE } from '@/game/core/subway';
import { HARBOUR_RADIUS } from '@/game/core/harbour';
import { LANDMARKS } from '@/game/core/landmarks';
import { METROPOLIS, MILESTONES } from '@/game/core/milestones';
import type { Reach } from '@/game/core/reach';
import { isLandmark, isStructureType } from '@/game/core/StructureMap';
import type { StructureType } from '@/game/core/StructureMap';
import { BRIDGE_COST, BRIDGE_UPKEEP, FARE, SETTLEMENT_RESERVE, TUNNEL_COST, isDearGround } from '@/game/core/World';
import type { DataView } from '@/game/render/dataView';
import { Tool } from '@/game/tools';
import type { Refusal } from '@/game/tools';
import { TOOL_INFO, ZONE_NAMES, formatNumber, listNames, powerText, priceText, standsAlready, tooDear } from './toolInfo';
import type { ToolCity } from './toolInfo';

type Reason = NonNullable<ActionPlan['reason']>;

/** Reasons that do not turn the footprint red: moving along an existing road must not fill the strip with red. */
const ONLY_AFTER_THE_CLICK: ReadonlySet<Reason> = new Set<Reason>(['same', 'nothing', 'occupied', 'ground', 'one-station', 'lone']);

const GROUND: Partial<Record<Tool, string>> = {
  [Tool.TERRAIN_UP]: 'The ground cannot go higher here.',
  [Tool.TERRAIN_DOWN]: 'The ground cannot go lower here.',
  [Tool.TERRAIN_LEVEL]: 'The ground is level already, or what stands beside it holds it.',
};

const TRACK_ENDS = 'Drag between stations, roads or open land.';

const YARD_IN_THE_WAY: Record<NonNullable<ActionPlan['yard']>, string> = {
  residential: 'A garden is in the way. Bulldoze it first, the house stays.',
  commercial: 'A yard is in the way. Bulldoze it first, the building stays.',
  industrial: 'A yard is in the way. Bulldoze it first, the building stays.',
};

/** In 169 gardens of 9 played cities a park on one brought 37 people in 900 days and the lost garden took 6, but nearly a third of the lots ended with fewer. */
const PARK_TAKES: Record<NonNullable<ActionPlan['takes']>, string> = {
  residential: 'Takes a garden: the house stays, but may grow less.',
  commercial: 'Takes a yard: the building stays, but may grow less.',
  industrial: 'Takes a yard: the building stays, but may grow less.',
  empty: 'Takes zoned land.',
};
const zonesTakenText = (n: number): string => `Takes ${count(n, 'zoned tile')}.`;
const spoilsText = (n: number): string => `${count(n, 'zoned tile')} nearby can then get no building.`;
/** A drag goes round zoned land. */
const PARK_ONE_BY_ONE = 'This land is zoned. A click on a single tile puts a park there.';

const isZone = (tool: Tool) => TOOL_INFO[tool].group === 'Zones';
/** What ActionPlan.groundCost is for. */
const groundName = (tool: Tool) => (isZone(tool) ? 'walls' : 'the ground');

/** Follows a price that is in part for the ground. */
function earthText({ tool, groundCost }: ActionPlan): string {
  return groundCost === 0 ? '' : ` (${formatNumber(groundCost)} for ${groundName(tool)})`;
}

/** Why an action changes nothing, or null when it does change something. `lockedText` is from lockedToolMessage. */
export function refusalText(plan: ActionPlan, lockedText: string | null): string | null {
  const { tool, reason, yard, tiles, cost, money, sloped } = plan;
  switch (reason) {
    case null: return null;
    case 'locked': return lockedText;
    case 'money': return `Not enough money: this costs ${formatNumber(cost)}${earthText(plan)}, you have ${formatNumber(money)}.`;
    case 'reserve': return `Until this is a ${MILESTONES[1].name}, keep ${formatNumber(SETTLEMENT_RESERVE)} for its first homes. This costs ${formatNumber(cost)}, you have ${formatNumber(money)}.`;
    case 'off-map': return 'That goes past the edge of the map.';
    // A track goes round what lies between its ends.
    case 'building':
      if (tool === Tool.RAIL) return `A track cannot start or end on a building. ${TRACK_ENDS}`;
      if (tool === Tool.PARK && yard !== null) return PARK_ONE_BY_ONE;
      return yard === null ? 'A building is in the way. Bulldoze it first.' : YARD_IN_THE_WAY[yard];
    case 'zone': if (tool === Tool.PARK) return PARK_ONE_BY_ONE;
      return tool === Tool.RAIL ? `A track cannot start or end on zoned land. ${TRACK_ENDS}` : 'This land is zoned. Bulldoze it first.';
    case 'road': return 'A road is in the way. Bulldoze it first.';
    case 'track': return 'A track is in the way. Bulldoze it first.';
    case 'branch': return 'Tracks cannot branch. Start at a station or at the end of a track.';
    case 'no-way': return 'Buildings, zoned land and other tracks close every way. Bulldoze a gap, or start elsewhere.';
    case 'one-station': return 'Drag from this station to another one.';
    case 'lone': return 'Drag from one Central Station to another.';
    case 'no-road': return 'Put it on a road, not on a bridge.';
    case 'stop': return `${tool === Tool.SUBWAY ? 'A bus stop' : 'A subway entrance'} is here already. Take the next tile of road.`;
    case 'shore': return `A ${TOOL_INFO[tool].name.toLowerCase()} needs a straight shore, and open water from there to the edge of the map for its ships.`;
    case 'water': return 'There is water here. Use Raise first.';
    case 'slope':
      if (isZone(tool)) return 'A slope can only be zoned from a road of about its height. Draw one there first.';
      if (tool === Tool.PARK && yard !== null) return `This ${yard === 'residential' ? 'garden' : 'yard'} is on a slope, and its building holds the ground. A park needs flat ground.`;
      // Level is no help to a single tile: it could not make flat what the click itself could not.
      if (tool === Tool.PARK && tiles === 1) return 'What stands beside this slope holds it, so it stays empty.';
      if (tool === Tool.PARK) return `${sloped === 1 ? 'This slope stays' : 'These slopes stay'} empty. Level can flatten open ground.`;
      // No reason, and no other way out for a road: ending it earlier is none for its first tile.
      return `The ground cannot be made flat here${tool === Tool.ROAD ? '' : ': what stands beside it holds it, or it is too steep'}. Try a tile or two further on.`;
    case 'same':
      if (tool === Tool.RAIL) return 'There is track here already.';
      if (tool === Tool.BUS_STOP) return 'There is a bus stop here already.';
      if (tool === Tool.SUBWAY) return 'There is an entrance here already.';
      return tool === Tool.ROAD || tool === Tool.PARK ? `There is a ${tool} here already.` : `This land is already ${TOOL_INFO[tool].name.toLowerCase()}.`;
    case 'nothing': return 'There is nothing to bulldoze here.';
    case 'occupied': return 'Ground under roads, zones and buildings cannot be reshaped.';
    case 'ground': return GROUND[tool] ?? null;
  }
}

const OFF_ROAD = 'No road touches it here.';

/** What to say after an action that worked, or null. */
export function afterText({ tool, reason, takes, zonesTaken, spoils, offRoad, tiles, groundCost, bridges, leaves, toWater, toLand, bus, subway }: ActionPlan): string | null {
  if (reason !== null) return null;
  // A drag had its strip for longer.
  const tap = tiles === 1;
  return [
    // Without money the road cannot follow, so this comes first.
    ...(tap && leaves !== null ? [`You have ${formatNumber(leaves)} left, and no month adds to it yet.`] : []),
    ...(takes !== null ? [PARK_TAKES[takes]] : []),
    ...(tap && zonesTaken > 0 ? [zonesTakenText(zonesTaken)] : []),
    ...(tap && spoils > 0 ? [`${count(spoils, 'zoned tile')} nearby can get no building now.`] : []),
    ...(offRoad ? [`${OFF_ROAD} It does nothing until one does.`] : []),
    // It costs its upkeep all the same.
    ...(bus?.more === 0 ? [busEffect(bus)] : []),
    ...(subway?.more === 0 ? [subwayEffect(subway)] : []),
    ...(tap && groundCost > 0 ? [`${formatNumber(groundCost)} of the price was for ${groundName(tool)}.`] : []),
    ...(tap && subway?.tunnel ? [`${formatNumber(subway.tunnel.tiles * TUNNEL_COST)} of the price was for ${count(subway.tunnel.tiles, 'tile')} of tunnel.`] : []),
    ...(tap && bridges > 0 ? [`A road over water is a bridge, for ${formatNumber(BRIDGE_COST)} a tile.`] : []),
    ...(tap && toWater.length > 0 ? [`${toWater.length} became water.`] : []),
    ...(tap && toLand.length > 0 ? [`${toLand.length} became land.`] : []),
  ].join(' ') || null;
}

function count(n: number, noun: string): string {
  return `${formatNumber(n)} ${noun}${n === 1 ? '' : 's'}`;
}

function morePeople(n: number): string {
  return n === 1 ? '1 more person' : `${formatNumber(n)} more people`;
}

/** What new track does for the trains. */
function trackEffect({ more, joins }: NonNullable<ActionPlan['rail']>): string {
  if (!joins) return 'It joins no two stations yet.';
  if (more === 0) return 'No more people would take the train.';
  // Not "leave the roads", and without the fare: some of them paid it for the bus before.
  return `${morePeople(more)} ${more === 1 ? 'takes' : 'take'} the train.`;
}

/** What a new stop does for the buses, or what is missing. */
function busEffect({ kind, more, joins }: NonNullable<ActionPlan['bus']>): string {
  if (joins !== null) {
    // Two lines at 360 px have no room for the fare as well.
    const next = kind !== 'joined' ? `Add a stop ${BUS_RIDE} to ${BUS_JOIN} tiles along the road.`
      : more === 0 ? 'Now add stops farther out, near homes.' : `${morePeople(more)} ${more === 1 ? 'takes' : 'take'} the bus.`;
    return `It joins the ${joins.line} here. ${next}`;
  }
  switch (kind) {
    case 'first': return `It needs a second stop, ${BUS_RIDE} to ${BUS_JOIN} tiles along the road.`;
    case 'far': return `No other stop within ${BUS_JOIN} tiles along the road.`;
    case 'near': return `Too near the other stop: people walk less than ${BUS_RIDE} tiles.`;
    case 'joined': {
      if (more === 0) return 'No more people would take it. Try other homes or other jobs.';
      const one = more === 1;
      return `${morePeople(more)} ${one ? 'takes' : 'take'} the bus and ${one ? 'pays' : 'pay'} ${formatNumber(more * FARE)} a month.`;
    }
  }
}

/** Tiles. Round a first entrance in two saved cities 17% of the places nearer than this bring nobody, 31% of those up to 14 tiles away and 72% up to 25. */
const LONG_TUNNEL = 10;

/** What a new entrance does for the subway, or what is missing. */
function subwayEffect({ kind, more, tunnel }: NonNullable<ActionPlan['subway']>): string {
  switch (kind) {
    case 'first': return `Nobody can ride yet: it needs a second one, ${SUBWAY_RIDE} or more tiles away.`;
    case 'near': return `Too near the next entrance: people walk less than ${SUBWAY_RIDE} tiles.`;
    // Without the fare: some of them paid it for the bus before.
    case 'joined': return more === 0 ? `No more people would take it here.${tunnel !== null && tunnel.tiles >= LONG_TUNNEL ? ' Try nearer.' : ''}` : `${morePeople(more)} ${more === 1 ? 'takes' : 'take'} the subway.`;
  }
}

/** What the line on the map means in Traffic (ReachRenderer), or why it does not help. */
const STATION_TRAFFIC: Record<NonNullable<ActionPlan['station']>['traffic'], string> = {
  halves: 'Halves traffic inside the line.',
  halved: 'Stations already halve this traffic.',
  none: `No traffic within ${CENTRAL_STATION_RADIUS} tiles.`,
};

/** What a further station is good for besides the traffic. Its riders come only once there are tracks. */
function stationGain(more: number, { traffic, buildingsGain }: NonNullable<ActionPlan['station']>): string {
  if (more > 0) return ` Joined by rail, ${count(more, 'more rider')}.`;
  if (traffic === 'halves') return '';
  return buildingsGain ? ' Buildings here still gain.' : ' Only open land gains.';
}

/** What can cost a fortune to build again, and there is no undo. */
const DEAR: readonly StructureType[] = [...LANDMARKS, 'central_station', 'airport'];

/** "the Sky Tower", "a Central Station", "an Airport" or "2 Central Stations" for each kind of DEAR among what goes. */
function dearNames(removes: ActionPlan['removes']): string[] {
  return DEAR.flatMap((type) => {
    const n = removes.filter((kind) => kind === type).length;
    if (n === 0) return [];
    return n > 1 ? count(n, TOOL_INFO[type].name) : `${isLandmark(type) ? 'the' : type === 'airport' ? 'an' : 'a'} ${TOOL_INFO[type].name}`;
  });
}

/** Names a single building: the ground under the pointer can belong to another one than the tower drawn there. Of more it names what is dear. */
function removedText(removes: ActionPlan['removes']): string {
  if (removes.length === 0) return '';
  const [kind] = removes;
  if (removes.length === 1) return ` Removes ${isStructureType(kind) ? TOOL_INFO[kind].name : `1 ${ZONE_NAMES[kind].toLowerCase()} building`}.`;
  const all = count(removes.length, 'building'), dear = listNames(dearNames(removes));
  if (dear === '') return ` Removes ${all}.`;
  return ` Removes ${removes.every((other) => DEAR.some((type) => type === other)) ? dear : `${all}, ${dear} too`}.`;
}

/** What the tint on the map means (ReachRenderer), said while a price stands in place of the description. Not beside slopes that stay, nor beside both a price for the ground and what goes: it would take a third line at 390 px. */
const HOME_COLORS: Partial<Record<Tool, string>> = {
  [Tool.ZONE_COMMERCIAL]: ' Blue: homes gain land value.',
  [Tool.ZONE_INDUSTRIAL]: ' Violet: homes lose land value.',
};

/** What a drag of zones or parks builds: "14 tiles", or "14 of 21 tiles" where some are refused for more than one reason, and else that `reason` for all of them. Tiles that already are what is drawn count nowhere. */
function dragged({ changes, preview }: ActionPlan): { size: string; reason: string } {
  const refused = [...preview.refused.values()].filter((refusal) => refusal !== 'same'), n = refused.length;
  const all = (...kinds: Refusal[]) => refused.every((refusal) => kinds.includes(refusal));
  const what = all('water') ? 'water' : all('building', 'zone', 'road', 'track') ? 'taken' : null;
  if (n === 0 || what !== null) return { size: count(changes, 'tile'), reason: n === 0 ? '' : ` ${count(n, 'tile')} ${n === 1 ? 'is' : 'are'} ${what}.` };
  return { size: `${formatNumber(changes)} of ${count(changes + n, 'tile')}`, reason: '' };
}

/** What a terrain tool does to the shore. */
function shoreText({ toWater, toLand }: ActionPlan): string {
  return [[toWater.length, 'water'] as const, [toLand.length, 'land'] as const]
    .map(([n, what]) => (n === 0 ? '' : ` ${formatNumber(n)} ${n === 1 ? 'becomes' : 'become'} ${what}.`)).join('');
}

/** Tools that give a building all or nothing, so that a further one can be of no use to those in reach. */
const ALL_OR_NOTHING: ReadonlySet<Tool> = new Set([Tool.WATER_TOWER, Tool.POLICE_STATION, Tool.FIRE_STATION, Tool.HOSPITAL, Tool.SCHOOL]);

/** Which buildings gain from one of ALL_OR_NOTHING. It never says that one does nothing: a nearer service can still raise land value, and says so where a phone has `room` for it. */
function gainText(tool: Tool, { buildings: { size }, served }: Reach, room = true): string {
  if (size > 0) return `${count(size, 'building')} ${size === 1 ? 'gains' : 'gain'}.`;
  if (served.size === 0) return 'No building in reach yet.';
  if (tool === Tool.WATER_TOWER) return 'All buildings in reach have it already.';
  return `All in reach have it.${room ? ' Nearer is better for land value.' : ''}`;
}

/** Does the strip name the zoned land that the action spoils? Not where the building itself does nothing, or takes the last money: that counts more. */
function warnsOfSpoils({ tool, spoils, leaves, offRoad, visitors, rail, station }: ActionPlan, reach: Reach | null): boolean {
  const allHaveIt = (tool === Tool.AIRPORT || ALL_OR_NOTHING.has(tool)) && reach !== null && reach.buildings.size === 0 && reach.served.size > 0;
  const noStation = rail?.more === 0 && station?.traffic !== 'halves' && !station?.buildingsGain;
  const isUseless = offRoad || visitors === 0 || noStation || allHaveIt;
  return spoils > 0 && leaves === null && !isUseless;
}

/** What the action will cost and take away, where that is more than the price in the description. */
function effectText(plan: ActionPlan, city: StripCity, view: DataView, reach: Reach | null): string | null {
  const { tool, tiles, changes, cost, groundCost, money, removes, tracksRemoved, busStopsRemoved, entrancesRemoved, bridges, rail, bus, subway, station, sloped, offRoad, leaves, zonesTaken, spoils } = plan;
  const { name, group, upkeep, description } = TOOL_INFO[tool];
  const earth = earthText(plan);
  const left = leaves === null ? '' : ` This leaves ${formatNumber(leaves)}.`;
  // Two lines at 390 px have no room for what it is good for, and this is rare.
  if (warnsOfSpoils(plan, reach)) {
    if (zonesTaken > 0) return `${name}, ${count(changes, 'tile')}, ${formatNumber(cost)}${earth}. Takes ${count(zonesTaken, 'zoned tile')}, and ${formatNumber(spoils)} nearby can then get no building.`;
    const { takes, output } = plan, taken = takes === null ? '' : ` Takes ${takes === 'empty' ? 'zoned land' : takes === 'residential' ? 'a garden' : 'a yard'}.`;
    return `${name}${tiles === 1 ? '' : `, ${count(changes, 'tile')},`} ${formatNumber(cost)}${earth}.${taken}${output === null ? '' : ` Makes ${formatNumber(output)} MW.`} ${spoilsText(spoils)}`;
  }
  // Two lines at 390 px have no room for both, and the trains can wait.
  if (rail !== null && left === '') {
    // Two lines at 390 px have no room for both the monthly cost and the price of the ground, which counts where it turns the strip amber.
    if (station !== null && view === 'traffic') return `${name} ${isDearGround(groundCost, money) ? priceText(cost, 0, earth) : priceText(cost, upkeep)}. ${STATION_TRAFFIC[station.traffic]}${stationGain(rail.more, station)}`;
    if (tool !== Tool.RAIL) return `${name} ${priceText(cost, upkeep, earth)}. Joined by rail, ${rail.more === 0 ? 'no more people' : morePeople(rail.more)} would take the train.`;
    return tiles === 1 && rail.more === 0 ? null : `${name}, ${count(tiles, 'tile')}, ${priceText(cost, upkeep * tiles)}. ${trackEffect(rail)}`;
  }
  if (bus !== null) return `${name} ${priceText(cost, upkeep)}. ${busEffect(bus)}`;
  if (subway !== null) {
    // Two lines at 360 px have no room for the monthly cost beside why nobody would ride.
    const tunnel = subway.tunnel === null ? '' : ` with ${count(subway.tunnel.tiles, 'tile')} of tunnel`;
    return `${name} ${priceText(cost, subway.kind === 'near' ? 0 : upkeep, tunnel)}. ${subwayEffect(subway)}`;
  }
  if (group === 'Terrain') {
    const changed = count(changes, 'tile'), shore = shoreText(plan);
    // One click changes tiles around the one it is on, so the price of one tile is not the price of a click.
    // At the shore the description gives way: that of Lower says in general what the count says of this place.
    if (tiles === 1 && shore === '') return `${name} ${description(city)} Here: ${changed}, ${formatNumber(cost)}.`;
    return `${name}, ${changed} ${changes === 1 ? 'changes' : 'change'}, ${formatNumber(cost)}.${shore}`;
  }
  const removed = removedText(removes);
  // Bulldoze takes no more than the treasury has.
  if (group === 'Bulldoze') {
    // Beside what is dear, two lines at 390 px have less room for what lies on top, and beside two kinds of it none.
    const dear = dearNames(removes).length;
    const entrances = entrancesRemoved > 0 ? [count(entrancesRemoved, 'subway entrance')] : [];
    const others = [...(tracksRemoved > 0 ? [`${count(tracksRemoved, 'tile')} of track`] : []), ...(busStopsRemoved > 0 ? [count(busStopsRemoved, 'bus stop')] : [])];
    // An entrance is dear too, so beside what is dear it is the one to name.
    const layers = dear > 0 && entrances.length > 0 ? entrances : [...others, ...entrances];
    // Not all that is under the box: the other roads in it go.
    const under = (tracksRemoved > 0 ? layers.length : busStopsRemoved + entrancesRemoved) === 1 ? 'it' : 'them';
    // Two lines have no room for it beside all that is named.
    const stays = entrances.length > 0 && others.length > (removed === '' ? 1 : 0) ? '' : ` ${tracksRemoved > 0 ? 'What is' : 'The road'} under ${under} stays.`;
    const tops = layers.length === 0 || dear > 1 ? '' : ` Removes ${listNames(layers)}.${dear === 0 ? stays : ''}`;
    return removed + tops === '' ? null : `${name} costs ${formatNumber(Math.min(cost, money))}.${removed}${tops}`;
  }
  if (plan.takes !== null) return `${name} ${formatNumber(cost)}${earth}. ${PARK_TAKES[plan.takes]}${left}`;
  if (plan.output !== null) {
    // Buildings that have power already gain by a further plant too: it is what they all use that counts.
    const lit = reach !== null && !offRoad && reach.buildings.size > 0 ? ` ${gainText(tool, reach)}` : '';
    // Two lines at 390 px have no room for all of it. What stops the plant from working at all counts most.
    const makes = offRoad ? ` ${OFF_ROAD}` : ` Makes ${formatNumber(plan.output)} MW${city.power.supply === 0 ? '' : `; the city uses ${powerText(city.power)}`}.${lit}`;
    return `${name} ${priceText(cost, upkeep, earth)}.${left}${makes}`;
  }
  if (plan.visitors !== null) {
    const spend = plan.visitors === 0 ? `No more shops with power within ${HARBOUR_RADIUS} tiles.` : `Visitors here spend ${formatNumber(plan.visitors)} a month.`;
    // As for a plant, two lines at 390 px have no room for all of it.
    return `${name} ${priceText(cost, upkeep, earth)}.${left}${offRoad ? ` ${OFF_ROAD}` : left === '' ? ` ${spend}` : ''}`;
  }
  // It costs a fortune, and a further one gives the shops nothing.
  if (tool === Tool.AIRPORT && !offRoad && reach !== null && reach.buildings.size === 0 && reach.served.size > 0) return `${name} ${priceText(cost, upkeep, earth)}.${left} The shops of the city have one already.`;
  const gain = reach !== null && !offRoad && ALL_OR_NOTHING.has(tool) ? ` ${gainText(tool, reach, earth === '' || left === '')}` : '';
  if (gain !== '' && groundCost === 0 && left === '') {
    // Where all have it, what it is good for is no news.
    const isKnown = reach!.buildings.size === 0 && reach!.served.size > 0;
    return `${name} ${priceText(cost, upkeep)}.${isKnown ? '' : ` ${TOOL_INFO[tool].effect!(city)}`}${gain}`;
  }
  // The description has the price of one tile on land.
  if (group === 'Road' && (tiles > 1 || bridges > 0 || groundCost > 0 || zonesTaken > 0 || left !== '')) {
    const over = bridges === 0 ? '' : tiles === 1 ? ' A bridge.' : ` ${formatNumber(bridges)} over water.`;
    // All or nothing: what it leaves out is road already.
    return `${name}, ${count(changes, 'tile')}, ${priceText(cost, (changes - bridges) * upkeep + bridges * BRIDGE_UPKEEP, earth)}.${over}${zonesTaken === 0 ? '' : ` ${zonesTakenText(zonesTaken)}`}${left}`;
  }
  // The description has the price of a building or of one tile, but not that of the ground.
  if (groundCost === 0 && left === '' && ((!isZone(tool) && tool !== Tool.PARK) || (tiles === 1 && removes.length === 0))) return null;
  if (isPlaced(tool)) return `${name} ${priceText(cost, upkeep, earth)}.${left}${gain}${offRoad ? ` ${OFF_ROAD}` : ''}${isLandmark(tool) ? ` ${TOOL_INFO[tool].effect!(city)}` : ''}`;
  if (sloped > 0) {
    // Two lines at 390 px have no room for the size of the box. The red on the map says where the slopes are.
    const one = sloped === 1, why = isZone(tool) ? `${one ? 'needs a road at its' : 'need a road at their'} height` : `${one ? 'stays' : 'stay'} empty`;
    return `${name}, ${count(changes, 'tile')}, ${formatNumber(cost)}${earth}.${removed}${left} ${count(sloped, 'slope')} ${why}.`;
  }
  const tintsNothing = reach !== null && reach.buildings.size + reach.served.size + reach.gains.length + reach.shared.length === 0;
  const colors = tintsNothing || (removed !== '' && groundCost > 0) ? '' : HOME_COLORS[tool] ?? '';
  const { size, reason } = dragged(plan);
  return `${name}, ${size}, ${formatNumber(cost)}${earth}.${removed}${left}${reason}${colors}`;
}

export interface StripText {
  tone: 'plain' | 'warn' | 'bad';
  /** Begins with the name of the tool, which the strip sets in bold. */
  text: string;
  /** The end of the description where there is a mouse. On a touch screen two lines have no room for it and `touchHint`. */
  mouseText?: string;
  /** Follows the description on a touch screen. */
  touchHint?: string;
}

/** What the strip reads of a TickUpdate. */
export type StripCity = ToolCity & Pick<TickUpdate, 'money' | 'missingForNext' | 'power'>;

/** The strip above the toolbar, or null for Select, which has none. `plan` is what a click or the drag would do now, if the pointer is on the map, and `reach` what that would reach. */
export function stripText(tool: Tool, city: StripCity, plan: ActionPlan | null, lockedText: string | null, view: DataView = 'none', reach: Reach | null = null): StripText | null {
  if (tool === Tool.SELECT) return null;
  const { name, cost, upkeep, description, more } = TOOL_INFO[tool];
  if (lockedText !== null && isLandmark(tool)) {
    // What a landmark gives is worth knowing before it is earned and paid for. But a sentence that names missing buildings, as in a City, already takes both lines of a phone.
    const full = city.milestone === METROPOLIS - 1 && city.missingForNext.length > 0;
    return { tone: 'warn', text: full || standsAlready(tool, city) ? lockedText : `${lockedText} Costs ${description(city)}` };
  }
  if (lockedText !== null) return { tone: 'warn', text: `${lockedText} Costs ${priceText(cost(city), upkeep, tool === Tool.RAIL ? ' a tile' : '')}.` };
  // A plan can be a moment older than the tool.
  if (plan !== null && plan.tool === tool) {
    const effect = plan.reason === null ? effectText(plan, city, view, reach) : null;
    const warns = plan.offRoad || plan.leaves !== null || warnsOfSpoils(plan, reach) || plan.toWater.length > 0 || isDearGround(plan.groundCost, plan.money) || dearNames(plan.removes).length > 0 || plan.entrancesRemoved > 0;
    if (effect !== null) return { tone: warns ? 'warn' : 'plain', text: effect };
    // Holding a drag of Level over land that stays as it is, one asks why nothing shows. Amber, because its footprint is not red.
    // Stops are few and stand where a sign is easily missed, so one tells of itself.
    const idle = (plan.tiles > 1 && (plan.reason === 'ground' || plan.reason === 'occupied')) || ((tool === Tool.BUS_STOP || tool === Tool.SUBWAY) && plan.reason === 'same');
    const refusal = plan.reason === null || (ONLY_AFTER_THE_CLICK.has(plan.reason) && !idle) ? null : refusalText(plan, lockedText);
    if (refusal !== null) return { tone: idle ? 'warn' : 'bad', text: `${name} ${refusal}` };
    if (plan.offRoad) return { tone: 'warn', text: `${name} ${priceText(cost(city), upkeep)}. ${OFF_ROAD}` };
  }
  if (tooDear(tool, city, city.money)) return { tone: 'warn', text: `${name} ${isLandmark(tool) ? description(city) : `${priceText(cost(city), upkeep)}.`} You have ${formatNumber(city.money)}.`, touchHint: isPlaced(tool) ? undefined : touchHint(tool) };
  const mouseText = more?.(city), text = `${name} ${description(city)}`;
  if (mouseText !== undefined) {
    // On a touch screen only a held finger has a plan, so the hint to hold it gives way to what 80,000 would do to the homes.
    const noise = tool === Tool.AIRPORT && plan !== null;
    return { tone: 'plain', text: text.slice(0, -1 - mouseText.length), mouseText, touchHint: noise ? mouseText : touchHint(tool) };
  }
  return { tone: 'plain', text, touchHint: touchHint(tool) };
}

/** What a tap places, and not a drag. */
const isPlaced = (tool: Tool) => ['Buildings', 'Power', 'Transit'].includes(TOOL_INFO[tool].group) && tool !== Tool.PARK && tool !== Tool.RAIL;

/** Two fingers move the map with every tool, but only where one finger builds is it hard to guess. */
function touchHint(tool: Tool): string {
  const { group } = TOOL_INFO[tool];
  // A lifted finger builds, so the look at what the place would give must come before. Beside who takes the bus or what a tunnel costs, two lines at 390 px have no room for more.
  if (tool === Tool.BUS_STOP || tool === Tool.SUBWAY) return 'Hold to look.';
  if (isPlaced(tool)) return 'Hold to look, slide away to cancel.';
  // With no pointer over the map, nothing else says before a tap that it changes the neighbours too.
  return `${group === 'Bulldoze' ? 'Drag clears a box. ' : group === 'Terrain' ? 'A tap changes up to 9 tiles. ' : ''}Two fingers move the map.`;
}
