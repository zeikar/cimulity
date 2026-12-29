'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { CityScreen } from './components/CityScreen';
import { HomeScreen } from './components/HomeScreen';
import { OtherTabScreen } from './components/OtherTabScreen';
import { addCityEntry, leaveCityEntry } from './components/cityEntry';
import type { Side } from '@/game/core/openLand';
import { hasUnsavedPlay, openNewLand, watchForOtherTab, watchUnsavedPlay } from '@/game/core/worldStore';

/** Always one of these alone: with the game unmounted there is no simulation, autosave or shortcut behind the others. */
export default function Page() {
  const [screen, setScreen] = useState<'home' | 'city' | 'closed' | 'other-tab'>('home');
  const [land, setLand] = useState<'opened' | 'failed' | null>(null);
  useEffect(() => {
    if (screen === 'city') return watchForOtherTab(() => setScreen('other-tab'));
    if (screen !== 'home') return;
    // With a timer, because in development React runs this twice, and two steps back leave the site.
    const timer = setTimeout(leaveCityEntry);
    window.addEventListener('popstate', leaveCityEntry);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('popstate', leaveCityEntry);
    };
  }, [screen]);

  const unsaved = useSyncExternalStore(watchUnsavedPlay, hasUnsavedPlay, () => false);
  // Not on the menu: whoever got there chose to lose it.
  const asks = unsaved && screen !== 'home';
  useEffect(() => {
    if (!asks) return;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [asks]);

  const play = () => {
    addCityEntry();
    setLand(null);
    setScreen('city');
  };
  const openLand = (side: Side) => {
    // At once, not with the next render: a game that is closed saves its city, which must not come after the larger one.
    flushSync(() => setScreen('closed'));
    setLand(openNewLand(side) ? 'opened' : 'failed');
    setScreen('city');
  };
  const menu = () => setScreen('home');
  if (screen === 'city') return <CityScreen land={land} onMenu={menu} onOpenLand={openLand} />;
  if (screen === 'closed') return null;
  if (screen === 'other-tab') return <OtherTabScreen onPlay={play} onMenu={menu} />;
  return <HomeScreen onPlay={play} />;
}
