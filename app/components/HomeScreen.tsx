'use client';

/**
 * Home screen: continue, new game and load game. Shown instead of the game, never over it.
 * It reads and writes cities only through worldStore.
 */

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { MapPicture } from './MapPicture';
import { StatusBar } from './StatusBar';
import { citySummary } from '@/app/hooks/citySummary';
import { formatSeed, parseSeed, randomSeed } from '@/game/core/seed';
import { MAX_CITIES, deleteCity, listCities, newCity, openCity } from '@/game/core/worldStore';
import type { SavedCity } from '@/game/core/worldStore';
import { cityPicture, seedPicture } from '@/game/render/mapPicture';

const BUTTON =
  'cursor-pointer rounded border-2 border-transparent bg-[rgb(60,60,60)] px-4 py-2 text-left hover:bg-[rgb(80,80,80)] disabled:cursor-default disabled:opacity-50 aria-disabled:cursor-default aria-disabled:opacity-50';
const PRIMARY = `${BUTTON} !bg-[rgb(50,110,42)] font-bold hover:!bg-[rgb(60,130,50)]`;

export function HomeScreen({ onPlay }: { onPlay: () => void }) {
  // Storage cannot be read while the page is prerendered, so the menu waits for the browser.
  const inBrowser = useSyncExternalStore(() => () => {}, () => true, () => false);
  return (
    // Scroll padding: Tab must not leave the focused button under the status bar.
    <div className="fixed inset-0 scroll-pb-10 overflow-y-auto bg-[#1a1a1a] font-mono text-[14px] leading-normal text-white">
      {/* From the top, not centred: the heading must not move when the menu appears or the view changes. */}
      <main className="mx-auto flex min-h-full w-full max-w-[680px] flex-col gap-4 bg-[#1a1a1a]/80 px-4 pt-[10vh] pb-12">
        <div>
          <h1 className="text-[32px] font-bold">Cimulity</h1>
          <p className="opacity-80">Draw roads, zone land, and watch people move in.</p>
        </div>
        {inBrowser && <Menu onPlay={onPlay} />}
      </main>
      <StatusBar />
    </div>
  );
}

function Menu({ onPlay }: { onPlay: () => void }) {
  const [cities, setCities] = useState(listCities);
  const [requested, setRequested] = useState<'menu' | 'new' | 'load'>('menu');
  const [seedText, setSeedText] = useState(() => formatSeed(randomSeed()));
  const [message, setMessage] = useState('');
  const headingRef = useRef<HTMLHeadingElement>(null);
  const primaryRef = useRef<HTMLButtonElement>(null);

  const hasCities = cities !== null && cities.length > 0;
  // With nothing to continue or load, the menu would be a single button. Show what it leads to instead.
  const view = requested === 'menu' && !hasCities ? 'new' : requested;

  const latest = cities?.find((city) => city.world !== null);
  const canContinue = latest !== undefined;
  // The control that had focus is gone after every change of view, after leaving a city, and when Continue turns out to be damaged.
  useEffect(() => {
    (view === 'load' ? headingRef : primaryRef).current?.focus();
  }, [view, canContinue]);

  const show = (next: typeof requested) => {
    setMessage('');
    setCities(listCities()); // Another tab may have added or removed a city.
    setRequested(next);
  };

  const load = (city: number) => {
    if (openCity(city)) return onPlay();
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
    // With storage blocked the notice below already says it.
    if (newCity(seed) || cities === null || window.confirm("This city cannot be saved: the browser's storage is full or blocked. Play anyway?")) {
      onPlay();
    }
  };

  const seed = parseSeed(seedText);
  const seedMap = useMemo(() => (seed === null ? null : seedPicture(seed)), [seed]);
  const latestMap = useMemo(() => (latest?.world ? cityPicture(latest.world) : null), [latest]);
  const backdrop = view === 'new' ? seedMap : latestMap ?? seedMap;
  const full = cities !== null && cities.length >= MAX_CITIES;

  return (
    <div
      className="flex flex-col gap-4"
      // Every view focuses its main button, so a held Enter would press one after another.
      onKeyDown={(e) => { if (e.key === 'Enter' && e.repeat) e.preventDefault(); }}
    >
      {backdrop && <Backdrop rgba={backdrop} />}
      {view === 'menu' && (
        <>
          {latest && (
            <button ref={primaryRef} className={`${PRIMARY} flex flex-wrap items-center gap-4`} onClick={() => load(latest.number)}>
              <span className="rounded bg-black/40 p-2"><CityPicture city={latest} width={160} /></span>
              <span className="min-w-0 flex-1 basis-[240px] font-normal">
                <strong className="block text-[18px]">Continue</strong>
                <CityText city={latest} />
              </span>
            </button>
          )}
          <button
            ref={latest ? undefined : primaryRef}
            className={latest ? BUTTON : PRIMARY}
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
          {full && <p id="full-note" className="opacity-80">All {MAX_CITIES} city places are in use. Delete a city under Load Game to start a new one.</p>}
          <button className={BUTTON} onClick={() => show('load')}>Load Game ({cities?.length})</button>
          {cities?.some((city) => city.world === null) && <p className="text-[#ff8a80]">A saved city is damaged and cannot be loaded. See Load Game.</p>}
        </>
      )}
      {view === 'new' && (
        <NewGame startRef={primaryRef} seedText={seedText} onSeedText={setSeedText} seed={seed} rgba={seedMap} onStart={start} onBack={hasCities ? () => show('menu') : undefined} />
      )}
      {view === 'load' && (
        <div>
          <h2 ref={headingRef} tabIndex={-1} className="text-[20px] font-bold">Load Game</h2>
          <p className="opacity-80">{hasCities ? 'Cities are saved in this browser only.' : 'No saved cities.'}</p>
        </div>
      )}
      {/* Above the list, next to the heading that gets the focus: below it, a phone would not show it. The margin takes back the gap while it is empty. */}
      <p role="status" className="empty:-mt-4">{message}</p>
      {view === 'load' && (
        <>
          {hasCities && (
            <ul className="flex flex-col gap-2">
              {cities.map((city) => (
                <li key={city.number} className="flex flex-wrap items-center gap-3 rounded bg-black/40 px-3 py-2">
                  <CityPicture city={city} width={112} />
                  <span className="min-w-0 flex-1 basis-[240px]"><CityText city={city} /></span>
                  <span className="flex gap-2">
                    {city.world && <button className={BUTTON} aria-label={`Load City ${city.number}`} onClick={() => load(city.number)}>Load</button>}
                    <button className={BUTTON} aria-label={`Delete City ${city.number}`} onClick={() => remove(city)}>Delete</button>
                  </span>
                </li>
              ))}
            </ul>
          )}
          <button className={`${BUTTON} self-start`} onClick={() => show('menu')}>Back</button>
        </>
      )}
      {cities === null && <p className="text-[#ff8a80]">This browser is blocking storage for this site, so a city lasts only until you leave it.</p>}
    </div>
  );
}

function NewGame({ startRef, seedText, onSeedText, seed, rgba, onStart, onBack }: {
  startRef: React.RefObject<HTMLButtonElement | null>;
  seedText: string;
  onSeedText: (text: string) => void;
  /** What `seedText` stands for, and its map; null while the field is empty. */
  seed: number | null;
  rgba: Uint8ClampedArray<ArrayBuffer> | null;
  onStart: (seed: number) => void;
  /** Absent when there is no menu to go back to. */
  onBack?: () => void;
}) {
  return (
    <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); if (seed !== null) onStart(seed); }}>
      <h2 className="text-[20px] font-bold">New Game</h2>
      <div className="flex aspect-[2/1] w-full max-w-[400px] items-center justify-center self-center">
        {rgba ? <MapPicture rgba={rgba} /> : <span className="opacity-80">Type a seed, or press Random Map.</span>}
      </div>
      <div className="flex flex-wrap gap-2">
        <button ref={startRef} type="submit" className={`${PRIMARY} px-8`} disabled={seed === null}>Start</button>
        <button type="button" className={BUTTON} onClick={() => onSeedText(formatSeed(randomSeed()))}>Random Map</button>
        {onBack && <button type="button" className={BUTTON} onClick={onBack}>Back</button>}
      </div>
      <div>
        <label htmlFor="seed" className="block">Seed</label>
        <input
          id="seed"
          className="w-full rounded border-2 border-[rgb(120,120,120)] bg-black/40 px-3 py-2 text-[16px]"
          value={seedText}
          maxLength={40}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          aria-describedby="seed-help"
          onChange={(e) => onSeedText(e.target.value)}
        />
        <p id="seed-help" className="mt-1 text-pretty opacity-80">The same seed always makes the same map. Type any word, or a code from a friend.</p>
      </div>
    </form>
  );
}

/** The map the screen is about, large enough that the diamond covers the whole window. The column's own shade keeps the text on top of it readable. */
function Backdrop({ rgba }: { rgba: Uint8ClampedArray<ArrayBuffer> }) {
  return (
    <div aria-hidden className="fixed inset-0 -z-10 flex items-center justify-center overflow-hidden">
      <div className="w-[calc(100vw+200vh)] shrink-0 opacity-60"><MapPicture rgba={rgba} /></div>
    </div>
  );
}

function CityPicture({ city, width }: { city: SavedCity; width: number }) {
  const rgba = useMemo(() => (city.world ? cityPicture(city.world) : null), [city]);
  return rgba && <div className="max-w-full shrink-0" style={{ width }}><MapPicture rgba={rgba} /></div>;
}

function CityText({ city }: { city: SavedCity }) {
  const { title, stats, origin } = citySummary(city);
  return (
    <>
      <strong className="block">{title}</strong>
      <span className="block">{stats}</span>
      {origin && <span className="block opacity-80">{origin}</span>}
    </>
  );
}
