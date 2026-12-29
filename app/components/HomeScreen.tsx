'use client';

/**
 * Home screen: continue, new game and load game. Shown instead of the game, never over it.
 * It reads and writes cities only through worldStore.
 */

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { MapPicture } from './MapPicture';
import { StatusBar } from './StatusBar';
import { BUTTON, GO, ON } from './ui';
import { MAP_KIND_NAMES, MAP_SIZE_NAMES, MAP_SIZE_NOTES, citySummary } from '@/app/hooks/citySummary';
import { MAP_KINDS, type MapKind } from '@/game/core/mapKinds';
import { MAP_SIZES, type MapSize } from '@/game/core/mapSizes';
import { formatSeed, parseSeed, randomSeed } from '@/game/core/seed';
import { MAX_CITIES, deleteCity, listCities, newCity, openCity } from '@/game/core/worldStore';
import type { SavedCity } from '@/game/core/worldStore';
import { cityPicture, seedPicture } from '@/game/render/mapPicture';
import { preloadMap } from '@/game/render/preload';

const CITY_IMAGE = `${process.env.NEXT_PUBLIC_BASE_PATH ?? ''}/home/city`;

/** In sessionStorage for the one reload that goes on into the city opened last. */
const GO_ON = 'cimulity:go-on';

const LIST_BUTTON = `${BUTTON} px-4 py-2`;
const MENU_BUTTON = `${LIST_BUTTON} text-left roomy-beside:py-3 disabled:cursor-default disabled:opacity-50 aria-disabled:cursor-default aria-disabled:opacity-50`;
const PRIMARY = `${MENU_BUTTON} ${GO}`;

export function HomeScreen({ onPlay }: { onPlay: () => void }) {
  // Storage cannot be read while the page is prerendered, so the menu waits for the browser.
  const inBrowser = useSyncExternalStore(() => () => {}, () => true, () => false);
  /** The picture of the city is there, or does not come: the line is free. */
  const [idle, setIdle] = useState(false);
  return (
    <div className="fixed inset-0 flex flex-col bg-panel text-[14px] leading-normal roomy-beside:text-[16px]">
      {/* Not in the prerendered page: on a slow connection the picture would hold up the scripts, and with them the menu. */}
      <CityBackground load={inBrowser} onDone={() => setIdle(true)} />
      {/* In front of the picture over the whole window, so that its scroll bar is at the edge and the wheel works everywhere. */}
      <div className="relative min-h-0 flex-1 overflow-y-auto">
        {/* From the top, not centred: the heading must not move when the menu appears or the view changes. */}
        <main className="flex min-h-full flex-col gap-4 bg-linear-to-b from-transparent from-[22vh] to-panel to-[28vh] px-[max(1rem,calc(50%-340px))] pt-[28vh] pb-6 beside:w-[61%] beside:max-w-[664px] beside:border-r-2 beside:border-edge beside:bg-panel beside:bg-none beside:shadow-[4px_0_0_var(--color-rim)] beside:px-4 beside:pt-[10vh] roomy-beside:gap-6 roomy-beside:pt-[14vh]">
          <div>
            <h1 className="text-[32px] font-bold roomy-beside:text-[56px] roomy-beside:leading-tight">Cimulity</h1>
            <p className="text-dim roomy-beside:text-[18px]">Draw roads, zone land, and watch people move in.</p>
          </div>
          {inBrowser && <Menu idle={idle} onPlay={onPlay} />}
        </main>
      </div>
      <StatusBar />
    </div>
  );
}

function Menu({ idle, onPlay }: { idle: boolean; onPlay: () => void }) {
  const [cities, setCities] = useState(listCities);
  const [requested, setRequested] = useState<'menu' | 'new' | 'load'>('menu');
  const [seedText, setSeedText] = useState(() => formatSeed(randomSeed()));
  const [kind, setKind] = useState<MapKind>('lakes');
  const [size, setSize] = useState<MapSize>('normal');
  const [message, setMessage] = useState('');
  const headingRef = useRef<HTMLHeadingElement>(null);
  const primaryRef = useRef<HTMLButtonElement>(null);
  /** The bundler remembers this until a reload, so without one no city would start. */
  const scriptFailed = useRef(false);

  const hasCities = cities !== null && cities.length > 0;
  // With nothing to continue or load, the menu would be a single button. Show what it leads to instead.
  const view = requested === 'menu' && !hasCities ? 'new' : requested;

  const latest = cities?.find((city) => city.world !== null);
  const canContinue = latest !== undefined;
  const month = latest?.world?.getDate().month ?? null;
  useEffect(() => {
    // Starting a city asks for the pictures that are missing again.
    if (idle) preloadMap(month).catch((error) => { console.warn('[preload]', error); scriptFailed.current = true; });
  }, [idle, month]);
  useEffect(() => {
    if (!latest || sessionStorage.getItem(GO_ON) === null) return;
    sessionStorage.removeItem(GO_ON);
    if (openCity(latest.number)) onPlay();
  }, [latest, onPlay]);
  // The control that had focus is gone after every change of view, after leaving a city, and when Continue turns out to be damaged.
  useEffect(() => {
    (view === 'load' ? headingRef : primaryRef).current?.focus();
  }, [view, canContinue]);

  const show = (next: typeof requested) => {
    setMessage('');
    setCities(listCities()); // Another tab may have added or removed a city.
    setRequested(next);
  };

  /** Into the current city, which must be saved. */
  const enter = () => {
    if (!scriptFailed.current) return onPlay();
    sessionStorage.setItem(GO_ON, '1');
    location.reload();
  };

  const load = (city: number) => {
    if (openCity(city)) return enter();
    setCities(listCities());
    setMessage(`City ${city} could not be loaded.`);
    headingRef.current?.focus(); // Its Load button may be gone.
  };

  const remove = (city: SavedCity) => {
    if (!window.confirm(citySummary(city).deleteQuestion)) return;
    deleteCity(city.number);
    setCities(listCities());
    setMessage(`City ${city.number} deleted.`);
    headingRef.current?.focus();
  };

  const start = (seed: number) => {
    // Another tab may have taken the last place since the menu showed.
    if ((listCities()?.length ?? 0) >= MAX_CITIES) return show('menu');
    if (newCity(seed, kind, size)) return enter();
    // With storage blocked the notice above the button already says it.
    if (cities === null || window.confirm("This city cannot be saved: the browser's storage is full or blocked. Play anyway?")) {
      onPlay();
    }
  };

  const seed = parseSeed(seedText);
  const seedMap = useMemo(() => (seed === null ? null : seedPicture(seed, kind, size)), [seed, kind, size]);
  const full = cities !== null && cities.length >= MAX_CITIES;

  return (
    <div
      className="flex flex-col gap-4"
      // Every view focuses its main button, so a held Enter would press one after another.
      onKeyDown={(e) => { if (e.key === 'Enter' && e.repeat) e.preventDefault(); }}
    >
      {view === 'menu' && (
        <>
          {/* Above the buttons: below them a short phone would show it only after scrolling. */}
          {cities?.some((city) => city.world === null) && <p className="font-medium text-bad">A saved city is damaged or from a newer version: reload the page. See Load Game.</p>}
          {latest && (
            <button ref={primaryRef} className={`${PRIMARY} flex flex-wrap items-center gap-4`} onClick={() => load(latest.number)}>
              {/* In a low window with a narrow column small enough to keep the text at its side: below it, the text would push the other buttons out of view. */}
              {/* On a phone as wide as the card, where its height leaves room for the other buttons (the 360px: all but the picture). */}
              <span className="max-w-full rounded-lg bg-panel p-2 ring-[1.5px] ring-on-edge"><CityPicture city={latest} className="w-[160px] max-sm:w-[max(160px,(100svh-28vh-360px)*1.5)] beside:max-[45rem]:[@media(height<31rem)]:w-[100px] roomy-beside:w-[240px]" /></span>
              <span className="min-w-0 flex-1 basis-[170px] text-[14px] font-normal">
                <strong className="block text-[18px] roomy-beside:text-[24px]">Continue</strong>
                <CityText city={latest} />
              </span>
            </button>
          )}
          <button
            ref={latest ? undefined : primaryRef}
            className={latest ? MENU_BUTTON : PRIMARY}
            aria-disabled={full}
            aria-describedby={full ? 'full-note' : undefined}
            onClick={() => {
              if (full) return;
              setSeedText(formatSeed(randomSeed()));
              show('new');
            }}
          >
            New Game
          </button>
          {full && <p id="full-note" className="text-balance text-dim">All {MAX_CITIES} city places are in use. Delete a city under Load Game to start a new one.</p>}
          <button className={MENU_BUTTON} onClick={() => show('load')}>Load Game ({cities?.length})</button>
        </>
      )}
      {view === 'new' && (
        <NewGame blocked={cities === null} startRef={primaryRef} seedText={seedText} onSeedText={setSeedText} kind={kind} onKind={setKind} size={size} onSize={setSize} seed={seed} rgba={seedMap} onStart={start} onBack={hasCities ? () => show('menu') : undefined} />
      )}
      {view === 'load' && (
        <div>
          <h2 ref={headingRef} tabIndex={-1} className="text-[20px] font-bold">Load Game</h2>
          <p className="text-dim">{hasCities ? 'Cities are kept in this browser. Some browsers, Safari among them, delete them after a week without a visit.' : 'No saved cities.'}</p>
        </div>
      )}
      {/* Above the list, next to the heading that gets the focus: below it, a phone would not show it. The margin takes back the gap while it is empty. */}
      <p role="status" className="empty:-mt-4">{message}</p>
      {view === 'load' && (
        <>
          {hasCities && (
            <ul className="flex flex-col gap-2 text-[14px]">
              {cities.map((city) => (
                <li key={city.number} className="flex flex-wrap items-center gap-3 rounded-xl bg-well px-3 py-2">
                  <CityPicture city={city} className="w-[112px]" />
                  <span className="min-w-0 flex-1 basis-[150px]"><CityText city={city} /></span>
                  <span className="flex gap-2">
                    {city.world && <button className={LIST_BUTTON} aria-label={`Load City ${city.number}`} onClick={() => load(city.number)}>Load</button>}
                    <button className={LIST_BUTTON} aria-label={`Delete City ${city.number}`} onClick={() => remove(city)}>Delete</button>
                  </span>
                </li>
              ))}
            </ul>
          )}
          <button className={`${MENU_BUTTON} self-start`} onClick={() => show('menu')}>Back</button>
        </>
      )}
    </div>
  );
}

function NewGame({ blocked, startRef, seedText, onSeedText, kind, onKind, size, onSize, seed, rgba, onStart, onBack }: {
  /** The browser gives no storage, so the city cannot be saved. */
  blocked: boolean;
  startRef: React.RefObject<HTMLButtonElement | null>;
  seedText: string;
  onSeedText: (text: string) => void;
  kind: MapKind;
  onKind: (kind: MapKind) => void;
  size: MapSize;
  onSize: (size: MapSize) => void;
  /** What `seedText` stands for, and its map with that kind of land and size; null while the field is empty. */
  seed: number | null;
  rgba: Uint8ClampedArray<ArrayBuffer> | null;
  onStart: (seed: number) => void;
  /** Absent when there is no menu to go back to. */
  onBack?: () => void;
}) {
  return (
    <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); if (seed !== null) onStart(seed); }}>
      <h2 className="text-[20px] font-bold">New Game</h2>
      {/* Smaller in a low window, or the scroll to Start would hide what a choice of land changes. */}
      <div className="flex aspect-[2/1] w-full max-w-[400px] [@media(height<31rem)]:max-w-[260px] items-center justify-center self-center roomy-beside:max-w-[480px]">
        {rgba ? <MapPicture rgba={rgba} width={MAP_SIZES[size]} /> : <span className="text-dim">Type a seed, or press Random Map.</span>}
      </div>
      {/* In a low window side by side where they fit, for the same reason. */}
      <div className="flex w-full max-w-[400px] flex-wrap gap-x-2 gap-y-4 self-center roomy-beside:max-w-[480px] [@media(height<31rem)]:max-w-none">
        <div role="group" aria-label="Land" className="grid basis-full grid-cols-5 gap-1 [@media(height<31rem)]:grow-[5] [@media(height<31rem)]:basis-[238px]">
          {MAP_KINDS.map((choice) => (
            <button key={choice} type="button" aria-pressed={kind === choice} className={`${BUTTON} h-11 ${kind === choice ? ON : ''}`} onClick={() => onKind(choice)}>{MAP_KIND_NAMES[choice]}</button>
          ))}
        </div>
        <div role="group" aria-label="Map size" className="grid basis-full grid-cols-2 gap-1 [@media(height<31rem)]:grow-[2] [@media(height<31rem)]:basis-[106px]">
          {(Object.keys(MAP_SIZES) as MapSize[]).map((choice) => (
            <button key={choice} type="button" aria-pressed={size === choice} className={`${BUTTON} h-11 ${size === choice ? ON : ''}`} onClick={() => onSize(choice)}>{MAP_SIZE_NAMES[choice]}</button>
          ))}
          <p className="col-span-full text-center text-[12px] text-dim [@media(height<31rem)]:hidden">{MAP_SIZE_NOTES[size]}</p>
        </div>
      </div>
      {/* Next to Start: the focus scrolls Start into view, and anything further away may be out of sight in a small window. */}
      {blocked && <p className="font-medium text-bad">This browser is blocking storage for this site, so a city lasts only until you leave it.</p>}
      <div className="flex flex-wrap gap-2">
        <button ref={startRef} type="submit" className={`${PRIMARY} px-8`} disabled={seed === null}>Start</button>
        <button type="button" className={MENU_BUTTON} onClick={() => onSeedText(formatSeed(randomSeed()))}>Random Map</button>
        {onBack && <button type="button" className={MENU_BUTTON} onClick={onBack}>Back</button>}
      </div>
      <div>
        <label htmlFor="seed" className="block">Seed</label>
        <input
          id="seed"
          className="w-full rounded-lg border-2 border-edge bg-button px-3 py-2 text-[16px]"
          value={seedText}
          maxLength={40}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          aria-describedby="seed-help"
          onChange={(e) => onSeedText(e.target.value)}
        />
        <p id="seed-help" className="mt-1 text-pretty text-dim">The same seed, land and size always make the same map. Type any word, or a code from a friend.</p>
      </div>
    </form>
  );
}

/**
 * A city drawn by the game (scripts/homePicture.mjs), so that a visitor sees at once what can be built. It fills what the
 * text leaves free, and shows the colour of its grass until it is loaded.
 */
function CityBackground({ load, onDone }: { load: boolean; onDone: () => void }) {
  return (
    <div className="absolute top-0 right-0 h-[30vh] w-full bg-[#abcb5e] beside:h-full beside:w-[max(39%,calc(100%-664px))]">
      {load && (
        <picture>
          <source media="(width >= 40rem) and (min-aspect-ratio: 1/1)" srcSet={`${CITY_IMAGE}.avif`} />
          {/* Held near the top, so that a flat space cuts off streets, not the tops of the towers. */}
          <img
            src={`${CITY_IMAGE}-phone.avif`}
            alt=""
            className="size-full object-cover object-top beside:object-[82%_15%]"
            onLoad={onDone}
            onError={(e) => { e.currentTarget.hidden = true; onDone(); }} // Leaves the plain colour instead of the browser's broken-image icon.
          />
        </picture>
      )}
    </div>
  );
}

/** The city as it was left, or its map where there is no picture of it. */
function CityPicture({ city, className }: { city: SavedCity; className: string }) {
  const [damaged, setDamaged] = useState(false);
  const { picture, world } = city;
  const shown = damaged ? null : picture;
  const rgba = useMemo(() => (shown === null && world ? cityPicture(world) : null), [shown, world]);
  // eslint-disable-next-line @next/next/no-img-element -- The text of the picture is in the page already.
  if (shown !== null) return <img src={shown} alt="" className={`aspect-3/2 max-w-full shrink-0 rounded-lg object-cover ${className}`} onError={() => setDamaged(true)} />;
  return rgba && <div className={`max-w-full shrink-0 ${className}`}><MapPicture rgba={rgba} width={world!.getMap().getWidth()} /></div>;
}

function CityText({ city }: { city: SavedCity }) {
  const { title, stats, origin } = citySummary(city);
  return (
    <>
      <strong className="block">{title}</strong>
      <span className="block">{stats}</span>
      {origin && <span className="block">{origin}</span>}
    </>
  );
}
