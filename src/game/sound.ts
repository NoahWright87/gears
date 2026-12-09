/**
 * Chime sounds (docs/game-design.md §6). Pitch is set by the size of the gear
 * a chime sits on, snapped to a major pentatonic scale, so any set of chimes
 * sounds pleasant together and a big machine becomes a slow music box.
 */
import { MAX_TEETH, MIN_TEETH } from "./geometry";

/** Semitone steps of the major pentatonic scale within an octave. */
const PENTATONIC = [0, 2, 4, 7, 9];
/** The lowest note, for the biggest gear: C4. */
const LOWEST_HZ = 261.63;
/** Notes in the range, from the biggest gear to the smallest: three octaves. */
export const NOTE_COUNT = 15;
const NOTE_NAMES = ["C", "D", "E", "G", "A"];

/** Scale degree (0 = lowest) for a gear: smaller gears ring higher. */
export function noteIndex(teeth: number): number {
  const t = Math.max(MIN_TEETH, Math.min(MAX_TEETH, teeth));
  // Even steps in log size, so halving a gear raises it by a similar interval anywhere.
  const f = Math.log(MAX_TEETH / t) / Math.log(MAX_TEETH / MIN_TEETH);
  return Math.round(f * (NOTE_COUNT - 1));
}

export function noteHz(index: number): number {
  const octave = Math.floor(index / PENTATONIC.length);
  const semis = 12 * octave + PENTATONIC[index % PENTATONIC.length];
  return LOWEST_HZ * 2 ** (semis / 12);
}

export function noteName(index: number): string {
  return `${NOTE_NAMES[index % NOTE_NAMES.length]}${4 + Math.floor(index / PENTATONIC.length)}`;
}

/** Fewest seconds between strikes of one chime, so fast gears ring rather than buzz. */
export const MIN_STRIKE_GAP = 0.12;

const STORE_KEY = "gears.sound";

/**
 * The audio output: master volume and mute, remembered between visits. The
 * audio context starts on the first strike after the player has interacted
 * with the page, as browsers require.
 */
export class Sound {
  volume = 0.6;
  muted = false;
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private unlocked = false;

  constructor() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORE_KEY) ?? "null");
      if (saved) {
        this.volume = Math.max(0, Math.min(1, Number(saved.volume) || 0));
        this.muted = !!saved.muted;
      }
    } catch {
      // No storage, or nothing saved: keep the defaults.
    }
    const unlock = () => {
      this.unlocked = true;
      this.ctx?.resume();
    };
    window.addEventListener("pointerdown", unlock, { once: true });
    window.addEventListener("keydown", unlock, { once: true });
  }

  set(volume: number, muted: boolean) {
    this.volume = volume;
    this.muted = muted;
    this.master?.gain.setTargetAtTime(this.level(), this.ctx!.currentTime, 0.02);
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({ volume, muted }));
    } catch {
      // Storage unavailable; the setting lasts for this visit.
    }
  }

  private level() {
    return this.muted ? 0 : this.volume * this.volume; // feels more even than linear
  }

  private context(): AudioContext | null {
    if (!this.unlocked || this.muted || this.volume === 0) return null;
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.level();
      this.master.connect(this.ctx.destination);
    }
    return this.ctx;
  }

  /** A soft bell: a few inharmonic partials with a quick strike and a long fade. */
  chime(index: number, loudness = 1) {
    const ctx = this.context();
    if (!ctx || !this.master) return;
    const hz = noteHz(index);
    const now = ctx.currentTime;
    const partials: Array<[ratio: number, gain: number, decay: number]> = [
      [1, 0.5, 1.8],
      [2.76, 0.18, 0.7],
      [5.4, 0.08, 0.35],
    ];
    for (const [ratio, gain, decay] of partials) {
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.value = hz * ratio;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0, now);
      env.gain.linearRampToValueAtTime(gain * 0.35 * loudness, now + 0.005);
      env.gain.exponentialRampToValueAtTime(1e-4, now + decay);
      osc.connect(env).connect(this.master);
      osc.start(now);
      osc.stop(now + decay + 0.05);
    }
  }
}
