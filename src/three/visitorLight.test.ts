import { describe, expect, it } from 'vitest';
import { HOLD_S, VisitorLight } from './visitorLight';

describe('VisitorLight (#88)', () => {
  it('starts in the readers light and switches to an agent', () => {
    const l = new VisitorLight();
    expect(l.mix).toBe(0);
    expect(l.arrive('agent', 10)).toBe(true);
    expect(l.target).toBe(1);
  });

  it('holds a new light for HOLD_S seconds, then lets the waiting arrival take over', () => {
    const l = new VisitorLight();
    l.arrive('agent', 10);
    expect(l.arrive('reader', 10 + HOLD_S - 0.1)).toBe(false);
    l.step(0.05, 10 + HOLD_S - 0.05);
    expect(l.target).toBe(1);
    l.step(0.05, 10 + HOLD_S);
    expect(l.target).toBe(0);
  });

  it('shows both kinds of one poll in turn and ends on the agents light', () => {
    const l = new VisitorLight();
    l.arriveAll({ reader: true, agent: true }, 0);
    expect(l.target).toBe(0);
    l.step(0.1, HOLD_S);
    expect(l.target).toBe(1);
  });

  it('eases towards the target in about a second, and jumps under reduced motion', () => {
    const l = new VisitorLight();
    l.arrive('agent', 0);
    for (let i = 0; i < 60; i++) l.step(1 / 60, i / 60);
    expect(l.mix).toBeGreaterThan(0.85);
    expect(l.mix).toBeLessThan(1);
    const r = new VisitorLight();
    r.arrive('agent', 0);
    expect(r.step(0, 0, true)).toBe(1);
  });

  it('resets to the readers light with nothing waiting', () => {
    const l = new VisitorLight();
    l.arrive('agent', 0);
    l.arrive('reader', 1);
    l.step(1, 1, true);
    l.reset();
    expect([l.mix, l.target]).toEqual([0, 0]);
    l.step(0.1, 10);
    expect(l.target).toBe(0);
  });
});
