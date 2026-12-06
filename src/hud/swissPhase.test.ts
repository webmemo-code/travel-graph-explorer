import { describe, expect, it } from 'vitest';
import { SWISS_CLOSED, swissPhase, type SwissEvent, type SwissState } from './swissPhase';

const run = (...events: SwissEvent[]): SwissState => events.reduce(swissPhase, SWISS_CLOSED);
const open: SwissEvent = { type: 'open', eligible: true };
const lost: SwissEvent = { type: 'eligible', eligible: false };
const back: SwissEvent = { type: 'eligible', eligible: true };
const hold = (held: boolean): SwissEvent => ({ type: 'hold', held });

describe('swissPhase (#130)', () => {
  it('opens only while eligible', () => {
    expect(run(open).phase).toBe('open');
    expect(run({ type: 'open', eligible: false }).phase).toBe('closed');
  });
  it('shows the notice, then fades and closes once non-Swiss readers arrive', () => {
    expect(run(open, lost).phase).toBe('leaving');
    expect(run(open, lost, { type: 'expire' }).phase).toBe('fading');
    expect(run(open, lost, { type: 'expire' }, { type: 'faded' })).toEqual(SWISS_CLOSED);
  });
  it('waits while the pointer or focus is inside, fading once it leaves', () => {
    const held = run(open, hold(true), lost, { type: 'expire' });
    expect(held.phase).toBe('leaving');
    expect(swissPhase(held, hold(false)).phase).toBe('fading');
  });
  it('stops a fade when the pointer comes back in', () => {
    expect(run(open, lost, { type: 'expire' }, hold(true)).phase).toBe('leaving');
  });
  it('stays open when Swiss-only traffic returns before the fade ends', () => {
    expect(run(open, lost, back).phase).toBe('open');
    expect(run(open, lost, { type: 'expire' }, back)).toMatchObject({ phase: 'open', expired: false });
  });
  it('closes from any state', () => {
    for (const s of [run(open), run(open, lost), run(open, lost, { type: 'expire' })]) expect(swissPhase(s, { type: 'close' })).toEqual(SWISS_CLOSED);
  });
  it('ignores stray timers and fade ends', () => {
    expect(run(open, { type: 'expire' }).phase).toBe('open');
    expect(run(open, { type: 'faded' }).phase).toBe('open');
    expect(run(lost).phase).toBe('closed');
  });
});
