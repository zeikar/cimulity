# Cimulity

[![Deploy](https://github.com/zeikar/cimulity/actions/workflows/deploy.yml/badge.svg)](https://github.com/zeikar/cimulity/actions/workflows/deploy.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
[![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white)](https://nextjs.org/)
[![React](https://img.shields.io/badge/React-19-149eca?logo=react&logoColor=white)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![PixiJS](https://img.shields.io/badge/PixiJS-8-e72264)](https://pixijs.com/)
[![Built with HyperClaude](https://img.shields.io/badge/built%20with-HyperClaude-7c3aed)](http://zeikar.dev/hyperclaude/)

**Open-source minimal city simulation game in the browser.**

**[▶ Play the live demo](https://zeikar.dev/cimulity/)**

Cimulity is a SimCity-style city builder built with Next.js, TypeScript, and PixiJS. It focuses on a small, readable simulation core: isometric terrain, roads, zoning, basic growth/economy, and terrain editing.

![Cimulity gameplay — an isometric city with a skyscraper, homes, shops, factories, service buildings, and central stations](docs/screenshots/city-overview.png)

## Project Status

MVP-1 is playable and in active development. It is an open-ended sandbox: six population tiers from Settlement to Megacity give the city goals, but there is no win/lose condition, and the treasury floors at 0 instead of going into debt.

**Map and tools**
- 64x64 isometric map with camera pan/zoom, hover/select, and previews that outline what a click or drag will change and mark the buildings a zone or bulldozer would remove; with a tool in hand, a faint grid shows the ground it can use
- With a water tower, service, park, central station, shop or industry zone in hand, the map shows what it would reach from there: the ground is tinted, buildings that would gain turn pale blue, and homes that industry would harm turn violet. What has as much already keeps its colours, and so does what has enough of a service to grow (25%), although a nearer station can still raise its land value. The building whose info is open shows its reach the same way; a data view hides it
- Vertex-based terrain with smooth slopes, elevation-derived water, and raise/lower/level tools that cost money for every tile they change; roads and zones can be placed on flat or single-plane (ramp) tiles, but buildings only spawn on flat land and every placed structure needs it too
- Roads, bulldoze, R/C/I zoning, power plants, water towers, police/fire/hospital/school stations, parks, central stations, and rail between them, above roads, water and hills; anything can go on freshly bulldozed ground at once, also while paused. Bulldozing or rezoning a garden leaves its house standing
- Six population tiers: the first four unlock the buildings. Each step up also needs one of every building the current tier unlocked, and the city rises at most one tier per growth pass (every 8 ticks):

  | Tier | Population | Also needed | Gives |
  |---|---|---|---|
  | Settlement | 0 | | Power plant |
  | Village | 60 | Power plant | Water tower, police, fire, hospital, school |
  | Town | 300 | One each of those five | Park |
  | City | 800 | Park | Central station, rail, and the choice of the tax |
  | Metropolis | 2,500 | Central station | Service cover is enough to grow up to 27 tiles along the road instead of 18 |
  | Megacity | 8,000 | 75% happiness, six central stations | The highest tier; the goal card then counts to 16,000 and 24,000 people |

  Roads, zones, terrain tools, and bulldoze are never locked. A tier once reached is kept for the life of the city, even if the population falls or a required building is demolished

**Simulation**
- Fixed-timestep loop with speed/pause controls, autosave, and up to 6 saved cities
- Every zone tile beside a road gets a building of its own: shops and industry at the next growth pass, homes one after the other over 24 days. The land behind, up to 4 tiles from a road, belongs to the nearest street as garden, parking or storage. A new road through it gets buildings of its own, and land zoned later behind a row becomes part of it. A building grows as deep as it is wide, or two deep if a garden is left
- Zone growth needs power to spawn or grow at all; structure growth, level-up, and the density bump additionally need water, all four services and enough land value at the corner of the building on its street (65% for level 4 and 85% for level 5, but 45% and 65% for industry). The density bump also needs demand well above the balanced level, except within 8 tiles of a central station, where any demand above the ordinary growth threshold is enough. Homes wait less between growth steps in a happy city and more in an unhappy one (0.5x to 1.5x pace), but unhappiness never slows them while the city runs a deficit; the tax rate changes the pace of every building (see below)
- Land value = road proximity (0.40) + zone-mix diversity (0.10) + service coverage (0.50, avg of the four), plus park or central station proximity (+0.25 max; within 4 tiles of a park or 8 of a station, strongest one wins; both are amenities, not coverage services), minus road congestion (−0.20 max). Except on land zoned for shops or industry, the nearest shop within 4 tiles adds up to 0.08 and the nearest industry takes up to 0.08
- Population, workforce, and job capacity derive from each building's built structure area, level, and density tier; two fully grown neighbours of the same zone join when the buildings make a rectangle of at most 3 by 3 tiles and their lots make one too, also when they face different streets. Only a building at least two tiles wide along its street can reach the top density, and joining never lowers the number of people
- An aggregate labor market matches workers to jobs over the road graph; the resulting commute flows load each road tile into a per-tile congestion value
- R/C/I demand derives from labor-market balance (jobs vs. workers; commercial also tracks its retail share), with a small damped floor (in-migration for R, an external-market pull for C/I) that keeps each bar off exact zero at a fully employed balance
- Buildings above level 1 go derelict when their land value before the losses to traffic and industry drops below their level's requirement, and re-occupy on recovery; those losses freeze growth but never cause abandonment
- A central station halves the congestion of every road tile within 8 tiles (two do not add up). The first costs 4,000 and each further one three times as much; demolishing one lowers the next price again
- Tracks join central stations to a railway, over as many lines as you like, and a line never branches. Whoever lives within 8 tiles of one joined station and works within 8 tiles of another takes the train: they leave the roads and pay 3 a month, whatever the tax. A further line never loses a rider. Track costs 500 a tile and 15 a month, no tier asks for it, and cutting it only sends people back to the roads
- Shaping land costs 20 for every tile that changes (a click can change nine), then 60 in a city the size of a City, 150 of a Metropolis and 300 of a Megacity. Until the city is a Village it must leave 3,000 in the treasury, so digging can never use up what the first homes need
- Money is monthly tax income and train fares minus the upkeep of structures, roads, tracks and buildings, and placing anything spends from it. A building costs 6 a month per person for every level above the first, against a tax of 30, so a level 5 building earns as much as a level 1 one and income slows as the city grows up. A month that can't pay its upkeep in full freezes building growth (level-up, structure growth, density, merges) until a month is paid in full again; new buildings still spawn, nothing is abandoned over it, and an empty treasury never blocks demolition
- From City on the player chooses the tax in Stats, and the choice starts with the next month. Low takes 24 a person, buildings grow a third faster and happiness is 10% higher; High takes 36, buildings grow half as fast and happiness is 15% lower; Normal (30) changes neither
- A building that lost its power pays half its tax, stops growing, and the people in it make the city less happy (up to −0.20). Nobody leaves over it, and until the power is back every month ends with at least 1,000 in the treasury, the price of a power plant, so a blackout can always be repaired

**Display**
- The page opens on a home screen with Continue, New Game, and Load Game, beside a picture of a city drawn by the game. A new game gets a random map, shown before you start; draw another, or type a seed, because the same seed always makes the same map. Cities are saved in this browser only, and only one tab at a time plays a city: open or delete it in another tab and it stops in the first
- A bar at the top shows population and tier, money and projected net flow (tax and train fares minus upkeep), R/C/I demand, happiness and the date. A goal card shows progress to the next tier with what it still needs (buildings, happiness or stations, and the price of a station you cannot pay for yet, with a hint when Low tax delays it) and what to zone next to grow or earn it, in a new city the next step towards its first people, and the most pressing problem: how many buildings lost their power, what that costs and how to repair it (with a button that moves the map to the break and marks it), unpaid or unaffordable upkeep, workers without jobs, or a building without which nothing grows that was lost or that no road touches. When zoned land stays empty it names what the land lacks, and marks on the map show where: a road, power, or flat ground. A city whose money is gone before its first people come is told to start again. The toolbar shows every tool as a small picture of what it builds (rail only from City on), with its current price (short from 100,000 on, such as `108K`); a narrow window shows six groups instead. A line above it says what the tool in hand costs and does (or, when money is short, how much you have), warns over the map where no road touches a plant, water tower or service, and says during a drag what the drag will cost, how many buildings it removes, and how many more people a track will bring to the train. An action that changes nothing says why, at the pointer; a refused road shows the tiles in its way in red with stripes, and where a road, zone or building beside a slope keeps Level from evening it out, Road and Level both say which and what to do. Locked tools are grey but selectable: holding one explains what unlocks it, and its footprint previews red, as it does for anything that cannot be built there or paid for. Reaching a tier shows a message with what it gives and pictures of the unlocked buildings, whose buttons pulse for 10 seconds or until you take them; a blackout or unpaid upkeep stays in sight above it
- Happiness KPI (0–1): land value, jobs, and budget weighted, minus penalties for congestion and for people without power, plus or minus what the tax does; emptied homes count as land value 0. The bar shows it as a percentage, and a click on it opens Stats, where every part stands with what it gives or takes. When unhappiness slows homes, the goal card names the part that costs the most. Stats also says how much faster or slower homes fill with it and the tax (`32% faster`), or `not now` when R demand is 0, a power plant, water tower or service is missing, no home has power, or upkeep went unpaid
- One side panel at a time, a sheet on a phone: tile info, Stats (what happiness is made of, exact budget and job numbers, from City on three buttons for the tax with the net income at each and what each rate does, and population/money/happiness/traffic/unemployment sparklines with their lowest and highest value, on a scale that leaves small changes small), or Data (views of the map: traffic, jobs, power and water, how many of the four services reach each building, with a line that names the missing ones for the building under the mouse or the selected one, and land value with a mark where levels 4 and 5 start and with shops and industry in colours of their own; everything else turns grey, with the letter R, C or I on each empty zoned tile; in traffic and land value every building becomes a low block, with a sign on public ones, so that no tower hides a road or free land; and the colours can be told apart without telling red from green). Tile info says in one sentence why a building does not grow (or an empty zone stays empty) and checks power, water, each service and land value against what the next step needs, then shows what shops add to a home's land value and what industry and traffic take from it, and the building's tax and upkeep; for a shop or industry it says what that does to homes. It follows the running game
- Vector buildings whose walls and roof show the use and whose height shows level and density, in five forms for every state, so that no two neighbours along a street look copied, and in the colours of the neighbourhood: old brick, white garden, terracotta or harbour. High homes on two tiles or more are slim towers with green balconies. Dark windows mean no power, drained colours abandoned. Empty zones carry a faint house, awning or factory, so the use can be read without its colour
- Skyscrapers: every shop or office at High density is one, two to four times as high as at Low density, and higher on more tiles. It takes shops that have joined to two tiles along their street, all four services, level 5, and high demand or a central station within 8 tiles. The first one is announced with a sound, a message and a button that goes there
- The map can be seen from four sides, and all buildings drawn as low blocks at any time, so that no tower hides what stands behind it. A turn goes round the marked or selected building, or the middle of the window. Buttons at the lower right do both, and another one there gives the city an evening light: half of the windows and the street lamps shine, a blackout stays dark, and the browser remembers the choice. Data views are always by day. While the map is turned a small map there shows which corner was at the top and leads back
- A bright, warm picture-book look: light from the upper left, soft coloured shade, and a thin outline in each thing's own dark tone. Soft hills, round shores with a beach, rock on the heights. Roads bend in round curves; in town they have pavements, crossings, lamps, hedges and planters, and a street along the water has a wall. Parks beside each other grow together into one. Doors, awnings and signs face the street, on a corner both; from behind one sees windows, and public buildings have a back of their own. The free land of a lot shows its use too: gardens with a pool, a playground or vegetable beds, car parks, or yards with stacked goods. Neighbouring gardens share a hedge, and the shops of a block one car park
- Tracks on a viaduct that follows the ground, with pillars that leave junctions free, a gatehouse where a line ends at a station and a platform where it passes one. Under a data view it is grey and half clear
- Cars on the roads that carry commuters, more and slower where traffic is heavy, a train on every line that joins two stations, which stops at each, and smoke from power plants and from factories that have power and workers. They stand still while the game is paused, and are hidden far out, under a data view, and when the system asks for reduced motion. The crests on the water move a little and stand still in all those cases
- Buildings are seen being built: scaffolding goes up round a new, grown, merged or placed one, the building rises in it, and it comes down from the top, one after the other along a row. It takes 0.8 s for a small home and up to 2 s for a tower, and the building works from the first moment. A demolished one leaves a cloud of dust. Paused, this still shows for what you place and demolish. Far out, under a data view and with reduced motion they change at once
- Four short synthesized sounds: laying roads or zones and shaping terrain, placing a building, demolishing, and reaching a tier or getting a first skyscraper. An action that changes nothing is silent. A Mute button in the top bar turns them off, and the choice is remembered in the browser

Next focus: continued tool-feedback polish.

## Getting Started

```bash
# Install dependencies
npm install

# Run development server
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) to play!

### Controls
- **Pan**: Hold an arrow key, or move cursor to any screen edge to scroll (speed scales with proximity to edge), but not over a button or panel, and over the top bar only right at the edge. With Select or a placed building other than a park (P, A, C, D, H, L, N) in hand, drag the map. The view stops where the middle of the window meets the edge of the map
- **Zoom**: Mouse wheel, or a pinch on a touchpad (zooms around cursor)
- **Turn**: `,` or `<` turns the map a quarter to the left, `.` or `>` to the right
- **Low buildings**: X draws all buildings low, and again as they are; Traffic and Land value draw them low by themselves
- **Evening light**: Z switches it on and off; data views are always by day
- **Build**: Click a tile, or drag with a road, rail, zone, park, terrain tool or Bulldoze; it builds on release
- **Touch**: Tap to click; one finger drags as the mouse does; two fingers always move and zoom the map. Holding a finger down shows what a placed building would cover and reach; slide away to leave it (a park is drawn further instead)
- **Select**: Left-click a building, on its roof or tower too, or any other tile, for its info
- **Hover**: The tile under the mouse is outlined, or the building itself, in white; with Select, the building drawn there. The one whose info is open has a yellow outline. With a tool in hand, the outline is that of the whole area it will change. Rail and Bulldoze take the track drawn there, and Rail a central station. Otherwise a tool acts on the ground under the mouse, also behind a tall building, which lets you see through it meanwhile
- **Tools**: S select, T road, V rail (from City on), B bulldoze, Q/W/E residential/commercial/industrial zones, P power plant, A water tower, C police, D fire, H hospital, L school, K park, N central station
- **Terrain**: R raise, F lower, G level/flatten
- **Time**: Space pause/resume, 1/2/3 speed; choosing a speed also ends a pause
- **Sound**: M mute/unmute
- **Menu** (top-right) saves and returns to the home screen; until the page is reloaded, a city comes back paused or at the speed, at the place and on the side you left it
- **Panels** (top-right): **Stats** shows numbers and charts. **Data** opens the data-view selector; its None/Traffic/Jobs/Utilities/Services/Land value buttons switch the view, and closing the selector leaves the chosen view on. Escape drops the held tool, and with Select held it closes the open panel

## Tech Stack

- **Framework**: Next.js 16.1.1 (App Router)
- **Language**: TypeScript (strict mode)
- **Rendering**: PixiJS 8.15.0 (auto-detected renderer: WebGL, falling back to WebGPU)
- **Styling**: Tailwind CSS 4
- **Testing**: Vitest

## Architecture

Layered: input emits tile coords + active tool; engine (`CommandDispatcher`) calls pure tool helpers to build commands, then writes to core; render reads core. React is the shell.

See [docs/architecture.md](docs/architecture.md) for the full layer diagram, directory structure, coordinate math, and camera/picking details. Per-subsystem deep dives will live under `docs/systems/` as they land.

## Roadmap

### MVP-1

- [ ] **Expanded tile types** - Additional terrain variety (water is derived from elevation — sea-level tiles render as water by default; coastal sand and highland rock are render-only elevation bands, not new tile types)
- [x] **Sprites/textures** - Vector buildings and drawn ground, trees and yards replace colored shapes, with autotiled roads and decorations

### MVP-2

- [x] **Services** - Police, fire, hospital, and school coverage all shipped (road-network + distance falloff); the coverage family has four members (police/fire/hospital emergency trio + school education); level-up gates on all four at the street corner of a building
- [x] **Parks** - Park tile shipped (forest-green, keyboard K, cost 100); raises nearby land value (Chebyshev radius 4, additive +0.25 max; the strongest park or central station wins); park is a land-value amenity — it is NOT a fifth coverage service (the formula is road 0.40 + diversity 0.10 + service 0.50, plus the additive park/central-station +0.25 and shop +0.10, and the subtractive road congestion −0.20 and industry −0.10 max)
- [x] **Population milestones** - Settlement, Village (60), Town (300), and City (800) unlock buildings in steps, Metropolis (2,500) extends the reach of services, and Megacity (8,000) asks for a happy city with six central stations; the highest tier reached is saved with the city
- [x] **Central station** - The City reward (2×2, keyboard N, cost 4,000 and three times as much for each further one, upkeep 600 a month): halves traffic within 8 tiles, lets fully grown buildings there densify on balanced demand, and raises land value there like a wide-reaching park
- [x] **Railway** - From City on, one drag with Rail (keyboard V, 500 a tile) joins two central stations by a viaduct above roads, water and hills; people who live near one and work near the other take the train, which empties the roads and earns fares
- [x] **Happiness/statistics** - Happiness KPI (0..1) that sets how fast homes grow, and a statistics panel with population/money/happiness/congestion/unemployment sparklines
- [x] **Sound effects** - Four synthesized sounds (build, place a building, demolish, reach a tier or a first skyscraper) and a Mute button (keyboard M)
- [x] **Home screen** - Continue, New Game with a map picture and a seed, and Load Game for up to 6 cities
- [x] **Land-value model** - Road weight rebalanced 0.7→0.40, diversity 0.3→0.10; the four coverage services now contribute a combined service term (weight 0.50, average of the four normalised coverages) atop the additive park/central-station bonus (+0.25) and a subtractive road-congestion penalty (−0.20 max). Land for homes also gains near shops and loses near industry (up to 8 points, within 4 tiles), while industry grows on cheaper land. Services play a dual role: hard-gate level-up at the street corner of a building AND feed land value.

## Contributing

This is a learning/demonstration project. Feel free to fork and experiment!

### Code Style

- **TypeScript strict mode** enabled
- **Functional approach** where possible
- **Immutable data** in core layer (future)
- **Clean separation** of concerns
- **No circular dependencies** between layers

## License

MIT — see [LICENSE](LICENSE).
