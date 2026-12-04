import { describe, expect, it } from 'vitest';
import { VisitorLight } from './visitorLight';

describe('VisitorLight (#88, #107)', () => {
  it('starts in the readers light and switches to an agent at once', () => {
    const l = new VisitorLight();
    expect(l.mix).toBe(0);
    l.show('agent');
    expect(l.target).toBe(1);
  });

  it('has no hold: the next visitor switches it straight back', () => {
    const l = new VisitorLight();
    l.show('agent');
    l.step(0.1);
    l.show('reader');
    expect(l.target).toBe(0);
  });

  it('stays on the last visitor until a different one arrives', () => {
    const l = new VisitorLight();
    l.show('agent');
    for (let i = 0; i < 600; i++) l.step(1 / 60);
    expect(l.target).toBe(1);
    expect(l.mix).toBeCloseTo(1, 3);
  });

  it('eases towards the target in about a second, and jumps under reduced motion', () => {
    const l = new VisitorLight();
    l.show('agent');
    for (let i = 0; i < 60; i++) l.step(1 / 60);
    expect(l.mix).toBeGreaterThan(0.85);
    expect(l.mix).toBeLessThan(1);
    const r = new VisitorLight();
    r.show('agent');
    expect(r.step(0, true)).toBe(1);
  });

  it('resets to the readers light', () => {
    const l = new VisitorLight();
    l.show('agent');
    l.step(1, true);
    l.reset();
    expect([l.mix, l.target]).toEqual([0, 0]);
  });
});
