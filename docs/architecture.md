# Architecture

The codebase follows a strict layered architecture to maintain clean separation of concerns.

> **Boundary principle:** input translates browser events into tile coords + active tool → engine (`CommandDispatcher`) orchestrates: it calls tools (pure helpers) to resolve paths and build commands, then applies those commands to core. **Tool-driven** core mutation only happens through engine dispatch. Other sanctioned core writes — simulation (`World.tick`), save hydration (`mapSerialization`), starting a city from the home screen (`worldStore.newCity`), the tax choice (`GameSession.chooseTaxRate`), dev-only resets and seeding (`GameSession.resetWorld`, `devApi`) — are separate documented paths. Render reads core. React is the shell.

```
┌─────────────────────────────────────────────────────────────┐
│                    React Shell                               │
│  - HUD mirrors (fps, camera, sim) + toolbar control state    │
│    (tool, speed, pause, mute) + buffered toolbar commands    │
│  - GameCanvas; over it one column: TopBar, GoalCard, one     │
│    side panel, Toolbar, StatusBar                            │
│  - HomeScreen or CityScreen (the game), never both           │
└────────────────────┬────────────────────────────────────────┘
                     │ Callbacks & Events
                     ↓
┌─────────────────────────────────────────────────────────────┐
│                    Input Layer                               │
│  - PointerHandler (hover / click / draw, drag-pan and pinch; │
│    runs camera + iso picking of the ground; a callback may   │
│    answer with the building drawn there instead)             │
│  - CameraController (edge-pan, arrow keys, zoom — mutates    │
│    Camera)                                                   │
│  - KeyboardHandler (tool, speed tier, pause, mute)           │
│  - ToolManager (active tool state)                           │
│  - Reads core for picking; never mutates core                │
└────────────────────┬────────────────────────────────────────┘
                     │ Tile coords + active tool
                     ↓
┌─────────────────────────────────────────────────────────────┐
│                    Engine Layer                              │       ┌────────────────────────────────┐
│  - CommandDispatcher                                         │──────▶│        Tools Layer             │
│      • pathForTool (snapRoad / rectDrag)                     │ calls │  (pure helpers, not a serial   │
│      • executeClick / executeDrag                            │       │   node — invoked BY Engine)    │
│      • planAction — cost, footprint and refusal beforehand   │       │  - Tool enum                   │
│      • applyCommands — only path for tool-driven core writes │       │                                │
│        removal-only: min(total, money), never rejected       │       │                                │
│  - GameSession (composition root: Pixi + input + dispatch)   │◀──────│  - RoadTool/BulldozeTool path  │
│  - devApi (window.__cimulity dev hooks; dev-only core seed)  │ cmds  │    rules                       │
│  - Audio: a leaf layer, GameSession calls its SoundPlayer    │       │                                │
└────────────────────┬────────────────────────────────────────┘       │  - ToolActions                 │
                     │ State mutations                                 │    .buildToolCommands          │
                     │ (also: World.tick, mapSerialization hydration)  │    (reads World → commands)    │
                     ↓                                                 │  - ToolCommand contract        │
┌─────────────────────────────────────────────────────────────┐       │  - Pure-read of core, never    │
│                    Core Layer (state primitives)             │◀──────│    mutates                     │
│  - World (state container; tick simulation, economy, date)   │ reads └────────────────────────────────┘
│  - GameMap (2D grid; owns BuildingMap)                       │
│  - Tile, Building (data models)                              │
│  - BuildingMap (id-keyed registry: footprints,               │
│    anchors, level/density/age/structureRect —                │
│    capacity inputs, read by sim, render, persistence)        │
│  - LandValueMap (derived land-value field)                   │
│  - GameLoop (fixed-timestep tick driver; pause + speed)      │
│  - worldStore (process-wide singleton + saved cities)        │
│  - mapSerialization (versioned save envelope + hydration)    │
│    (save scheduling lives in GameSession)                    │
└────────────────────┬────────────────────────────────────────┘
                     │ Reads state
                     ↓
┌─────────────────────────────────────────────────────────────┐
│                    Render Layer                              │
│  - PixiApp (lifecycle + viewport culling orchestration)      │
│  - Camera (pan/zoom transforms with bounds + zoom limits)    │
│  - IsoTransform (coordinate conversion)                      │
│  - TileRenderer, StructureRenderer, DecorationRenderer,      │
│    SelectionRenderer, ReachRenderer, LifeRenderer (cars,     │
│    smoke, dust), ScaffoldRenderer (under construction)       │
│  - depthOrder (one draw order for the building layer)        │
│  - visuals/ registry: DiamondTileVisual, ZoneBuildingVisual  │
│  - viewportCulling (visible-tile bounds)                     │
└─────────────────────────────────────────────────────────────┘
```

## Directory Structure

```
cimulity/
├── app/                          # Next.js App Router
│   ├── components/               # React components
│   │   ├── HomeScreen.tsx        # Continue, New Game, Load Game, beside a picture of a city
│   │   ├── MapPicture.tsx        # A map picture drawn as the diamond the game shows
│   │   ├── OtherTabScreen.tsx    # Instead of the game once another tab opened or deleted the city
│   │   ├── CityScreen.tsx        # The running game: canvas, and the column of panels over it
│   │   ├── MapFailedScreen.tsx   # Instead of the game when the map cannot be drawn
│   │   ├── GameCanvas.tsx        # PixiJS mount point
│   │   ├── TopBar.tsx            # City figures, pause, speed, Data, Stats, Mute, Menu
│   │   ├── GoalCard.tsx          # Way to the next tier, or the tier-reached message below any red warning
│   │   ├── TileInfoPanel.tsx     # Side panel: the clicked tile
│   │   ├── DataViewPanel.tsx     # Side panel: a button per data view, and its legend
│   │   ├── StatsPanel.tsx        # Side panel: exact numbers and charts (StatChart.tsx)
│   │   ├── Toolbar.tsx           # The 17 tools with prices, or six groups in a narrow window
│   │   ├── ToolStrip.tsx         # Line above the toolbar: the tool in hand, and what a click or drag would do; in the Services view what a building lacks
│   │   ├── RefusalBubble.tsx     # Why the last click or drag changed nothing, at the pointer or the tile that refuses a road
│   │   ├── DebugPanel.tsx        # Development only: FPS, tick, camera, selected tile
│   │   ├── StatusBar.tsx         # Bottom bar: intro, GitHub link, hub credit
│   │   ├── ui.tsx                # Shared button classes, Panel, Row
│   │   ├── icons.tsx             # ToolIcon and Glyph
│   │   └── toolMiniatures.ts     # Recipes for the pictures on the tool buttons (pure)
│   ├── hooks/                    # Derived-state helpers for the game's panels and the home screen
│   │   ├── citySummary.ts        # Every home-screen sentence about a saved city
│   │   ├── toolInfo.ts           # Name, group, price, upkeep and description of every tool
│   │   ├── actionText.ts         # Every sentence of the strip and the refusal bubble, from an ActionPlan
│   │   ├── tileText.ts           # Every sentence and row of the tile panel, and the strip of the Services view, from a TileInfo
│   │   ├── cityStatus.ts         # Everything the panels derive from a TickUpdate: the job, budget, migration and goal status in one call
│   │   ├── laborStatus.ts        # Job numbers and the no-jobs warning, from labor-market scalars
│   │   ├── happinessText.ts      # The parts of happiness for Stats, and the one that costs most
│   │   ├── budgetStatus.ts       # Net flow, funded % and the money warning, from budget scalars
│   │   ├── taxText.ts            # The tax buttons of Stats and what each rate does
│   │   ├── milestoneStatus.ts    # Goal card lines and every milestone/locked-tool sentence
│   │   ├── migrationStatus.ts    # "Homes fill" text, and whether happiness has slowed homes for a while
│   │   ├── chartScale.ts         # The scale of the Stats charts: automatic, with a least span
│   │   └── sampleStats.ts        # Time series for Stats and the warnings that wait: append, same-tick replace, restart
│   ├── page.tsx                  # Home screen, game or OtherTabScreen
│   ├── layout.tsx                # Root layout
│   ├── manifest.ts               # PWA manifest
│   └── globals.css               # Colour tokens and global styles
│
├── game/                         # Game engine code
│   ├── input/                    # Input layer (events → coords + active tool)
│   │   ├── PointerHandler.ts     # Mouse/touch input
│   │   ├── CameraController.ts   # Edge-pan and arrow keys / wheel and touchpad zoom
│   │   ├── KeyboardHandler.ts    # Tool / speed / pause / mute keys
│   │   └── ToolManager.ts        # Active tool state
│   │
│   ├── tools/                    # Tools layer (pure: commands + paths)
│   │   ├── Tool.ts               # Tool enum
│   │   ├── toolKeys.ts           # The letter of each tool, for the keyboard and the toolbar
│   │   ├── RoadTool.ts           # Road path rule
│   │   ├── BulldozeTool.ts       # Bulldoze rect rule
│   │   ├── ToolActions.ts        # buildToolCommands (reads World → commands)
│   │   ├── groundHold.ts         # What keeps a tile from being levelled, and the way out
│   │   ├── ToolCommand.ts        # Command contract
│   │   └── ToolResult.ts         # Result types
│   │
│   ├── engine/                   # Engine layer (dispatch + session)
│   │   ├── CommandDispatcher.ts  # Routes commands to core
│   │   ├── GameSession.ts        # Composition root
│   │   ├── inspectTile.ts        # Everything the tile panel shows about one tile (pure read)
│   │   ├── reach.ts              # What the building or zone in hand would reach (pure read)
│   │   └── devApi.ts             # window.__cimulity dev hooks
│   │
│   ├── audio/                    # Sound effects (leaf layer, called only by GameSession)
│   │   ├── sounds.ts             # The four sounds as data
│   │   ├── mutePreference.ts     # Mute choice in localStorage
│   │   └── SoundPlayer.ts        # Web Audio playback and browser autoplay rules
│   │
│   ├── core/                     # Core layer (state + simulation)
│   │   ├── Tile.ts               # Tile data model
│   │   ├── Building.ts           # Building model + BuildingMap registry
│   │   ├── Map.ts                # 2D grid structure
│   │   ├── World.ts              # World state + tick logic
│   │   ├── serviceFunding.ts     # Pure service-funding-ratio helpers (fundingPerMille)
│   │   ├── taxes.ts              # The three tax rates: what a building pays (half without power), happiness, ageing
│   │   ├── blackout.ts           # How many buildings lost their power, what it costs, where to repair
│   │   ├── milestones.ts         # Pure population tiers: thresholds, unlocks, next-tier rule
│   │   ├── nextStep.ts           # What a city must do next, or what keeps its zoned land empty
│   │   ├── growthBlockers.ts     # Why a building does not take its next growth step
│   │   ├── migrationPace.ts      # Happiness → how long homes wait between growth steps
│   │   ├── downtown.ts           # Central station radius and count, isDowntown (density gate)
│   │   ├── reach.ts              # What a building gives, to which tiles and buildings, beside others of its kind
│   │   ├── LandValueMap.ts       # Derived land-value field
│   │   ├── roadGraph.ts          # Shared road-graph primitives (neighbour table, access nodes)
│   │   ├── laborMarket.ts        # Worker↔job matching over the road graph → commute O-D flows
│   │   ├── LaborMarketMap.ts     # Dirty/lazy labor-market holder (mirrors coverage maps)
│   │   ├── trafficAssignment.ts  # Loads commute flows onto road tiles → 0..255 congestion
│   │   ├── TrafficMap.ts         # Dirty/lazy traffic-congestion holder
│   │   ├── GameLoop.ts           # Fixed-timestep loop
│   │   ├── seed.ts               # Map seeds as text: parse, format, random
│   │   ├── worldStore.ts         # Process-wide singleton + saved cities in localStorage
│   │   └── mapSerialization.ts   # Versioned save format
│   │
│   ├── render/                   # Rendering layer (draws from core)
│   │   ├── PixiApp.ts            # PixiJS lifecycle + culling
│   │   ├── Camera.ts             # Camera system
│   │   ├── cameraConstraints.ts  # Keeping the view on the map + centering math
│   │   ├── startTile.ts          # Where the camera opens
│   │   ├── mapPicture.ts         # A whole map as pixels, for the home screen
│   │   ├── IsoTransform.ts       # Coordinate transforms
│   │   ├── viewportCulling.ts    # Visible-tile bounds
│   │   ├── TileRenderer.ts       # Tile + building mounting; owns the draw order
│   │   ├── StructureRenderer.ts  # Power plant through central station
│   │   ├── DecorationRenderer.ts # Trees (small ones beside a road and in a park), benches, flowerbeds
│   │   ├── depthOrder.ts         # Back-to-front rank per cell
│   │   ├── buildingPick.ts       # Which building is drawn under a point (pure)
│   │   ├── GridRenderer.ts       # Tile grid shown with a tool in hand
│   │   ├── gridLines.ts          # Its lines, by the ground they run round (pure)
│   │   ├── MapEdgeRenderer.ts    # The cut through the land at the map edge
│   │   ├── mapEdge.ts            # Its faces of earth and water (pure)
│   │   ├── quadMesh.ts           # Many quads of one colour as one mesh
│   │   ├── ReachRenderer.ts      # Tint on what a building reaches
│   │   ├── SelectionRenderer.ts  # Hover, selection and preview on the ground
│   │   ├── BuildingOutline.ts    # Hover and selection of a building
│   │   ├── areaOutline.ts        # One outline round many tiles (pure)
│   │   ├── life/                 # What moves by itself
│   │   │   ├── LifeRenderer.ts   # Pixi meshes for cars, smoke and dust, one per road layer
│   │   │   ├── carTraffic.ts     # Where the cars are and how many (pure)
│   │   │   ├── carShape.ts       # Sedan, van and truck as flat polygons (pure)
│   │   │   ├── chimneySmoke.ts   # Which chimneys smoke, and their puffs (pure)
│   │   │   ├── construction.ts   # When a building rises, and the dust of building and demolition (pure)
│   │   │   ├── quadWriter.ts     # Colored quads for a mesh that changes every frame (pure)
│   │   │   ├── scaffold.ts       # Scaffolding round a building: where, how it looks, how high when (pure)
│   │   │   ├── ScaffoldRenderer.ts # Pixi drawings of it, and of what stood there before
│   │   │   └── waterFrames.ts    # The water picture in motion (pure)
│   │   ├── dataView.ts           # DataView type: 'none' and the five views
│   │   ├── dataViewColors.ts     # Color ramps, the grey of the rest, colour per building and per tile of land (pure)
│   │   ├── roadSurface.ts        # Road tile as straight strips, for the Traffic view (pure)
│   │   ├── overlays/             # Render-only data overlays (read core, never mutate)
│   │   │   ├── UtilityStatusOverlay.ts
│   │   │   └── DataViewOverlay.ts    # What a data view paints on the ground: roads, land, lots, empty zones
│   │   └── visuals/              # Per-tile visual implementations
│   │       ├── TileVisual.ts        # Visual contract
│   │       ├── visualRegistry.ts    # Type → registered visual instance
│   │       ├── palette.ts           # Color palette
│   │       └── polygon/             # Polygon-based visuals
│   │           ├── DiamondTileVisual.ts
│   │           ├── ZoneBuildingVisual.ts # Pixi visual for homes, shops/offices and factories
│   │           ├── buildingKit.ts       # Parts (box, roofs, windows, awning) as flat polygons (pure)
│   │           ├── zoneBuildings.ts     # Zone building recipes and heights (pure)
│   │           ├── civicBuildings.ts    # Recipes for every structure but the central station (pure)
│   │           ├── paintKit.ts          # Kit polygons and shadows → GraphicsContext
│   │           ├── cubeDropShadow.ts    # Shadow outline of one box
│   │           ├── massingGeometry.ts   # Fractional-rect → screen-face geometry for massing boxes
│   │           ├── centralStationGeometry.ts # Central station hall/tower geometry (pure)
│   │           ├── drawCentralStation.ts # Pixi drawing for it, called by StructureRenderer
│   │           └── heightContour.ts     # Height-contour triangle clip (coastal sand / highland rock)
│   │
│   └── types/                    # Shared TypeScript types
│       ├── coordinates.ts        # Coordinate types
│       └── events.ts             # Event types
│
├── public/                       # Files served as they are
│   ├── home/                     # The city on the home screen, for wide windows and for phones
│   └── textures/                 # Dot art of the map
│
├── scripts/
│   └── homePicture.mjs           # Draws public/home with the game
│
└── package.json
```

## Key Technical Details

### Isometric Coordinate System

The game uses **diamond isometric projection** (classic 45° rotation):

```typescript
// Tile → Screen (64x32 tile size)
screenX = (tileX - tileY) * 32
screenY = (tileX + tileY) * 16

// Screen → Tile (fractional inverse — screenToTile() floors both axes
// to return discrete tile indices for picking)
tileX = (screenX/32 + screenY/16) / 2
tileY = (screenY/16 - screenX/32) / 2
```

### Camera System

- **Pan**: Move cursor within 32px of any window edge, also over the footer but not over a button, link, side panel, the goal card or the toolbar; over the top bar only within 8px, so that reading a number does not move the map; speed scales with proximity (up to 600px/s). Held arrow keys pan at that speed, except in a text field or a panel, which use them, and with Ctrl, Cmd or Alt
- **Zoom**: Mouse wheel zooms around cursor position (not center), by 16 to 20% per notch at every zoom. A pinch on a touchpad, which browsers report as a wheel with Ctrl, zooms by what the fingers did, also over a panel, where it would zoom the whole page
- **Constraints**: The middle of the window never leaves the map (`keepOnMap`, after every pan and zoom); pushed against a side, the view slides along it. Zoom 0.25x - 2x
- **Opening position**: `startTile` picks the centre of the best 17x17 window: the one with the most built tiles, or on an empty map the one with the most flat land, preferring the middle. In a city it then moves to the middle of what is built in that window. A window resize keeps the middle of the view in place. Every frame `PixiApp` also compares the pixel ratio with the one it draws at, because a window that moves to a sharper screen gets no resize event
- **Algorithm**: scalar position + zoom arithmetic for screen↔world conversion; Pixi container `position` + `scale` applied for rendering

```typescript
// Zoom around cursor
worldBefore = (cursorPos - cameraPos) / oldZoom
// Update zoom
worldAfter = (cursorPos - cameraPos) / newZoom
cameraPos += (worldAfter - worldBefore) * newZoom
```

### Tile Picking Pipeline

```
Pointer → Camera.screenToWorld() → pickDrawn callback → a tile of the building drawn there (Select only)
                                 ↘ null → IsoTransform.screenToTileWithTerrain() → Map.getTile() → Validate bounds
```

With Select, `frontmostAt` in `buildingPick.ts` tests the point against the polygons, their edges and the lines a building is drawn with, of every zone building and structure mounted now, and takes the one with the highest `zIndex`. So a clock or a roof gives its own building, and the sky beside a chimney gives what is seen there. Trees, badges and shadows are not tested. Every other tool acts on the ground, so for those the callback answers null. Input does not know the renderer: `GameSession` wires the callback to `PixiApp.pickBuilding`. Under a still pointer, `PointerHandler.refreshHover` picks again after a tool change and, with Select, on the frame after buildings changed. A pick takes about 0.06 ms with 1,000 buildings in view.

### Simulation Loop

`GameLoop` is a fixed-timestep accumulator pumped by `setInterval` at `tickMs / 4`:

- **Tick rate**: `DEFAULT_TICK_MS` (1000ms) wall time = 1 sim tick at 1x speed
- **Speed tiers**: 1x / 2x / 3x discrete multipliers (`KeyboardHandler` keys `1`/`2`/`3`); wall-clock elapsed is multiplied before accumulating
- **Pause**: `Space` toggles; the interval keeps pumping but elapsed wall-clock is discarded so resuming doesn't credit a phantom burst. Choosing a speed, also the one already set, ends a pause (`GameSession.setSpeedMultiplier`)
- **Catch-up**: up to `MAX_CATCHUP_TICKS` (5) per advance to recover from tab-switch / GC pauses without spiraling

Each tick (`World.tick`, 1 tick = 1 day):

1. Advances `tickCount` and `day` first (post-increment — so the first growth tick fires when `tickCount === ZONE_GROWTH_INTERVAL`, not at 0)
2. Recomputes utility and coverage maps if dirty or on their own cadence: `PowerMap` (binary road-BFS reachability from power plants), `WaterMap` (same pattern for water towers), `ServiceCoverageMap` (police), `FireCoverageMap` (fire), `HospitalCoverageMap` (hospital), and `SchoolCoverageMap` (school) — all four coverage maps use `propagateServiceCoverage` + the same constants and range (`World.serviceRange()`: cover falls to 0 at 24 road tiles, or at 36 from Metropolis on, and the rise marks all four dirty), each hard-coding its own source type, graded 0..255 intensity, MAX across stations via min-distance. These are not persisted. In the same step, `TrafficMap` recomputes if dirty, or force-recomputes every `TRAFFIC_INTERVAL` (16) ticks — traffic is a simulation input now (it feeds land value and happiness, see below), so there is no "unread, skip the cadence recompute" guard. A traffic recompute always force-refreshes `LaborMarketMap` first (see "Traffic & Labor Market" below), since traffic loads the labor market's matched commute flows. Traffic resolves before land value (step 3 reads the congestion snapshot produced here), and both maps are then frozen read-only for the rest of the tick.
3. Recomputes land value if dirty, or unconditionally on `LAND_VALUE_INTERVAL` cadence (defense-in-depth). **Land value depends on coverage and traffic being fresh** (it reads the four coverage maps and the `TrafficMap` computed in step 2); a coverage or traffic change marks land value dirty, so all three are always in sync.
4. Heals all `DIRT` tiles back to `GRASS`
5. On a month-boundary day (`day % DAYS_PER_MONTH === 0`), settles a month at the pre-growth population: tax income (`buildingTax` in `taxes.ts` for every building: 24, 30 or 36 per person by the tax rate in force, half without power, 0 while abandoned) minus upkeep (per-`StructureType` `*_UPKEEP` constants via `structureUpkeep`, `ROAD_UPKEEP` per road tile, and `buildingUpkeep`: 6 per person for every level above the first, 0 for an abandoned building), through `earn`/`trySpend` — the treasury floors at 0 and unpayable upkeep is forgone, not carried as debt. The settlement also records how much of that upkeep it actually paid, as a per-mille ratio `r = due > 0 ? paid/due : 1` (`paid` is the clamped charge; one uniform ratio covers structures, roads AND buildings, no priority order between them) — persisted as `sf` in the save envelope, full (`1000`) in a new city. While any building has no power, abandoned ones included, the month ends with at least `POWER_PLANT_COST` in the treasury. That needs no people, tax or service, so every blackout can be repaired: a plant or a road is affordable at most 30 ticks later, and again a month after that. A month that needed this help counts as paid only as far as its own tax went (`min(due, tax)`), and so does every month after an unpaid one, also once the power is back, so the help never buys growth. In a city that got no help the second rule changes nothing, because an unpaid month leaves it no money. Last, the tax rate the player chose for the next month (`chooseTaxRate`, from City on) comes into force, so no month is ever settled at a rate chosen during it. Because this settlement precedes the growth pass below, a tick that is both a month boundary and a growth tick is already gated by that same month's payment.
6. On growth ticks (`tickCount % ZONE_GROWTH_INTERVAL === 0`), first recomputes happiness and derives this pass's home growth pace from it (`migrationPace`, see "Feedback into land value and happiness" below), then runs an **abandonment sweep** over every building (added service-v8 / save v18 — `Building.abandoned: boolean`): if land value at the anchor no longer supports the building's level, it flips `abandoned = true`; if a previously-abandoned building's anchor land value now supports its level again, it flips back to `false`. The value it reads is the anchor's land value **before its losses** to traffic and industry (`LandValueMap.getValueBeforeLosses`), not the `getValue` every growth gate below reads, and the verdict reads neither congestion nor the service-funding ratio; why is documented once at the sweep in `World.tick`. Either flip freezes the building for the rest of this tick — recorded in a `frozenThisTick` set, not the live `abandoned` field, so a building that just re-occupied is still skipped by growth/merge below. That freeze skip sits after the building has aged (`ageStep`: 1 a pass, at the low tax 2 on every third pass, at the high tax 0 on every second, which is how the tax sets the pace of every cooldown below), so a derelict with road and power keeps aging and does not re-earn its cooldown from zero on recovery. Abandoned buildings are excluded from population, jobs, demand, and the labor market; the sweep runs before demand is (re)computed so this tick's growth pass already sees demand net of the buildings that just went derelict. The render layer shows a derelict tint with dark windows.

   The pass then walks zone tiles in two branches — **both require frontage road access**, though neither requires the tile itself to touch a road, and both skip any building frozen this tick:
   - No building yet on this tile → create a **level-1** building, gated on demand above `GROWTH_DEMAND_THRESHOLD` for that zone type, power at the seed tile, a frontage road (`pickSeedFrontage` scans distances 1..4 cardinally, tie-breaking S > E > W > N, so a seed may sit up to four cells behind the road), and a valid lot (`greedyDepthLot`) — NOT gated on upkeep funding: spawn keeps widening the tax base even while the treasury is short
   - Building already exists → gated first on `hasFrontageRoadAccess` + power (a building that loses either stops aging entirely; aging itself is likewise not gated on upkeep funding), then, additionally requiring the latest settlement to have paid upkeep in full (`upkeepFunded`, step 5 above — blocked while any upkeep went unpaid), one of three mutually exclusive branches, checked in this order:
     - **structure can still extend** (`canExtendStructure`, checked at ANY level now, not only below max) → grow the `structureRect` one cell along the depth axis, gated on demand above `GROWTH_DEMAND_THRESHOLD`, anchor land value ≥ `landValueNeeded(type, min(level+1, ZONE_MAX_LEVEL))` (`LEVEL_THRESHOLDS`, of which industry needs the one a level lower; the lookahead is clamped so a max-level building's threshold read doesn't land on the undefined index past the array's end), age cooldown (for homes, divided by the happiness pace), water, AND all four service coverages at the anchor
     - **structure is capped and `level < ZONE_MAX_LEVEL`** → level up, gated on the same demand/land-value/cooldown/water/coverage conditions
     - **structure is capped and at `ZONE_MAX_LEVEL`** → density bump, gated on demand ≥ `DENSITY_DEMAND_BAR[type]` (the per-type bar, see "Gate summary" below) or, when the anchor is within `CENTRAL_STATION_RADIUS` (8) of a central station (`isDowntown`), merely `> GROWTH_DEMAND_THRESHOLD`; its own cooldown, `density < maxDensityForLot(lot, frontage)` (a 1-wide lot stops at tier 1; only an assembled ≥2-wide lot, reachable by merging, reaches tier 2 — no SIMULATION path can ever exceed the cap: spawns start at density 0, this gate blocks every increase, and a merge output's cap is never below its inputs' (pinned in `mergePolicy.test.ts`). A save carrying an over-cap density from before this cap existed is rejected at load — both the envelope version (`WORLD_SAVE_VERSION` 18 -> 19 bump) and, independently, `mapSerialization.ts`'s per-building density-vs-lot-width check. The dev-only `devApi` seeding path can still construct an over-cap building directly in memory, same as it can construct any other otherwise-unreachable state), water, the same four service coverages, AND an explicit anchor land-value gate at `landValueNeeded(type, ZONE_MAX_LEVEL)` read from the field WITH its losses, exactly like the two rungs above it. That gate does real work now that the sweep reads the value before losses: a level-5 building whose anchor is suppressed purely by traffic or industry survives the sweep and reaches this branch below the threshold, and this is what holds it. Density is a growth rung, so these losses freeze it the same way they freeze level-up and structure-grow — that reason alone justifies the gate. A second, weaker one: a bump raises the building's worker or job capacity, which CAN deepen the congestion that suppressed the anchor, though only if the labor matcher actually fills that added capacity — added workers and added job slots alike load no roads until they are matched (`laborMarket.ts`)

     Below `ZONE_MAX_LEVEL` this ordering is bit-identical to before (structure-grow already preceded level-up there). The one behavioural change is at max level: a building whose structure can still extend now does that instead of densifying. The gain is keyed on lot WIDTH along the frontage axis, not merge generation count: `structureDepthCap` is `max(MIN_STRUCTURE_DEPTH_CAP, lot width)` = `max(2, width)`, so a 2-wide lot's cap is still `max(2, 2) = 2` (nothing to spend), while every lot 3 wide and up carries a cap above the floor. In practice reaching width 3 still takes a second merge, because `greedyDepthLot` walks only the depth axis and so every unmerged lot is exactly 1 wide along the frontage: a 1+1 merge only reaches width 2 (no headroom yet), and width 3 needs a further 2+1 merge on top of that. Whether the extra headroom is actually spendable still depends on the lot's own depth being greater than that raised cap — a lot no more than 2 cells deep is already structure-capped at 2 regardless of width and gains no room from a width-only merge, as measured on the previous cycle's playtest: its only 4-wide lot was 2 cells deep and never extended in 7797 ticks.

   Separately, after the per-tile loop, a width-axis **merge** pass considers every pair of adjacent, same-type, same-frontage buildings — the whole pass is skipped while the latest settlement left any upkeep unpaid (`upkeepFunded`, step 5 above), since a merge is densification too (only an assembled lot reaches the top density tier). `canMerge` treats merging as the LAST redevelopment rung, not a response to a demand spike: a pair merges only once both parcels are BUILT OUT — both at `ZONE_MAX_LEVEL` (5), both at the density tier their own lot width allows (`maxDensityForLot`), and both with structures that can no longer extend (`canExtendStructure` false on each side) — with demand merely positive (`> GROWTH_DEMAND_THRESHOLD`, not a density-tier spike), since a parcel that has exhausted every cheaper way to grow has nothing left to answer demand with. `canMerge` also keeps its existing geometry checks (equal lot depth, frontage-edge alignment, width-axis adjacency, 4×4 lot cap); the shape gate itself now requires only equal **structureRect DEPTH** (`structureDepth` in `zoneGrowth.ts`: `sr.h` for N/S frontage, `sr.w` for W/E) — the WIDTH axis is free. Under the unchanged `mergedW <= 4 && mergedH <= 4` lot cap the admitted width pairs are 1+1, 1+2, 2+2, and 1+3. Because both sides are built out, `level` is automatically equal — nothing in the sim carries a level past `ZONE_MAX_LEVEL` (5) — which also closes an NW-anchor defect, since the merged building's anchor is always one of the two originals', whose level the abandonment sweep already verified this same tick against the land value before losses. `density` is no longer automatically equal now that width is free — a mixed-width pair (1+2, 1+3) can arrive at different tiers on each side, and `mergedBuildingShape` takes the max — so capacity conservation now holds as an equality only when the two sides share a tier (1+1, 2+2); a mixed-tier pair instead revalues the narrower side at the wider lot's tier, so `buildingCapacity(merged) >= buildingCapacity(a) + buildingCapacity(b)`, an intended gain from land assembly, not a defect (see the built-out, equal-depth, and density-cap gate comments in `canMerge`, `game/core/mergePolicy.ts`, for the full derivation, including which mixed-width pairs the depth gate actually admits in practice — pinned as a documented gap in `mergePolicy.test.ts`). A first-generation (1+1, 2-wide) merge still unlocks density tier 2 via `maxDensityForLot`, which its 1-wide inputs could never reach alone — level-5 ceiling 200 vs. 140 for the unmerged pair (≈ +43%); reaching structure-depth headroom instead takes a second-generation merge (see the structure-grow discussion above) and a lot deep enough to spend it.

   The growth pass reads `landValue` as a frozen snapshot taken at step 3. Power gates initial zone spawn (checked on the seed tile, since no footprint exists yet) *and* every existing-building mutation — an unpowered building does not even age; water gates the mutations themselves at the footprint (binary): structure growth, level-up, density, and merge. Level-up, structure-grow, and the density bump additionally require police, fire, hospital, AND school coverage at the building anchor tile (graded fields gate at the anchor, not the footprint) — those same four coverages also raise land value via the combined service term.

   `LandValueMap` is a derived scalar field (0..1 per tile), recomputed on dirty/interval cadence. Three weighted inputs sum to a 1.0 base, PLUS two additive terms (amenity, shop) and two subtractive ones, the losses (road congestion, industry), all clamped:
   - **Road proximity** (weight 0.40) — Chebyshev distance to nearest road within radius 6 (no BFS, pure distance).
   - **Zone-mix diversity** (weight 0.10) — distinct zone types in the 3×3 neighbourhood, divided by 3.
   - **Service coverage** (weight 0.50) — the average of the four services' normalised coverage (police, fire, hospital, school).
   - **Amenity proximity** (additive +0.25 max) — `1 - d / (radius + 1)` for the Chebyshev distance `d` to a park cell within radius 4 or a central station cell within radius 8. The strongest single one wins; a park and a station never add up. Both are land-value amenities, NOT coverage services.
   - **Road congestion** (subtractive −0.20 max) — the strongest distance-weighted congestion among ROAD tiles within radius 6, max-wins across tiles so two jammed roads don't stack; see `CONGESTION_PENALTY_MAX` in `LandValueMap.ts` for the magnitude rationale.
   - **Shop proximity** (additive +0.10) and **industry proximity** (subtractive −0.10) — `1 - d / 5` for the Chebyshev distance `d` to the nearest tile of a lot of that type, within `WORKPLACE_RADIUS` (4), so a home right beside one gains or loses 8 points. The nearest one counts; two do not add up. Abandoned buildings count too, so that the sweep changes nothing it reads; an empty zone does not. Both are 0 on commercial and industrial zone tiles and count everywhere else, so open land shows what a home there would get.

   Final: `clamp(0.40 * road + 0.10 * diversity + 0.50 * service + 0.25 * amenity + 0.10 * shop - 0.20 * congestion - 0.10 * industry, 0, 1)`. The value before losses is the same without the last two terms. `getShopGain`, `getCongestionPenalty` and `getIndustryLoss` give the points that a term really moved after the clamp, traffic before industry, and tile info reads them.

   **Dual role of services:** the four coverage services hard-gate level-up, structure growth, AND the density bump at the building anchor in `World` (all four must cover the anchor), AND contribute to land value via the combined service term. A coverage-map or traffic change marks land value dirty (dirty cascade).

   Gate summary: upkeep funded (last settlement paid in full) → level-up, structure-grow, density bump, merge; not spawn, not the sweep. happiness → the length of the level-up/structure-grow age cooldown, homes only; never whether a building may grow. tax rate → how fast every building ages, and so the length of all its cooldowns. power → initial spawn (seed tile) + all existing-building aging/growth/merge, and outside the gates half the tax and part of happiness; water → structure growth, level-up, density, and merge at the footprint (binary); four coverage services → level-up, structure-grow, AND density bump at anchor (AND-gate); land value (road + diversity + service + amenity + shop − congestion − industry) → level-up/structure-grow AND the density bump at anchor via `landValueNeeded` (45% for level 4 and 65% for level 5 in industry, 65% and 85% in homes and shops), all three against the same frozen snapshot (the density bump gates explicitly at `ZONE_MAX_LEVEL`; the abandonment sweep is the one reader that instead takes the value before losses). Density is further gated by demand ≥ `DENSITY_DEMAND_BAR[type]` — the base ratio normalized against each type's labor-derived demand range (R 0.375, C/I 0.1875, derived from `COMMERCIAL_JOB_SHARE` in `Demand.ts`), commercial's retail arm intentionally sharing the C bar, the C/I gate opening just above a 12.5% unemployment rate — or, within a central station's reach, by demand merely `> GROWTH_DEMAND_THRESHOLD` (which a balanced city's external drivers clear, so such a city gets density bumps there and nowhere else; every other density gate still applies) — its own cooldown, water, and the lot-width tier cap (`maxDensityForLot`); merge by the built-out condition (both sides at `ZONE_MAX_LEVEL`, at their own lot-width density cap, and unable to extend further), demand merely positive (`> GROWTH_DEMAND_THRESHOLD`), cooldown, water, and the equal-`structureRect`-DEPTH shape gate — capacity never decreases across a merge, and gains exactly when the two sides' density tiers differ.

   Any building change in the growth pass (spawn, level-up, density bump, merge, or abandonment flip) calls `markLaborDirty()`, which cascades to `markTrafficDirty()` (traffic loads the labor market's commute flows, and — since traffic now feeds land value and happiness too — that call cascades again to `dirtyLandValueAndHappiness()`) and `markDemandDirty()` (demand is now derived from the labor market — see below); a single call keeps labor, traffic, land value, happiness, and demand all in sync. See "Traffic & Labor Market" below for the full cascade and the resulting across-tick feedback loop.

   The growth tick ends with the milestone check (see "Population Milestones" below), which is not gated on upkeep funding.

### Population Milestones

`game/core/milestones.ts` holds the tiers and `World` holds the current one, as an index into `MILESTONES`:

| Index | Tier | Population | Also asks for | Unlocks |
|---|---|---|---|---|
| 0 | Settlement | 0 | | `power_plant` |
| 1 | Village | 60 | | `water_tower`, `police_station`, `fire_station`, `hospital`, `school` |
| 2 | Town | 300 | | `park` |
| 3 | City | 800 | | `central_station`, and `World.chooseTaxRate` |
| 4 | Metropolis | 2,500 | | nothing; `World.serviceRange()` grows from 24 to 36 |
| 5 | Megacity | 8,000 | happiness 0.75, 6 central stations | nothing; the last tier |

- **Rising**: `nextMilestone` returns the same tier or one higher, never more. The next tier needs its population AND at least one of every structure type the current tier unlocked, AND the conditions in the table. Happiness is the value this growth pass already computed: calling `getHappiness()` there would refresh labor and traffic early and change the simulation. Megacity asks for six stations because their rising price is what a rich city saves for; five never held up a fast player. Population alone is not enough, because zoning first and placing the power plant last fills a whole city in one growth pass.
- **Never falling**: the tier is the highest one ever reached. Losing population or demolishing a required building takes nothing away, so a player can never be locked out of the building that would repair the city. Only `World.reset` returns it to 0. Because it cannot be derived from the map, it is saved as the required field `ms` (0..5) and restored exactly as stored.
- **Lock**: the first line of `classifyStructurePlacement` in `ToolActions.ts` refuses a type whose `requiredMilestone` is above the current tier. Click, drag, and `planAction` all go through that classifier; `applyCommands` has no lock of its own. Roads, zones, terrain tools, and bulldoze have no tier.
- **Station price**: `structureCost(type, centralStations)` triples the price of a central station for every one standing. The dispatcher counts them on the map; the UI gets the count as `TickUpdate.centralStations`, so toolbar, strip and refusal always quote the current price.
- **Land price**: a terrain tool pays `terrainPrice(milestone, population)` for every tile with a corner that moves (`reshapedTiles` in the dispatcher), neighbours outside the drag included. Those are exactly the `changedTiles` of the action and the tiles its preview outlines. The price is that of the tier reached, or of a later one whose population the city already has, so that a Town cannot hold back its park to level the whole map cheaply. In a Settlement terrain work must also leave `SETTLEMENT_RESERVE` (3,000), enough to become a Village; the refusal has its own reason, `'reserve'`.
- **Tax**: `World` holds the rate in force and the one of the next month. The buttons in Stats go through `GameSession.chooseTaxRate`, which saves the city and sends a `TickUpdate` at once, so a choice also shows while paused. Every number on the buttons is worked out from the income at the rate in force (`taxText.ts`). The advice to raise the tax appears only while there is a higher rate to choose.
- **Next step**: until the first home stands, `nextSteps` (`game/core/nextStep.ts`) finds the one thing still missing on the map (homes zoned, a road beside them, flat ground, a plant, a road at the plant, one network), and the goal card shows it in place of the buildings of the next tier. In a Settlement with people it compares demand with the zoned land: zone more of what is wanted, make the land already zoned beside a road fit to build on (power, flat ground), or wait. When workers and open jobs exist side by side, the card asks to join them by road instead of for more land. It repeats the spawn gates of `World.tick`, so change it with them; `cityStatus.test.ts` checks on random maps that people come exactly when the card says so. Once buildings of a type stand, it also reports a zone of that type that no road touches; land behind a row beside a road, up to a gap of one tile, is only left over. From Village on it reports nothing but such zones and land beside a road that cannot fill, for every type with buildings whether it is wanted now or not. `stepOf` in `cityStatus.ts` picks the one whose type has been wanted lately, so the sentence does not come and go with demand, and in an unhappy city the unhappy advice takes its place. Otherwise the card names what demand asks for (`wantedTypes` in the same file; `growMore` in `milestoneStatus.ts`), or asks to join open jobs by road when no homes are wanted. While no job is open and at least 5% of the workers have none (`jobsShort` in `cityStatus.ts`), shops and industry take the place of what demand asks for, in all of this from Village on: demand goes on asking for homes up to 20%, where the no-jobs warning starts. That advice stands also below the price of a Central Station the treasury cannot pay for yet, and until 24,000 people live there. While High tax is chosen and no station is left to pay for, advice to lower it takes its place. The card never asks for a rate that another of its sentences would take back: `canLowerTax` in `milestoneStatus.ts` wants the next rate down to pay the bills. `cardPlayer.test.ts` plays someone who does only what the card says, from an empty map to Megacity. A city without people or homes that has no plant and no money for one, or a plant and no money for even one zone tile, can never earn any, so the card shows only that (`cannotStart`).
- **UI**: `TickUpdate` carries `milestone`, `missingForNext`, `missingForGrowth`, `offRoad`, `blackout`, `taxRate`, `nextTaxRate`, `centralStations`, `happinessParts` and `nextSteps`; `milestoneFields` in `GameSession` fills them for every place that emits one. `offRoad` lists the plant, water tower and services that stand without a road beside any of their kind: they count for the next tier but do nothing, so the goal card names them where it would name a lost one. `blackout` (`game/core/blackout.ts`) is null while every building has power. A building needs power to appear, so a zone that waits for its first is never counted. Its sentence comes before every other notice, because a cut road often causes the other problems, and because help is on the way even in a city that otherwise could not start again. It gives the count, the cost and the way out by `cause`, and the promise of the 1,000 while the treasury has less. `Show` under it moves the map to `at` (`GameSession.showTile` → `PixiApp.centerOn`) and marks it until the next click on the map: the end of the road with power from which the shortest new road reaches the dark ones (`lineEnd`; dark roads that stand cost nothing, and land the Road tool refuses is no way), the plant if no road touches one, or else the dark building nearest to a plant. A dark building that lost its only road is named and shown only once no other dark one still has a road. While no job is open, the no-jobs warning names the next step if that is anything but zoning. Otherwise it asks for land beside a road. That warning, the unhappy advice and a change of what to zone wait until their cause has lasted (`laborWarning` and `wantedLately` 16 ticks; when demand turns from homes to jobs or back, the card asks for both until one side has lasted that long; `slowedLately` 32 ticks, and as long to go again; `lackLately`, the part of happiness that the unhappy advice names, 32 ticks of slowed homes), counted in the ticks of the samples so that every speed shows the same. After Megacity the goal card counts to 16,000 and 24,000 people (`milestoneStatus.ts`); these are no tiers and nothing about them is saved. `GameSession` compares against `lastSyncedMilestone` only in the game-loop callback, so `onMilestone` fires for a rise during play and never for a load, a remount, or a new city. After every tick the session plans the action under the pointer again, so a footprint turns from red once its tool unlocks or the money is there, even under a still mouse. `UtilityStatusOverlay` draws no missing-water badge until water towers unlock. It marks every empty zone tile that lies on a slope, above the buildings and trees, which is how the player finds the land the card speaks of.
- **Dev**: `window.__cimulity.world.setMilestone(3)` unlocks every building (4 is Metropolis, 5 Megacity). The placement lock reads it at once, the HUD and toolbar catch up at the next tick or placement, and the message and its sound appear only on a running tick.

### Traffic & Labor Market

Two derived, non-persisted data layers — added after zoning/land-value/coverage were already in place — model commuting and its effect on road congestion, and now feed that congestion back into land value and happiness as a simulation input. Neither has a dedicated `systems/` file yet; this is the interim summary per [README.md](README.md).

- **Shared road graph** (`game/core/roadGraph.ts`): pure primitives used by both modules below — `ORTHOGONAL` step table, `accessNodeFor` (lowest-index ROAD cell on a building's frontage face), and `buildStructureOwned`/`isRoadNode` (the BFS must never route through a placed structure's footprint). `roadNeighbours` puts the road cells beside every cell into one table, which each module builds once per recompute, because both run one search per home or job site. Reads only `GameMap`/`StructureMap`/`Building`; must not import `World` or `zoneGrowth`.
- **Labor market** (`game/core/laborMarket.ts` + `LaborMarketMap.ts`): every non-abandoned residential building supplies `buildingCapacity(b)` workers and every non-abandoned commercial/industrial building supplies `buildingCapacity(b)` job capacity.
  - *Shared unit.* `buildingCapacity` (`game/core/buildingCapacity.ts`: `structureRect.w * structureRect.h * level * DENSITY_CAPACITY_UNITS[density]`) is the one shared function `World.getPopulation`, `World.recomputeHappiness`, this labor market, `Demand.recompute`'s retail axis, and the jobs data-view overlay all sum — so simulated commuters, job slots, city population, and the HUD/overlay figures are always denominated in the same unit and can never drift apart — otherwise the sim would route a fraction of the residents it claims to have and every volume-calibrated knob downstream would be measured against the wrong magnitude.
  - *Road access.* Only buildings with road access become graph nodes. A road-less residential building's workers go straight to `unemployed`; a road-less C/I building's capacity still counts toward `jobsCapacity` but is never inserted into `capByNode`, so it can never be filled. Zero-worker (level-0) origins are skipped so they don't inflate `reachableUnfilledJobs`.
  - *Matching.* Matching is greedy nearest-with-overflow — a forward BFS from each origin's access node goes outward by road-hop distance, filling the nearest node with remaining capacity first (lowest index among equals) and spilling over to the next when it fills. It stops once the origin's workers all have jobs, so `reachableUnfilledJobs` comes from one more search that starts at every home at once. Capacity is global and consumed in deterministic origin order (ascending access-node index, then building id).
  - *Output.* Produces `CommuteFlow[]` (origin node → destination node → worker count) plus `employed`/`unemployed`/`jobsCapacity`/`jobsFilled`/`reachableUnfilledJobs` scalars.
  - *Demand severity.* `Demand.recompute` (`game/core/Demand.ts`) is now a stateless function of that same snapshot, not an additive nudge onto separate structural terms: it derives a single aggregate workplace severity from the shortfall between reachable vacancies and `unemployed` against the whole labor market — deadbanded below `DEADBAND_RATE`, saturating at `SATURATION_RATE`, and floored at `MIN_MARKET` (`20 * POPULATION_PER_TILE_LEVEL`) so one *modal* density-0 building-level of imbalance (`structureRect` area 2) still reads as partial severity — then splits that one severity `COMMERCIAL_JOB_SHARE` / `1 - COMMERCIAL_JOB_SHARE` between commercial and industrial so neither double-counts the same shortage.
  - *Per-zone drivers.* Commercial additionally answers an internal-market retail axis (its capacity share against `COMMERCIAL_CAPACITY_SHARE`, damped by labor availability), and residential is the larger of its own mirrored severity (a vacancy surplus rather than a shortage) or `MIGRATION_PRESSURE` — a separately named external growth driver damped to zero as unemployment approaches `MIGRATION_UNEMPLOYMENT_CUTOFF`, not a baseline folded into the formula — except when the labor market holds neither workers nor job capacity (`marketEmpty`), when residential instead reads the flat `BOOTSTRAP_RESIDENTIAL_DEMAND`. Commercial and industrial carry the same kind of external driver: a `workplaceFloor` of `WORKPLACE_PRESSURE`, scaled by the same staffing damper (`1 - resSeverity`) that gates the retail axis, combined by `max` outside the severity on both bars, and forced to exactly 0 whenever the labor market holds no workforce at all (nothing left to staff a new workplace).
  - *Resting point.* A fully employed, balanced city therefore reads R 0.10 / C 0.10 / I 0.10 — commercial and industrial no longer rest at zero there, each bar now resting on its own external driver once the labor-derived severities settle at zero, and each damping to exactly 0.00 only past its *own* cutoff: at net labor balance, R reaches 0.00 once unemployment hits `MIGRATION_UNEMPLOYMENT_CUTOFF` (away from balance a vacancy surplus still drives R through `resSeverity`, so past-cutoff R is not always zero), while C and I reach 0.00 once the reachable-vacancy surplus hits `SATURATION_RATE` (an empty workforce zeroes the floor and therefore industrial, but commercial can still read its retail axis there — the zero-workforce hamlet reads C ≈ 0.19). Without an external driver on all three, the all-zero state would be absorbing (an empty zone tile supplies no workers, jobs, or levels to escape it); with them, `MIGRATION_PRESSURE` and `WORKPLACE_PRESSURE` together keep all three spawn/level-up gates open at `GROWTH_DEMAND_THRESHOLD` while every labor-derived severity sits at zero.
  - *Pacing.* Demand only states a direction, never the brake — land value, power, water, the four service coverages, and the age cooldown (which happiness scales for homes) do the actual pacing — and this stateless formula has no lagged census, no integrator/anti-windup valve, and no per-tile stochastic evaluation, so a large newly-zoned block can spawn in a single growth pass and overshoot before the next tick's labor recompute reflects it.
- **Traffic assignment** (`game/core/trafficAssignment.ts` + `TrafficMap.ts`): consumes the labor market's `CommuteFlow[]` and loads each flow's worker count onto every road tile along the *exact* shortest road path from its origin to its exact destination. Flows are grouped by destination and a single reverse BFS is run per distinct destination, only as far as its origins (not one shared multi-source BFS) — an overflow flow may have been matched to a farther job than the nearest one, so routing must stay per-destination-exact. Load is normalized against `TRAFFIC_CAPACITY` (`100 * POPULATION_PER_TILE_LEVEL`, still 500 — chained to the same per-structure-tile-per-level commuter unit `buildingCapacity` multiplies, not re-derived from `POPULATION_PER_LEVEL` in parallel, so modelling labor participation later cannot silently decalibrate it) into a `0..255` congestion value per road tile. It is calibrated from the un-normalized trip loads measured in two play-verified cities — a single-corridor city, whose mid-corridor tiles carry the whole employed population and so saturate, versus an ordinary lattice with jobs among the homes, whose busiest street carries only the handful of short commutes that overlap on it. Capacity sits in the gap: the corridor city reads near-saturated — un-clamped at the sizes measured, and clamping only once its employed population passes the capacity — and takes roughly one `LEVEL_THRESHOLDS` band of land-value penalty, enough to FREEZE the level-up, structure-grow, and density rungs for a marginal building along that corridor (the intended bite), while an ordinary layout is merely nudged and stays below every growth-gate margin measured there. Neither reading can abandon anything: congestion is absent from the value the abandonment sweep reads. The measured loads, the rejected alternatives, and the numbers live in the `TRAFFIC_CAPACITY` JSDoc, which is the single source for them. After the assignment, `TrafficMap.recompute` halves (`CENTRAL_STATION_TRAFFIC_SHARE`) the congestion of every road tile within `CENTRAL_STATION_RADIUS` of a central station, once however many are near; trips and routes stay as they are, and every reader sees the halved value. `TrafficMap.getCongestionIndex()` reduces the whole grid to a single congestion-intensity-weighted mean in `[0, 1]` (`Σc_i² / (255 · Σc_i)`, each tile's own congestion doubling as its weight) for the happiness KPI below.
- **Feedback into land value and happiness**: `LandValueMap.recompute` takes the `TrafficMap` as a fourth argument and subtracts a proximity-weighted congestion penalty (see the land-value formula above); `World`'s happiness formula subtracts `HAPPINESS_W_TRAFFIC * getCongestionIndex()` (0.15) and `BLACKOUT_HAPPINESS` (0.2) × the share of people in buildings without power from the three positive terms (land value × 0.5, employment × 0.3, and `HAPPINESS_W_BUDGET` × `budgetHealthScore` at 0.2 — see `World.getHappiness()`), and adds what the tax in force does (+0.1 low, −0.15 high). `recomputeHappiness` keeps these parts (`getHappinessParts()`, null in a city without buildings), and Stats and the unhappy advice read them instead of repeating the formula (`happinessText.ts`). `budgetHealthScore(money, monthlyIncome, monthlyUpkeep)` blends `BUDGET_W_STOCK` × treasury/`STARTING_FUNDS` with `BUDGET_W_FLOW` × a projected monthly net-flow score (1 at any surplus, 0 at a `BUDGET_DEFICIT_SPAN` deficit), both weights 0.5, derived each recompute from the same `monthlyTaxIncome`/`monthlyUpkeep` helpers the settlement uses (step 5 above) and not persisted; the employment term reads only the unemployment rate, clamped against `MIGRATION_UNEMPLOYMENT_CUTOFF`, so a job surplus (unfilled vacancies) reads full marks and only a worker surplus (unemployment) drags it down. The land-value term averages over homes, and an abandoned home counts as 0, because skipping it would raise that average as homes empty (the score as a whole can still rise, when the emptied homes held unemployed workers). Besides the rise to Megacity (`nextMilestone`), happiness has exactly one edge back into the simulation: `migrationPace` (`game/core/migrationPace.ts`) turns it into a pace of 0.5 to 1.5 (1 at happiness 0.7) that divides the level-up/structure-grow cooldown of homes. It never feeds demand, spawn, density, merges, workplaces, or abandonment, so an unhappy city fills slowly but neither shrinks nor gets stuck; and while monthly upkeep exceeds tax income the pace never drops below 1, because in a small town those homes are what outgrows the upkeep before the funding freeze. That reason ends at level 3: `buildingUpkeep` charges 6 a month per person for every level above the first, so a home with power nets, at the normal tax, 30, 48, 54, 48 and 30 times its built tiles × density units at levels 1 to 5. The dirty-cascade edge is `markTrafficDirty()` → `dirtyLandValueAndHappiness()`, `recomputePower()` marks happiness dirty, so a cut shows at once also while paused, and `markLaborDirty()` routes through `markTrafficDirty()` so that edge fires from one place — giving the full chain `markLaborDirty()` → `markTrafficDirty()` → `dirtyLandValueAndHappiness()`, alongside the parallel `markDemandDirty()`. All cascades fire at **mark time**, never at recompute time, so a drain-on-read call between ticks (e.g. the data-view overlay's `getTrafficMap()`) never silently clears a pending land-value/happiness refresh. Each tick, traffic resolves (dirty-or-cadence, force-refreshing labor inside `recomputeTraffic`) before land value, and both are then frozen read-only snapshots for the rest of the tick (see the tick pipeline above) — so the full loop (traffic → land value → growth → buildings → labor → traffic) runs ACROSS ticks, never within one: growth-pass building changes only set dirty flags at the end of a tick, resolved at the start of the next (one-tick lag). What congestion can do inside that loop is bounded to growth: it gates level-up, structure-grow, and the density bump, and it feeds the happiness KPI and the data-view overlay — but it can never abandon a building, because the abandonment sweep reads the land value before losses (step 6 above; the argument lives at the sweep in `World.tick`). Congestion therefore FREEZES growth where it bites rather than condemning; the growth-side loop is unchanged, and only its verdict-side edge — dereliction deleting the commuters whose congestion condemned the building — is cut. Level 1 remains a floor on abandonment in its own right (`isUnderSupported` is never true for level 1, at any land value).
- **Dirty/lazy pattern**: both holders mirror the coverage-map holders (`recompute(...)`/`clear()`), but `getTrafficMap()` and `getLaborMarket()` *drain* dirtiness on read (recompute-if-dirty before returning) — the coverage getters do not. `CommandDispatcher` mark-only-dirties both traffic and labor (no eager drain — the getters already drain lazily) whenever a tool-driven edit invalidates power/water/service coverage (any structure or road change) or removes a building — a bulldozed building changes the origin/destination set, so it feeds the same invalidation path.
- **Data views** (`game/render/dataView.ts`, `dataViewColors.ts`, `game/render/overlays/DataViewOverlay.ts`, `app/components/DataViewPanel.tsx`): render-only — reads the maps the simulation already has and never mutates core, respecting the layer boundary; reading traffic, labor and land value (`recomputeLandValueIfDirty()`, as tile info does) only drains what is out of date. A side panel toggles None/Traffic/Jobs/Utilities/Services/Land value. Traffic colours the surface of each loaded (congestion > 0) road tile; Jobs colours each building by its employment share in five steps (each quarter, and all), and its lot in a paler tone (grey = "no data," i.e. abandoned or zero-worker/zero-capacity; a road-less but occupied building is dark red, not grey, since it represents real unemployment/unfillable capacity rather than missing data). Utilities colours each building, abandoned ones too, by whether it has power, water, both or neither (`isBuildingPowered`, `isBuildingWatered`), and Services by how many of the four services reach the threshold at its anchor. Which ones are missing the strip says while Select is held (`servicesStrip`), for the building under the mouse, or else for the selected one. Land value colours the ground of every tile with a value above 0 where something can grow; the lot of a building has the one value at its anchor. Shops and industry, abandoned ones too, are pale blue and violet there (`WORKPLACE_COLORS`), because they change the land of the homes around them; those stay grey. `dataViews.integration.test.ts` checks these three against tile info. How they are drawn is under Rendering Strategy.

### Home Screen and City Saves

`app/page.tsx` renders `HomeScreen`, `CityScreen` or `OtherTabScreen`, **always one alone**. Starting or loading a city mounts the game and leaving it unmounts it, so no simulation, autosave, or keyboard shortcut runs behind the other two. Every page load lands on the home screen. React reaches the saved cities only through `worldStore`.

| `localStorage` key | Content |
|---|---|
| `cimulity:save:v21` | City 1 |
| `cimulity:save:v21:2`, `:3`, ... | The other cities, same format |
| `cimulity:cities:v21` | Index: `{ next, cities: { "2": { seed, opened, deleted? } } }` |

- **The tax rates are the one optional field** (`tx: [now, next]`), written only when one of them is not normal. A save without it, or with a damaged one, plays at the normal tax. So adding it needed no new version, and a tab with older code still opens every city.
- **The save keys are the truth.** `listCities` scans them and loads each save with the real `deserializeWorldInto`, so "damaged" and the population shown are exact. The index holds only what no save does; losing it costs seeds, dates and the marks of deleted cities, never a city.
- **City numbers are not reused**, or a forgotten tab could save a deleted city over a new one. A new city gets its number at its first save that works and is number 0 until then, so an unsaved city never holds a number another tab could be given.
- **The newest tab has the city.** Opening a city writes the time to `opened` in the index, or 1 more than the time there if the clock is behind it. Deleting a city does the same and keeps the entry, marked `deleted`, so that a tab that plays the city, or was frozen meanwhile, does not write it back. That tab can still be a few milliseconds too early to know, so every tab that comes across the save of a deleted city removes it (`isDeleted`): the playing one when it hears of the delete, or else the next one that lists the cities. A tab that finds a later time there than its own never writes that city again (`cityLost`, checked in every `saveWorld`), and `watchForOtherTab` puts `OtherTabScreen` in place of its game, where the player can load the current copy and so take the city back. Reacting to a write of the save itself would be wrong: the old tab usually writes first. If the older tab's last write failed (storage full), or the city was deleted, the screen says so and offers to keep its copy as a new city (`keepAsNewCity`).
- **Pause, speed and view are kept in memory only** (`rememberVisit`, by city number): `GameSession` writes them when it is disposed and starts with them on the next visit. Deleting a city or starting a new one clears them; a reload loses them.
- **A map that cannot be drawn** ends the game before it starts: `GameSession.start` logs the error, takes the shortcuts away and calls `onMapFailed`, and `CityScreen` shows `MapFailedScreen` in place of canvas and panels. It names WebGL only when that is off. Its Menu button takes back a city that was only just made (`discardNewCity`); after a reload that city is still there.
- **An unchanged city is not written**: `saveWorld` compares with the text this tab last read or wrote. If the save is gone, it is written back.
- **`MAX_CITIES` is 6** because the largest save that could be built is 341 KiB, and the browser's limit of about 5 MiB is shared by every page on the domain.
- **Seeds** are 32-bit and shown as 8 hex digits; `parseSeed` hashes any other text. A seed rebuilds the starting map, not the city.

#### Home picture

The city beside the menu is an image, so nothing of the game runs or loads behind the menu. It lies next to the text, or above it in a narrow or upright window, and never under it. The page asks for it only once the menu stands: in the prerendered page it held the menu up by almost 3 seconds on a slow connection.

`scripts/homePicture.mjs` makes it from the game's own drawing. Run it again when the look of the game changes, and look at the result:

```bash
npm run dev
node scripts/homePicture.mjs http://localhost:3000
```

It needs Node 22 or later, Google Chrome (`CHROME=<path>` if it is not in the usual place on a Mac) and ImageMagick with AVIF. The city is a fixed scene in the script (land, roads, lots, structures), seeded through the dev API at zoom 1 in a 1440x900 window at device scale 2, with the simulation stopped, so a new balance does not change it. Only the places of cars, smoke and the crests on the water differ from run to run. `city.avif` (2200x1800, at most 250 KB) leaves out the left of the view, `city-phone.avif` (1400 px wide) shows downtown. AVIF because WebP of the same size needs more than twice the bytes.

### Sound

`game/audio/` is a leaf layer: only `GameSession` calls it, and it imports nothing from the other layers. It knows sound names, not tools; `TOOL_SOUNDS` in `GameSession.ts` maps one to the other. The sounds are synthesized from the table in `sounds.ts`, so there are no audio files.

- **Two trigger points, both in `GameSession`**: `markIfChanged`, once per click or drag that changed tiles, and the milestone branch of the game-loop callback, next to `onMilestone`. Loading or starting a city, autosave, dev seeding, zone growth, and abandonment pass through neither, so they are silent. A refused placement is silent too: the result cannot tell "refused" from "nothing to do".
- **Drop rule**: a sound that cannot start now is dropped, never queued, because played late it would belong to nothing on screen. Browsers allow audio only after a user gesture, so gestures create or resume the `AudioContext` and `play` never does. A hidden tab suspends it.
- **Muted means no `AudioContext`**: muting closes the context, which also cuts a playing sound, and none is created until sound is turned on again. The engine owns the flag and React mirrors it through `onMuteChange`, as with pause. It is stored in `localStorage['cimulity:muted']`, apart from the city saves, so starting or deleting a city and new save versions leave it alone.

### Procedural terrain generation

Pipeline: `createRng(seed)` → `fbm2d` (raw noise) → `shapeHeightmap` (gamma + median filter + quantize) → `buildWaterMask` (exact-count selection over the noise field to drive elevation clamping). `generateTerrain` still returns tile-shaped `{ elevations, waterMask }`; `World.reset({ regenerate: true })` projects those tile heights into `(height + 1) × (width + 1)` shared `vertexHeights` by taking the minimum touching tile height at each vertex. Water is derived from vertices: a tile is water if any of its four corner vertices is `<= SEA_LEVEL`. Terrain tools edit vertices, not tile cells: each Raise/Lower click targets the clicked tile's four vertices, drag rectangles edit the deduped vertex rectangle, and each vertex write is applied in deterministic row-major order if it passes the player slope cap of 3. A Level/Flatten tool targets the drag-start tile's 4-corner minimum and, for each vertex in the deduped rect, picks the value closest to that target between `[min(h, target), max(h, target)]` for which `canPlayerSetVertexHeight` returns true (so multi-pass convergence on cliffs falls out of the 8-neighbor `MAX_PLAYER_SLOPE_DELTA = 3` cap). Structured-tile protection is two-layer: structured source cells contribute no vertices, and any shared vertex whose write would break an adjacent structured tile's flatness is dropped per-vertex. A successful Lower or Level write that makes any corner of a DIRT tile reach sea level converts that DIRT tile to GRASS.

Default seed: `DEFAULT_NEWCITY_SEED = 0xC15A1E11`, for worlds made without a seed, such as the dev resets. A city started from the home screen always passes its own.

Invocation rule: `new World(W, H)` and `World.reset({ regenerate: true })` invoke the generator. `worldStore.newCity` calls `World.regenerateTerrain(seed)`, and `seedPicture` calls `generateTerrain` directly to draw a seed without a World. Changing the generator therefore changes the map every shared seed makes; saved cities keep theirs. Save-hydration callsites (`openCity` and `listCities` in `worldStore`, `worldStore.getWorld` when a save exists, `deserializeWorldInto` for native v21 saves) construct/reset with `{ regenerate: false }` so the generator does NOT run on load.

Failure fallback: a save that `deserializeWorldInto` rejects is refused by `openCity`, listed as damaged, and left alone until the player deletes it. `worldStore.getWorld` still replaces a rejected save with a fresh procedural map, but it reads a save only when no usable `World` is stashed, which after the home screen means a development hot reload that discarded it.

HMR guard: `hasCurrentWorldApi` requires `regenerateTerrain` on the world singleton — stale pre-change singletons are discarded and a new one is created.

Dev hook: `window.__cimulity.dev.regenerateTerrain(seed?)` routes through `GameSession.regenerateTerrain` (full destructive-reset cleanup of Pixi containers and input state) before calling `world.regenerateTerrain`.

The render layer derives smooth slope geometry from shared vertex heights: `tileCornerHeights` reads a tile's four corner vertices directly, so adjacent tiles share identical edge/corner coordinates by construction. There is no separate in-bounds wall renderer; multi-step cliffs render as steep continuous ramps with per-triangle shading for depth cues. Along the two map edges that face the viewer, `MapEdgeRenderer` draws the cut through the land: earth, and water over its bed where the side of a tile is submerged. Its lower edge is measured from sea level, not from the land, so it runs straight along the map. Buildability for player-placed Road and Zone tools is coplanar: a tile is placeable iff topH + bottomH === leftH + rightH (single plane), every corner is above sea level, and the tile is not water. Flat tiles are the trivial subset; uniform N-S/E-W ramps qualify; triangle wedges and saddles do not. Simulation building spawn (World.tick) and save-load building-footprint validation deliberately stay strict-flat — building sprites are not tilted-ready — so a coplanar non-flat tile accepts player-placed roads or zones but never spawns a building, and loading a save with a building footprint on a non-flat tile is rejected. Structure tools (power plant through central station) are strict-flat for the same reason: the loader rejects a structure on any slope, so `classifyStructurePlacement` checks `Terrain.isFlatArea`, not `World.canBuildAt`, which would let a 1×1 park or water tower onto a ramp. Buildings (`ZoneBuildingVisual`) lift to `terrain.getRenderHeight`, which is the tile's max corner height. Per-triangle terrain shading and the shadows of buildings are driven by two light vectors in `game/render/visuals/lighting.ts` (see Lighting model); future map-rotation work has both to turn.

### Rendering Strategy

- **Per-tile Graphics**: each visible tile/building owns its own Pixi `Graphics`. `DiamondTileVisual` and `ZoneBuildingVisual` mount on demand. Buildings that look the same share one `GraphicsContext`, cached by type, level, density, size, look (one of 16, from the building id) and condition (powered, unpowered, abandoned). Building contexts set `batchMode = 'batch'`, because Pixi stops batching on its own at 200 vertices.
- **Building recipes**: `zoneBuildings` and `civicBuildings` are pure functions that fill a `BuildingKit` with flat-colored polygons; `paintKit` turns them into Pixi drawings. The kit's polygons are also what `buildingPick.ts` tests the pointer against (the central station gives its faces). The kit also reports `badge`, the point on the highest roof where `UtilityStatusOverlay` puts the no-power and no-water icons, apart from `top`, the highest point drawn, and `chimneys`, the mouths that can smoke.
- **Draw order**: `depthRanks` in `depthOrder.ts` gives every map cell a back-to-front rank, and all cells of one building or structure share it. A single key per rectangle cannot order long buildings beside small ones. `TileRenderer` owns the `DepthOrder`, updates it when something is marked as changed or everything is redrawn, and passes it on through `PixiApp` to `StructureRenderer`, `DecorationRenderer` and `UtilityStatusOverlay`. Shadows lie below every rank, and parks just above the shadows. The road and power icons of empty zones lie on the ground, so they sort with the buildings and one in front covers them; the badges on roofs are in a layer above everything built. The ranks come in layers: a new one starts where a road follows something that is not a road, so everything on the roads of one layer fits between two ranks (`roadZIndex`), in front of what stands behind those roads and behind the rest.
- **Cars and smoke** (`game/render/life/`): decoration that only reads core and has a seeded generator of its own, so the simulation, the save and the random numbers of the game do not know it.
  - `CarTraffic` keeps cars on the roads in view, more and slower ones where `TrafficMap` is heavier, none where it is 0, and at most `MAX_CARS`. A car has no trip from the labor market: it wanders along roads with traffic, more likely into the busier ones, and starts and ends at an occupied building or out of view. Cars never drive through each other: one that waits long at a junction turns another way, and in a jam that does not clear it fades out. A car whose road the player cuts stops at the cut and fades there.
  - `smokingChimneys` takes the `chimneys` that `BuildingKit` reports for a recipe, of power plants and of factories that have power and at least one worker, at most `MAX_CHIMNEYS`. The workers are those of the Jobs view (`buildingEmploymentShares`), read again only when the labor market is. `puffsAbove` is a function of a clock, so nothing is stored per puff. `smokeZIndex` puts the smoke in front of the whole block of its building, or behind the first building there that covers a part of it.
  - `LifeRenderer` writes all of it into one unbatched mesh per road layer (and one for each building that covers smoke), and a frame changes only the points, because adding or sorting objects would make Pixi collect the whole stage again. Nothing is written while the game is paused and neither the view nor the city changes, and only every 0.05 s while the view moves, because the meshes move with the map; but while something is being built or its dust is in the air, every frame writes. In a big city all of it, with what Pixi does for the meshes, adds about 0.5 ms to a frame at zoom 1 and 0.9 ms at zoom 0.5, and 0.3 ms on average while dragging.
  - The frame clock moves them, at 1, 1.3 and 1.6 times the pace for the game speeds 1x, 2x and 3x; while the game is paused they stand still. They are gone below zoom 0.42, while a data view is on, and with `prefers-reduced-motion`. `buildingPick.ts` does not know them, so they never catch a click.
- **Water**: all water triangles share one texture of 48x48 dots. `waterFrame` gives six versions of it with the crests a dot higher or lower, and every 0.36 s `showWaterFrame` (`faceTexture.ts`) uploads the next one into that texture, so no tile is drawn again and a frame costs no more. It stands still while the game is paused, below zoom 0.42, in a data view and with `prefers-reduced-motion`.
- **Building and demolition** (`construction.ts`, `scaffold.ts`, `ScaffoldRenderer`): scaffolding goes up out of a little dust round a building that is new, grew or merged, the building rises in it, and it comes down from the top. That takes 0.8 s for a small home and up to 2 s for the tallest tower (`buildSeconds`). A cloud of dust shows where one was pulled down.
  - `liftsRound` puts lifts of one height round the `masses` that `BuildingKit` reports for a recipe. They step in where the building does and leave out chimneys, parked cars and parks. Round a tower on a lower part they begin at the ground too, because that part has not risen yet; those up to its roof (`inside`) lie behind the building, which then hides them. Each lift is two drawings, one just behind the building and one just in front with dust sheets, which also hide that the building in it is only stretched. Lifts of one size share them, about 30 sizes in the largest saved city.
  - It is driven by what a tick or a tool marked as changed (`TileRenderer.markBuildingsChanged`, `StructureRenderer.markTilesChanged`), never by mounting, so loading a city or scrolling shows none of it. Growth means another level, density or size; a loss of power or tenants is not growth. What stood there before, also the two that merged, is seen until the scaffolding is up, and the new building rises from the old height.
  - Buildings that look the same share a drawing, so only the scale and opacity of each one's own `Graphics` change, round the middle of its ground (Pixi's `origin`, which leaves the position alone). Picking, the save and the simulation have the finished building from the first frame. Status badges and smoke go at once, because they are placed by the new roof, and wait until it is finished, by their opacity.
  - The buildings of one pass start one after the other, from the back of the map to the front, all within 0.45 s, so that everything is done before the next pass at 3x, 2.7 s later. The clock is that of the frames, not of the game, so it also runs while paused. Nothing of it shows below zoom 0.42, in a data view, with `prefers-reduced-motion`, or after a gap of a second between two frames (a tab that was hidden).
  - `LifeRenderer` draws the dust, just in front of its building. Clouds with nothing between them share a mesh (`dustZIndices`).
  - A frame only moves and fades the scaffolding, and all of a pass is taken away at once, because Pixi collects the whole stage again whenever an object comes, goes or hides. With 40 buildings in view changed every 2.7 s, the largest saved city keeps 60 fps at 3x: the frame in which a pass begins takes about 4 ms longer than without scaffolding, the others about 0.5 ms.
- **Viewport culling**: `viewportCulling.visibleTileBounds()` returns **separate `terrain` and `buildings` tile-index ranges** from camera state; the buildings range is expanded by `MAX_BUILDING_LIFT_PX` so tall buildings near the viewport edge aren't clipped. `TileRenderer` mounts only tiles within those bounds, and unmounts/destroys their visuals when they leave the view (they're rebuilt on remount).
- **What a frame draws**: when only the view changed (a pan, a zoom, a window resize), `TileRenderer` draws what came into view and leaves the rest alone. Tiles and buildings that a tick or a tool changed are marked, and only those are redrawn, with the roads beside a marked tile (a road's drawing follows its neighbours) and every building in view that gained or lost power. It redraws everything in view after `markDirty()` (a reset, dev seeding) and after a terrain edit, which it sees by the terrain revision. `redraw.integration.test.ts` compares the result with a renderer that redraws everything.
- **Data views**: while one is on, only the data has colour, and it lies on the thing it is about.
  - *Ground* (terrain and map edge): one `ColorMatrixFilter` over their common container takes the colours out (`GROUND_MATRIX`) and leaves water a little blue. Drawing every tile again in grey would cost far more than the 50 ms a switch may take; the filter costs one pass over the screen, and with no view on it is taken off.
  - *Buildings and structures*: a filter cannot leave one building coloured and the next one grey, because they are sorted in one container. So every drawing has a grey copy (`greyContext`, made the first time a view shows it), and the Pixi tint of a building, which is multiplied with the grey, gives it the data colour with all its shading. `TileRenderer` takes the colour of each building as a function and sets only the tints that changed. The structures that a view is about (`isSource`: plants and water towers in Utilities, the four service buildings in Services) keep their own drawing. Trees and benches swap to a grey texture.
  - *Roads, land and lots*: `DataViewOverlay` draws them between the ground and everything built, in white, and tints them, so a new value draws nothing again. All tiles of one shape share a `GraphicsContext`. A slope shades the colour of its tile, and the tiles are sorted like the terrain, so in Land value a hill hides the land behind it. A hill that is itself grey does not: the colour of a road or lot right behind a very steep one shows over it. No road or lot of the saved test cities lies behind such a hill.
  - *Empty zones*: grey, or under the colours of Land value, a zoned tile without a building could not be told from open land. So in every view `DataViewOverlay` draws the letter of its type on it (`emptyZoneLetter`), white with a black edge: the green, blue and yellow of the zones would read as answers of the view.
  - The colours also run from dark to light and avoid green against red. None comes near the grey of "no data", which is why Jobs and Services have steps: a ramp from yellow to blue passes through grey. `dataViewColors.test.ts` checks all this as seen with protanopia and deuteranopia.
  - The first view opened in the largest saved city at zoom 0.25 costs one frame of 40 to 60 ms, because of the grey copies; every later switch takes 10 to 25 ms, and a frame in a view 0.2 to 0.5 ms more than without.
- **Tile grid**: with Select the ground has no lines. With any other tool `GridRenderer` shows a faint grid round the ground the tool can use (`gridFor` in `GameSession`): flat ground for buildings; also even slopes for roads, zones and Bulldoze; the whole map, water included, for the terrain tools. It lies above the colours of the data views. Below zoom 1 the lines stay one pixel of the screen wide (thinner ones drop out in one direction and leave stripes) and grow fainter.
- **Whole-map meshes**: the grid and the map edge are meshes over the whole map (`quadMesh.ts`), rebuilt only when the terrain revision changes, so panning builds nothing. A zoom step below 1 rewrites the positions of the grid lines in place, about 0.3 ms. Choosing a tool changes only the `alpha` of the grid's meshes: `visible` would make Pixi collect the whole stage again, about 10 ms in a big city. They are kept out of Pixi's batching, and are not one large `Graphics`, because either made every dragged frame of a big city about 1 ms slower.
- **Visual registry**: `visuals/visualRegistry.ts` holds two maps — `terrainByType` (TileType → terrain visual instance) and `buildingByType` (BuildingType → building visual instance) — registered at startup. Decouples tile/building data from polygon shapes.
- **React ↔ Pixi bridge**: `GameCanvas` keeps the latest callbacks in `callbacksRef` and exposes a `stableForwarders` ref whose identity never changes — the mount effect captures forwarders once, so React re-renders never re-mount the Pixi session.
- **Marked building**: the hovered building or structure has a white line round its silhouette, and the one whose info is open a yellow one (`BuildingOutline`). `PixiApp` keeps the two tiles and looks up in every frame what stands on them, so a mark follows growth, a merge and a new draw order. The line is the picking silhouette drawn a little thicker, a quarter step behind the building, so only its rim shows, and what stands in front covers it. It takes over the scale of a building that rises. Until that building hides what is behind it, the line goes round what is seen instead (`Construction.standIn`): the old building, both of two that merge, or the ground of a new one. When a mark goes to another building, Pixi collects the building layer again, like when a building comes or goes: about 10 ms in the largest saved city. Ground, roads, empty zones and parks have the tile mark of `SelectionRenderer`.
- **Outlines**: `SelectionRenderer` draws one line round the hovered tile or the whole previewed area (`outlineLoops` in `areaOutline.ts`), a light line on a dark edge, because the grounds run from pale sand to dark water. `SelectionRenderer.test.ts` checks a contrast of 3 on every ground and data-view colour. In a preview the fill says what is allowed (tool colour), refused (red) or part of a road that a red tile refuses (grey); the outline is the same for all. After a refused click or drag the preview stays until the pointer is on another tile, and for a road also after a finger is lifted, until the next touch or tool. While a preview shows, the hover outline is hidden. The yellow outline marks the tile whose info is open, and goes with the panel. A filled yellow tile with a thicker outline is the place that `Show` went to (`setMarked`). Below zoom 1 the lines keep their width on the screen.
- **Reach**: with a water tower, service, park, central station, shop or industry zone in hand, and for such a building whose info is open, `ReachRenderer` tints what it reaches: the ground, with a line round it, and in the same colour the buildings that gain, because in a dense city hardly any ground shows. Pale blue is good, violet the harm of industry. Buildings and ground that have as much already from others of the kind keep their colours or get only a faint tint, so a second station shows at once whether it adds anything. For shops and industry only homes and land zoned for them count. `game/core/reach.ts` works it out with the functions of the simulation (`propagateServiceCoverage`, `propagateThroughRoadNetwork`, `amenityScore`, `isDowntown`, `workplaceScores`), once for the building alone and once for all others; there is no second formula, and `game/engine/reach.test.ts` compares it with what the maps say after the real click. `plannedReach` answers for the plan under the pointer, also where a building is refused, because the player still looks for its place. It runs with the plan, so once per tile the pointer enters and once per tick, and costs 1 to 5 ms in the biggest city. Data views hide it: a tint would change their colours.
- **Slope geometry**: `tileCornerHeights(terrain, x, y)` is the single source of truth for the four diamond corner heights; `projectTileCornerScreen(tile, corner, cornerHeight)` in `IsoTransform.ts` is the single source of truth for screen projection. `computeTerrainZIndex(renderHeight, x, y)` lives in `game/render/terrain/terrainZIndex.ts` as a pure helper used by both `DiamondTileVisual` (mount zIndex) and `screenToTileWithTerrain` (same-band tie-break). `DiamondTileVisual` uses corner heights for top fill + per-triangle shading; `screenToTileWithTerrain` uses them for the picking hit-test over a `MAX_ELEVATION`-row neighborhood scan. `polygonContains` uses inclusive boundary semantics. `SelectionRenderer` uses corner heights for hover/select/drag-preview outlines. All five callers read from the same helpers.
- **Lighting model**: `lighting.ts` holds two lights. `faceBrightness(normal)` shades slopes: exactly 1 on flat ground, more on a slope that faces `SLOPE_LIGHT` and less on one that faces away, by `SLOPE_CONTRAST` and between `DARKEST` and `BRIGHTEST`. `SLOPE_LIGHT` comes from an eighth of a half turn south of west, so that none of the eight directions a one-step slope or corner can face is as bright as flat ground. Ground that falls to the north-west is the exception: away from the viewer it is a strip a few pixels high, so it is always darker than flat, like a crease, although the light reaches it. `diamondShading.test.ts` checks a difference of 6% for all of them on every ground and empty zone. A Pixi tint can only darken, so `faceTexture.ts` keeps a copy of each ground texture at `BRIGHTEST` (`getSunlitTexture`), and lit slopes tint that one. `DiamondTileVisual` lifts each triangle's three corners to tile/world space `(x, y, h * LIGHTING_Z_SCALE)`, takes `upwardTriangleNormal` (scoped to terrain top triangles; vertical walls would need a different helper), and shades via `faceBrightness`. Building drop-shadow direction is derived from `LIGHT_DIR_WORLD` (world pure-west and above, which iso-projects to screen ~10 o'clock) via `shadowOffsetScreen(z)` (length scaled by `SHADOW_LENGTH_SCALE` for a stylized look). Building walls use neither: they have fixed factors, 0.74 left and 1.0 right, in `buildingKit.ts`.

### Panels over the Map

`CityScreen` lays one flex column over the canvas: `TopBar`, a middle row (goal card, and one side panel at a time), the strip about the tool in hand, the toolbar and the footer. They are siblings in that column, so they cannot overlap and need no fixed positions, estimated heights or z-index. The column lets the pointer through to the map and every panel takes it, so a click never builds on land hidden under a panel.

- **CSS only decides the layout**: React never reads the window size. `CityScreen` only stores on which side of the middle row the player clicked, so tile info opens away from the tile. Write every threshold in rem (`sm:`, `lg:`, `min-[55rem]:`); Tailwind sorts px queries before its rem ones, so a px threshold would lose to a smaller `sm:`.
- **Colours** are the `@theme` tokens in `app/globals.css`: green is chosen or fine, amber is missing (also a road), locked or too dear for now, red is losing money or refused.
- **Strip and bubble**: `GameSession` passes the `ActionPlan` of the hovered tile or drag to React (`onAction`) and plans it again after every tick, so price and lock stay true under a still mouse. `offRoad` in the plan is no refusal: the strip says in amber that no road touches the building there, and it can be placed all the same, because the road can follow. A click or drag that changes nothing sends its plan and the pointer's position (`onRefused`), or for a road that of the first tile that refuses it, which the bubble must not hide. `hold` (`game/tools/groundHold.ts`) says what keeps a tile from being levelled, because ground under roads, zones and buildings never moves, and the way out, which is a bulldozer only where one click with Raise or Lower does not already make the tile fit for a road; Road and Level take their words from the same one, and its test does what it says on real hills until a road fits. The session clears the plan after a change, because a new one on the same tile would at once refuse to build over what now stands there.
- **Tile info**: `inspectTile` reads a tile when Select clicks it, and `CityScreen` reads the same tile again in every `onTickUpdate` while the panel is open. `growthBlockers` repeats the growth gates of `World.tick` as a list of reasons, so change it with them; its test plays a town and checks that no building with a blocker grows and none without one waits forever. A fully grown building shows its services and land value without a check or cross, because no step of it needs them any more. A building without power says that first, whatever else is in its way and also when fully grown, because it costs tax as well. Where land value is what is missing, the hint names the one cure that is enough by itself: less traffic, industry further away, or for a home a shop beside the top tile of its lot (`WORKPLACE_EFFECT_BESIDE`; the anchor, from which land value is measured), in this order; else a park or better cover. Industry that goes away can send more traffic past the home; if that costs too much, the hint names traffic next. What shops add and industry takes is rounded to the nearest percent, not down like land value, because a full step stored as a 32-bit float is just below its percent. Open land shows the value it would have for homes, because on land zoned for shops or industry neither counts. The building's own tax and upkeep are the last two rows, because income that falls while the city grows taller would otherwise look like a bug.
- **A new tier**: `onMilestone` starts two things in `CityScreen` that end on their own. The message takes the place of the goal for 20 s or until Dismiss, but a red notice stays above it (`besideMessage`), because a blackout cannot wait. On a phone `Show` in that notice also dismisses the message, which would cover the place. The toolbar buttons of the unlocked buildings (`toolsUnlockedAt`), or on a narrow window that of their group, pulse for 10 s or until the tool is taken in hand. Both motions are `--animate-*` tokens used under `motion-safe:`; without them the green border of the buttons remains.
- **Tool pictures**: `toolMiniatures.ts` draws them with the `BuildingKit` of the real buildings, on one tile and with few, large details. When a building's recipe changes its look, change its miniature too.
- **Gestures**: `PointerHandler` tracks every pointer that is down and holds one gesture: `draw` (road, zones, parks, terrain, Bulldoze), `pan` (Select and the other placed buildings) or `pinch`. A press that travels under 8 px is a click on the tile it began on, also when the pointer ends on the next one, which is then outlined on release; there is no `click` listener. A second finger turns any gesture into a pinch, and nothing builds until all fingers are up. Choosing another tool drops what is pressed or drawn: its outline goes and its release builds nothing. Edge panning ignores fingers and rests while a gesture moves the map; each of its steps picks again under the still pointer (`followMap`), so the outline and the end of a drawing stay there. The column of panels has `touch-action: none`, so the browser never scrolls or zooms the page; scrolling panel bodies allow `pan-y`.
- **Focus**: `mousedown` on a button is prevented, so a mouse click leaves no focus behind and Space goes on pausing. A button reached with Tab gets Space itself.

### React StrictMode Safety

- **Idempotent initialization**: `PixiApp.init()` can be called multiple times safely
- **Effect cleanup + disposal flag**: the mount effect's cleanup clears `sessionRef.current` and disposes the session; `GameSession` checks a `disposed` flag so an in-flight `pixiApp.init()` that resolves *after* StrictMode unmount is discarded cleanly
- **Ref guards**: prevent duplicate session creation within a single mounted effect path
- **Proper cleanup**: All PixiJS resources destroyed on unmount
- **No memory leaks**: Verified with hot reload testing
