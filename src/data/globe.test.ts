import { describe, expect, it } from 'vitest';
import { clearWheel, WHEEL_CLEAR_R, WHEEL_CLEAR_Y } from './globe';

describe('clearWheel', () => {
  it('pushes a point inside the slab to |y| = 6, keeping sign and x/z', () => {
    expect(clearWheel({ x: 20, y: 2, z: 5 })).toEqual({ x: 20, y: WHEEL_CLEAR_Y, z: 5 });
    expect(clearWheel({ x: -10, y: -1, z: 3 })).toEqual({ x: -10, y: -WHEEL_CLEAR_Y, z: 3 });
  });
  it('sends y = 0 up', () => {
    expect(clearWheel({ x: 22, y: 0, z: 0 }).y).toBe(WHEEL_CLEAR_Y);
  });
  it('leaves points outside the radius or slab unchanged', () => {
    const far = { x: WHEEL_CLEAR_R, y: 1, z: 0 };
    const high = { x: 5, y: WHEEL_CLEAR_Y, z: 5 };
    const low = { x: 5, y: -9, z: 5 };
    expect(clearWheel(far)).toEqual(far);
    expect(clearWheel(high)).toEqual(high);
    expect(clearWheel(low)).toEqual(low);
  });
});
