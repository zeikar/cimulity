'use client';

import { useEffect, useState } from 'react';
import { CityScreen } from './components/CityScreen';
import { HomeScreen } from './components/HomeScreen';
import { OtherTabScreen } from './components/OtherTabScreen';
import { watchForOtherTab } from '@/game/core/worldStore';

/** Always one of these alone: with the game unmounted there is no simulation, autosave or shortcut behind the others. */
export default function Page() {
  const [screen, setScreen] = useState<'home' | 'city' | 'other-tab'>('home');
  useEffect(() => {
    if (screen === 'city') return watchForOtherTab(() => setScreen('other-tab'));
  }, [screen]);

  const play = () => setScreen('city');
  const menu = () => setScreen('home');
  if (screen === 'city') return <CityScreen onMenu={menu} />;
  if (screen === 'other-tab') return <OtherTabScreen onPlay={play} onMenu={menu} />;
  return <HomeScreen onPlay={play} />;
}
