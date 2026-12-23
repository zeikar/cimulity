/**
 * Keyboard input handler for tool shortcuts
 */

import { Tool } from '../tools/Tool';
import { TOOL_KEYS } from '../tools/toolKeys';

// Local type alias — input layer does not import core types.
type SpeedTier = 1 | 2 | 3;

export interface KeyboardCallbacks {
  onToolChange: (tool: Tool) => void;
  /** Called before Escape chooses Select. */
  onEscape?: () => void;
  onSpeedChange?: (tier: SpeedTier) => void;
  onPauseToggle?: () => void;
  onMuteToggle?: () => void;
}

const KEY_TO_TOOL: Record<string, Tool> = {
  ...Object.fromEntries(Object.values(Tool).map((tool) => [TOOL_KEYS[tool].toLowerCase(), tool])),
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

    // Normalize single-char keys so caps lock / shift don't break shortcuts; multi-char keys (Space, Escape) stay as-is.
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;

    // Order: pause → speed → mute → tool. 1/2/3 NEVER fall through to tool lookup because they were removed from KEY_TO_TOOL.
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

    const tool = KEY_TO_TOOL[key];
    if (tool) {
      event.preventDefault();
      if (key === 'Escape') this.callbacks.onEscape?.();
      this.callbacks.onToolChange(tool);
    }
  };

  detach(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
  }
}
