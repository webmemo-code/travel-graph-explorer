/**
 * Sound cues (#170), on the Web Audio API: a border flash first drawn on a country, a camera
 * flight, a deliberate activation (click, tap, Enter or Space). On by default; the viewer's
 * mute is remembered across visits. Browsers block audio until an activation, so nothing plays
 * before it and nothing is queued: from then on only new cues play. The visuals carry every
 * cue on their own, so muted or blocked loses nothing.
 * Files from the ai-periodic-cube sound library (Pixabay, see public/sounds/CREDITS.md).
 */
export type Cue = 'country' | 'camera' | 'click';

/**
 * File, volume, the shortest gap between two starts, and what a new cue does while the last
 * one still plays: a click restarts (one click at a time, the newest), the long country and
 * camera cues let the one playing finish.
 */
export const CUES: Record<Cue, { file: string; volume: number; gapMs: number; retrigger: boolean }> = {
  country: { file: 'intro-powerstation', volume: 0.45, gapMs: 4500, retrigger: false },
  camera: { file: 'camera-swoosh', volume: 0.3, gapMs: 1500, retrigger: false },
  click: { file: 'persona-select', volume: 0.4, gapMs: 80, retrigger: true },
};

/** The last start of a cue and when its file ends, in ms. */
export interface Playing {
  start: number;
  end: number;
}

/**
 * What a cue does now (Codex on #174): skip inside its gap; while the last one still plays,
 * restart it (click) or skip (country, camera), so a cue never overlaps itself.
 */
export function decide(cue: Cue, now: number, last: Playing | undefined): 'play' | 'restart' | 'skip' {
  if (!last) return 'play';
  if (now - last.start < CUES[cue].gapMs) return 'skip';
  if (now < last.end) return CUES[cue].retrigger ? 'restart' : 'skip';
  return 'play';
}

const MUTE_KEY = 'sound-muted';

function storedMute(): boolean {
  try {
    return localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

function defaultContext(): AudioContext | null {
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  return Ctx ? new Ctx() : null;
}

/**
 * Activations a browser accepts for starting audio (HTML activation-triggering events):
 * a key press, a completed touch or click. pointerdown is listened too, for mice.
 */
const UNLOCK_EVENTS = ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'] as const;

export class SoundBoard {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private buffers = new Map<Cue, AudioBuffer>();
  private playing = new Map<Cue, Playing & { src: AudioBufferSourceNode }>();
  private subs = new Set<() => void>();
  muted = storedMute();

  private makeContext: () => AudioContext | null;
  private now: () => number;

  constructor(makeContext: () => AudioContext | null = defaultContext, now: () => number = () => performance.now()) {
    this.makeContext = makeContext;
    this.now = now;
  }

  /**
   * An activation: create the context once (loading the cues) and resume it. A failure or a
   * context still suspended leaves the listeners in place, so the next activation tries again.
   */
  unlock = () => {
    try {
      if (!this.ctx) {
        this.ctx = this.makeContext();
        if (!this.ctx) return;
        this.out = this.ctx.createGain();
        this.out.connect(this.ctx.destination);
        for (const cue of Object.keys(CUES) as Cue[]) void this.load(cue);
      }
      if (this.ctx.state !== 'running') void this.ctx.resume().catch(() => {});
    } catch {
      this.ctx = null; // try again on the next activation
    }
  };

  /** Whether audio can play: the context exists and the browser let it run. */
  get unlocked(): boolean {
    return this.ctx?.state === 'running';
  }

  /** Opus in WebM where the browser decodes it, MP3 otherwise (Safari). */
  private async load(cue: Cue) {
    for (const ext of ['webm', 'mp3']) {
      try {
        const res = await fetch(`sounds/${CUES[cue].file}.${ext}`);
        if (!res.ok) continue;
        this.prime(cue, await this.ctx!.decodeAudioData(await res.arrayBuffer()));
        return;
      } catch {
        // try the next format
      }
    }
  }

  /** A decoded cue, ready to play. */
  prime(cue: Cue, buffer: AudioBuffer) {
    this.buffers.set(cue, buffer);
  }

  play(cue: Cue) {
    const ctx = this.ctx;
    const out = this.out;
    const buf = this.buffers.get(cue);
    if (this.muted || !ctx || !out || ctx.state !== 'running' || !buf) return;
    const now = this.now();
    const last = this.playing.get(cue);
    const d = decide(cue, now, last);
    if (d === 'skip') return;
    if (d === 'restart') this.stopCue(cue);
    const src = ctx.createBufferSource();
    const gain = ctx.createGain();
    gain.gain.value = CUES[cue].volume;
    src.buffer = buf;
    src.connect(gain).connect(out);
    src.onended = () => {
      if (this.playing.get(cue)?.src === src) this.playing.delete(cue);
    };
    this.playing.set(cue, { start: now, end: now + buf.duration * 1000, src });
    src.start();
  }

  private stopCue(cue: Cue) {
    const p = this.playing.get(cue);
    this.playing.delete(cue);
    try {
      p?.src.stop();
    } catch {
      // already stopped
    }
  }

  /** Mute stops what is playing too (Codex on #174): nothing old comes back on unmute. */
  setMuted(m: boolean) {
    this.muted = m;
    if (m) for (const cue of [...this.playing.keys()]) this.stopCue(cue);
    try {
      localStorage.setItem(MUTE_KEY, m ? '1' : '0');
    } catch {
      // private mode: the choice lasts this visit
    }
    this.subs.forEach((f) => f());
  }

  subscribe = (f: () => void) => {
    this.subs.add(f);
    return () => void this.subs.delete(f);
  };
}

export const sound = new SoundBoard();

/** A deliberate activation inside the app: a button, a search option or a link. */
const ACTIVATABLE = 'button:not(:disabled), [role="option"], a[href], summary';

/**
 * Unlocks audio on activations until the browser lets it run, and plays the click cue once
 * per activation: a click event fires once for a tap, a mouse click, or Enter/Space on a
 * button. Returns the cleanup.
 */
export function installSound(root: HTMLElement, board: SoundBoard = sound): () => void {
  const unlock = () => {
    board.unlock();
    if (board.unlocked) for (const t of UNLOCK_EVENTS) removeEventListener(t, unlock, true);
  };
  const onClick = (e: MouseEvent) => {
    const el = (e.target as Element | null)?.closest(ACTIVATABLE);
    if (el && root.contains(el)) board.play('click');
  };
  for (const t of UNLOCK_EVENTS) addEventListener(t, unlock, true);
  root.addEventListener('click', onClick);
  return () => {
    for (const t of UNLOCK_EVENTS) removeEventListener(t, unlock, true);
    root.removeEventListener('click', onClick);
  };
}
