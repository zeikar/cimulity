/**
 * Colours of buildings. No imports.
 * Lists of four lists are by neighbourhood (quarter): old brick, garden, terracotta, harbour.
 */

// ---- homes: warm and pastel walls, coloured pitched roofs, small windows ----

export const HOME_WALLS = [
  [0xea9c70, 0xf6c78c, 0xdc8562, 0xfae0b4],
  [0xfdeac6, 0xfbc6aa, 0xd9eac0, 0xfde597],
  [0xfde0a2, 0xfcc988, 0xf6e6b4, 0xfcd67e],
  [0xfbe9c4, 0xc2dff3, 0xfde5b6, 0xf5d9a2],
] as const;
export const HOME_ROOFS = [
  [0x7f84b0, 0xad715a, 0x6f87b0, 0xc9674f],
  [0x7792b8, 0xc58a9e, 0x62a09c, 0xd68365],
  [0xdf6d58, 0xc75c4c, 0xc07f5a, 0xea8c62],
  [0x6388b4, 0xda6b57, 0x7482b2, 0x6b9f98],
] as const;
/** The narrow houses at the harbour, each unlike the next: coral, ochre, blue, mint and cream. A greener mint would, in the shade, take the colour of a season. */
export const HOME_PAINT = [
  { wall: 0xe6826a, roof: HOME_ROOFS[3][2] },
  { wall: 0xf2c55e, roof: HOME_ROOFS[3][0] },
  { wall: 0x82b0d2, roof: HOME_ROOFS[3][1] },
  { wall: 0x9dcec0, roof: HOME_ROOFS[3][1] },
  { wall: 0xf6f2e4, roof: HOME_ROOFS[3][3] },
] as const;
/** Of one of the two steep roofs with dormers in the garden quarter; the other has a colour of `HOME_ROOFS`. */
export const HOME_SLATE = 0x6f7b98;
/** Few lamps are on by day. Dark panes are blue, so that a home without power, with none of the one and grey ones of the other, stands out. */
export const HOME_WINDOWS = { lit: 0xffd988, dark: 0x8dabc1, share: 0.12 } as const;
/** On a tower, where many dark panes and lamps would look like confetti: near the wall in lightness. */
export const HOME_TOWER_WINDOWS = { lit: 0xffe0a0, dark: 0x90afb9, share: 0.07 } as const;
/** Of towers: brick, white with a breath of colour, apricot and ochre, and the paints of the harbour. A greener mint would, behind the balconies, take the colour of a season. */
export const HOME_TOWER_WALLS = [
  [0xd0694c, 0xe08a5e, 0xcb6f5a, 0xd27a56, 0xe39a70],
  [0xf8eed8, 0xf9e4c4, 0xfcdfd0, 0xe2ede0, 0xfdeebf],
  [0xf5b47c, 0xeaa650, 0xf0a070, 0xf6c178, 0xe89a62],
  [0x82badf, 0xf08c78, 0xf7d07a, 0x92d0c9, 0xa9b6ea],
] as const;
/** Balconies and roof edges of flats: cream, and peach on brick, where cream would flash. */
export const BALCONY = { onPale: 0xfdedcb, onBrick: 0xf5d2b0 } as const;
export const HOME_DOORS = [0xa8674a, 0x5c9a86, 0xcf5f52, 0x5f7fae] as const;
/** Half-timbered: the beams and the plaster between them. */
export const TIMBER = { beam: 0x8a5a41, plaster: 0xfdf3da } as const;
/** On a flat roof: hull, the strip along its edge, the wood inside and the seats. */
export const ROWING_BOAT = { hull: 0xe0574a, strake: 0xfdf5e2, wood: 0xd9a066, seat: 0xf4dcae } as const;
/** Panes of a winter garden, and what grows behind them: too pale to take the colour of a season. */
export const CONSERVATORY = { pane: 0xa9dbe0, roof: 0xd3f0f0, plant: 0x7fae96 } as const;
/** A pretzel, and the stripes of the awning. */
export const BAKERY = { crust: 0xc77a34, stripe: 0xe08a4a } as const;
export const HOME_CHIMNEY = [0xc98a6e, 0x8c6458] as const;
export const HOME_PLINTH = 0xc9a283;

// ---- shops, offices and skyscrapers: warm white frames, one family of glass for each quarter, flat roofs, striped awnings ----

export const SHOP_WALLS = [
  [0xe59676, 0xf7e6cb, 0xd1806a, 0xf0bf98],
  [0xfdf5e2, 0xf4eeda, 0xf8efd0, 0xeae9d4],
  [0xfae3b6, 0xfdf0d4, 0xf0d5a2, 0xf8d8ae],
  [0xebe7d4, 0xf9eed8, 0xd9dfd0, 0xf0e4ca],
] as const;
/** The deck inside the white rim of a flat roof. */
export const SHOP_ROOFS = [0xf3e9d8, 0xe9e7da, 0xf5e9cd, 0xeee1d1] as const;
export const SIGNS = [0xe8604c, 0x3fa9a2, 0xf2a840, 0x5d93d4] as const;
/** Frame of the all-glass tower. */
export const GLASS_FRAMES = [0xe0a284, 0xfcf8f1, 0xf6e4c0, 0xf4eee2] as const;
/** [pane, darker pane, pane that mirrors the sky, the sky in a glass roof]: bronze, jade, teal and cobalt. None so green that it would take the colour of a season. */
export const GLASSES = [
  [0xeab184, 0xd08e62, 0xf9d9b2, 0xfdf0de],
  [0x76c8ba, 0x4ca398, 0xaee4d6, 0xdcf5ec],
  [0x68c1da, 0x48a4c3, 0x99dcec, 0xd8f3f9],
  [0x6e9ade, 0x4f79c3, 0xa6c8f5, 0xdceafc],
] as const;
/** The same of ordinary shops and offices, by quarter: calmer, so that skyscrapers and landmarks are the ones that shine. Without bronze, which looks like boards on anything low: old brick has teal. */
export const OFFICE_GLASSES = [
  [0x8dccdc, 0x6bb4ca, 0xaddfe9, 0xdcf4f8],
  [0x96d0c6, 0x6cb1a9, 0xc2e8dd, 0xe2f6ef],
  [0x8dccdc, 0x6bb4ca, 0xaddfe9, 0xdcf4f8],
  [0x8aacdb, 0x6a8ec3, 0xbad1f0, 0xe0ecfb],
] as const;
/** Of the largest skyscrapers instead of bronze, which is as light as brick: on so large and so odd a tower it would look like clay. */
export const PETROL = [0x57adb8, 0x3a8f9e, 0x92d0d6, 0xd2ecec] as const;
/** The sky in the glass of landmarks. */
export const GLASS_SKY = GLASSES[2][3];
/** Floors of roof decks. */
export const DECK = { gravel: 0xb9aea6, tiles: 0xd98f6a, planks: 0xd9b483 } as const;
export const SHOP_WINDOWS = { lit: 0xffe6a4, dark: 0x70aec4 } as const;
/** Where goods come in: paler than the doors of a factory, and without their yellow edge. */
export const SHUTTER = { door: 0xb3bcc0, slat: 0x98a3a9 } as const;
export const BINS = [0x5f9c78, 0x8a8f9c] as const;
/** Shops with a trade: the walls of cinemas, hotels, and department stores and banks, a market hall, a roof terrace, popcorn. */
export const TRADE = { plum: [0xb06c88, 0x9478ae], hotel: [0xf6b8ae, 0xdccaee], stone: [0xf6ead0, 0xece4d4], marble: 0xeee4d2, recess: 0x5f8f9c, door: 0x8a5a44, coin: 0xfbcf52, coinEdge: 0xd99a2e, hall: 0xf6efdc, iron: 0x4fa08e, fruit: [0xf08a3c, 0xe8604c, 0xf2c94a], terrace: 0xe9cfa4, corn: 0xffeeb4 } as const;
/** The jar of the terracotta quarter, and the gables of the tower of old brick. */
export const CLAY = 0xdf8f66;
/** The foot of the liner tower. */
export const SHIP_HULL = 0x4468a4;
export const CROWN_LIGHT = 0xffe27a;
export const COPPER = 0x6cb5ae;
export const ROOF_UNIT = [0xc6c8d0, 0xf2f0ec] as const;

// ---- factories: brick and ochre halls, sheds with violet-grey roofs, halls with the roof of their trade, ringed stacks ----

export const PLANT_WALLS = [
  [0xd97f58, 0xe59a66, 0xc56c50, 0xdfa678],
  [0xe2d3b8, 0xefbf6a, 0xcfc2a8, 0xe0c78e],
  [0xefbb60, 0xe08f58, 0xd8b87e, 0xe8a25c],
  [0xb0bd9c, 0xe8a662, 0xa2b3b8, 0xdcbd70],
] as const;
/** Of the sheds at level 1, by quarter. */
export const PLANT_ROOFS = [0x8f8b9d, 0xb0adb8, 0xa19daa, 0x929fab] as const;
/** From level 2, by form: rust on the machine works, patina on the brewery, slate-blue on the sawmill, straw on the grain mill, pale steel on the assembly hall. */
export const HALL_ROOFS = [0xb57464, 0x74a698, 0x8495ad, 0xcca96a, 0xb0b8c4] as const;
export const KETTLE = { body: 0xd08a56, lid: 0xe5a878, band: 0xa8683f } as const;
export const LOG = { bark: 0x9a6a45, end: 0xf0cf98 } as const;
export const WHEAT = 0xd8952f;
export const ASSEMBLY_WALL = 0xe9e6de;
export const SKYLIGHT = 0xb5e6f0;
/** [shaft, one ring, the other ring] of each kind of stack: red and white, brick, steel, and a column. Only the first is loud: a block of nothing else flickers. */
export const STACKS = [[0xe0d8ce, 0xe06a55, 0xfcf4ea], [0xcb8a6e, 0xae6f5a, 0xd79a7d], [0xbcc3ca, 0x959eab, 0xcdd3d8], [0xeee6d8, 0xa0b2bb, 0xf4efe6]] as const;
export const VENT = 0x858390;
export const HAZARD = 0xf7cb52;
export const LOADING_DOOR = 0x747886;
export const PLANT_PLINTH = 0x94827a;
export const TANK = { body: 0xf4ede0, cap: 0xfaf9f6, band: 0x7ba3bb, rust: 0xe08a5c, top: 0xd5d6da } as const;
export const PLANT_WINDOWS = { lit: 0xffe6a4, dark: 0x7c8092 } as const;

// ---- placed buildings: one colour each that no zone building has as its largest surface ----

export const CIVIC_WINDOWS = { lit: 0xffe6a4, dark: 0x83a5c0 } as const;
export const POLICE = { wall: 0xfbf5e8, tower: 0xf4f0e6, blue: 0x6c93c9, roof: 0x92b2dd, door: 0x4a6190, beacon: 0x5a9cf5, badge: 0xf6cd5c } as const;
export const FIRE = { red: 0xe0705c, darkRed: 0xb9564a, roof: 0xe2d4c0, stripe: 0xf7d680, shutter: 0xb9bdc4, bay: 0x6a5a62 } as const;
/** `sign`: the square below the white cross, deeper than the edge of the roof, or the cross would be too pale on it. */
export const HOSPITAL = { wall: 0xfdf9f0, roof: 0xebe5da, red: 0xe8483a, teal: 0x5fbfc0, sign: 0x1f9a9c, door: 0x4f98a6, glass: 0xd2f0f5, glassDark: 0x84b9ca, deck: 0x7d8794, ring: 0xf6d65a, slate: 0x6fa9ad } as const;
export const SCHOOL = { wall: 0xf7dc98, roof: 0x72abaa, bell: 0xb8965a, door: 0xc8705c, court: 0xe8a177, track: 0xc8705c, panels: [0xe8604c, 0x5d93d4, 0xf6bf4a] } as const;
export const POWER_PLANT = {
  brick: 0xbd7a5f, trim: 0xf0dcc0, slate: 0x7a7f94, steel: 0xb4bac4, roof: 0x8d92a0, shaft: 0xf3e9dc, ring: 0xe06a55, mouth: 0x857c7c,
  coal: 0x55525e, coalLight: 0x7d7a88, yard: 0xc3b6ab, sign: 0x4a4f60, bolt: 0xffdb4a,
} as const;
export const WIND = { mast: 0xf4f1ea, blade: 0xfcfaf4, tip: 0xe8604c, hub: 0xaeb4bd, slab: 0xd6d0c6 } as const;
export const SOLAR = { cell: 0x4a78b8, cellDark: 0x3a629c, line: 0xb9d2ea, frame: 0xd9e2ea, post: 0x8a929e, gravel: 0xddd2b8, hut: 0xf0e4cf, hutRoof: 0xe0a24a } as const;
export const NUCLEAR = { tower: 0xf3e9dc, mouth: 0x857c7c, dome: 0xe4e8ea, wall: 0xf0ebe0, stripe: 0x4f9d8f, hall: 0xc9d6d6, roof: 0x8fa9a8, sign: 0xffd23f, signInk: 0x3a3f4a, yard: 0xd8d2c6 } as const;
export const FUSION = { hall: 0xf4f2ee, roof: 0xc9cfe0, ring: 0x8b93b8, ringDark: 0x5d648a, glow: 0x5fd8e8, core: 0xc9fbff, coil: 0xe8a04c, yard: 0xdcdde4 } as const;
/** Glass greener than that of the offices, and not so green that it would take the colour of a season. */
export const LANDMARK = { glass: 0x7ccebf, glassDark: 0x4aa297, red: 0xe8604c, gold: 0xf2bf4a, lavender: 0xa78fd8, maple: 0xe2674f, door: 0x4d8f80 } as const;
export const WATER_TOWER = { tank: 0x7bbde8, tankDark: 0x62a8dc, top: 0xe6f5ff, leg: 0x98a4ae, slab: 0xd6d0c6, brick: 0xcb8a6e, slate: 0x7579a2, window: 0x6a5a62 } as const;
/** `lamp`: the heads of the masts, which shine at night. */
export const HARBOUR = {
  yard: 0xd8cfc4, joint: 0xbfb4a8, edge: 0xf2bf4a, rail: 0x8a8088, fender: 0x4a4048, wall: 0xf3e3c8, roof: 0x4f86b8, gate: 0x7aa5c8,
  crane: 0xf08a3c, craneDark: 0xc96a2c, lamp: 0xfff0b8, containers: [0xe8604c, 0x5d93d4, 0xf6bf4a, 0x4fb0a8, 0xe9e4da, 0xb0615a],
} as const;
/** The ferry terminal and its lighthouse. */
export const FERRY = { yard: 0xe9dcc6, joint: 0xd3c3aa, edge: 0xfaf4e6, wall: 0xfaf4e6, roof: 0x52b0b4, glass: 0x9fd6e6, frame: 0xfdf8ee, light: 0xfaf4e6, band: 0xe8604c, lamp: 0xffe58a, coach: 0x5d93d4, flags: [0xe8604c, 0xf6bf4a, 0x4fb0a8] } as const;
/** The airport, and the tails of its planes. */
export const AIRPORT = { tarmac: 0xb9b6b4, runway: 0x7d7a80, pavement: 0xe6dccb, mark: 0xfaf6ee, line: 0xf2cf5a, wall: 0xf8f1e4, roof: 0x6f9fce, glass: 0x9fd0e8, frame: 0xfdf8ee, lamp: 0xffe58a, liveries: [0xe8604c, 0x5d93d4, 0xf6bf4a, 0x4fb0a8] } as const;
/** The Central Station and the gatehouses of the railway. */
export const STATION = { wall: 0xeebf8b, roof: 0x7fb9ba, roofGlass: 0xb4dfe6, trim: 0xfdf3dd, clock: 0xfffaee, hand: 0x4a4250, glassLit: 0xffdc8e, glassDark: 0x6d8aa4, flag: 0xe8604c } as const;
export const RAIL = { concrete: 0xecd9bd, bed: 0xc7ab8c, sleeper: 0x93694c, rail: 0xf0eeee, buffer: 0xe25a45, post: 0x5a4f58 } as const;
/** Long bridges: the green of old iron, white concrete, and cream towers with a coral head. Never red all over, like a famous real one. */
export const BRIDGE_STEEL = { truss: 0x6f9f8e, pylon: 0xf6f0e4, stay: 0xfdf8ee, tower: 0xfcebcf, cap: 0xf59683, cable: 0xf9ead0, pier: 0xd9d0c2 } as const;
/** A shelter on the pavement, and the round sign beside it. */
export const BUS_STOP = { sign: 0xf6bf4a, roof: 0xfcf8f1, glass: 0xa3d4e4, post: 0x5a4f58, bench: 0xb98a5e } as const;
/** A subway entrance: `line` is its sign, and the tunnels in the view of the subway. Raspberry, which is the sign of no real subway and of nothing else here. */
export const SUBWAY = { line: 0xd1366f, step: 0xfcf8f1, parapet: 0xe9dcc6, stair: 0x4a6076, flight: 0x8fa8b8, roof: 0xc9e8f0, post: 0x5a4f58 } as const;
/** The yellow of its stops. */
export const BUS = { body: 0xf6bf4a, roof: 0xfcf8f1, window: 0x4c6a86 } as const;
export const TRAIN = { body: 0xfcf8f1, roof: 0xdde0e2, band: 0xe8604c, window: 0x54708f } as const;

// ---- conditions ----

/** Panes of a building without power: no lamp, no reflection. */
export const NO_POWER_GLASS = 0x4a4f63;
/** An abandoned building fades to this, with boards, holes and dusty panes for windows. */
export const DUST = 0x847b75;
export const DUSTY_GLASS = 0x9a9088;
export const BOARD = 0xcdb189;
export const HOLE = 0x4b4346;
