import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { KeyboardHandler } from './KeyboardHandler';
import { isHarbour, isPowerPlant } from '../core/StructureMap';
import { Tool } from '../tools/Tool';
import { TOOL_KEYS } from '../tools/toolKeys';

// Local alias for the SpeedTier that KeyboardCallbacks uses internally (1|2|3).
type SpeedTier = 1 | 2 | 3;

// Minimal event shape KeyboardHandler reads — only the fields the production code touches.
type StubKeyEvent = { key: string; code?: string; target: unknown; preventDefault: () => void };
type StubListener = (e: StubKeyEvent) => void;

// Minimal listener registry, restored per-test.
let listeners: Array<StubListener>;
let onToolChange: Mock<(tool: Tool) => void>;
let onSpeedChange: Mock<(tier: SpeedTier) => void>;
let onPauseToggle: Mock<() => void>;

// Sentinel classes so `event.target instanceof HTMLInputElement` works without jsdom.
class FakeInputElement {}
class FakeTextAreaElement {}
/** Stands in for any element; `inside` is the tag its closest() finds. */
class FakeElement {
  constructor(private inside: string | null) {}
  closest(selector: string) {
    return this.inside !== null && selector.split(', ').includes(this.inside) ? this : null;
  }
}

beforeEach(() => {
  listeners = [];
  vi.stubGlobal('window', {
    addEventListener: (type: string, fn: StubListener) => {
      if (type === 'keydown') listeners.push(fn);
    },
    removeEventListener: (type: string, fn: StubListener) => {
      if (type === 'keydown') listeners = listeners.filter((l) => l !== fn);
    },
  });
  vi.stubGlobal('HTMLInputElement', FakeInputElement);
  vi.stubGlobal('HTMLTextAreaElement', FakeTextAreaElement);
  vi.stubGlobal('Element', FakeElement);
  onToolChange = vi.fn<(tool: Tool) => void>();
  onSpeedChange = vi.fn<(tier: SpeedTier) => void>();
  onPauseToggle = vi.fn<() => void>();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function fire(key: string, target: unknown = null, modifiers: { code?: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean; shiftKey?: boolean; repeat?: boolean } = {}) {
  const event = { key, target, preventDefault: vi.fn(), ...modifiers };
  for (const l of listeners) l(event);
  return event;
}

describe('KeyboardHandler', () => {
  it('Space triggers onPauseToggle (not onToolChange or onSpeedChange) and calls preventDefault', () => {
    new KeyboardHandler({ onToolChange, onSpeedChange, onPauseToggle });
    const event = fire(' ');
    expect(onPauseToggle).toHaveBeenCalledOnce();
    expect(onToolChange).not.toHaveBeenCalled();
    expect(onSpeedChange).not.toHaveBeenCalled();
    expect(event.preventDefault).toHaveBeenCalled();
  });

  it('toggles pause once while Space is held, and still keeps the browser from scrolling', () => {
    new KeyboardHandler({ onToolChange, onSpeedChange, onPauseToggle });
    fire(' ');
    expect(fire(' ', null, { repeat: true }).preventDefault).toHaveBeenCalled();
    expect(onPauseToggle).toHaveBeenCalledOnce();
  });

  it('turns the map with comma and period, by their place where the layout types no Latin letter, and never spins it', () => {
    const onTurn = vi.fn();
    new KeyboardHandler({ onToolChange, onSpeedChange, onPauseToggle, onTurn });
    for (const [key, modifiers] of [[',', {}], ['.', {}], ['<', { shiftKey: true }], ['>', { shiftKey: true }], ['\u044e', { code: 'Period' }], ['\u0431', { code: 'Comma' }]] as const) fire(key, null, modifiers);
    expect(onTurn.mock.calls.flat()).toEqual([-1, 1, -1, 1, 1, -1]);
    fire('.', null, { repeat: true });
    for (const modifier of ['ctrlKey', 'metaKey', 'altKey']) fire('.', null, { [modifier]: true });
    fire('.', new FakeInputElement());
    expect(onTurn).toHaveBeenCalledTimes(6);
    expect(onToolChange).not.toHaveBeenCalled();
  });

  it.each([['draws the buildings low', 'x', 'onLowToggle'], ['chooses the time of day', 'z', 'onDaytimeNext']] as const)('%s with %s, once while it is held', (_, key, callback) => {
    const toggle = vi.fn();
    new KeyboardHandler({ onToolChange, onSpeedChange, onPauseToggle, [callback]: toggle });
    fire(key);
    fire(key, null, { repeat: true });
    expect(toggle).toHaveBeenCalledOnce();
    expect(onToolChange).not.toHaveBeenCalled();
  });

  it('leaves Space to a focused button or link, which it presses', () => {
    new KeyboardHandler({ onToolChange, onSpeedChange, onPauseToggle });
    for (const tag of ['button', 'a']) expect(fire(' ', new FakeElement(tag)).preventDefault).not.toHaveBeenCalled();
    expect(onPauseToggle).not.toHaveBeenCalled();
    fire(' ', new FakeElement(null));
    expect(onPauseToggle).toHaveBeenCalledOnce();
  });

  it('Escape calls onEscape, then chooses Select; S only chooses Select', () => {
    const calls: string[] = [];
    new KeyboardHandler({ onToolChange: (tool) => calls.push(tool), onEscape: () => calls.push('escape') });
    fire('Escape');
    fire('s');
    expect(calls).toEqual(['escape', Tool.SELECT, Tool.SELECT]);
  });

  it('1 / 2 / 3 trigger onSpeedChange with correct tiers (not onToolChange) and call preventDefault', () => {
    new KeyboardHandler({ onToolChange, onSpeedChange, onPauseToggle });

    const e1 = fire('1');
    expect(onSpeedChange).toHaveBeenCalledWith(1);
    expect(onToolChange).not.toHaveBeenCalled();
    expect(e1.preventDefault).toHaveBeenCalled();

    onSpeedChange.mockClear();
    const e2 = fire('2');
    expect(onSpeedChange).toHaveBeenCalledWith(2);
    expect(e2.preventDefault).toHaveBeenCalled();

    onSpeedChange.mockClear();
    const e3 = fire('3');
    expect(onSpeedChange).toHaveBeenCalledWith(3);
    expect(e3.preventDefault).toHaveBeenCalled();
  });

  it('q / w / e trigger onToolChange with ZONE_RESIDENTIAL / COMMERCIAL / INDUSTRIAL and call preventDefault', () => {
    new KeyboardHandler({ onToolChange, onSpeedChange, onPauseToggle });

    const eq = fire('q');
    expect(onToolChange).toHaveBeenCalledWith(Tool.ZONE_RESIDENTIAL);
    expect(eq.preventDefault).toHaveBeenCalled();

    onToolChange.mockClear();
    const ew = fire('w');
    expect(onToolChange).toHaveBeenCalledWith(Tool.ZONE_COMMERCIAL);
    expect(ew.preventDefault).toHaveBeenCalled();

    onToolChange.mockClear();
    const ee = fire('e');
    expect(onToolChange).toHaveBeenCalledWith(Tool.ZONE_INDUSTRIAL);
    expect(ee.preventDefault).toHaveBeenCalled();
  });

  it('t / b / s / Escape / r / f / g / p / a / c / d / h / l / k trigger onToolChange with the correct tool each', () => {
    new KeyboardHandler({ onToolChange, onSpeedChange, onPauseToggle });

    const pairs: Array<[string, Tool]> = [
      ['t', Tool.ROAD],
      ['b', Tool.BULLDOZE],
      ['s', Tool.SELECT],
      ['Escape', Tool.SELECT],
      ['r', Tool.TERRAIN_UP],
      ['f', Tool.TERRAIN_DOWN],
      ['g', Tool.TERRAIN_LEVEL],
      ['p', Tool.POWER_PLANT],
      ['a', Tool.WATER_TOWER],
      ['c', Tool.POLICE_STATION],
      ['d', Tool.FIRE_STATION],
      ['h', Tool.HOSPITAL],
      ['l', Tool.SCHOOL],
      ['k', Tool.PARK],
      ['n', Tool.CENTRAL_STATION],
    ];
    for (const [key, expected] of pairs) {
      onToolChange.mockClear();
      const event = fire(key);
      expect(onToolChange).toHaveBeenCalledWith(expected);
      expect(event.preventDefault).toHaveBeenCalled();
    }
  });

  /** The plants share a key, and so do the ports. */
  const first = (tool: Tool) => (isPowerPlant(tool) ? Tool.POWER_PLANT : isHarbour(tool) || tool === Tool.AIRPORT ? Tool.HARBOUR : tool);

  it('answers the letter that the toolbar shows for each tool', () => {
    new KeyboardHandler({ onToolChange, onSpeedChange, onPauseToggle });
    const tools = Object.values(Tool);
    for (const tool of tools) fire(TOOL_KEYS[tool]);
    // In order, so no letter is used twice but by the plants and the ports, or taken by pause, speed or mute.
    expect(onToolChange.mock.calls.flat()).toEqual(tools.map(first));
  });

  it('gives a tool once however long its key is held', () => {
    new KeyboardHandler({ onToolChange, onSpeedChange });
    fire('p');
    fire('p', null, { repeat: true });
    expect(onToolChange).toHaveBeenCalledOnce();
  });

  it('takes the place of the key where the layout types no Latin letter', () => {
    const onMuteToggle = vi.fn<() => void>();
    new KeyboardHandler({ onToolChange, onSpeedChange, onMuteToggle });
    for (const tool of Object.values(Tool)) fire('\u3145', null, { code: `Key${TOOL_KEYS[tool]}` });
    expect(onToolChange.mock.calls.flat()).toEqual(Object.values(Tool).map(first));
    fire('\u044c', null, { code: 'KeyM' });
    expect(onMuteToggle).toHaveBeenCalledOnce();
    fire('Process', null, { code: 'KeyT' });
    fire('\u0644\u0627', null, { code: 'KeyB' }); // One key types two letters on an Arabic layout.
    expect(onToolChange.mock.calls.slice(-2).flat()).toEqual([Tool.ROAD, Tool.BULLDOZE]);
    fire('Process', null, { code: 'Digit2' });
    expect(onSpeedChange).toHaveBeenCalledWith(2);
  });

  it('takes the letter, not the place, on a Latin layout, and ignores its other keys', () => {
    new KeyboardHandler({ onToolChange, onSpeedChange, onPauseToggle });
    fire('q', null, { code: 'KeyA' }); // AZERTY
    expect(onToolChange.mock.calls.flat()).toEqual([Tool.ZONE_RESIDENTIAL]);
    for (const [key, code] of [["'", 'KeyQ'], ['\u00f6', 'Semicolon'], ['Dead', 'KeyB']]) fire(key, null, { code }); // Dvorak, QWERTZ, dead keys
    expect(onToolChange).toHaveBeenCalledOnce();
    expect(onSpeedChange).not.toHaveBeenCalled();
  });

  it('uppercase L (caps lock) triggers Tool.SCHOOL', () => {
    new KeyboardHandler({ onToolChange, onSpeedChange, onPauseToggle });
    const eL = fire('L');
    expect(onToolChange).toHaveBeenCalledWith(Tool.SCHOOL);
    expect(eL.preventDefault).toHaveBeenCalled();
  });

  it('uppercase K (caps lock) triggers Tool.PARK', () => {
    new KeyboardHandler({ onToolChange, onSpeedChange, onPauseToggle });
    const eK = fire('K');
    expect(onToolChange).toHaveBeenCalledWith(Tool.PARK);
    expect(eK.preventDefault).toHaveBeenCalled();
  });

  it('keys typed into an HTMLInputElement target are ignored', () => {
    new KeyboardHandler({ onToolChange, onSpeedChange, onPauseToggle });
    const event = fire('1', new FakeInputElement());
    expect(onToolChange).not.toHaveBeenCalled();
    expect(onSpeedChange).not.toHaveBeenCalled();
    expect(onPauseToggle).not.toHaveBeenCalled();
    expect(event.preventDefault).not.toHaveBeenCalled();
  });

  it('keys typed into an HTMLTextAreaElement target are ignored', () => {
    new KeyboardHandler({ onToolChange, onSpeedChange, onPauseToggle });
    const event = fire(' ', new FakeTextAreaElement());
    expect(onToolChange).not.toHaveBeenCalled();
    expect(onSpeedChange).not.toHaveBeenCalled();
    expect(onPauseToggle).not.toHaveBeenCalled();
    expect(event.preventDefault).not.toHaveBeenCalled();
  });

  it('detach() removes the listener so further keydown events do not fire callbacks', () => {
    const handler = new KeyboardHandler({ onToolChange, onSpeedChange, onPauseToggle });
    handler.detach();
    fire(' ');
    fire('1');
    fire('r');
    expect(onPauseToggle).not.toHaveBeenCalled();
    expect(onSpeedChange).not.toHaveBeenCalled();
    expect(onToolChange).not.toHaveBeenCalled();
  });

  it('modifier combos (Ctrl/Meta/Alt) are not intercepted — no callback fires and preventDefault is not called', () => {
    new KeyboardHandler({ onToolChange, onSpeedChange, onPauseToggle });

    // Ctrl+W (close-tab combo)
    const ectrlw = fire('w', null, { ctrlKey: true });
    expect(onToolChange).not.toHaveBeenCalled();
    expect(ectrlw.preventDefault).not.toHaveBeenCalled();

    // Meta+W
    const emetaw = fire('w', null, { metaKey: true });
    expect(onToolChange).not.toHaveBeenCalled();
    expect(emetaw.preventDefault).not.toHaveBeenCalled();

    // Alt+W
    const ealtw = fire('w', null, { altKey: true });
    expect(onToolChange).not.toHaveBeenCalled();
    expect(ealtw.preventDefault).not.toHaveBeenCalled();

    // Ctrl+1 (speed tier key)
    const ectrl1 = fire('1', null, { ctrlKey: true });
    expect(onSpeedChange).not.toHaveBeenCalled();
    expect(ectrl1.preventDefault).not.toHaveBeenCalled();

    // Ctrl+Space (pause key)
    const ectrlspace = fire(' ', null, { ctrlKey: true });
    expect(onPauseToggle).not.toHaveBeenCalled();
    expect(ectrlspace.preventDefault).not.toHaveBeenCalled();

    // Ctrl+A (non-game key)
    const ectrla = fire('a', null, { ctrlKey: true });
    expect(onToolChange).not.toHaveBeenCalled();
    expect(ectrla.preventDefault).not.toHaveBeenCalled();
  });

  it('uppercase Q / W / E (caps lock) trigger zone tools', () => {
    new KeyboardHandler({ onToolChange, onSpeedChange, onPauseToggle });

    const eQ = fire('Q');
    expect(onToolChange).toHaveBeenCalledWith(Tool.ZONE_RESIDENTIAL);
    expect(eQ.preventDefault).toHaveBeenCalled();

    onToolChange.mockClear();
    const eW = fire('W');
    expect(onToolChange).toHaveBeenCalledWith(Tool.ZONE_COMMERCIAL);
    expect(eW.preventDefault).toHaveBeenCalled();

    onToolChange.mockClear();
    const eE = fire('E');
    expect(onToolChange).toHaveBeenCalledWith(Tool.ZONE_INDUSTRIAL);
    expect(eE.preventDefault).toHaveBeenCalled();
  });

  it('shift modifier is ignored for tool keys — w + shift still fires Tool.ZONE_COMMERCIAL', () => {
    new KeyboardHandler({ onToolChange, onSpeedChange, onPauseToggle });
    const event = fire('w', null, { shiftKey: true });
    expect(onToolChange).toHaveBeenCalledWith(Tool.ZONE_COMMERCIAL);
    expect(event.preventDefault).toHaveBeenCalled();
  });

  it('plain w (no shift) still fires Tool.ZONE_COMMERCIAL (regression)', () => {
    new KeyboardHandler({ onToolChange, onSpeedChange, onPauseToggle });
    const event = fire('w', null, { shiftKey: false });
    expect(onToolChange).toHaveBeenCalledWith(Tool.ZONE_COMMERCIAL);
    expect(event.preventDefault).toHaveBeenCalled();
  });

  it('Ctrl+R is not intercepted — modifier short-circuit guards new TERRAIN_UP bind', () => {
    new KeyboardHandler({ onToolChange, onSpeedChange, onPauseToggle });
    const event = fire('r', null, { ctrlKey: true });
    expect(onToolChange).not.toHaveBeenCalled();
    expect(event.preventDefault).not.toHaveBeenCalled();
  });

  it('Ctrl+T is not intercepted', () => {
    new KeyboardHandler({ onToolChange, onSpeedChange, onPauseToggle });
    const event = fire('t', null, { ctrlKey: true });
    expect(onToolChange).not.toHaveBeenCalled();
    expect(event.preventDefault).not.toHaveBeenCalled();
  });

  it('Ctrl+F is not intercepted', () => {
    new KeyboardHandler({ onToolChange, onSpeedChange, onPauseToggle });
    const event = fire('f', null, { ctrlKey: true });
    expect(onToolChange).not.toHaveBeenCalled();
    expect(event.preventDefault).not.toHaveBeenCalled();
  });

  it('Ctrl+G is not intercepted — modifier short-circuit guards TERRAIN_LEVEL bind', () => {
    new KeyboardHandler({ onToolChange, onSpeedChange, onPauseToggle });
    const event = fire('g', null, { ctrlKey: true });
    expect(onToolChange).not.toHaveBeenCalled();
    expect(event.preventDefault).not.toHaveBeenCalled();
  });

  it('m toggles mute once per press, not while the key is held, and never with a modifier', () => {
    const onMuteToggle = vi.fn<() => void>();
    new KeyboardHandler({ onToolChange, onMuteToggle });
    expect(fire('m').preventDefault).toHaveBeenCalled();
    fire('M');
    expect(onMuteToggle).toHaveBeenCalledTimes(2);
    fire('m', null, { repeat: true });
    fire('m', null, { metaKey: true });
    expect(onMuteToggle).toHaveBeenCalledTimes(2);
    expect(onToolChange).not.toHaveBeenCalled();
  });
});
