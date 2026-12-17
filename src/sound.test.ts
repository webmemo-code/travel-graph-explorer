import { describe, expect, it } from 'vitest';
import { CUES, mayPlay } from './sound';

describe('mayPlay (#170)', () => {
  it('plays the first cue', () => {
    expect(mayPlay(undefined, 1000, 900)).toBe(true);
  });
  it('coalesces a burst inside the gap into one cue', () => {
    expect(mayPlay(1000, 1500, 900)).toBe(false);
    expect(mayPlay(1000, 1900, 900)).toBe(true);
  });
  it('keeps country cues further apart than camera and click cues', () => {
    expect(CUES.country.gapMs).toBeGreaterThan(CUES.camera.gapMs);
    expect(CUES.camera.gapMs).toBeGreaterThan(CUES.click.gapMs);
  });
});
