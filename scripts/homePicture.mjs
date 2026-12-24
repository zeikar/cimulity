/**
 * Draws the city on the home screen, with the game itself, and writes both pictures into public/home/.
 *
 *   npm run dev
 *   node scripts/homePicture.mjs http://localhost:3000
 *
 * Needs Node 22 or later (for WebSocket), Google Chrome (or CHROME=<path>) and ImageMagick with AVIF. The city is laid out
 * here, not played, so a change of the balance cannot spoil the picture. It opens in a fresh browser profile, so no saved
 * city is touched.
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
const PICTURES = [
  { file: 'city.avif', crop: '2200x1800+680+0', width: 2200, quality: 46 },
  // Downtown alone, for the band above the title on a phone, from the top of the view, where the tallest tower ends.
  { file: 'city-phone.avif', crop: '1880x1220+1000+0', width: 1400, quality: 50 },
];

/** From and to, both included. */
const ROADS = [
  { x: [23, 23], y: [14, 34] }, { x: [28, 28], y: [14, 34] }, { x: [33, 33], y: [9, 34] }, { x: [38, 38], y: [9, 34] },
  { x: [43, 43], y: [14, 34] }, { x: [48, 48], y: [14, 29] },
  { x: [23, 53], y: [14, 14] }, { x: [18, 53], y: [19, 19] }, { x: [18, 53], y: [24, 24] }, { x: [18, 53], y: [29, 29] }, { x: [23, 43], y: [34, 34] },
];

/** [type, x, y, width, depth, side of the street, level, density]. As in play, only level 5 is denser than 0. */
const LOTS = [
  // Downtown
  ['commercial', 29, 20, 4, 4, 'S', 5, 2],
  ['commercial', 34, 20, 2, 2, 'N', 5, 2],
  ['commercial', 36, 20, 2, 2, 'N', 5, 1],
  ['commercial', 34, 22, 2, 2, 'S', 5, 1],
  ['commercial', 36, 22, 2, 2, 'S', 5, 2],
  ['commercial', 29, 25, 2, 2, 'N', 5, 1],
  ['commercial', 31, 25, 2, 2, 'N', 5, 2],
  ['commercial', 34, 25, 2, 2, 'N', 5, 1],
  ['commercial', 36, 25, 1, 2, 'N', 4, 0],
  ['commercial', 37, 25, 1, 2, 'N', 5, 0],
  ['commercial', 34, 27, 1, 2, 'S', 3, 0],
  ['commercial', 35, 27, 1, 2, 'S', 2, 0],
  ['commercial', 36, 27, 2, 2, 'S', 3, 0],
  ['commercial', 39, 20, 2, 2, 'N', 5, 1],
  ['commercial', 41, 20, 2, 2, 'N', 5, 1],
  // Flats
  ['residential', 29, 15, 4, 4, 'S', 5, 2],
  ['residential', 24, 20, 2, 4, 'S', 5, 2],
  ['residential', 26, 20, 2, 2, 'N', 5, 1],
  ['residential', 26, 22, 2, 2, 'S', 5, 1],
  ['residential', 34, 15, 2, 4, 'S', 5, 2],
  ['residential', 36, 15, 2, 2, 'N', 5, 1],
  ['residential', 36, 17, 2, 2, 'S', 5, 1],
  ['residential', 29, 27, 2, 2, 'S', 5, 1],
  ['residential', 31, 27, 1, 2, 'S', 5, 1],
  ['residential', 32, 27, 1, 2, 'S', 5, 1],
  // Houses
  ...houses(19, 20, 'N', [3, 3, 2, 3]),
  ...houses(19, 22, 'S', [3, 2, 3, 4]),
  ...houses(19, 25, 'N', [3, 2, 3, 3]),
  ...houses(19, 27, 'S', [2, 3, 2, 3]),
  ...houses(24, 15, 'N', [3, 4, 3, 4]),
  ...houses(24, 17, 'S', [4, 3, 4, 4]),
  ...houses(24, 25, 'N', [4, 3, 4, 3]),
  ...houses(24, 27, 'S', [3, 4, 3, 4]),
  ...houses(24, 30, 'N', [3, 2, 4, 3]),
  ...houses(24, 32, 'S', [2, 3, 3, 4]),
  ...houses(29, 30, 'N', [4, 5, 4, 4]),
  ...houses(29, 32, 'S', [3, 4, 3, 3]),
  ...houses(34, 12, 'S', [3, 4, 2, 3]),
  ...houses(34, 30, 'N', [5, 4, 4, 5]),
  ...houses(34, 32, 'S', [4, 3, 4, 3]),
  ...houses(39, 15, 'N', [3, 4, 3, 4]),
  ...houses(39, 17, 'S', [4, 3, 4, 3]),
  ...houses(39, 30, 'N', [4, 3, 4, 3]),
  ...houses(44, 30, 'N', [3, 4, 2, 3]),
  // Factories
  ['industrial', 44, 15, 4, 4, 'S', 5, 1],
  ['industrial', 44, 20, 2, 2, 'N', 5, 1],
  ['industrial', 46, 20, 2, 2, 'N', 5, 0],
  ['industrial', 44, 22, 4, 2, 'S', 5, 1],
  ['industrial', 49, 20, 4, 4, 'S', 5, 2],
  ['industrial', 49, 25, 2, 2, 'N', 4, 0],
  ['industrial', 51, 25, 2, 2, 'N', 5, 1],
  ['industrial', 49, 27, 1, 2, 'S', 3, 0],
  ['industrial', 50, 27, 1, 2, 'S', 4, 0],
  ['industrial', 51, 27, 2, 2, 'S', 3, 0],
];

const STRUCTURES = [
  ['central_station', 41, 27], ['school', 39, 25], ['hospital', 39, 22], ['fire_station', 41, 22], ['police_station', 44, 27],
  ['power_plant', 46, 25], ['water_tower', 44, 25], ['water_tower', 28, 35],
  ['park', 41, 25], ['park', 42, 25], ['park', 41, 26], ['park', 42, 26], ['park', 39, 27], ['park', 40, 27], ['park', 39, 28], ['park', 40, 28],
  ['park', 39, 32], ['park', 40, 32], ['park', 41, 32], ['park', 42, 32], ['park', 39, 33], ['park', 40, 33], ['park', 41, 33], ['park', 42, 33],
];

function houses(x, y, side, levels) {
  return levels.map((level, i) => ['residential', x + i, y, 1, 2, side, level, 0]);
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
  const cells = (x, y, w, h) => Array.from({ length: w * h }, (_, i) => ({ x: x + (i % w), y: y + Math.floor(i / w) }));
  for (const { x: [x0, x1], y: [y0, y1] } of ROADS) {
    for (const cell of cells(x0, y0, x1 - x0 + 1, y1 - y0 + 1)) tiles.push({ ...cell, type: 'road' });
  }
  const buildings = LOTS.map(([type, x, y, w, h, frontage, level, density], i) => {
    const footprint = cells(x, y, w, h);
    for (const cell of footprint) tiles.push({ ...cell, type: `zone_${type}`, level });
    return { id: i + 1, type, footprint, anchor: { x, y }, level, density, frontage };
  });
  const structures = STRUCTURES.map(([type, x, y]) => {
    const size = type === 'park' || type === 'water_tower' ? 1 : 2;
    return { type, anchor: { x, y }, footprint: cells(x, y, size, size) };
  });
  const vertexHeights = cells(0, 0, 65, 65).map(({ x, y }) => ({ vx: x, vy: y, height: heightAt(x, y) }));
  return { spec: { tiles, buildings, vertexHeights }, structures };
}

/** Runs in the page. */
async function build({ spec, structures }, camera) {
  const { world, dev } = window.__cimulity;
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
  await new Promise((done) => setTimeout(done, 12000)); // Until the cars have spread over the streets.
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
  await run(build, scene(), CAMERA);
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
