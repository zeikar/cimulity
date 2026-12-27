/**
 * Keyboard input handler for tool shortcuts
 */

import { Tool } from '../tools/Tool';
import { TOOL_KEYS } from '../tools/toolKeys';

// Local type alias — input layer does not import core types.
type SpeedTier = 1 | 2 | 3;

export interface KeyboardCallbacks {
  /** Of tools that share a key, the first. */
  onToolChange: (tool: Tool) => void;
  /** Called before Escape chooses Select. */
  onEscape?: () => void;
  onSpeedChange?: (tier: SpeedTier) => void;
  onPauseToggle?: () => void;
  onMuteToggle?: () => void;
  /** A quarter turn of the map, clockwise for 1. */
  onTurn?: (quarters: 1 | -1) => void;
  onLowToggle?: () => void;
  onDaytimeNext?: () => void;
}

const KEY_TO_TOOL: Record<string, Tool> = {
  ...Object.fromEntries(Object.values(Tool).reverse().map((tool) => [TOOL_KEYS[tool].toLowerCase(), tool])),
  Escape: Tool.SELECT,
};

/**
 * Speed-tier shortcuts. Mirrors `KEY_TO_TOOL` in shape so input lookups stay symmetric.
 * Plain `1 | 2 | 3` literals — input layer does not import core types.
 */
const KEY_TO_SPEED: Record<string, SpeedTier> = {
  '1': 1,
  '2': 2,
  '3': 3,
};

/** The titles name the signs that Shift types there. */
const KEY_TO_TURN: Record<string, 1 | -1> = { ',': -1, '<': -1, '.': 1, '>': 1 };

/** The shortcuts that are no letter and no digit, by the place of their key. */
const SIGNS: Record<string, string> = { Comma: ',', Period: '.' };

/**
 * The key as the shortcuts know it. A Korean or Russian layout types no Latin letter, so there the place
 * of the key counts. Only there: on QWERTZ, AZERTY or Dvorak the letter it types is the one the toolbar shows.
 */
function shortcutKey({ key, code }: KeyboardEvent): string {
  const typesNoLatin = key === 'Process' || /[^ -~]/.test(key); // 'Process' while an input method composes.
  const place = typesNoLatin ? /^(?:Key|Digit)(.)$/.exec(code)?.[1] ?? SIGNS[code] : undefined;
  const typed = place ?? key;
  // Caps lock and Shift must not break shortcuts; longer names (Escape) stay as they are.
  return typed.length === 1 ? typed.toLowerCase() : typed;
}

export class KeyboardHandler {
  private callbacks: KeyboardCallbacks;

  constructor(callbacks: KeyboardCallbacks) {
    this.callbacks = callbacks;
    this.attachListeners();
  }

  private attachListeners(): void {
    window.addEventListener('keydown', this.handleKeyDown);
  }

  private handleKeyDown = (event: KeyboardEvent): void => {
    // Ignore if typing in an input field
    if (
      event.target instanceof HTMLInputElement ||
      event.target instanceof HTMLTextAreaElement
    ) {
      return;
    }

    // Modifier combos (Ctrl/Cmd+W, Cmd+Q, Cmd+R, etc.) belong to the browser/OS, not the game.
    if (event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }

    const key = shortcutKey(event);

    // Order: pause → speed → mute → turn → low → time of day → tool. 1/2/3 NEVER fall through to tool lookup because they were removed from KEY_TO_TOOL.
    if (key === ' ') {
      // Space presses a focused button. A mouse click leaves no focus on the game's buttons, so this is a keyboard player.
      if (event.target instanceof Element && event.target.closest('button, a')) return;
      event.preventDefault();
      // Holding the key would leave the game paused or running by chance.
      if (!event.repeat) this.callbacks.onPauseToggle?.();
      return;
    }

    const speed = KEY_TO_SPEED[key];
    if (speed !== undefined) {
      event.preventDefault();
      this.callbacks.onSpeedChange?.(speed);
      return;
    }

    if (key === 'm') {
      event.preventDefault();
      // Holding the key would flip the sound on and off many times a second.
      if (!event.repeat) this.callbacks.onMuteToggle?.();
      return;
    }

    const quarters = KEY_TO_TURN[key];
    if (quarters !== undefined) {
      event.preventDefault();
      // Holding the key would spin the map faster than anyone can follow.
      if (!event.repeat) this.callbacks.onTurn?.(quarters);
      return;
    }

    if (key === 'x') {
      event.preventDefault();
      if (!event.repeat) this.callbacks.onLowToggle?.();
      return;
    }

    if (key === 'z') {
      event.preventDefault();
      if (!event.repeat) this.callbacks.onDaytimeNext?.();
      return;
    }

    const tool = KEY_TO_TOOL[key];
    if (tool) {
      event.preventDefault();
      if (key === 'Escape') this.callbacks.onEscape?.();
      // Holding the key of the plants would run through all of them.
      if (!event.repeat) this.callbacks.onToolChange(tool);
    }
  };

  detach(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
  }
}
