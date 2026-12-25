import { useEffect, useEffectEvent } from 'react';

/** Of the slot for messages in GoalCard. Not of the whole card: after Dismiss the mouse rests on the goal, and may stay there. */
export const MESSAGE_ID = 'message';

const STEP_MS = 250;

/**
 * Calls `onDone` after `ms` in which the player could read or see something: the page in view, the game running and no mouse on
 * a message. Null waits for nothing, and any other `news` starts the time again.
 */
export function useReadingTime(news: unknown, ms: number, paused: boolean, onDone: () => void): void {
  const step = useEffectEvent((time: number): number => {
    // After a tap the browser keeps `:hover` there until the next one.
    const onMessage = window.matchMedia('(hover: hover)').matches && document.querySelector(`#${MESSAGE_ID}:hover`) !== null;
    if (paused || document.hidden || onMessage) return time;
    if (time + STEP_MS >= ms) onDone();
    return time + STEP_MS;
  });
  useEffect(() => {
    if (news === null) return;
    let time = 0;
    const timer = setInterval(() => { time = step(time); }, STEP_MS);
    return () => clearInterval(timer);
  }, [news]);
}
