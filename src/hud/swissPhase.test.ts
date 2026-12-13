import { describe, expect, it } from 'vitest';
import { DISMISS_KEY, SWISS_CLOSED, initialSwiss, rememberDismissed, swissPhase, type SwissEvent, type SwissState } from './swissPhase';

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

describe('swissPhase automatic opening (#156)', () => {
  const dismiss: SwissEvent = { type: 'dismiss' };
  const close: SwissEvent = { type: 'close' };
  const fade: SwissEvent[] = [lost, { type: 'expire' }, { type: 'faded' }];
  const deferred: SwissEvent = { type: 'eligible', eligible: true, autoOpen: false };

  it('opens by itself when the lens becomes eligible, marked as automatic', () => {
    expect(run(back)).toMatchObject({ phase: 'open', auto: true });
    expect(run(back, lost, { type: 'expire' }, back)).toMatchObject({ phase: 'open', auto: true });
  });
  it('closes by itself through the notice and the fade, then opens again: Swiss-only, mixed, Swiss-only', () => {
    const gone = run(back, ...fade);
    expect(gone).toEqual(SWISS_CLOSED);
    expect(swissPhase(gone, back).phase).toBe('open');
  });
  it('stays closed after the reader dismisses it, through any later eligibility', () => {
    expect(run(back, dismiss)).toEqual({ ...SWISS_CLOSED, dismissed: true });
    expect(run(back, dismiss, lost, back).phase).toBe('closed');
    expect(run(dismiss, back).phase).toBe('closed');
  });
  it('still opens from the button after a dismissal, without turning automatic opening back on', () => {
    const manual = run(back, dismiss, open);
    expect(manual).toMatchObject({ phase: 'open', auto: false, dismissed: true });
    expect(run(back, dismiss, open, ...fade, back).phase).toBe('closed');
  });
  it('a system close (Live off, another view, the tour) is not a dismissal', () => {
    const s = run(back, close);
    expect(s).toEqual(SWISS_CLOSED);
    expect(swissPhase(s, back).phase).toBe('open');
    expect(run(dismiss, close).dismissed).toBe(true);
    expect(run(dismiss, open, ...fade).dismissed).toBe(true);
  });
  it('waits while the place Lens is in use, then rechecks the feed when it closes', () => {
    expect(run(deferred).phase).toBe('closed');
    // still Swiss-only when the place Lens closes: opens
    expect(run(deferred, back).phase).toBe('open');
    // mixed by then: stays closed, and the button stays hidden with eligibility
    expect(run(deferred, lost).phase).toBe('closed');
    // deferral alone never closes an inset that is already open
    expect(run(back, deferred).phase).toBe('open');
  });
  it('an automatic inset yields to a panel the reader selects, then opens again (Codex on #159)', () => {
    const yieldTo: SwissEvent = { type: 'yield' };
    // selection after auto-open: closes, not a dismissal, opens again once the panel is gone
    const yielded = run(back, deferred, yieldTo);
    expect(yielded).toEqual(SWISS_CLOSED);
    expect(swissPhase(yielded, back)).toMatchObject({ phase: 'open', auto: true });
    // also while leaving or fading
    expect(run(back, lost, yieldTo)).toEqual(SWISS_CLOSED);
    expect(run(back, lost, { type: 'expire' }, yieldTo)).toEqual(SWISS_CLOSED);
    // selection before the qualifying poll: nothing to yield, the opening waits
    expect(run(yieldTo, deferred).phase).toBe('closed');
    expect(run(yieldTo, deferred, back).phase).toBe('open');
  });
  it('an inset opened from the button does not yield', () => {
    expect(run(open, { type: 'yield' })).toMatchObject({ phase: 'open', auto: false });
    expect(run(back, { type: 'dismiss' }, open, { type: 'yield' }).phase).toBe('open');
  });
});

describe('swiss lens dismissal storage (#156)', () => {
  const fakeStore = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
  };
  it('a same-tab reload starts dismissed after a dismissal, a fresh tab does not', () => {
    const tab = fakeStore();
    expect(initialSwiss(tab).dismissed).toBe(false);
    rememberDismissed(tab);
    expect(tab.m.get(DISMISS_KEY)).toBe('1');
    expect(initialSwiss(tab)).toEqual({ ...SWISS_CLOSED, dismissed: true });
    expect(initialSwiss(fakeStore()).dismissed).toBe(false);
  });
  it('treats blocked or missing storage as a fresh session', () => {
    const blocked = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
    expect(initialSwiss(blocked).dismissed).toBe(false);
    expect(() => rememberDismissed(blocked)).not.toThrow();
    expect(initialSwiss(null).dismissed).toBe(false);
  });
});
