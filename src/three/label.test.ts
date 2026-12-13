import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { around, nudgeDown, pickSlot, screenRect, SLOTS, type Rect } from './label';

describe('nudgeDown (#88)', () => {
  it('keeps a free box where it is', () => {
    expect(nudgeDown([0, 0, 10, 5], [[20, 0, 30, 5]])).toEqual([0, 0, 10, 5]);
  });

  it('steps a clashing box below everything it hits', () => {
    expect(nudgeDown([0, 0, 10, 5], [[5, 2, 15, 8], [0, 9, 10, 14]])).toEqual([0, 15, 10, 20]);
  });

  it('drops a box pushed past the bottom of the viewport', () => {
    // Codex on #95: the nudged box landed at y 101-117 on a 100 px canvas and still took a budget slot.
    expect(nudgeDown([0, 80, 10, 96], [[0, 80, 10, 100]], 200, 100)).toBeNull();
  });

  it('drops a side-anchored box past a horizontal edge', () => {
    expect(nudgeDown([190, 10, 230, 26], [], 200, 100)).toBeNull();
    expect(nudgeDown([150, 10, 190, 26], [], 200, 100)).toEqual([150, 10, 190, 26]);
  });

  it('gives up after a dozen steps', () => {
    const stack = Array.from({ length: 20 }, (_, i) => [0, i * 6, 10, i * 6 + 5] as [number, number, number, number]);
    expect(nudgeDown([0, 0, 10, 5], stack)).toBeNull();
  });
});

describe('label obstacles (#88)', () => {
  it('treats a portrait box as taken, so a nudged label steps below it', () => {
    expect(nudgeDown([10, 10, 60, 26], [[0, 0, 100, 100]], 400, 300)).toEqual([10, 101, 60, 117]);
  });
});

describe('relocated labels around a stand-in (#158)', () => {
  // A 60 x 16 label whose point sits at (200, 200) on a 400 x 400 canvas.
  const boxes = around(200, 200, 60, 16);
  const all: Rect = [0, 0, 400, 400];
  const slot = (name: (typeof SLOTS)[number]) => SLOTS.indexOf(name);

  it('lays the slots out above, below, right and left of the point', () => {
    expect(boxes).toEqual([
      [170, 178, 230, 194],
      [170, 206, 230, 222],
      [207, 192, 267, 208],
      [133, 192, 193, 208],
    ]);
  });

  it('stays above its point when that is clear', () => {
    expect(pickSlot(boxes, [], all)).toBe(slot('above'));
  });

  it('tries below, then right, then left when the badge covers the usual place', () => {
    const badge: Rect = [180, 150, 220, 190];
    expect(pickSlot(boxes, [badge], all)).toBe(slot('below'));
    expect(pickSlot(boxes, [badge, [160, 210, 235, 240]], all)).toBe(slot('right'));
    expect(pickSlot(boxes, [badge, [160, 210, 235, 240], [240, 195, 300, 215]], all)).toBe(slot('left'));
  });

  it('only takes a slot inside the free area: below clears the badge but sits under the sheet (Codex on #158)', () => {
    const badge: Rect = [180, 150, 220, 190];
    const free: Rect = [0, 60, 400, 215]; // the details sheet starts at y 215
    expect(pickSlot(boxes, [badge], free)).toBe(slot('right'));
  });

  it('counts the free area for the usual place too: above, under the readers bar, moves below', () => {
    expect(pickSlot(boxes, [], [0, 190, 400, 400])).toBe(slot('below'));
  });

  it('keeps the slot it took while it still qualifies, even when an earlier one frees up', () => {
    expect(pickSlot(boxes, [], all, slot('right'))).toBe(slot('right'));
    // ... and leaves it once it stops qualifying, for the first that does.
    expect(pickSlot(boxes, [[240, 195, 300, 215]], all, slot('right'))).toBe(slot('above'));
  });

  it('is hidden when no slot qualifies', () => {
    expect(pickSlot(boxes, [[100, 150, 300, 250]], all)).toBeNull();
  });
});

describe('slots around a point behind the badge (#158)', () => {
  it('pushes below, right and left clear of the badge, so one qualifies', () => {
    const badge: Rect = [150, 160, 250, 240]; // the point (200, 200) sits inside it
    const boxes = around(200, 200, 60, 16, badge);
    expect(boxes[1]).toEqual([170, 244, 230, 260]);
    expect(boxes[2]).toEqual([254, 192, 314, 208]);
    expect(boxes[3]).toEqual([86, 192, 146, 208]);
    expect(pickSlot(around(200, 200, 60, 16), [badge], [0, 0, 400, 400])).toBeNull(); // without: all on the badge
    expect(pickSlot(boxes, [badge], [0, 0, 400, 400])).toBe(1);
  });
});

describe('screen box of a shape the camera passes through (Codex on #165)', () => {
  // Camera at the origin looking down -z, near plane at z = -1, a 100 x 100 screen.
  const camera = new THREE.PerspectiveCamera(90, 1, 1, 100);
  camera.updateMatrixWorld();
  const px = (x: number, z: number) => ((x / -z + 1) / 2) * 100; // tan(45°) = 1
  const box = (x0: number, x1: number, z0: number, z1: number) => {
    const out: THREE.Vector3[] = [];
    for (const x of [x0, x1]) for (const y of [-0.5, 0.5]) for (const z of [z0, z1]) out.push(new THREE.Vector3(x, y, z));
    return out;
  };

  it('in front of the near plane, is the plain projection', () => {
    const r = screenRect(box(0.2, 0.6, -4, -2), camera, 100, 100)!;
    expect(r[0]).toBeCloseTo(px(0.2, -4));
    expect(r[2]).toBeCloseTo(px(0.6, -2));
  });

  it('straddling it, reaches the cut at the near plane, past the corners in front', () => {
    // Front corners at z = -3 project to x <= 75; the box's edges cross the near plane at x = 1.5, right of the screen.
    const r = screenRect(box(0.5, 1.5, -3, -0.2), camera, 100, 100)!;
    expect(px(1.5, -3)).toBe(75);
    expect(r[2]).toBeCloseTo(px(1.5, -1)); // 125
    expect(r[0]).toBeCloseTo(px(0.5, -3));
  });

  it('wholly behind it, is null', () => {
    expect(screenRect(box(-1, 1, -0.5, 0.5), camera, 100, 100)).toBeNull();
  });
});
