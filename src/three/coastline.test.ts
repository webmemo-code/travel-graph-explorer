import { describe, expect, it } from 'vitest';
import { DOME_R } from '../data/globe';
import { buildCoastline, coastlineFade, coastlineOpacity } from './coastline';

describe('coastline (#236)', () => {
  it('is gone inside and at the skin, and full at the nearest outside shots', () => {
    expect(coastlineOpacity(0)).toBe(0);
    expect(coastlineOpacity(DOME_R)).toBe(0);
    expect(coastlineOpacity(DOME_R * 1.75)).toBe(coastlineOpacity(DOME_R * 4));
    expect(coastlineOpacity(DOME_R * 1.75)).toBeGreaterThan(0);
  });

  it('fades in without a step on the way out', () => {
    let last = 0;
    for (let d = DOME_R; d <= DOME_R * 1.5; d += DOME_R * 0.01) {
      const o = coastlineOpacity(d);
      expect(o).toBeGreaterThanOrEqual(last);
      expect(o - last).toBeLessThan(0.03);
      last = o;
    }
  });

  it('is drawn outside only', () => {
    const line = buildCoastline([0, 0, 58, 1, 0, 58], 58);
    expect(line.visible).toBe(false);
    coastlineFade(line, DOME_R * 2);
    expect(line.visible).toBe(true);
    coastlineFade(line, DOME_R * 0.5);
    expect(line.visible).toBe(false);
  });
});
