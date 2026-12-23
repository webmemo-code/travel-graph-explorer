import { describe, expect, it } from 'vitest';
import { buildArticleIndex, completenessLosses, lastCompleteBySite, parseFrontMatter, renderMarkdown, validateRemovals, validateSnapshot } from './lib.mjs';

const snapshot = () => ({
  schema: 'ontology-cube/graph@1',
  sites: [
    { key: 'travelmemo', name: 'Travelmemo', language: 'en', url: 'https://travelmemo.com', posts: 2 },
    { key: 'reisememo', name: 'Reisememo', language: 'de', url: 'https://reisememo.ch', posts: 1 },
  ],
  nodes: [
    { key: 'places/europe', type: 'Place', label: { en: 'Europe', de: 'Europa' } },
    { key: 'places/switzerland', type: 'Country', label: { en: 'Switzerland', de: 'Schweiz' } },
    { key: 'places/italy', type: 'Country', label: { en: 'Italy', de: 'Italien' } },
    { key: 'places/zermatt', type: 'City', label: { en: 'Zermatt', de: 'Zermatt' } },
    { key: 'places/lake-lugano', type: 'BodyOfWater', label: { en: 'Lake Lugano', de: 'Luganersee' } },
    { key: 'topics/hiking', type: 'DefinedTerm', label: { en: 'Hiking', de: 'Wandern' } },
    { key: 'people/walter-schaerer', type: 'Person', label: { en: 'Walter Schärer' } },
  ],
  edges: [
    { from: 'places/switzerland', to: 'places/europe', rel: 'parent' },
    { from: 'places/zermatt', to: 'places/switzerland', rel: 'parent' },
    { from: 'places/lake-lugano', to: 'places/switzerland', rel: 'parent' },
    { from: 'places/lake-lugano', to: 'places/italy', rel: 'parent' },
  ],
  posts: [
    { site: 'travelmemo', id: 1, url: 'https://travelmemo.com/zermatt-hike', entities: ['people/walter-schaerer', 'places/zermatt', 'topics/hiking'], pair: 'reisememo:9' },
    { site: 'travelmemo', id: 2, url: 'https://travelmemo.com/lake-lugano', entities: ['places/lake-lugano'] },
    { site: 'reisememo', id: 9, url: 'https://reisememo.ch/zermatt-wanderung', entities: ['topics/hiking'] },
  ],
});
const headings = () => ({
  schema: 'ontology-cube/headings@1',
  posts: {
    'travelmemo:1': { title: 'Hiking in Zermatt' },
    'travelmemo:2': { title: 'Lake Lugano' },
    'reisememo:9': { title: 'Wandern in Zermatt' },
  },
});

describe('validateSnapshot', () => {
  it('accepts a consistent snapshot', () => {
    expect(validateSnapshot(snapshot(), headings())).toEqual([]);
  });

  it('lists every problem at once', () => {
    const g = snapshot();
    g.posts[0].pair = 'reisememo:404';
    g.posts[1].url = 'https://reisememo.ch/wrong-blog';
    g.posts[2].entities.push('topics/missing');
    const h = headings();
    delete h.posts['travelmemo:2'];
    const errors = validateSnapshot(g, h);
    expect(errors).toHaveLength(4);
    expect(errors.join('\n')).toMatch(/reisememo:404/);
    expect(errors.join('\n')).toMatch(/not on https:\/\/travelmemo.com/);
    expect(errors.join('\n')).toMatch(/unknown entity topics\/missing/);
    expect(errors.join('\n')).toMatch(/no title/);
  });

  it('refuses a blog with no posts (an incomplete export)', () => {
    const g = snapshot();
    g.posts = g.posts.filter((p) => p.site !== 'reisememo');
    g.posts[0].pair = undefined;
    expect(validateSnapshot(g, headings()).join('\n')).toMatch(/reisememo: no posts/);
  });

  it('refuses a snapshot whose blog record is missing entirely', () => {
    const g = snapshot();
    g.sites = g.sites.filter((s) => s.key !== 'reisememo');
    g.posts = g.posts.filter((p) => p.site !== 'reisememo');
    g.posts[0].pair = undefined;
    expect(validateSnapshot(g, headings()).join('\n')).toMatch(/blog reisememo is missing/);
  });

  it('refuses an empty snapshot', () => {
    const g = { ...snapshot(), sites: [], nodes: [], edges: [], posts: [] };
    const errors = validateSnapshot(g, headings());
    expect(errors).toEqual(['graph.json: blog travelmemo is missing from the snapshot', 'graph.json: blog reisememo is missing from the snapshot']);
  });

  it('names both ends of a broken edge, whatever its relation', () => {
    const g = snapshot();
    g.edges[1].to = 'places/nonexistent';
    g.edges.push({ from: 'places/gone', to: 'places/italy', rel: 'itinerary' });
    expect(validateSnapshot(g, headings())).toEqual([
      'parent edge places/zermatt → places/nonexistent: unknown entity places/nonexistent',
      'itinerary edge places/gone → places/italy: unknown entity places/gone',
    ]);
  });

  it('refuses a counterpart on the same blog', () => {
    const g = snapshot();
    g.posts[0].pair = 'travelmemo:2';
    expect(validateSnapshot(g, headings()).join('\n')).toMatch(/same blog/);
  });
});

describe('buildArticleIndex', () => {
  const [tm, rm] = buildArticleIndex(snapshot(), headings());

  it('groups by country through the place hierarchy', () => {
    expect(tm.groups.map((g) => g.label)).toEqual(['Italy', 'Switzerland']);
    // A lake on the border is listed under both countries.
    expect(tm.groups.find((g) => g.label === 'Italy').articles.map((a) => a.title)).toEqual(['Lake Lugano']);
    expect(tm.groups.find((g) => g.label === 'Switzerland').articles.map((a) => a.title)).toEqual(['Hiking in Zermatt', 'Lake Lugano']);
  });

  it('puts articles without a country last, labelled in the blog language', () => {
    expect(rm.groups.map((g) => g.label)).toEqual(['Ohne Land']);
  });

  it('labels entities in the blog language and leaves authors out', () => {
    const zermatt = tm.groups.find((g) => g.label === 'Switzerland').articles[0];
    expect(zermatt.entities.map((e) => e.label)).toEqual(['Hiking', 'Zermatt']);
    expect(rm.groups[0].articles[0].entities.map((e) => e.label)).toEqual(['Wandern']);
  });

  it('links the explicit counterpart only', () => {
    const zermatt = tm.groups.find((g) => g.label === 'Switzerland').articles[0];
    expect(zermatt.counterpart).toEqual({ key: 'reisememo:9', title: 'Wandern in Zermatt', url: 'https://reisememo.ch/zermatt-wanderung', site: 'Reisememo' });
    // The German post carries no link of its own, and sharing an entity is not one.
    expect(rm.groups[0].articles[0].counterpart).toBeNull();
    expect(tm.paired).toBe(1);
  });
});

describe('markdown', () => {
  it('reads front matter', () => {
    expect(parseFrontMatter('---\ntitle: Hello\norder: 2\n---\nBody')).toEqual({ meta: { title: 'Hello', order: '2' }, body: 'Body' });
  });

  it('rewrites links between guide pages and anchors headings', () => {
    const html = renderMarkdown('## Places and paths\n\nSee [OKF](okf.md#the-directory-tree) and [llms](https://llmstxt.org/x.md).');
    expect(html).toContain('<h2 id="places-and-paths">');
    expect(html).toContain('href="okf.html#the-directory-tree"');
    expect(html).toContain('href="https://llmstxt.org/x.md"');
  });
});

describe('lastCompleteBySite (#192)', () => {
  const snap = (name, travelmemo, reisememo) => ({
    name,
    graph: { sites: Object.entries({ travelmemo, reisememo }).map(([key, incomplete]) => ({ key, ...(incomplete === null ? {} : { okf_coverage: { incomplete } }) })) },
  });
  const names = (m) => Object.fromEntries([...m].map(([k, v]) => [k, v.name]));

  it('finds each blog its own newest complete snapshot', () => {
    expect(names(lastCompleteBySite([snap('c', false, true), snap('b', true, true), snap('a', false, false)]))).toEqual({ travelmemo: 'c', reisememo: 'a' });
  });
  it('never takes a snapshot without the field for complete', () => {
    expect(names(lastCompleteBySite([snap('b', false, null), snap('a', null, null)]))).toEqual({ travelmemo: 'b' });
  });
  it('reads no further than it needs', () => {
    const read = [];
    const feed = function* () {
      for (const s of [snap('c', false, false), snap('b', false, false)]) {
        read.push(s.name);
        yield s;
      }
    };
    lastCompleteBySite(feed());
    expect(read).toEqual(['c']);
  });
});

describe('completenessLosses (#192)', () => {
  // One blog of `n` articles, each with a Markdown link and coordinates.
  const blog = (n) => {
    const posts = Array.from({ length: n }, (_, i) => ({ site: 'reisememo', id: i + 1, url: `https://reisememo.ch/p${i + 1}`, entities: [], geo: { lat: 46, lon: 7 } }));
    const heads = Object.fromEntries(posts.map((p) => [`reisememo:${p.id}`, { title: `P${p.id}`, okf: `https://reisememo.ch/okf/p${p.id}.md` }]));
    return { graph: { posts }, headings: { posts: heads } };
  };
  const strip = (snap, item, every) => {
    const s = structuredClone(snap);
    s.graph.posts.forEach((p, i) => {
      if (i % every) return;
      if (item === 'geo') delete p.geo;
      else s.headings.posts[`reisememo:${p.id}`].okf = '';
    });
    return s;
  };

  it('rejects unchanged post totals with half the document fetches failing', () => {
    const base = blog(696);
    const errors = completenessLosses(base, strip(base, 'okf', 2));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/^reisememo: 348 of 696 articles lost their Markdown link \(limit 13\): reisememo:1, reisememo:3/);
  });

  it('rejects lost coordinates on their own', () => {
    const base = blog(600);
    expect(completenessLosses(base, strip(base, 'geo', 3)).join('\n')).toMatch(/200 of 600 articles lost their coordinates/);
  });

  it('accepts a loss within the limit and a deleted article', () => {
    const base = blog(100);
    const next = strip(base, 'okf', 25); // 4 lost, limit 5
    next.graph.posts.pop(); // deleted, not lost
    expect(completenessLosses(base, next)).toEqual([]);
  });

  it('leaves reviewed removals out, per item', () => {
    const base = blog(10);
    const next = strip(strip(base, 'geo', 1), 'okf', 1); // all 10 lose both
    const removals = { removals: base.graph.posts.map((p) => ({ post: `reisememo:${p.id}`, items: ['geo'], reason: 'withdrawn', issue: 1 })) };
    const errors = completenessLosses(base, next, removals);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/Markdown link/);
  });

  it('checks the removals list', () => {
    expect(validateRemovals({ removals: [] })).toEqual([]);
    expect(validateRemovals({})).toHaveLength(1);
    expect(validateRemovals({ removals: [{ post: 'reisememo:1', items: ['title'], reason: '', issue: 'x' }] })).toHaveLength(3);
  });
});
