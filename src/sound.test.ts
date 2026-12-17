import { describe, expect, it } from 'vitest';
import { CUES, SoundBoard, decide, type Cue } from './sound';

describe('decide (#170)', () => {
  it('plays the first cue', () => {
    expect(decide('camera', 1000, undefined)).toBe('play');
  });
  it('skips inside the gap', () => {
    expect(decide('camera', 2000, { start: 1000, end: 4200 })).toBe('skip');
  });
  it('never overlaps a long cue with itself: the swoosh still playing after its gap is skipped', () => {
    expect(decide('camera', 2600, { start: 1000, end: 4200 })).toBe('skip');
    expect(decide('camera', 4300, { start: 1000, end: 4200 })).toBe('play');
  });
  it('restarts a click still playing instead of layering it', () => {
    expect(decide('click', 1100, { start: 1000, end: 2040 })).toBe('restart');
    expect(decide('click', 1050, { start: 1000, end: 2040 })).toBe('skip');
  });
  it('keeps country cues further apart than camera and click cues', () => {
    expect(CUES.country.gapMs).toBeGreaterThan(CUES.camera.gapMs);
    expect(CUES.camera.gapMs).toBeGreaterThan(CUES.click.gapMs);
  });
});

/** A stub AudioContext that records starts and stops. */
function stubContext(log: string[], state: { s: AudioContextState }) {
  const node = () => ({ connect: (n: unknown) => n, gain: { value: 1 } });
  return {
    get state() {
      return state.s;
    },
    destination: {},
    resume: async () => {
      state.s = 'running';
    },
    createGain: node,
    decodeAudioData: async () => ({ duration: 1 }),
    createBufferSource: () => {
      const src = {
        buffer: null as AudioBuffer | null,
        onended: null as null | (() => void),
        connect: (n: unknown) => n,
        start: () => log.push('start'),
        stop: () => log.push('stop'),
      };
      return src;
    },
  } as unknown as AudioContext;
}

describe('SoundBoard (#170)', () => {
  const setup = () => {
    const log: string[] = [];
    const state = { s: 'suspended' as AudioContextState };
    let t = 0;
    const board = new SoundBoard(() => stubContext(log, state), () => t);
    for (const cue of Object.keys(CUES) as Cue[]) board.prime(cue, { duration: cue === 'country' ? 4.4 : 3.2 } as AudioBuffer);
    board.muted = false;
    return { log, state, board, at: (ms: number) => (t = ms) };
  };

  it('plays nothing before an activation unlocks audio, and replays nothing after it', async () => {
    const { log, board } = setup();
    board.play('country');
    expect(log).toEqual([]);
    board.unlock();
    await Promise.resolve();
    expect(log).toEqual([]);
    board.play('camera');
    expect(log).toEqual(['start']);
  });

  it('stops a cue that is playing when muted, and plays none while muted', async () => {
    const { log, board } = setup();
    board.unlock();
    await Promise.resolve();
    board.play('country');
    board.setMuted(true);
    board.play('camera');
    expect(log).toEqual(['start', 'stop']);
    board.setMuted(false);
    expect(log).toEqual(['start', 'stop']); // nothing old comes back
  });

  it('lets a swoosh finish before another starts', async () => {
    const { log, board, at } = setup();
    board.unlock();
    await Promise.resolve();
    board.play('camera');
    at(1600);
    board.play('camera');
    at(3300);
    board.play('camera');
    expect(log).toEqual(['start', 'start']);
  });

  it('retries the unlock on a later activation when resuming fails', async () => {
    const log: string[] = [];
    let calls = 0;
    const board = new SoundBoard(() => {
      calls++;
      if (calls === 1) throw new Error('not allowed');
      return stubContext(log, { s: 'suspended' });
    });
    board.unlock();
    expect(board.unlocked).toBe(false);
    board.unlock();
    await Promise.resolve();
    expect(board.unlocked).toBe(true);
  });
});
