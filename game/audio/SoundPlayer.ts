/**
 * Plays the sounds in sounds.ts through Web Audio.
 *
 * Browsers only allow audio after the player has clicked or pressed a key, so the
 * AudioContext is created by the first such event and never by `play`. A sound that cannot
 * start right now is dropped, never queued: played late it would belong to nothing on screen.
 * While muted there is no AudioContext at all.
 */

import { loadMuted, saveMuted } from './mutePreference';
import { soundVoices } from './sounds';
import type { SoundName, Voice } from './sounds';

/** Exponential ramps cannot reach 0; this is -80 dB. */
const SILENCE = 0.0001;
/** Scheduling a little ahead keeps the attack whole; a start in the past would click. */
const LOOKAHEAD_S = 0.01;
/** Fixed, not the device's rate, so filtered noise is equally loud on every device. */
const NOISE_RATE = 48_000;
const NOISE_SECONDS = 0.5;
/** pointerup because a touch only counts as a user gesture when it ends. */
const GESTURES = ['pointerdown', 'pointerup', 'keydown'] as const;

export class SoundPlayer {
  private muted = loadMuted();
  private unavailable = false;
  private ctx: AudioContext | null = null;
  private noise: AudioBuffer | null = null;
  private played = 0;

  constructor() {
    for (const type of GESTURES) window.addEventListener(type, this.unlock, { capture: true });
    document.addEventListener('visibilitychange', this.handleVisibility);
  }

  isMuted(): boolean {
    return this.muted;
  }

  /** Call from a click or key press: turning sound on has to create the AudioContext. */
  setMuted(muted: boolean): void {
    this.muted = muted;
    saveMuted(muted);
    if (muted) this.closeContext();
    else this.unlock();
  }

  play(name: SoundName): void {
    const { ctx, noise } = this;
    if (!ctx || !noise || ctx.state !== 'running') return;
    const start = ctx.currentTime + LOOKAHEAD_S;
    for (const voice of soundVoices(name, this.played++)) startVoice(ctx, noise, voice, start);
  }

  dispose(): void {
    for (const type of GESTURES) window.removeEventListener(type, this.unlock, { capture: true });
    document.removeEventListener('visibilitychange', this.handleVisibility);
    this.closeContext();
  }

  /** Runs on every gesture, not only the first: Safari can interrupt a running context. */
  private unlock = (): void => {
    if (this.muted || this.unavailable) return;
    // Escape and the start of a touch are events but not user gestures; creating a context
    // on them logs an autoplay warning. Older browsers lack userActivation.
    if (navigator.userActivation?.hasBeenActive === false) return;
    if (!this.ctx) {
      try {
        this.ctx = new AudioContext();
        this.noise = createNoise(this.ctx);
      } catch (err) {
        // No Web Audio, or no audio device: the game goes on without sound.
        this.unavailable = true;
        this.closeContext();
        console.warn('Sound is unavailable:', err);
        return;
      }
    }
    this.resume();
  };

  private resume(): void {
    if (!this.ctx || this.ctx.state === 'running') return;
    // Rejected when still blocked, or when muted meanwhile; the next gesture tries again.
    this.ctx.resume().catch(() => {});
  }

  private handleVisibility = (): void => {
    // A hidden tab makes no sound and gives the audio device back.
    if (document.hidden) this.ctx?.suspend().catch(() => {}); // Rejected only when already closed.
    else this.resume();
  };

  private closeContext(): void {
    this.ctx?.close().catch(() => {}); // Rejected only when already closed.
    this.ctx = null;
    this.noise = null;
  }
}

function createNoise(ctx: AudioContext): AudioBuffer {
  const buffer = ctx.createBuffer(1, NOISE_RATE * NOISE_SECONDS, NOISE_RATE);
  const samples = buffer.getChannelData(0);
  // Math.random is fine here: nothing in the simulation uses it.
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  return buffer;
}

function startVoice(ctx: AudioContext, noise: AudioBuffer, voice: Voice, soundStart: number): void {
  const start = soundStart + voice.at;
  const end = start + voice.duration;

  const envelope = ctx.createGain();
  envelope.gain.setValueAtTime(0, start);
  envelope.gain.linearRampToValueAtTime(voice.gain, start + voice.attack);
  envelope.gain.exponentialRampToValueAtTime(SILENCE, end);
  envelope.connect(ctx.destination);

  let source: AudioScheduledSourceNode;
  let pitch: AudioParam;
  if (voice.kind === 'tone') {
    const osc = ctx.createOscillator();
    osc.connect(envelope);
    source = osc;
    pitch = osc.frequency;
  } else {
    const burst = ctx.createBufferSource();
    burst.buffer = noise;
    const filter = ctx.createBiquadFilter(); // Low-pass by default.
    burst.connect(filter).connect(envelope);
    source = burst;
    pitch = filter.frequency;
  }
  pitch.setValueAtTime(voice.from, start);
  pitch.exponentialRampToValueAtTime(voice.to, end);

  source.start(start);
  source.stop(end);
  source.onended = () => envelope.disconnect();
}
