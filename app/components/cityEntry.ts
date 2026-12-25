/**
 * A city has an entry of its own in the browser's history, so that Back leads from it to the menu and not off the site. The
 * menu always stands on the entry before it: page.tsx and useBack keep it so.
 */

import { useEffect, useEffectEvent } from 'react';

function onCityEntry(): boolean {
  return (history.state as { city?: boolean } | null)?.city === true;
}

/** For a city that starts. One that is played on from OtherTabScreen has its entry. */
export function addCityEntry(): void {
  if (!onCityEntry()) history.pushState({ city: true }, '');
}

/** For the menu: after its button, after a reload inside a city, and when Forward leads to a city that is not open any more. */
export function leaveCityEntry(): void {
  if (onCityEntry()) history.back();
}

/** `leave` does what the Menu button does when the player goes back. False if they stay after all. */
export function useBack(leave: () => boolean): void {
  const onPopState = useEffectEvent(() => {
    // Forward, not a new entry: after Back a browser skips entries that come without a click, and the next Back would leave the site.
    if (!onCityEntry() && !leave()) history.forward();
  });
  useEffect(() => {
    const listener = () => onPopState();
    window.addEventListener('popstate', listener);
    // A second Back can stop the way forward. The player then gets a new entry with the next click or key, which the browser does not skip.
    window.addEventListener('pointerup', addCityEntry, true);
    window.addEventListener('keydown', addCityEntry, true);
    return () => {
      window.removeEventListener('popstate', listener);
      window.removeEventListener('pointerup', addCityEntry, true);
      window.removeEventListener('keydown', addCityEntry, true);
    };
  }, []);
}
