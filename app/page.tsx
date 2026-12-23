'use client';

import { useState } from 'react';
import { CityScreen } from './components/CityScreen';
import { HomeScreen } from './components/HomeScreen';

/** One or the other, never both: with the game unmounted there is no simulation, autosave or shortcut behind the menu. */
export default function Page() {
  const [playing, setPlaying] = useState(false);
  return playing
    ? <CityScreen onMenu={() => setPlaying(false)} />
    : <HomeScreen onPlay={() => setPlaying(true)} />;
}
