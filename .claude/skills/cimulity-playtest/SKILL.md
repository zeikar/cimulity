---
name: cimulity-playtest
description: Drive a Playwright browser to actually PLAY Cimulity through real input (keyboard tool selection + canvas clicks), then judge how the game feels. Use for gameplay/balance testing, persona playtests, and canvas-level QA — not for renderer screenshots (that is cimulity-visual-test, which seeds scenes instead of playing).
---

# Cimulity Playtest (play the game, don't seed it)

`cimulity-visual-test` injects a scene and screenshots it. This skill does the opposite: it **plays** — keyboard tool selection, real canvas clicks, watching the simulation react — so gameplay and balance can be judged rather than rendering.

## When to use

- Judging whether a mechanic *feels* right (is congestion noticeable? is money too easy?).
- Persona playtests (min-maxer / casual / QA) on a balance change.
- Canvas-level QA where the bug only appears through real input.

## When NOT to use

- Renderer/visual verification → `cimulity-visual-test`.
- Pure logic → `npm test`.

## Hard constraints

- **The Playwright MCP has ONE browser.** Never run two playtest agents concurrently — they fight over the same tab. Run personas **sequentially**, and confirm the previous one is actually stopped (Step 5) before starting the next. Each persona starts its own city at the **start** of its session (Step 2) and never resets it at the end. `window.__kit` is a shared mutable global with no session ownership, so a genuine collision would corrupt coordinate maths silently, with no way to detect it afterwards — which is why the rule is "never concurrent", not "be careful".
- The canvas has **no accessibility tree**: `browser_click` cannot target tiles. Use `browser_run_code_unsafe` → `page.mouse.click(x, y)`. The HUD (toolbar, panels, stat readouts) *is* real DOM and can be read with `innerText`. Panels take the pointer: a click on the bar, the goal card, an open side panel or the toolbar never reaches the map, so `recentre` on what you want to click.
- **A new city starts as a Settlement with most buildings locked** (see "Milestones" under the rules below). Play through the locks when judging progression. To test something later in the game, call `window.__cimulity.world.setMilestone(3)` to unlock every building but the landmarks, the airport and two plants (4 is Metropolis with the airport and the nuclear, 5 Megacity with the fusion plant), **while the game is running**: the placement lock lifts at once, but while paused the panels, toolbar and message do not update. Then click `Dismiss` on the milestone message before any screenshot; the buttons of the unlocked buildings pulse in green for 10 seconds, or until you take the tool. For 12 seconds balloons or, in the dark, fireworks are over the city. All go by themselves only while the game runs and the mouse is not on the message. `resetWorld`, `resetFlat` and `regenerateTerrain` go back to Settlement, so call it after them, and say in the report that you used it.
- `window.__cimulity.dev` exposes only `seedScene / setCameraTile / markDirty / resetWorld / saveNow / regenerateTerrain / resetFlat / feast`. There is **no `executeClick`** — placement must go through real input, which is the point.

## Step 1 — Server

Cimulity may not own port 3000 (other projects on this machine use it). Start it and read the port from the log rather than assuming:

```bash
npm run dev > /tmp/cimulity-dev.log 2>&1 &
# then grep the log for "Local: http://localhost:<port>"
```

Verify the page title is `Cimulity` after navigating — a 200 on :3000 may be a different app.

## Step 2 — Start a city, then install the play kit

The page opens on the home screen, and `window.__cimulity` exists only in a city. Its buttons are ordinary DOM, so `browser_click` works there:

- **A persona starts a new city:** `Menu` if a city is open, `New Game`, then `Start`. With no saved city the page is already on New Game. Put the seed, the kind of land and the map size in your report (Lakes and Normal, unless the dispatcher names others). The previous persona's city stays saved. If `New Game` is dimmed, all 6 city places are in use: ask the dispatcher which city to delete.
- **After a page reload,** press `Continue` to go on with the same city.

Then wait for the dev API and inject the helpers, once per visit to a city:

```js
// browser_run_code_unsafe
async (page) => {
  await page.evaluate(async () => {
    for (let i = 0; i < 40; i++) {
      if (window.__cimulity?.world && window.__cimulity?.pixiApp) break;
      await new Promise(r => setTimeout(r, 200));
    }
    const api = window.__cimulity;
    const canvas = document.querySelector('canvas');
    const r = canvas.getBoundingClientRect();

    // Camera is centred with dev.setCameraTile(cx, cy); at zoom 1 the iso basis is
    // 64x32 per tile, so a tile's screen centre is exact on FLAT ground.
    window.__kit = {
      cam: { x: 32, y: 32 },
      centre: { x: r.width / 2, y: r.height / 2 },
      recentre(tx, ty) { api.dev.setCameraTile(tx, ty); this.cam = { x: tx, y: ty }; },
      screenOf(tx, ty) {
        return [
          this.centre.x + 32 * ((tx - this.cam.x) - (ty - this.cam.y)),
          this.centre.y + 16 * ((tx - this.cam.x) + (ty - this.cam.y)),
        ];
      },
      selected() {
        const m = document.body.innerText.match(/Selected Tile:\s*\((\d+),\s*(\d+)\)/);
        return m ? { x: +m[1], y: +m[2] } : null;
      },
      state() {
        const w = api.world, t = document.body.innerText;
        const num = (re) => { const m = t.match(re); return m ? parseFloat(m[1]) : null; };
        return {
          money: w.getMoney(), pop: w.getPopulation(), happiness: w.getHappiness(),
          tick: num(/Tick:\s*(\d+)/), speed: (t.match(/Speed:\s*(\S+)/) || [])[1],
          demand: w.getDemand(),
          tool: (t.match(/Tool:\s*([^\n]+)/) || [])[1],
        };
      },
      tileAt(x, y) { return api.world.getMap().getTile(x, y)?.type; },
      // Ground truth the HUD does not show — useful for judging, not for playing.
      traffic() {
        const tm = api.world.getTrafficMap();
        let hot = 0, sum = 0, n = 0, peak = 0;
        const map = api.world.getMap(); // 64 or 96 tiles a side
        for (let y = 0; y < map.getHeight(); y++) for (let x = 0; x < map.getWidth(); x++) {
          const c = tm.getCongestion(x, y);
          if (c > 0) { n++; sum += c; peak = Math.max(peak, c); if (c > 128) hot++; }
        }
        return { loadedTiles: n, meanLoad: n ? +(sum / n).toFixed(1) : 0, peak, hotTiles: hot,
                 cityIndex: +tm.getCongestionIndex().toFixed(4) };
      },
      jobs() {
        const lm = api.world.getLaborMarket();
        return { employed: lm.getEmployed(), unemployed: lm.getUnemployed(),
                 capacity: lm.getJobsCapacity(), filled: lm.getJobsFilled() };
      },
    };
    // The camera opens on the city or on flat land by water, not on the tile `cam` assumes.
    window.__kit.recentre(32, 32);
    return true;
  });
}
```

## Step 3 — Play

**Tool keys** (press with `page.keyboard.press`): `s` select · `t` road · `v` rail (from City on) · `u` bus stop (from Town on) · `j` subway (from Metropolis on) · `b` bulldoze · `q`/`w`/`e` R/C/I zone · `p` power plant (the kind used last, at first coal; again for the next unlocked kind) · `a` water tower · `c` police · `d` fire · `h` hospital · `l` school · `k` park · `n` central station · `i` harbour or ferry terminal (from City on) or airport (from Metropolis on; the one used last, again for the next) · `o` Botanical Garden · `y` Sky Tower · `r`/`f`/`g` raise/lower/level · `Space` pause · `1`/`2`/`3` speed (also ends a pause) · `m` mute · `,`/`.` turn the map a quarter to the left/right · `x` low buildings on/off · `z` time of day: hold night (or day, if it is night), then the other, then let it pass again. A cycle takes 10 minutes at 1x and begins at 8 in the morning; the light changes all day, with a sunset about 5 minutes in. Turning, low buildings and the time of day also have buttons at the lower right, over the map.

**`screenOf` holds only on the first side of the map.** Before you click by tile after a turn, go back with the button `Turn the map back to its first side`, which is there only while the map is turned. Until the new side shows, up to some seconds here, a click on the map does nothing.

**Place a tile** — select the tool once, then click tile centres:

```js
await page.keyboard.press('t');
for (let x = 28; x <= 36; x++) {
  const [sx, sy] = await page.evaluate(([x, y]) => window.__kit.screenOf(x, y), [x, 32]);
  await page.mouse.click(sx, sy);
}
```

**With Select, a click takes the building drawn at that point**, not the ground behind it, so anywhere on a building opens its info, also its roof or tower. A tile hidden behind a taller building cannot be selected; every other tool still acts on the ground tile at that point, and a tower in front of it is see-through meanwhile, so `screenOf` works for them everywhere. `selected()` then gives the back corner of that building, which can differ from the tile you aimed at.

**Verify placement** with `__kit.tileAt(x, y)` rather than trusting the click — a click that lands exactly on a tile edge can resolve to the neighbour.

### ⚠ Edge-pan drift — the #1 way a session silently goes wrong

`CameraController` auto-pans whenever the pointer sits within **32 px of any canvas edge** (8 px over the top bar, never over a panel, the goal card or a button), at up to **600 px/s**, and it keeps panning until the pointer moves back inside. So a click aimed at a tile far from the camera centre puts the mouse in the pan margin, the camera slides away, and every later coordinate computed from a cached camera is wrong — silently. Money is still spent and tiles are still placed, just in the wrong place. Symptoms: placements landing 8–20 tiles off, or a loop that lays a checkerboard because alternate clicks drifted.

Three rules that eliminate it:

1. **Only click near the centre.** After `recentre(cx, cy)`, restrict clicks to roughly **±8 tiles** of that centre; anything further, recentre first. A safe target is ≥ 60 px inside every canvas edge and not under a panel (at 1280x720 the toolbar already covers tile +8,+8) — verify with `__kit.isSafe(sx, sy)`.
2. **Never trust a cached camera — read the live one.** `__kit.screenOf` below derives from `pixiApp.getCamera().getPosition()` each call, so it cannot go stale.
3. **Park the mouse at the centre when you finish a batch** (`page.mouse.move(centreX, centreY)`), otherwise a pan started by your last click keeps running while you think you are idle.

To move the view on purpose, as a player does, hold an arrow key (600 px/s, with any tool in hand) or turn the wheel (16 to 20% per notch); `+` and `-` zoom as much around the middle of the window.

Add these to the kit (they depend only on the live camera):

```js
window.__kit.camLive = () => {
  const c = window.__cimulity.pixiApp.getCamera();
  return { pos: c.getPosition(), zoom: c.getZoom() };
};
window.__kit.isSafe = (sx, sy) => {
  const r = document.querySelector('canvas').getBoundingClientRect();
  return sx > 60 && sy > 60 && sx < r.width - 60 && sy < r.height - 60
    && document.elementFromPoint(sx, sy)?.tagName === 'CANVAS';
};
```

After any batch of placements, re-read `__kit.tileAt()` (or `getStructureMap().getAllStructures()` for 2×2 structures) to confirm what actually landed. A money delta alone proves only that *something* was placed, not that it was placed where you aimed.

**Drag, don't spam clicks.** Roads, zones and parks support drag-place (`PointerHandler` → `executeDrag`), and a human lays a road in ONE gesture. Clicking tile-by-tile is slow, unlike real play, and costs a round trip per tile:

```js
const [x0, y0] = await page.evaluate(([x, y]) => window.__kit.screenOf(x, y), [28, 32]);
const [x1, y1] = await page.evaluate(([x, y]) => window.__kit.screenOf(x, y), [40, 32]);
await page.mouse.move(x0, y0);
await page.mouse.down();
await page.mouse.move(x1, y1, { steps: 8 }); // intermediate moves drive the drag preview
await page.mouse.up();
```

A press that travels 8 px or more with Select or a placed building other than a park in hand moves the map instead of clicking, so press and release such a tool at one point.

**Elevation caveat:** the formula above is exact on flat ground. On generated terrain a raised tile's screen centre shifts UP by its height, so clicks drift. Either call `dev.resetFlat()` for a clean balance test, or click-then-verify with `__kit.selected()` and nudge `sy` upward until the intended tile is hit (on open ground; on a building Select reports the building's tile).

**Let time pass:** press `3` for 3× speed and `page.waitForTimeout(...)`. Growth runs on an interval, so a city needs real ticks before buildings appear, level up, or go derelict. Read `__kit.state()` before and after rather than guessing.

**Overlays:** the `Data` button opens the data-view selector (None/Traffic/Jobs/Utilities/Services/Land value, and from Metropolis on Subway; the colours stay on after the panel is closed; with Select held in Services, the line above the toolbar names what the hovered or selected building lacks, for example `Services No fire, no school.`); `Stats`, or the happiness figure in the bar, opens the exact numbers, the parts of happiness (they add up to the figure) and the charts, each with its lowest and highest value (`85% to 87%`) and a scale of at least 10 points, or 10% for people and money. `Sights`, at the lower right, shows what there is to see: what stands in colour, the rest in grey with a line on how to get it; a click on one that stands closes the page and moves the view there. One panel shows at a time. All are ordinary DOM buttons — click them by their accessible name, because a narrow window shows only their icons.

## The rules you need to play competently

You are blind to the visual channel the game teaches through (utility badges, overlays, the look of a lit vs unpowered building), so rediscovering these by trial and error costs a lot of turns and produces *your* confusion, not a player's. Take them as given.

**Everything hangs off the road network.**

- **Power / water are binary road reachability.** A power plant seeds the grid through a ROAD tile orthogonally adjacent to its own footprint; power then flows along connected road tiles. A non-road cell is powered iff it is orthogonally adjacent to a reachable road. Water towers work identically but on a separate network — a plant never sources water and a tower never powers anything. Practical consequence: **a plant sitting in a field powers nothing. It must touch a road, and every zone must touch a road connected to that same network.** Range is unlimited; connectivity is all that matters.
- **Services (police / fire / hospital / school) also travel the road network**, but with distance decay: up to `SERVICE_RANGE_TILES = 24` road hops (36 from Metropolis on), and a tile only counts as covered at `SERVICE_COVERAGE_THRESHOLD_RAW = 64` of 255. So cover is enough up to 18 tiles from a station along the road, or 27 from Metropolis on. Every building is read beside its road.
- **Zones need a road beside them to spawn.** Every zone tile beside a road gets a building of its own: shops and industry at the next growth pass, homes over three passes (24 days). The land behind, up to 4 tiles from a road, becomes the yard of the nearest street, and stays empty with the road mark beyond that. A 4x4 block with roads all round gets 12 buildings round 4 yard tiles. Bulldozing or rezoning a yard tile leaves the building standing; only a tile it stands on removes it. A road through the yards gets buildings of its own at the next passes.

**Growth gates, in order:** power gates the initial spawn → water and all four services (at the building's street corner) gate everything after it: growing deeper, level-ups, density → land value decides which level is *supported* (65% for level 4, 85% for level 5, shops 75% for level 5; industry only 45% and 65%). Traffic subtracts from it, and so does industry within 4 tiles of a home (8 points right beside it, 2 at 4 tiles), while a shop that near adds as much. Neither loss ever empties a building. Growth is evaluated every `ZONE_GROWTH_INTERVAL = 8` ticks. A building waits 8 to 14 of those passes between growing deeper and level-ups; for homes only, happiness divides that wait by a pace of 0.5 (happiness 0.45 or less) to 1.5 (0.95 or more), 1 at 0.7, and never below 1 while net flow (`/mo` in the bar) is negative. The tax changes how fast every building ages, and so all these waits: Low a third faster, High half as fast. Stats shows both together as `Homes fill 32% faster`, or `not now` while no home can fill; the goal card advises on it from Town on, once a slowdown of 10% or more has lasted 32 ticks, and names the one part of happiness that costs the most (`Unhappy: too many have no job. Zone shops and industry.`). A building grows as deep as it is wide, or two deep if a garden is left. The land caps the density: Medium, and High only from 3 by 2 tiles on (`game/core/landAllowance.ts`; Tile info shows `Land` and `Allowed here`). Density also needs a level 5 building that cannot grow deeper and strong demand, which a balanced city never has. Within 8 tiles of a **central station** any demand above the ordinary growth threshold is enough, and every road tile keeps only half its congestion (two stations do not add up). Within 10 tiles of a **harbour** that works the same holds for industry alone, and with one **airport** that a road touches for all shops of the city; its noise takes land value from homes within 6 tiles. The station also raises land value like a park, but over 8 tiles instead of 4, and water does too, over 4 (`Gained from the shore` in the tile info); the strongest of them counts, they never add up. Fully grown neighbours of the same zone, two or more, become one building when their lots fill a rectangle and it is at most 3 by 3 tiles, also round a corner or back to back; only two skyscrapers can become one of 3 by 4, if no other that large stands within 8 tiles; it also covers a yard in between, which takes the demand of a density step. With that demand, those who have land of 3 by 2 tiles or more together wait until 8 to 14 passes after the last step of any of them, a density step included, and take nothing smaller than that; in a new block that can take up to about 40 passes, and longer with the High tax. At most three joins happen in a pass, or one per hundred buildings if that is more, the largest land first, so a saved city where many could join needs 10 passes or more for it. A shop or office that reaches High density, which takes land of 3 by 2 tiles and so a join, is a skyscraper; the first one in the city has a message with a `Show` button in the place of the goal card for 20 seconds.

**Milestones** lock buildings until the city reaches a tier. A tier needs its population AND one of every building the current tier unlocked:

| Tier | Population | Also needed | Gives |
|---|---|---|---|
| Settlement | 0 | | coal plant |
| Village | 60 | any power plant | water tower, police, fire, hospital, school |
| Town | 300 | one each of those five | park, wind turbine, bus stop |
| City | 800 | one park | central station, harbour, ferry terminal, rail, solar farm, tax choice in Stats |
| Metropolis | 2,500 | one central station | services reach 27 road tiles instead of 18; landmarks can be earned; nuclear plant, airport and subway |
| Megacity | 8,000 | happiness 75%, 5 central stations and 1 landmark | fusion plant; the last tier; the goal card then shows 12,000, 16,000, 20,000, 24,000, 32,000 and 40,000 people, with new land then 50,000, on a large map then 60,000 and 75,000, and each has a message and a feast once per visit. At 24,000 a map of the normal size can open new land on one side: `Choose` in the message, or the button `New land` at the lower right |

**Landmarks**, one of each per city, from Metropolis on. The Botanical Garden asks for 2,000 residents within 4 tiles of a park and makes every park reach 6 tiles instead of 4; the Sky Tower asks for 400 jobs in skyscrapers and lets buildings within 12 tiles grow denser, as round a station. A button is on the toolbar only from when the landmark is earned until it stands; the keys work at any time, and the line above the toolbar then says how far the city is (`Botanical Garden needs parks near 2,000 residents (1,240 now).`). Placing one plays the sound of a new tier and puts Select in hand. It needs no road or power, and what it gives ends when it is bulldozed.

Roads, zones, terrain tools and bulldoze are never locked. The tier rises by at most one per growth pass and never falls, even if the population does. A locked tool can be selected, but its footprint is red and a click changes nothing and costs nothing; the goal card and a line above the toolbar say what is missing, both as DOM text. Any click or drag that changes nothing also shows its reason at the pointer for 3 seconds, or until the next press or turn of the wheel (`[role=status]`), for example `There is nothing to bulldoze here.` A refused road shows it above the first tile in its way, and those tiles stay red among the grey ones until the pointer moves on. Buildings show no missing-water badge before Village. Until the first home stands, the goal card names the one step still missing, first `Draw a road, then zone homes beside it.`, later for example `The Residential zone needs a road beside it.`, and then `People are about to move in.` (From City on, where the homes were bulldozed, it says `Very quiet here.` or `5,465 work here, nobody sleeps here.` first.) After that it names a plant, water tower or service that no road touches (`No road touches: Police, Fire. They do nothing yet.`); such a building still counts for the next tier. Before every other problem it names the buildings that lost their power (`No power in 6 of 52 buildings: half tax, less happiness, no growth. Join their road to the Power Plant's.`), with a `Show` button that moves the map to the break and marks both ends of the road that is missing, the last tile with power and the first without, yellow until the next click on the map; a zone still waiting for its first power is not counted. Then it names buildings that emptied, from 10 and a tenth of all on (`324 of 351 buildings are empty: low land value. Build again: Police, Fire, Hospital, School.`; a power shortage or a lost water tower comes first, unless money is short too), and then the money (`The money runs out in about 2 months. Zone shops and industry or cut spare roads and services.`). From Village on, with nothing missing, it says what to zone next, for example `Homes need jobs: zone shops and industry by a road near services.`, or what keeps zoned land empty, for example `Some Residential land has no power: join its road to the Power Plant's.`, `Some Residential land needs a road beside it.` or, before City, `Marked Residential land is too steep to build on. Zone other land.` (every empty zone tile too steep for the road beside it has an orange ramp on it); at Metropolis also what the next station costs while the treasury cannot pay for it (on Low tax with `: raise the tax in Stats.`), and with five stations the same of a landmark (`Megacity needs a landmark: put parks near 2,000 residents (1,240 now).`). At Megacity it names the landmark that is left, what it asks for or costs, and below it what else to do, but neither under a red line. On High tax with no station or landmark left to pay for it says `High tax halves growth: lower it in Stats to grow faster.` From City on, once a third of all buildings wait for land value alone, it says `259 buildings need nicer land. A park here helps 14.`, with a `Show` button that marks the tile: one click with Park there, and it names the next place. At Megacity with nothing left to save for it says `Your city is rich: choose the Low tax in Stats for happier people.`

**The outline names the target**: white round the building under the pointer, yellow round the one whose info is open (a tile diamond on ground, roads, empty zones and parks). Look for it to check that a click with Select hit the building you meant.

**Structures are placed NW-anchored** — your click is the top-left cell and the footprint extends right/down, but where that is refused, or touches no road, a plant, service or central station of several tiles takes the nearest place over your tile that does touch one (`siteNear`). Sizes: coal plant, police, fire, hospital, school, central station = **2×2**; landmarks, harbour, ferry terminal, solar farm, nuclear and fusion plant = **3×3**; airport = **5×5**; water tower, park and wind turbine = **1×1**. A harbour and a ferry terminal do not stand where you click: each takes the nearest straight shore within about 3 tiles that ships can reach from the edge of the map, and away from the shore the click is refused and all such places are tinted. Neither does anything until a road touches it. A ferry terminal earns 3 a month for each job in shops with power within 10 tiles, once for each shop (`world.monthlyVisitorIncome()`, `Visitors spend` in Stats). The whole footprint must be free. With the pointer over the map the building itself shows half clear on its tiles, in red where a click would be refused; it is only a picture, so count structures in `getStructureMap()`, not on a screenshot. Over a place where no road touches a plant, water tower or service, the line above the toolbar ends with `No road touches it here.`; a click still builds it. On a touch screen a bubble says it once more for 7 seconds after the tap.

**The map shows the reach** of a power plant, water tower, service, park, central station, harbour, ferry terminal, airport, Sky Tower, shop or industry zone in hand (or whose info is open): tinted ground, pale blue buildings that would gain, violet homes that industry would harm, and a violet line round the land where a coal or nuclear plant or an airport would. An airport tints no ground, only all shops, or none of them if another one works already. Buildings that keep their colours inside the outline have it already; for a service that means enough to grow (25%), and a nearer station can still raise their land value. No tint at all means it reaches nothing there. For a power plant, water tower or service the line above the toolbar says it as text: `12 buildings gain.`, `All buildings in reach have it already.` (of a service `All in reach have it. Nearer is better for land value.`) or, but not of a plant, `No building in reach yet.` With Rail, only a line runs round the land within 8 tiles of the stations at the ends of the drag; with a bus stop, one round the land within 4 tiles, and the roads that its buses would take are tinted, or, while no other stop is near enough to join, those where the next one can stand; with a subway entrance, one round the land within 5 tiles. With Bus Stop a yellow mark lies on every stop and a raspberry one on every entrance and station where people can change, and over a tile where a stop would join one a white line leads there. Data views hide all but those marks and that white line, and Subway leaves the line of an entrance too.

**Terrain:** roads, parks and placed buildings shape their own ground, for the price of Level per changed tile, so you hardly need Level (`g`). A road makes its tiles even (they may climb), a building makes its footprint flat, and a drag of parks makes land flat up to 4 tiles deep from a road, at the height of that road. Zones move no ground: their buildings stand on retaining walls, up to 2 steps above or below their street, and each sloped tile costs as much extra as one tile of Level. A slope can be zoned only where a road is near, so lay the street first, then zone beside it (a street through land that is zoned but empty works too, for 2 more a zoned tile). Without a road only flat tiles are zoned. While you hold a drag of roads or parks, white arrows show corners that go up, amber ones corners that go down, and the line above the toolbar says it all with one price: `Residential, 28 tiles, 1,160 (1,020 for walls). 11 slopes need a road at their height.` Slopes left out are red on the map. Read it before you let go, because there is no undo, and from City on the ground costs three times as much and more. The line turns amber when the ground or the walls take a tenth of the treasury. Ground under roads, parks, buildings and their gardens never moves, so beside a climbing road a plant can be refused; try a tile or two further on. A road that cannot fit shows one red tile and says so for 7 seconds. Over water a road becomes a bridge (100 a tile, 10 a month; the line says `4 over water.`); for anything else Raise (`r`) makes land of it. On a shore the terrain tools paint blue what becomes water and brown what becomes land, and the line counts it (`83 become water.`, in amber); on a touch screen a bubble says it after a tap (`7 became water.`). `dev.resetFlat()` removes all of this.

**Rail** joins central stations. Drag with `v` from one station to another: the track finds its own way over roads, water and slopes, round zones and buildings, and the line above the toolbar says before you let go how many more people take the train. They are those who live within 8 tiles of one joined station and work within 8 of another; they leave the roads and pay 3 a month each. Two lines may share a station, but a track never branches. A click lays one tile only beside a station or a loose end. Stats has `Take the train` and `Train fares`, tile info of a station how many use it; `world.getRiders().riders` and `world.getRails().has(x, y)` are the truth. Bulldoze takes the track first and what is below it with a second click on that ground. The deck is drawn almost one tile above its own; with Select, Rail and Bulldoze a click on the deck means the track, all other tools take the ground there. A second Bulldoze click or drag on the same place still means the tiles of the track that is gone; move the pointer 24 px away from all of it, or choose another tool in between, to take the building behind it.

**Buses** need only stops: click with `u` on a road (not a bridge), one near homes and one near jobs. Two stops with 12 steps of road or less between them join by themselves, and joined stops make one network. Who lives within 4 tiles of one and works within 4 of another, at least 6 tiles away from the first, can ride; half of them do on empty roads, down to a quarter on full ones, and nobody whom a train or the subway serves. They leave the roads and pay 3 a month each. A stop 3 tiles or less from a subway entrance or a joined central station joins it: people change there, once, for one fare, with 6 tiles or more on the bus and as many on rails, and three quarters of them do on empty roads, half on full ones. Most people work near home, so such a stop often shows 0 until others stand farther out, near homes. The line above the toolbar says before the click how many more people would ride, or what is missing. Beside the subway or a railway it says `It joins the subway here.` first, but not of a stop that brings nobody while another one stands there already. Stats has `Take the bus`, tile info of a stop `Take the bus here`, and `Change here` where it joins something; `world.getBuses().riders` (all who take a bus, `changers` among them) and `world.getBusStops().has(x, y)` are the truth. No tier asks for a stop. Bulldoze takes a track first, then the stop, then the road, and a click on a shelter means its stop, also where it is drawn over the land behind the road. The yellow buses on the streets are one for every two stops in the window and no count of the riders.

**The subway** needs two entrances 6 tiles or more apart, or one near a central station and another stop that far away: click with `j` on a road (not a bridge, and not on the tile of a bus stop), one near homes and one near jobs. All entrances are one network, with every central station within 5 tiles of one and the stations that tracks join to it. Who lives within 5 tiles of one and works within 5 of another (8 at a station) takes it whatever the traffic, unless a train serves them. A click costs 20,000 and 3,000 for each tile to the nearest other entrance (the longer of the two sides, not along the road). With the tool in hand the map turns to the Subway view by itself (homes yellow, workplaces blue, tunnels, stops, and in dashes the tunnel of the click), and back with the next tool, unless a data view was chosen; the line above the toolbar says the price with its tunnel and how many more people would ride, or what is missing. Stats has `Take the subway`, tile info of an entrance and of a station `Take the subway here`, and `Change here` with a bus stop beside it; `world.getSubwayRiders().riders` with `world.getBuses().changers.subway` (those who come or go on by bus; they are in both rows of Stats and pay once) and `world.getEntrances().has(x, y)` are the truth. No tier asks for one. Bulldoze takes a track, then the entrance, then the road, and gives nothing back; a click on the stair or the sign means its entrance, also where it is drawn over the land behind the road. Towers hide many entrances; the Subway view has a dot on each, and a small yellow one on every bus stop that joins it.

**Costs:** road 10, over water 100 · rail 500 · bus stop 500 · subway entrance 20,000 and 3,000 a tile of tunnel · zone 5 · bulldoze 2 · park 100 · water tower 800 · police / fire / hospital / school 800 each · coal plant 1000 · wind turbine 500 · solar farm 4000 · nuclear plant 40,000 · fusion plant 400,000 · central station 4000, then three times as much for each one standing (12,000, 36,000, 108,000, 324,000, 972,000) · harbour 20,000 · ferry terminal 15,000 · airport 80,000 · landmark 400,000, or 800,000 while the other one stands. The toolbar shows the current price, short from 10,000 on (`36K`). Raise, Lower and Level cost 20 for every tile that changes, neighbours included, so a click on flat ground changes 9 tiles for 180; the price becomes 60 at 800 people or City, 150 at 2,500 people or Metropolis, 300 at 8,000 people or Megacity. In a Settlement they must leave 3,000 in the treasury; roads, parks and buildings pay the same per changed tile for their ground, and zones per sloped tile for walls, without that limit. You start with `STARTING_FUNDS = 10000`.

**Monthly budget (30 ticks):** tax brings in 30 per person, and 15 from a building without power (its upkeep stays, and up to 20% happiness goes with the share of people in the dark). While any building is dark, even an abandoned one, every month ends with at least 1,000 in the treasury, and in a town of fewer than 60 people so does every month whose upkeep went unpaid. Upkeep is a fifth of the build price for every structure (coal plant 200, water tower and each service 160, park 20; every central station and harbour 600, a ferry terminal 500, an airport 2000, a landmark nothing; the other plants less: wind 20, solar 150, nuclear 1500, fusion 4000) plus 2 per road tile, 10 per bridge tile, 15 per track tile, 100 per bus stop and 500 per subway entrance, plus 6 per person for every building level above the first. From City on, three buttons in Stats (`[aria-label="Tax rate"] button`) choose the tax for the next month: Low 24 a person and +10% happiness, Normal 30, High 36 and -15% happiness; the lines under the buttons say so for all three. At Normal a person leaves 30, 24, 18, 12 or 6 at levels 1 to 5, and net income can fall while the city grows taller; Stats shows both sums and tile info shows them per building. Empty zones cost nothing to keep. The plant, water tower and four services together cost 1000 a month, which takes 34 residents to cover. A month that cannot pay in full stops growing deeper, level-ups, density and merges until a month is paid in full again; new buildings still spawn, and money never goes below 0.

**People, boats and animals** are only to look at: people on the pavements and the paths of parks with a gate, from zoom 0.6, and up to four sailing boats on lakes with room to turn, from 0.42; about eight groups of deer and sheep on open land, mountain goats instead on the heath of the heights, from 0.6, and now and then a flock of birds. They are fewer at night (people) and in winter (people and boats, no sheep, and no boat on a lake that freezes: one that does not reach the edge of the map), cost and count nothing, take no land (a herd fades out where something is built), and catch no click. The same goes for those on beaches within five tiles of homes, who stand still and are there only by day in summer without rain, for the snowmen there in winter, and for the skaters on frozen lakes near homes, by day in deep winter from zoom 0.6. A street without people by day is a hint, though: nobody walks beside a building that is empty or has no power.

**Rain, fog and wet streets** are only to look at too: they come by themselves for a minute or two, change no number, and cannot be turned off. A finding is only that they hide something the player needs.

Knowing these is not cheating: a human learns them in a few minutes of clicking, with only the HUD hints and milestone messages as a guide, and they can *see* what is powered. Do NOT report "I didn't know roads carry power" as a legibility failure — you were told, and you cannot see the channel that teaches it. Legibility findings must come from what the HUD and tile-info panel *text* tell you when state changes.

## Step 4 — Judge, then report

**Play BLIND — text only.** The playtester does not look at screenshots. Everything needed to play and to judge balance is already text: the HUD `innerText`, `__kit.state()`, `__kit.tileAt()`, and the ground truth in `__kit.traffic()` / `__kit.jobs()`. Reading images costs far more than reading numbers, and it drags the run toward "does it look nice", which is a different question with a different judge.

### The X-ray problem — keep two ledgers

`window.__cimulity.world` exposes the entire simulation core: every tile, every building's level / density / `abandoned` flag, **per-tile land value**, coverage and utility maps, **per-road congestion bytes**, employment, demand. A human player sees none of those numbers — they get the HUD, the tile-info panel, the overlays, and what the city looks like.

So a playtester with kit access can "notice" a mechanic no human could ever feel, and report it as working. That silently answers the wrong question.

Keep the two ledgers separate and label every finding with which one it came from:

- **PLAYER ledger** — what is inferable from the HUD text, the tile-info panel, the Data/Stats overlays, and the consequences you actually hit (a building you owned went derelict; a level-up you expected never came). This is the one that answers "is the mechanic legible / does it matter".
- **TRUTH ledger** — `__kit.traffic()`, `__kit.jobs()`, raw land value. Use it to *check* the player ledger, never to substitute for it. Its job is to expose the gap: a mechanic that fired hard while the player ledger stayed blank is a **legibility failure**, not a success.

When asked "did you notice X", answer from the PLAYER ledger only.

A playtest report is about **feel**, backed by numbers: what the player tried, what the game did, where it was unclear, boring, punishing, or exploitable. Use `__kit.traffic()` / `__kit.jobs()` to check whether a mechanic the player *felt* matches what actually fired — and, just as important, whether one that fired was never felt at all.

### Division of labour — do not mix these

| Question | Who answers it | How |
|---|---|---|
| Is it fun / balanced / legible? | **this skill**, blind | HUD text + kit numbers, no images |
| Does it render correctly? | `cimulity-visual-test` | seeds a scene, screenshots it |
| Does it look good? | `aesthetic-critic` agent | reads PNGs someone else already saved; it does not drive the browser |

A blind playtester still captures screenshots — but as **artifacts for the critic, not input for itself**. Shoot at a few fixed checkpoints (e.g. first buildings, mid-game, final city), name them predictably, and hand the paths on. Do not open them.

`browser_take_screenshot` writes to the **repo root**, not `.playwright-mcp/` — keep them out of commits.

## Step 5 — End the session; leave the city standing

**Do NOT reset the world when you finish.** Your final city is the measurement — whoever reads your report will want to re-derive numbers from it (peak load per road tile, the trip distribution, land value at specific street corners), and those questions only occur to them *after* reading what you wrote. A `resetWorld()` on the way out destroys the only copy. This has already cost one calibration pass.

Leave the session in a quiet, inspectable state:

1. `page.keyboard.press('Space')` — pause the simulation, so nothing drifts while someone inspects it.
2. `page.mouse.move(centreX, centreY)` — park the pointer dead-centre so the 32 px edge-pan margin cannot fire.
3. Do NOT call `resetWorld`, `resetFlat`, or `regenerateTerrain` at the end.
4. Report the final tick and a one-line summary of what is on the map, so the reader knows what they are looking at.

**Your final text is a report, not a resignation.** Emitting it does not end you — you stay live and will keep going if left alone. Stop after you deliver it: say the session is complete and take no further browser actions unless someone sends you new instructions.

### For whoever dispatched the playtest

A playtest agent is NOT finished when its report arrives, and a named background agent may not appear in `ListAgents`' subagent list at all — so an empty listing is **not** evidence that it stopped. Absence there plus a delivered report is exactly the state in which one of these has been observed to still be playing: it had already reset the world and laid 53 roads and 60 zone tiles into a fresh city while the dispatcher believed it was done.

**End it explicitly:** `TaskStop` with the agent's name (`TaskStop({ task_id: "playtest-<persona>" })`). It is harmless if the agent really has stopped. Then confirm the world is static by snapshotting tile/structure/money counts twice a couple of seconds apart and comparing — a paused, unattended city is byte-identical between reads.

Only after the world is confirmed static should you take measurements from it, or hand its screenshots to a visual critic.

**Say in the prompt that no other playtest is running.** Once you have stopped the previous session, tell the next one so explicitly. A run-3 agent saw a stale system reminder still listing the already-stopped run-2 agent, correctly applied the one-browser rule, and halted mid-session to ask — burning its budget on a collision that did not exist. One sentence ("you are the only agent on the browser; any earlier playtest has been stopped") prevents it.

**Do NOT edit source or switch git branches while a playtest is in flight.** This is the most destructive mistake available to the dispatcher, and it is silent. Editing a component the running page has loaded makes Next.js Fast Refresh hot-swap it against a stale scope; the resulting `ReferenceError` cascades into a "performing full reload", which throws the agent back to the home screen, and `Continue` loads the **localStorage autosave** — so the agent's built city is replaced by whatever was last saved, and money and population go on from that older state. No message explains it. The agent sees its roads and structures reverted to grass with a bank balance that kept growing, has no way to tell a game bug from a harness artifact, and its numbers are worthless from that point. Observed once, and it cost a whole session plus a false "the game corrupts saves" bug report. Land your edits first, or wait.

**Findings that only reproduce on the dev server are not product findings.** Before recording any crash or corruption an agent reports, hard-reload a clean page and try to reproduce it. A `ReferenceError` naming a variable that demonstrably exists in the source, or a placement that fails only on a world that survived a Fast Refresh reload, is harness noise — file it as a harness hazard, never as a game bug, or the record fills with things no player can hit.

## Gotchas

- After a page reload `__kit` is gone: press `Continue`, then re-inject it. Re-inject it after `Menu` too, because the old kit holds the previous city's dev API.
- `getTrafficMap()` and `getLaborMarket()` drain their dirty flags on read. Harmless, but it means reading them is not perfectly passive.
- `dirt` heals to grass each tick; pause before inspecting terrain edits.
- `seedScene` refuses structure tiles (power plant, water tower, services, park, central station, landmarks) by design — place those with their tools once their milestone is reached, which is what this skill does anyway.
