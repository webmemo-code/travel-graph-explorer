import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { LiveLayer, SAT_RADIUS, type LiveContext } from './live';
import type { Labels } from './label';
import { KNOWN_BOTS, type LiveBot, type LiveBySite } from '../data/live';

// The layer draws its dot and ring textures on a canvas and loads bot icons as images:
// a no-op 2D context and an image that never loads are enough here.
const ctx2d: unknown = new Proxy({}, { get: () => () => ({ addColorStop() {} }) });
const realDocument = (globalThis as { document?: unknown }).document;
beforeAll(() => {
  (globalThis as { document?: unknown }).document = {
    createElement: () => ({ width: 0, height: 0, getContext: () => ctx2d }),
    createElementNS: () => ({ style: {}, addEventListener() {}, removeEventListener() {} }),
  };
});
afterAll(() => {
  (globalThis as { document?: unknown }).document = realDocument;
});

/** Records what the layer labels, keyed like Labels. */
function stubLabels() {
  const set = new Map<string, string>();
  const labels = {
    set: (key: string, text: string | null) => void (text === null ? set.delete(key) : set.set(key, text)),
    move: () => {},
  } as unknown as Labels;
  return { labels, set };
}

const entities: Record<string, [number, number, number]> = {
  'places/zermatt': [10, 5, 20],
  'topics/architecture': [0, 2, 0],
  'organizations/aman': [-12, -8, 15],
};
const ctx: LiveContext = {
  atlas: null,
  tile: () => null,
  destination: (_site, id) => (id === 7 ? new THREE.Vector3(0, 0, 60) : null),
  entity: (key) => (entities[key] ? { x: entities[key][0], y: entities[key][1], z: entities[key][2] } : null),
  name: () => null,
};
const fetch = (bot: string, target: Partial<LiveBot>, seconds_ago: number, country?: string): LiveBot =>
  ({ bot, route: target.kind === 'post' ? 'okf' : 'ontology', seconds_ago, country, ...target }) as LiveBot;
const snap = (bots: LiveBot[]) => ({ generated: '', window_minutes: 30, readers_status: 'ok', readers: [], readers_unmatched: 0, bots });

describe('LiveLayer: one satellite per bot (#154)', () => {
  // One bot fetching on both blogs, from three request countries (one missing), plus a second bot.
  const data = {
    travelmemo: snap([
      fetch('gptbot', { kind: 'entity', entity: 'places/zermatt' }, 10, 'US'),
      fetch('gptbot', { kind: 'post', post: 7 }, 20, 'IE'),
      fetch('claudebot', { kind: 'entity', entity: 'organizations/aman' }, 40, 'US'),
    ]),
    reisememo: snap([fetch('gptbot', { kind: 'entity', entity: 'topics/architecture' }, 30)]),
  } as unknown as LiveBySite;
  const rows = [
    'b:travelmemo:gptbot:ontology:places/zermatt',
    'b:travelmemo:gptbot:okf:7',
    'b:reisememo:gptbot:ontology:topics/architecture',
  ];

  it('draws one marker for the bot, whatever the country, and keeps every fetch reachable from it', () => {
    const { labels, set } = stubLabels();
    const layer = new LiveLayer(labels);
    layer.set(data, ctx);
    expect([...set.keys()].filter((k) => k.startsWith('live-bot:')).sort()).toEqual(['live-bot:claudebot', 'live-bot:gptbot']);
    expect(set.get('live-bot:gptbot')).toBe('GPTBot · OpenAI');
    const paths = rows.map((r) => layer.pathOf(r));
    for (const [i, p] of paths.entries()) expect(p, rows[i]).not.toBeNull();
    const origin = paths[0]!.points[0];
    for (const p of paths) {
      expect(p!.sat).toBe('live-bot:gptbot');
      expect(p!.points[0].distanceTo(origin)).toBeLessThan(1e-9);
    }
    // Each fetch ends at its own target.
    expect(paths[0]!.points[paths[0]!.points.length - 1].toArray()).toEqual(entities['places/zermatt']);
    expect(paths[2]!.points[paths[2]!.points.length - 1].toArray()).toEqual(entities['topics/architecture']);
  });

  it('labels a bot with no known operator as such', () => {
    const { labels, set } = stubLabels();
    new LiveLayer(labels).set({ travelmemo: snap([fetch('newbot-x', { kind: 'entity', entity: 'places/zermatt' }, 5, 'US')]) } as unknown as LiveBySite, ctx);
    expect(set.get('live-bot:newbot-x')).toBe('newbot-x · location unknown');
  });

  it('keeps every known bot clear of the others in the scene', () => {
    // Distances as drawn, not in degrees: near the pole many degrees of longitude are a short step (#225).
    const layer = new LiveLayer(stubLabels().labels);
    layer.set({ travelmemo: snap(KNOWN_BOTS.map((b) => fetch(b, { kind: 'entity', entity: 'places/zermatt' }, 5))) } as unknown as LiveBySite, ctx);
    const at = KNOWN_BOTS.map((b) => layer.pathOf(`b:travelmemo:${b}:ontology:places/zermatt`)!.points[0]);
    // Two badges can never touch from 2 radii on; the tightest pairs sit just under that (4.4 units).
    for (let i = 0; i < at.length; i++)
      for (let j = i + 1; j < at.length; j++) expect(at[i].distanceTo(at[j]), `${KNOWN_BOTS[i]} / ${KNOWN_BOTS[j]}`).toBeGreaterThan(1.8 * SAT_RADIUS);
  });
});

describe('LiveLayer: satellites outlive a poll (#168)', () => {
  const both = {
    travelmemo: snap([fetch('gptbot', { kind: 'entity', entity: 'organizations/aman' }, 10, 'US'), fetch('claudebot', { kind: 'entity', entity: 'places/zermatt' }, 40, 'US')]),
  } as unknown as LiveBySite;
  const gptOnly = { travelmemo: snap([fetch('gptbot', { kind: 'entity', entity: 'organizations/aman' }, 30, 'US')]) } as unknown as LiveBySite;
  const centre = (pts: THREE.Vector3[]) => pts.reduce((a, p) => a.add(p), new THREE.Vector3()).divideScalar(pts.length);

  it('keeps the marker where it is and its caption up across a feed update', () => {
    const { labels, set } = stubLabels();
    const dropped: string[] = [];
    const watched = { ...labels, set: (key: string, text: string | null, ...rest: unknown[]) => {
      if (text === null) dropped.push(key);
      (labels.set as (...a: unknown[]) => void)(key, text, ...rest);
    } } as unknown as Labels;
    const layer = new LiveLayer(watched);
    layer.set(both, ctx);
    layer.tick(1, new THREE.Vector3(0, 0, 200));
    const before = centre(layer.satCorners('live-bot:gptbot')!);
    layer.set(both, ctx); // the next poll, before any frame
    const after = centre(layer.satCorners('live-bot:gptbot')!);
    expect(after.distanceTo(before)).toBeLessThan(1e-9);
    expect(dropped).not.toContain('live-bot:gptbot');
    expect(set.has('live-bot:gptbot')).toBe(true);
  });

  it('draws a new marker at its anchor before the first frame, never at the origin', () => {
    const { labels } = stubLabels();
    const layer = new LiveLayer(labels);
    layer.set(both, ctx);
    const c = centre(layer.satCorners('live-bot:gptbot')!);
    expect(c.length()).toBeGreaterThan(50); // on its orbit, out past the dome's middle
  });

  it('removes a bot that left the feed, marker and caption', () => {
    const { labels, set } = stubLabels();
    const layer = new LiveLayer(labels);
    layer.set(both, ctx);
    layer.set(gptOnly, ctx);
    expect(layer.satCorners('live-bot:claudebot')).toBeNull();
    expect(set.has('live-bot:claudebot')).toBe(false);
    expect(set.has('live-bot:gptbot')).toBe(true);
  });

  it('removes the marker when the selected blog misses a poll, and recovers after', () => {
    const { labels, set } = stubLabels();
    const layer = new LiveLayer(labels);
    layer.set(gptOnly, ctx);
    expect(() => layer.set({ travelmemo: undefined } as unknown as LiveBySite, { ...ctx, atlas: {} as LiveContext['atlas'] })).not.toThrow();
    expect(layer.satCorners('live-bot:gptbot')).toBeNull();
    expect(set.has('live-bot:gptbot')).toBe(false);
    layer.set(gptOnly, ctx);
    expect(centre(layer.satCorners('live-bot:gptbot')!).length()).toBeGreaterThan(50);
    expect(set.has('live-bot:gptbot')).toBe(true);
  });

  it('removes every marker when live data goes away', () => {
    const { labels, set } = stubLabels();
    const layer = new LiveLayer(labels);
    layer.set(both, ctx);
    layer.set(null, ctx);
    expect(layer.satCorners('live-bot:gptbot')).toBeNull();
    expect([...set.keys()].some((k) => k.startsWith('live-bot:'))).toBe(false);
  });
});

describe('LiveLayer: dashed lines reuse their distance buffer (#163)', () => {
  const two = {
    travelmemo: snap([fetch('gptbot', { kind: 'entity', entity: 'organizations/aman' }, 10, 'US'), fetch('gptbot', { kind: 'entity', entity: 'places/zermatt' }, 20, 'US')]),
  } as unknown as LiveBySite;
  type Inner = {
    sats: Map<string, { beams: THREE.LineSegments }>;
    botPaths: Map<string, unknown>;
    proxy: { beam: THREE.Line; link: THREE.Line } | null;
  };
  const dist = (g: THREE.BufferGeometry) => g.getAttribute('lineDistance') as THREE.BufferAttribute | undefined;

  it('keeps one satellite beam attribute across frames, matching Three', () => {
    const { labels } = stubLabels();
    const layer = new LiveLayer(labels);
    layer.set(two, ctx);
    const inner = layer as unknown as Inner;
    const beams = inner.sats.get('gptbot')!.beams;
    layer.tick(0, new THREE.Vector3(0, 0, 200));
    const attr = dist(beams.geometry)!;
    const arr = attr.array;
    for (let f = 1; f <= 120; f++) layer.tick(f / 60, new THREE.Vector3(0, 0, 200));
    expect(dist(beams.geometry)).toBe(attr);
    expect(attr.array).toBe(arr);
    const ref = new THREE.LineSegments(beams.geometry.clone());
    ref.computeLineDistances();
    const want = dist(ref.geometry)!.array;
    [...attr.array].forEach((d, i) => expect(d).toBeCloseTo(want[i], 4));
  });

  it('skips a satellite with no beams', () => {
    const { labels } = stubLabels();
    const layer = new LiveLayer(labels);
    const offMap = { travelmemo: snap([fetch('gptbot', { kind: 'entity', entity: 'nowhere/x' }, 10, 'US')]) } as unknown as LiveBySite;
    layer.set(offMap, ctx);
    for (let f = 0; f < 3; f++) layer.tick(f / 60, new THREE.Vector3(0, 0, 200));
    expect(dist((layer as unknown as Inner).sats.get('gptbot')!.beams.geometry)).toBeUndefined();
  });

  it('keeps the proxy beam and link attributes through its fade in and out', () => {
    const { labels } = stubLabels();
    const layer = new LiveLayer(labels);
    layer.set(two, ctx);
    const inner = layer as unknown as Inner;
    layer.tick(0, new THREE.Vector3(0, 0, 200));
    layer.setProxy([...inner.botPaths.keys()][0], new THREE.Vector3(5, 5, 40));
    layer.tick(1 / 60, new THREE.Vector3(0, 0, 200));
    const p = inner.proxy!;
    const beam = dist(p.beam.geometry)!;
    const link = dist(p.link.geometry)!;
    for (let f = 2; f <= 60; f++) layer.tick(f / 60, new THREE.Vector3(0, 0, 200));
    layer.setProxy(null);
    for (let f = 61; f <= 70; f++) layer.tick(f / 60, new THREE.Vector3(0, 0, 200));
    expect(inner.proxy).not.toBeNull(); // still fading out
    expect(dist(p.beam.geometry)).toBe(beam);
    expect(dist(p.link.geometry)).toBe(link);
    const pos = p.beam.geometry.getAttribute('position');
    const a = new THREE.Vector3().fromBufferAttribute(pos, 0);
    const b = new THREE.Vector3().fromBufferAttribute(pos, 1);
    expect(beam.getX(1)).toBeCloseTo(a.distanceTo(b), 4);
  });
});
