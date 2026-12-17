/**
 * Sound cues (#170), on the Web Audio API: a border flash drawn on a country, a camera flight,
 * a deliberate activation (click, tap, Enter or Space). On by default; the viewer's mute is
 * remembered across visits. Browsers block audio until the first interaction, so nothing
 * plays before it and nothing is queued: from then on only new cues play. The visuals carry
 * every cue on their own, so muted or blocked loses nothing.
 * Files from the ai-periodic-cube sound library (Pixabay, see public/sounds/CREDITS.md).
 */
export type Cue = 'country' | 'camera' | 'click';

/** File, volume and the shortest gap between two plays: a burst within the gap is one cue. */
export const CUES: Record<Cue, { file: string; volume: number; gapMs: number }> = {
  country: { file: 'intro-powerstation', volume: 0.45, gapMs: 4500 }, // the file runs 4.4 s: never over itself
  camera: { file: 'camera-swoosh', volume: 0.3, gapMs: 1500 },
  click: { file: 'persona-select', volume: 0.4, gapMs: 80 },
};

const MUTE_KEY = 'sound-muted';

/** Whether a cue may play now: coalesces bursts to one play per `gapMs`. */
export function mayPlay(last: number | undefined, now: number, gapMs: number): boolean {
  return last === undefined || now - last >= gapMs;
}

function storedMute(): boolean {
  try {
    return localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

class SoundBoard {
  private ctx: AudioContext | null = null;
  private buffers = new Map<Cue, AudioBuffer>();
  private last = new Map<Cue, number>();
  private subs = new Set<() => void>();
  muted = storedMute();

  /** First interaction: the browser now allows audio. Loads the cues; anything before this was dropped. */
  unlock = () => {
    if (this.ctx) return void this.ctx.resume();
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    this.ctx = new Ctx();
    void this.ctx.resume();
    for (const cue of Object.keys(CUES) as Cue[]) void this.load(cue);
  };

  /** Opus in WebM where the browser decodes it, MP3 otherwise (Safari). */
  private async load(cue: Cue) {
    for (const ext of ['webm', 'mp3']) {
      try {
        const res = await fetch(`sounds/${CUES[cue].file}.${ext}`);
        if (!res.ok) continue;
        this.buffers.set(cue, await this.ctx!.decodeAudioData(await res.arrayBuffer()));
        return;
      } catch {
        // try the next format
      }
    }
  }

  play(cue: Cue) {
    const ctx = this.ctx;
    const buf = this.buffers.get(cue);
    if (this.muted || !ctx || ctx.state !== 'running' || !buf) return;
    const now = performance.now();
    if (!mayPlay(this.last.get(cue), now, CUES[cue].gapMs)) return;
    this.last.set(cue, now);
    const src = ctx.createBufferSource();
    const gain = ctx.createGain();
    gain.gain.value = CUES[cue].volume;
    src.buffer = buf;
    src.connect(gain).connect(ctx.destination);
    src.start();
  }

  setMuted(m: boolean) {
    this.muted = m;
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
 * Listens for the first interaction (unlock) and plays the click cue once per activation.
 * A click event fires once for a tap, a mouse click, or Enter/Space on a button, so either
 * input gives one cue. Returns the cleanup.
 */
export function installSound(root: HTMLElement): () => void {
  const onClick = (e: MouseEvent) => {
    const el = (e.target as Element | null)?.closest(ACTIVATABLE);
    if (el && root.contains(el)) sound.play('click');
  };
  addEventListener('pointerdown', sound.unlock, true);
  addEventListener('keydown', sound.unlock, true);
  root.addEventListener('click', onClick);
  return () => {
    removeEventListener('pointerdown', sound.unlock, true);
    removeEventListener('keydown', sound.unlock, true);
    root.removeEventListener('click', onClick);
  };
}
