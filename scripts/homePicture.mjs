/**
 * Draws the city on the home screen, with the game itself, and writes both pictures into public/home/.
 *
 *   npm run dev
 *   node scripts/homePicture.mjs http://localhost:3000
 *
 * Needs Node 22 or later (for WebSocket), Google Chrome (or CHROME=<path>) and ImageMagick with AVIF. The city is laid out
 * here, not played, so a change of the balance cannot spoil the picture. It opens in a fresh browser profile, so no saved
 * city is touched. The pictures have to be taken in the first minute of play: until then the weather is fair.
 */

import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
/** In CSS px, at zoom 1. */
const SIZE = { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false };
/** The tile in the middle. */
const CAMERA = { x: 30.25, y: 27.75 };
/** Of play, until the cars have spread over the streets. */
const PLAYED = 11;
/** Minutes for that on the slowest machine. */
const PATIENCE = 10;
const PICTURES = [
  { file: 'city.avif', crop: '2200x1800+680+0', width: 2200, quality: 42 },
  // Downtown alone, for the band above the title on a phone, from the top of the view, where the tallest tower ends.
  { file: 'city-phone.avif', crop: '1880x1220+1000+0', width: 1400, quality: 50 },
];

/** From and to, both included. */
const ROADS = [
  { x: [23, 23], y: [14, 34] }, { x: [28, 28], y: [14, 34] }, { x: [33, 33], y: [9, 34] }, { x: [38, 38], y: [9, 34] },
  { x: [43, 43], y: [14, 34] }, { x: [48, 48], y: [14, 29] },
  { x: [23, 53], y: [14, 14] }, { x: [18, 53], y: [19, 19] }, { x: [18, 53], y: [24, 24] }, { x: [18, 53], y: [29, 29] }, { x: [23, 43], y: [34, 34] },
];

/**
 * Buildings that joined: [type, x, y, width, depth, side of the street, level, density]. They fill their lots. As in play,
 * they have at most 3 by 3 tiles, but for one skyscraper of 3 by 4, one tile along the street stops at density 1, and only
 * level 5 is denser than 0. The place in this list decides the colours, so do not sort it.
 */
const JOINED = [
  // Downtown
  ['commercial', 29, 20, 1, 2, 'W', 5, 1],
  ['commercial', 30, 21, 3, 3, 'S', 5, 2],
  ['commercial', 29, 22, 1, 2, 'W', 4, 0],
  ['commercial', 30, 20, 3, 1, 'N', 5, 1],
  ['commercial', 34, 20, 1, 2, 'W', 5, 1],
  ['commercial', 35, 20, 3, 4, 'E', 5, 2],
  ['commercial', 34, 22, 1, 2, 'W', 5, 1],
  ['commercial', 39, 20, 1, 2, 'W', 5, 1],
  ['commercial', 40, 21, 3, 3, 'S', 5, 2],
  ['commercial', 40, 20, 3, 1, 'N', 5, 1],
  ['commercial', 39, 22, 1, 2, 'W', 4, 0],
  ['commercial', 29, 25, 1, 2, 'W', 5, 1],
  ['commercial', 30, 25, 2, 2, 'N', 5, 2],
  ['commercial', 32, 25, 1, 2, 'E', 5, 1],
  // Flats
  ['residential', 29, 15, 2, 3, 'W', 5, 2],
  ['residential', 31, 15, 2, 1, 'N', 5, 1],
  ['residential', 31, 16, 2, 3, 'E', 5, 1],
  ['residential', 29, 18, 2, 1, 'S', 5, 1],
  ['residential', 24, 20, 2, 1, 'N', 5, 1],
  ['residential', 26, 20, 2, 3, 'E', 5, 2],
  ['residential', 24, 21, 2, 3, 'W', 5, 1],
  ['residential', 26, 23, 2, 1, 'S', 5, 2],
  ['residential', 34, 15, 2, 3, 'W', 5, 1],
  ['residential', 36, 15, 2, 1, 'N', 5, 1],
  ['residential', 36, 16, 2, 3, 'E', 5, 1],
  ['residential', 34, 18, 2, 1, 'S', 5, 1],
  // Factories
  ['industrial', 44, 15, 2, 3, 'W', 5, 1],
  ['industrial', 46, 15, 2, 1, 'N', 5, 0],
  ['industrial', 46, 16, 2, 3, 'E', 5, 2],
  ['industrial', 44, 18, 2, 1, 'S', 5, 1],
  ['industrial', 44, 20, 3, 2, 'N', 5, 1],
  ['industrial', 47, 20, 1, 2, 'E', 5, 0],
];

/** Zones of small buildings: [type, x, y, width, depth, levels in reading order]. Every tile beside a road has one, and the land behind is their yards. */
const SMALL = [
  ['residential', 19, 20, 4, 4, [3, 3, 2, 3, 4, 3, 3, 2, 3, 4]],
  ['residential', 19, 25, 4, 4, [3, 2, 3, 3, 3, 2, 2, 3, 2, 3]],
  ['residential', 24, 15, 4, 4, [3, 4, 3, 4, 3, 4, 4, 3, 4, 3, 4, 4]],
  ['residential', 24, 25, 4, 4, [4, 3, 4, 5, 3, 4, 4, 3, 3, 4, 3, 4]],
  ['residential', 24, 30, 4, 4, [3, 2, 4, 3, 3, 4, 2, 3, 2, 3, 3, 4]],
  ['residential', 29, 30, 4, 4, [4, 5, 4, 4, 3, 5, 4, 3, 3, 4, 3, 3]],
  ['residential', 34, 12, 4, 2, [3, 3, 3, 4, 2, 3]],
  ['residential', 34, 30, 4, 4, [5, 4, 4, 5, 4, 3, 3, 4, 4, 3, 4, 3]],
  ['residential', 39, 15, 4, 4, [3, 4, 3, 4, 4, 3, 3, 4, 4, 3, 4, 3]],
  ['residential', 39, 30, 4, 2, [4, 3, 4, 3, 3, 4]],
  ['residential', 44, 30, 4, 2, [3, 4, 2, 3, 3]],
  ['commercial', 34, 25, 4, 4, [5, 4, 5, 4, 4, 5, 3, 4, 3, 4, 3, 4]],
  ['industrial', 44, 22, 4, 2, [3, 5, 4, 3, 5, 4]],
  ['industrial', 49, 20, 4, 4, [5, 4, 4, 5, 4, 3, 4, 3, 5, 4]],
  ['industrial', 49, 25, 4, 4, [4, 5, 3, 4, 3, 4, 3, 4, 3, 4]],
];

const STRUCTURES = [
  ['central_station', 41, 27], ['school', 39, 25], ['hospital', 29, 27], ['fire_station', 31, 27], ['police_station', 44, 27],
  ['power_plant', 46, 25], ['water_tower', 44, 25], ['water_tower', 28, 35],
  ['park', 41, 25], ['park', 42, 25], ['park', 41, 26], ['park', 42, 26], ['park', 39, 27], ['park', 40, 27], ['park', 39, 28], ['park', 40, 28],
  ['park', 39, 32], ['park', 40, 32], ['park', 41, 32], ['park', 42, 32], ['park', 39, 33], ['park', 40, 33], ['park', 41, 33], ['park', 42, 33],
];

const isRoad = (x, y) => ROADS.some((road) => x >= road.x[0] && x <= road.x[1] && y >= road.y[0] && y <= road.y[1]);
/** [side, step to it]. A building at a corner faces the first of its two streets in this order, as in play. */
const SIDES = [['S', 0, 1], ['E', 1, 0], ['W', -1, 0], ['N', 0, -1]];

const cells = (x, y, w, h) => Array.from({ length: w * h }, (_, i) => ({ x: x + (i % w), y: y + Math.floor(i / w) }));

function smallBuildings([type, x0, y0, w, h, levels]) {
  const buildings = [];
  const behind = [];
  for (const { x, y } of cells(x0, y0, w, h)) {
    const side = SIDES.find(([, dx, dy]) => isRoad(x + dx, y + dy))?.[0];
    if (side) buildings.push({ type, footprint: [{ x, y }], built: { x, y, w: 1, h: 1 }, frontage: side, level: levels[buildings.length], density: 0 });
    else behind.push({ x, y });
  }
  if (buildings.length !== levels.length) throw new Error(`${x0}, ${y0} has ${buildings.length} buildings, not ${levels.length}`);
  // Of two streets equally near, the game gives the land to one. Here it is either, because a yard looks the same.
  for (const { x, y } of behind) {
    buildings.find(({ built, frontage, footprint }) => footprint.length === 1 && SIDES.some(([side, dx, dy]) => side === frontage && built.x === x + dx && built.y === y + dy)).footprint.push({ x, y });
  }
  return buildings;
}

/** A lake in front of the city and hills behind it. */
function heightAt(vx, vy) {
  const across = vx - vy;
  const down = vx + vy - 64;
  const shore = 14.5 + 2 * Math.sin(across / 6) + Math.sin(across / 2.3) + Math.max(0, across - 15);
  if (down > shore) return 0;
  // One level per two tiles at most: the game allows no steeper step.
  return 1 + Math.min(4, Math.floor(Math.max(0, 16 - vx, 8 - vy) / 2));
}

function scene() {
  const tiles = [];
  for (const { x: [x0, x1], y: [y0, y1] } of ROADS) {
    for (const cell of cells(x0, y0, x1 - x0 + 1, y1 - y0 + 1)) tiles.push({ ...cell, type: 'road' });
  }
  const joined = JOINED.map(([type, x, y, w, h, frontage, level, density]) => ({ type, footprint: cells(x, y, w, h), built: { x, y, w, h }, frontage, level, density }));
  const buildings = [...joined, ...SMALL.flatMap(smallBuildings)].map(({ built, ...building }, i) => {
    const { type, footprint } = building;
    for (const cell of footprint) tiles.push({ ...cell, type: `zone_${type}` });
    const anchor = { x: Math.min(...footprint.map((cell) => cell.x)), y: Math.min(...footprint.map((cell) => cell.y)) };
    return { id: i + 1, ...building, anchor, structureRect: built };
  });
  const structures = STRUCTURES.map(([type, x, y]) => {
    const size = type === 'park' || type === 'water_tower' ? 1 : 2;
    return { type, anchor: { x, y }, footprint: cells(x, y, size, size) };
  });
  const vertexHeights = cells(0, 0, 65, 65).map(({ x, y }) => ({ vx: x, vy: y, height: heightAt(x, y) }));
  return { spec: { tiles, buildings, vertexHeights }, structures };
}

/** Runs in the page. */
async function build({ spec, structures }, camera, seconds) {
  const { world, dev, pixiApp } = window.__cimulity;
  pixiApp.getYear().choose('summer', true); // A new city opens in spring,
  pixiApp.getClock().choose('day', true); // and in the light of the morning, which changes.
  world.tick = () => {}; // Cars and smoke move only while the game runs, but the city must stay as it is laid out.
  dev.resetFlat();
  world.setMilestone(3); // Everything is unlocked.
  const { buildingsAdded } = dev.seedScene(spec);
  if (buildingsAdded !== spec.buildings.length) throw new Error(`${spec.buildings.length - buildingsAdded} buildings were refused`);
  for (const structure of structures) {
    const { x, y } = structure.anchor;
    if (!world.getStructureMap().addStructure(structure)) throw new Error(`${structure.type} at ${x}, ${y} was refused`);
    for (const cell of structure.footprint) world.getMap().setTile(cell.x, cell.y, { ...cell, type: structure.type, level: 0 });
  }
  dev.seedScene({ clearExisting: false }); // Works out power, water, services and traffic again, now with the structures.
  dev.setCameraTile(camera.x, camera.y);
  const style = document.createElement('style');
  style.textContent = 'body * { visibility: hidden !important } canvas { visibility: visible !important } nextjs-portal { display: none !important }';
  document.head.append(style);
  // By the clock that cars and smoke move by: of a second, a slow machine plays only a part.
  const from = pixiApp.lifeRenderer.clock;
  while (!(pixiApp.lifeRenderer.clock - from >= seconds)) await new Promise((done) => setTimeout(done, 100));
}

const [url] = process.argv.slice(2);
if (!url) throw new Error('usage: node scripts/homePicture.mjs <address of the dev server>');

const temp = mkdtempSync(join(tmpdir(), 'home-picture-'));
const drawn = join(temp, 'drawn.png');
const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${join(temp, 'profile')}`, '--no-first-run', '--mute-audio', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
try {
  const browser = await new Promise((done, fail) => {
    chrome.on('error', fail);
    let text = '';
    chrome.stderr.on('data', (data) => {
      const found = (text += data).match(/ws:\/\/\S+/);
      if (found) done(new URL(found[0]));
    });
  });
  const pages = await (await fetch(`http://${browser.host}/json`)).json();
  const socket = new WebSocket(pages.find((page) => page.type === 'page').webSocketDebuggerUrl);
  await new Promise((done) => { socket.onopen = done; });
  let last = 0;
  const waiting = new Map();
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    waiting.get(message.id)?.(message);
  };
  const send = (method, params) => new Promise((done, fail) => {
    waiting.set(++last, ({ result, error }) => (error ? fail(new Error(error.message)) : done(result)));
    socket.send(JSON.stringify({ id: last, method, params }));
  });
  const run = async (code, ...args) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression: `(${code})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description);
    return result.value;
  };

  await send('Emulation.setDeviceMetricsOverride', SIZE);
  await send('Page.navigate', { url });
  // A first visit opens on New Game.
  const started = () => {
    if (window.__cimulity?.pixiApp?.getTileRenderer?.()) return true;
    document.querySelector('button[type=submit]')?.click();
    return false;
  };
  // The page may still be loading, and then there is nothing to run in.
  for (let tries = 0; !(await run(started).catch(() => false)); tries++) {
    if (tries > 200) throw new Error('The game did not start. Is this a development server?');
    await new Promise((done) => setTimeout(done, 250));
  }
  // The page may hang, so it cannot give up by itself.
  await Promise.race([run(build, scene(), CAMERA, PLAYED), new Promise((_, fail) => {
    setTimeout(() => fail(new Error(`The city did not play ${PLAYED} seconds in ${PATIENCE} minutes.`)), PATIENCE * 60_000).unref();
  })]);
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(drawn, Buffer.from(data, 'base64'));
  socket.close();
} finally {
  chrome.kill();
}

for (const { file, crop, width, quality } of PICTURES) {
  const out = fileURLToPath(new URL(`../public/home/${file}`, import.meta.url));
  execFileSync('magick', [drawn, '-crop', crop, '+repage', '-resize', String(width), '-strip', '-quality', String(quality), out]);
  console.log(file, Math.round(statSync(out).size / 1000), 'KB');
}
console.log('Without loss:', drawn);
