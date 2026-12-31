---
name: cimulity-visual-test
description: Drive a Playwright browser session against the Cimulity dev server to visually verify renderer changes (buildings, palette, iso geometry, HUD). Uses the dev injection API at `window.__cimulity` to seed deterministic scenes, position the camera, and force-redraw. Use whenever a render-layer change needs visual confirmation that headless unit tests can't give.
---

# Cimulity Visual Test (Playwright + dev API)

Drive a Playwright session against `npm run dev` to capture before/after screenshots of renderer changes. The `window.__cimulity` dev API (installed by `GameSession` when `NODE_ENV === 'development'`) is the canonical injection surface — seed a scene declaratively, pan the camera by tile coord, force a redraw, screenshot.

## When to use

- A change touches `game/render/**` (visuals, palette, geometry, layer ordering).
- A change touches `game/core/Building.ts` / `World.tick()` / `LandValueMap.ts` and the effect is visual (building heights, growth and density forms).
- The user shares a screenshot pointing at an awkward visual ("cube looks off", "vertical line missing", "outline weird").

## When NOT to use

- Headless logic change (no render impact) — `npm test` is the right tool.
- Need to verify gameplay flow that requires user input timing (drag-place, hover) — manual test is faster than scripting Playwright pointer events for those.

## Prerequisites

- `npm run dev` is running on `http://localhost:3000` (or any port — probe + reuse).
- `process.env.NODE_ENV === 'development'` (always true for `next dev`) so `installDevApi(...)` actually attaches `window.__cimulity`.
- The Playwright MCP server is available (`mcp__plugin_playwright_playwright__*` tools).

## Procedure

### Step 1 — Ensure dev server is up

Probe with curl first. If down, start in the background with `Bash run_in_background: true` running `npm run dev`. If port 3000 is taken by a stray `next dev` lockfile, the new instance will fall back to 3001 and that's fine — just point Playwright at the responding port.

```bash
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:3000 || echo "down"
```

### Step 2 — Navigate, open a city, wait for dev API

The page opens on the home screen, and `window.__cimulity` exists only in a city. With no saved city, start one on the fixed seed `C15A1E11`; otherwise press `Continue`. Seeding a scene changes that city, and autosave keeps the change. The city beside the menu is an image: it shows a renderer change only after `scripts/homePicture.mjs` has drawn it again ([Home picture](../../../docs/architecture.md#home-picture)).

```js
// mcp__plugin_playwright_playwright__browser_run_code_unsafe, after browser_navigate { url: "http://localhost:3000" }
async (page) => {
  const start = page.getByRole('button', { name: 'Start', exact: true });
  const resume = page.getByRole('button', { name: /^Continue/ });
  await start.or(resume).waitFor();
  if (await resume.isVisible()) return resume.click();
  await page.fill('#seed', 'C15A1E11');
  await start.click();
}
```

```js
// mcp__plugin_playwright_playwright__browser_evaluate { function: ... }
async () => {
  for (let i = 0; i < 30; i++) {
    if (window.__cimulity?.world && window.__cimulity?.pixiApp) break;
    await new Promise(r => setTimeout(r, 200));
  }
  return { ready: !!window.__cimulity };
}
```

### Step 3 — Seed a deterministic scene

Use `window.__cimulity.dev.seedScene(spec)`. The spec is declarative:

```ts
{
  tiles?: Array<{ x, y, type: TileType }>,
  buildings?: Array<{
    id, type: 'residential' | 'commercial' | 'industrial',
    footprint: Array<{ x, y }>, anchor: { x, y },
    level, density: 0 | 1 | 2, age?: number,
  }>,
  clearExisting?: boolean, // default true
}
```

`seedScene` calls `BuildingMap.clear()` first (unless `clearExisting: false`), then `setTile` per tile + `addExistingBuilding` per building, then sets `nextIdFloor` above the max seeded id, then `markDirty()`. Returns `{ tilesPlaced, buildingsAdded }` for verification.

**Unlock the buildings if the scene needs them.** `seedScene` refuses structure tiles, so power plants, services, parks and the central station are placed with their tools, and a new city has all of them locked except the coal plant. Call `window.__cimulity.world.setMilestone(3)` first (4 is Metropolis and adds the nuclear plant and the airport, 5 Megacity and adds the fusion plant; a landmark has to be earned):

- **A landmark** is quicker to put into the structure map than to earn. On nine free tiles of flat land, here for the Botanical Garden at 20, 20 (`sky_tower` in the same way):

  ```js
  const { world, dev } = window.__cimulity;
  const footprint = Array.from({ length: 9 }, (_, i) => ({ x: 20 + (i % 3), y: 20 + Math.floor(i / 3) }));
  for (const { x, y } of footprint) world.getMap().setTile(x, y, { x, y, type: 'botanical_garden', level: 0 });
  world.getStructureMap().addStructure({ type: 'botanical_garden', footprint, anchor: footprint[0] });
  world.markLandValueDirty();
  dev.markDirty();
  ```

  It is dark at night unless a road with power is beside it.

- Call it **while the game is running**. While paused, the placement lock lifts but the toolbar, panels and message do not update.
- It shows the milestone message at the top left and makes the unlocked toolbar buttons pulse in green for 10 seconds, and balloons or, in the dark, fireworks are over the city for 12. Click `Dismiss` before taking a screenshot, and wait for the feast and the pulse to end: these times stand still while the game is paused or the mouse is on the message.
- `dev.resetWorld()`, `dev.resetFlat()` and `dev.regenerateTerrain()` go back to Settlement (0), so call it after them.
- Missing-water badges are only drawn from Village (1) up, so a badge check needs at least `setMilestone(1)`.
- Every empty zone tile has a faint sign of its use on the ground (house, awning, factory), and a pale line runs round the area. What the land lacks stands on it once per connected area, or once per 4 x 4 block of a large one, as a brown sign on a small cream plate, from zoom 0.5 up: a road where none reaches it, else a bolt. Ground too steep for the road beside it has a brown ramp on a cream plate in the front corner of every second such tile, and one ramp sign per area above all buildings, at every zoom.
- `seedScene` neither sets nor removes tracks. Set each tile with `world.getRails().set(x, y, true)`, never one with more than two others beside it, then call `world.markTrafficDirty()` and `dev.markDirty()`. A train runs only on a line that touches two central stations, and not below zoom 0.42 or in a data view.
- Nor does it know bus stops. Set them on road tiles with `world.getBusStops().set(x, y, true)`, then call `world.markTrafficDirty()` and `dev.markDirty()`. Shelters stand at once; buses drive only where `world.getBuses().riders` is above 0, so homes and jobs must lie within 4 tiles of two joined stops, or of one that is joined to another beside a subway entrance or a joined station.
- Nor subway entrances: `world.getEntrances().set(x, y, true)` on road tiles without a bus stop, then `world.markTrafficDirty()` and `dev.markDirty()`. A click with `j` at Metropolis takes the price of the tunnel too. What stands there follows from the road, as at a bus stop: a stair on both pavements of a straight road, on the closed side of a tee, and only the sign elsewhere. Towers hide most of a dense city's: look at a street with free land or low homes in front of it.
- **A scene on a slope** needs `vertexHeights: [{ vx, vy, height }]` in the spec (1 to 8, neighbours at most 3 apart) and a `frontage` ('N', 'E', 'S' or 'W', the side at the street) for every building, because the floor of a lot lies at the height of that side. Walls that one direction shows are hidden from another, so look from all four (`pixiApp.turnBy`).

  Changes to walls, slopes, roads on slopes or bridges are judged on this crater lake, from all four sides: it has homes on a rim that falls both ways, streets that go down to a cross of bridges, and in every direction some of it is seen from behind.

  ```js
  const { dev, pixiApp } = window.__cimulity;
  const spec = { tiles: [], buildings: [], vertexHeights: [] };
  const far = (x, y) => Math.max(Math.abs(x - 24.5), Math.abs(y - 24.5));
  for (let y = 12; y <= 37; y++) for (let x = 12; x <= 37; x++) spec.vertexHeights.push({ vx: x, vy: y, height: far(x, y) < 4 ? 0 : far(x, y) < 5 ? 3 : far(x, y) < 7 ? 5 : 3 });
  for (let y = 17; y <= 31; y++) for (let x = 17; x <= 31; x++) {
    const ring = Math.max(Math.abs(x - 24), Math.abs(y - 24));
    if (ring === 6 || (ring < 6 && (x === 24 || y === 24))) spec.tiles.push({ x, y, type: 'road' });
    else if (ring === 5 || ring === 7) spec.tiles.push({ x, y, type: ring === 5 ? 'zone_residential' : 'zone_commercial' });
  }
  const sides = [['N', 0, -1], ['E', 1, 0], ['S', 0, 1], ['W', -1, 0]];
  for (const [i, [frontage, dx, dy]] of sides.entries()) for (const along of [-4, -2, 2, 3]) for (const [type, ring] of [['residential', 5], ['commercial', 7]]) {
    const at = { x: 24 + dx * ring + dy * along, y: 24 + dy * ring + dx * along };
    // The street of the lots outside the ring lies on their other side.
    spec.buildings.push({ id: spec.buildings.length + 1, type, footprint: [at], anchor: at, level: 1, density: 0, frontage: ring === 5 ? frontage : sides[(i + 2) % 4][0] });
  }
  dev.seedScene(spec);
  pixiApp.showView({ x: 24, y: 24, zoom: 2.2, direction: 0 }); // and 1, 2, 3
  ```

**Standard "all zone types × multiple levels" scene** (use as template):

```js
await page.evaluate(`async () => {
  const api = window.__cimulity;
  if (!api) return { ok: false };

  const TT = { ROAD: 'road', ZONE_R: 'zone_residential', ZONE_C: 'zone_commercial', ZONE_I: 'zone_industrial' };
  const tiles = [];
  const buildings = [];

  // Road row at y=10
  for (let x = 8; x <= 18; x++) tiles.push({ x, y: 10, type: TT.ROAD });
  // Residential row (levels 0..3)
  for (let i = 0; i < 4; i++) {
    const x = 9 + i;
    tiles.push({ x, y: 9, type: TT.ZONE_R });
    buildings.push({ id: 100 + i, type: 'residential', footprint: [{x, y: 9}], anchor: {x, y: 9}, level: i, density: 0 });
  }
  // Commercial row (levels 1..4)
  for (let i = 0; i < 4; i++) {
    const x = 9 + i;
    tiles.push({ x, y: 11, type: TT.ZONE_C });
    buildings.push({ id: 200 + i, type: 'commercial', footprint: [{x, y: 11}], anchor: {x, y: 11}, level: i + 1, density: 0 });
  }
  // Industrial row (levels 2..5)
  for (let i = 0; i < 4; i++) {
    const x = 9 + i;
    tiles.push({ x, y: 12, type: TT.ZONE_I });
    buildings.push({ id: 300 + i, type: 'industrial', footprint: [{x, y: 12}], anchor: {x, y: 12}, level: Math.min(i + 2, 5), density: 0 });
  }
  // 2x2 commercial (level 4, density 1)
  const foot22 = [{x:14,y:11},{x:15,y:11},{x:14,y:12},{x:15,y:12}];
  for (const c of foot22) tiles.push({ x: c.x, y: c.y, type: TT.ZONE_C });
  buildings.push({ id: 400, type: 'commercial', footprint: foot22, anchor: {x:14, y:11}, level: 4, density: 1 });

  const r = api.dev.seedScene({ tiles, buildings });
  api.dev.setCameraTile(13, 11);
  return { ok: true, ...r };
}`)
```

### Step 4 — Screenshot

**Always save under `.playwright-mcp/`** — never the repo root. That directory is the Playwright MCP server's scratch dir; keeping screenshots there means a single `rm -rf .playwright-mcp/` at the end leaves the working tree clean (no `.gitignore` entries needed):

```
mcp__plugin_playwright_playwright__browser_take_screenshot {
  type: "png",
  filename: ".playwright-mcp/cube-after-<change>.png",
}
```

Read the screenshot back to inspect visually:

```
Read /Users/zeikar/Developer/Projects/cimulity/.playwright-mcp/cube-after-<change>.png
```

The map can be seen from four sides, so take the picture of a render change from each: `pixiApp.turnBy(1)`, wait, screenshot, four times. The new side of a big city takes seconds here, and until then a copy of the old picture lies over the canvas: wait 100 ms, then until `document.querySelectorAll('canvas').length === 1`. The first zoom below 0.8 also brings the buildings over many frames. The fourth turn leads back. Every tile you pass to the dev API stays the same tile.

The time of day passes while the game runs, and the light changes with it all day but from 10.5 to 14 o'clock; the first sunset begins after about four minutes. Before you compare pictures, hold the day: `pixiApp.getClock().choose('day', true)`. For another hour set it while the clock is held: `pixiApp.getClock().hour = 22.6`. Look at a new or changed drawing at 12, 19.3 (sunset), 21 and 22.6 o'clock: a fill that does not go through `paintFaces` or `inDaylight` stays bright at night, and at sunset the walls on the left have to be violet and those on the right gold.

Below zoom 1 the colours of buildings change with the zoom, so compare pictures taken at the same zoom, and look at a new building at 0.25 and 0.5 too.

Seasons pass too, and a new city opens in spring. Before you compare pictures, hold the summer: `pixiApp.getYear().choose('summer', true)`. Look at a new or changed drawing in `'winter'` as well: a roof that does not go through `topPoly` has no snow. Lakes that do not reach the edge of the map are frozen then, all other water is open and dark.

Weather comes by itself, but not in the first minute of an opened city. To hold one, take the step away from the clock and set its four values, each 0 to 1: `Object.assign(pixiApp.getWeather(), { step() {}, cloud: 1, falling: 1, wet: 1, fog: 0 })`; all 0 is fair. Look at a change of streets, lamps or lights with `wet: 1` at 22.6 o'clock, and at new open ground with `fog: 1` at 6. To see a whole shower, leave `step` alone and set `wait` to 0.1.

### Step 5 — Cleanup (MANDATORY before finishing the turn)

The Playwright MCP server creates `.playwright-mcp/` and writes session console logs there even when the skill doesn't explicitly save anything. After the visual check is done — successful or not — remove the directory so the working tree is clean and `git status` doesn't show stray files:

```bash
rm -rf .playwright-mcp/
```

If a screenshot is genuinely useful to keep around (e.g. attaching to a PR description), save it to a path outside the repo first (`/tmp/`, `~/Desktop/`, etc.) before deleting `.playwright-mcp/`. Don't gitignore `.playwright-mcp/` as a workaround — the discipline is "skill cleans up after itself".

Also: do NOT shut down the user's dev server. If the skill started one in Step 1, leave it running (the user may want to keep iterating); the Bash `run_in_background` process stays alive across skill invocations.

### Step 6 — Iterating on a change

When code changes during a session (HMR-detected), the renderer may keep stale cached `GraphicsContext` objects (e.g. `ZoneBuildingVisual`). For visual changes that affect geometry/colors:

1. Either **hard-reload** the page (`browser_navigate http://localhost:3000`) and press `Continue` (Step 2) — fresh `GameSession`, fresh `installDevApi`, fresh renderer caches.
2. Or call `api.dev.resetFlat()` then re-seed — wipes BuildingMap (which forces all building visuals to unmount + remount).

A pure HMR update without a reload often won't show the change because the existing display objects still hold the old `GraphicsContext`.

## Dev API surface (reference)

`window.__cimulity` (dev only):

| Path | Description |
|---|---|
| `.world` | `World` instance — same object exposed at `__cimulityWorld` for HMR. |
| `.pixiApp` | `PixiApp` — access to `getTileRenderer()`, `getCamera()`, etc. |
| `.pixiApp.pickDrawn({ x, y })` | Tile of the building or track drawn at a point in world px (`getCamera().screenToWorld(...)`), or null. A tile of core, whatever side the map is seen from. This is what Select hits. |
| `.pixiApp.turnBy(quarters)` | Turn the map by quarters, clockwise on the screen; it shows when all of the new side is drawn. After a render change look at all four sides. |
| `.pixiApp.setLow(low)` | Draw all buildings low, or as they are. The button does not follow; press `x` where it matters. |
| `.pixiApp.getClock()` | The time of day, `DayClock`: `hour` (0 to 24, can be set) and `choose('day' \| 'night' \| 'passes', true)`, at once. The button does not follow and nothing is stored; press `z` where that matters. A data view is always by day. |
| `.pixiApp.getYear()` | The season, `SeasonClock`: `choose('spring' \| 'summer' \| 'autumn' \| 'winter' \| 'passes', true)`, at once, and `year` (0 to 4 from spring; the last third of each is the way into the next, so 2.85 is the first snow). The Data panel does not follow and nothing is stored. The pictures of a season load when it is first shown, so wait a second. A data view is always in summer. |
| `.pixiApp.getWeather()` | The weather, `WeatherClock`: `cloud`, `falling`, `wet` and `fog`, 0 to 1 each, worked out anew in every frame, so hold them as in Step 4. Winter shows snow for rain and dry streets, and a data view has none. |
| `.pixiApp.setDataView(view)` | Draw a data view without the panel: `'traffic'`, `'jobs'`, `'utilities'`, `'services'`, `'land'`, `'subway'`, or `'none'` for the normal look. The map turns grey, only the data keeps its colour, and empty zoned tiles get the letter of their type (R, C or I), so set `'none'` before judging the normal picture. `'traffic'`, `'land'` and `'subway'` draw every building as a low block. |
| `.dev.seedScene(spec)` | Declarative scene seeding. Returns `{ tilesPlaced, buildingsAdded }`. |
| `.dev.setCameraTile(x, y)` | Center camera on world tile `(x, y)`, from every side. |
| `.dev.markDirty()` | Force full renderer redraw on next frame. |
| `.dev.feast(kind?)` | The feast over a city with streets: `'tier'` (12 s), `'people'` (20 s), `'last'` (40 s, balloons and fireworks by day) or `'year'` (12 s, both by day too). Balloons by day, fireworks at any other hour, so hold the hour first. A feast that would end before the running one does not start. |
| `.dev.resetFlat()` | Empty, flat, all-grass map at Settlement. |
| `.dev.resetWorld()` | Empty the open city: default generated terrain, Settlement. |
| `.dev.landBeside()` | What lies on each side of a 64x64 city, and which sides cannot be opened and why. |
| `.dev.openLand(side)` | The save of the city with the land in the `'north'`, `'east'`, `'south'` or `'west'` open. The running game does not change: store the text as `cimulity:save:v21` in a page where no game runs, such as the home screen, because a game that closes writes its own save. |
| `.world.setMilestone(n)` | Set the population tier, 0 (Settlement) to 5 (Megacity). Every building but the landmarks is unlocked from 3 (City) on. |

Defined in [game/engine/devApi.ts](../../../game/engine/devApi.ts). Installed by [GameSession.start](../../../game/engine/GameSession.ts). Uninstalled on `GameSession.dispose()` and stripped in production.

## Anti-patterns

- **Direct mutation of `window.__cimulityWorld`** in tests when `__cimulity.dev.seedScene` would do — the dev API takes care of `markDirty()` + id-floor automatically.
- **Looking for the mark of a building on the ground.** A hovered (white) or selected (yellow) building has the line round its own silhouette, and buildings in front cover it. Only ground, roads, empty zones and parks get the tile diamond. Move the pointer off the map for a picture without the white line.
- **Judging a preview by its fill.** The fill is faint on grass on purpose; the white-on-dark outline round the whole area is what must be readable. The preview needs a real pointer over the canvas. After a click that built something, the pointer has to enter another tile.
- **Judging building colours with a tool in hand or an info panel open.** The buildings it reaches are pale blue or violet then (`ReachRenderer`). Press `s` and close the panel first. With a tool in hand a tower in front of its tile is also drawn at a quarter of its opacity.
- **Seeding the same state on other tiles to compare it.** Form and colours of a home, shop or factory follow from its place, and some colours from its id, so keep tile and id the same in both scenes. A skyscraper or a High home on two tiles or more also looks at the towers round it and keeps the form it got first, so seed all of them at once, in the same order.
- **Comparing two pictures pixel by pixel while the game runs.** Cars, people, trains, boats, planes, animals, smoke and the crests on the water move, and the light, the season and the weather change, and with them who is on the beach. Pause first (Space) and hold the day, the summer and fair weather (Step 4).
- **A screenshot right after growth, placing or demolition.** Buildings stand in scaffolding for up to about 2.5 s, and their smoke and badges come in after it, so wait 3.5 s before judging a building. `seedScene` and `markDirty` show the finished scene at once. To film the motion, stop `pixiApp.app.ticker`, act, and call `ticker.update(ticker.lastTime + 50)` before each picture; one call moves the clock by at most 100 ms.
- **Forgetting to reset the camera** before screenshotting. The camera opens on the city, or on flat land by water when the map is empty, not on the seeded test area. Always call `dev.setCameraTile(...)` before the screenshot.
- **Trusting HMR for renderer cache changes**. If your change is in `ZoneBuildingVisual` / the recipes (`zoneBuildings.ts`, `zoneLooks.ts`, `homes.ts`, `homeCharms.ts`, `offices.ts`, `shopTrades.ts`, `factories.ts`) / `palette.ts` / `DiamondTileVisual.ts`, hard-reload the page after the edit — the renderer's display-object map + the visual's `GraphicsContext` cache survive HMR.
- **Screenshotting without `clearExisting: false`** when iterating on a single scene. Each `seedScene` call wipes prior buildings; if you want to add to an existing scene, pass `clearExisting: false`.
- **Asserting pixel-exact equality** between before/after screenshots. Iso draw order can shift by 1px across HMR; compare visually or use a tolerance-based diff if regression testing.
- **Adding `.playwright-mcp/` to `.gitignore` as a workaround** for the artifacts the MCP server creates. The skill's Step 5 cleanup is the contract — keep the gitignore clean.
- **Saving screenshots to the repo root** (`cube-after.png`, etc.). Always under `.playwright-mcp/` so a single `rm -rf` at cleanup wipes them.
