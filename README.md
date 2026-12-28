# Cimulity

[![Deploy](https://github.com/zeikar/cimulity/actions/workflows/deploy.yml/badge.svg)](https://github.com/zeikar/cimulity/actions/workflows/deploy.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
[![Built with HyperClaude](https://img.shields.io/badge/built%20with-HyperClaude-7c3aed)](http://zeikar.dev/hyperclaude/)

**A city builder that runs in your browser. Free, open source, nothing to install.**

### [▶ Play now](https://zeikar.dev/cimulity/)

![An isometric city in Cimulity with skyscrapers, homes, shops, factories and a central station](docs/screenshots/city-overview.png)

## What you can do

- **Zone and grow.** Lay roads, zone homes, shops and industry, and watch buildings go up, from cottages to skyscrapers.
- **Keep it running.** Power, water, police, fire, hospitals and schools decide how far a neighbourhood can grow.
- **Move people.** Workers commute over your roads and clog them. Bus stops, central stations, rail and a subway take them off the street.
- **Balance the books.** Set the tax, pay the upkeep, keep people happy.
- **Shape the land.** Raise, lower and level hills, shores and lakes.
- **Climb six tiers**, from Settlement to Megacity, unlock new buildings on the way, and earn two landmarks. There is no game over.

Day and night take turns over the city: the sun sets in gold and rose, windows and streets light up, and a district without power stays dark.

![The same city at night, with lit windows and streets](docs/screenshots/city-night.png)

Seasons take turns too, with blossom in spring and snow in winter, and the Data panel can hold the one you like.

![The same city in winter, with snow on the ground, roofs and trees](docs/screenshots/city-winter.png)

Start on lakes, a river, a coast, plains or hills, on a normal or a large map. Share the seed and both choices, and a friend starts on the same map. Up to six cities are saved in your browser.

## Controls

| | |
|---|---|
| Move the map | Arrow keys, the screen edges, or drag with Select |
| Zoom | Mouse wheel, pinch, or `+` and `-` |
| Turn the map | `,` and `.` |
| Build | Pick a tool, then click or drag |
| Low buildings, day or night | `X`, `Z` |
| Pause, speed | `Space`, `1` `2` `3` |

It also works by touch. All keys and the detailed rules are in the [game rules](docs/game-rules.md).

## Development

```bash
npm install
npm run dev     # http://localhost:3000
npm test
```

Built with Next.js, React, TypeScript, PixiJS and Tailwind CSS. All buildings are drawn in code. [docs/architecture.md](docs/architecture.md) explains how it fits together.

Ideas and bug reports are welcome in the [issues](https://github.com/zeikar/cimulity/issues).

## License

[MIT](LICENSE)
