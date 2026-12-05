import { describe, expect, it } from 'vitest';
import { TOUR, stopFor, tourLayout } from './tour';

const wheel = TOUR.find((s) => s.select === 'topics/culinary-tourism')!;

describe('tourLayout', () => {
  it('tells a wide screen, an upright phone and a phone on its side apart', () => {
    expect(tourLayout(false, false)).toBe('desk');
    expect(tourLayout(true, false)).toBe('portrait');
    expect(tourLayout(true, true)).toBe('landscape');
  });
});

describe('stopFor', () => {
  it('gives an upright phone the portrait shot', () => {
    expect(stopFor(wheel, 'portrait').camera).toBe(wheel.portrait);
  });

  it('keeps the authored shot on a wide screen and a phone on its side', () => {
    expect(stopFor(wheel, 'desk').camera).toBe(wheel.camera);
    expect(stopFor(wheel, 'landscape').camera).toBe(wheel.camera);
  });

  it('leaves a stop without a portrait shot as it is', () => {
    const plain = TOUR.find((s) => !s.portrait)!;
    expect(stopFor(plain, 'portrait')).toBe(plain);
  });
});

describe('wheel stop (#106)', () => {
  // GraphScene's tour drift turns the eye about the vertical through the
  // target, up to TOUR_DRIFT (8 deg) either way. An off-centre target moves the
  // eye's distance from the globe centre, so check the whole arc stays inside
  // the skin (r 60) with room to spare.
  const DRIFT = (8 * Math.PI) / 180;
  const SKIN = 60;
  const farthest = ({ position: p, target: t }: NonNullable<typeof wheel.camera>) => {
    let max = 0;
    for (let i = -16; i <= 16; i++) {
      const a = (DRIFT * i) / 16;
      const qx = p.x - t.x;
      const qz = p.z - t.z;
      const x = t.x + qx * Math.cos(a) + qz * Math.sin(a);
      const z = t.z - qx * Math.sin(a) + qz * Math.cos(a);
      max = Math.max(max, Math.hypot(x, p.y, z));
    }
    return max;
  };

  it.each([
    ['desk', wheel.camera!],
    ['portrait', wheel.portrait!],
  ])('keeps the %s eye inside the skin through the drift', (_, shot) => {
    expect(farthest(shot)).toBeLessThan(SKIN - 3);
  });
});
