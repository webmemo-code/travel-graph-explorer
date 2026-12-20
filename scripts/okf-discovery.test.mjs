import { describe, expect, it } from 'vitest';
import { fold, parseLinks, placeOf, score, summarise, walk } from './okf-discovery.mjs';

const ROOT = 'https://example.test/okf/';
const PAGES = {
  'index.md': '# Folders\n\n* [Switzerland](switzerland/index.md) - 3 Travel tips\n* [Italy](italy/index.md) - 1 Travel tips\n\n# Destinations\n\n* [Switzerland](destination-switzerland.md) - 3 Travel tips\n',
  'switzerland/index.md': 'Collection: [Switzerland](../destination-switzerland.md)\n\n* [Hiking](hiking/index.md) - 2 documents\n* [Dining](dining/index.md) - 1 documents\n\n* [Glacier Express](glacier-express.md) - By train to Zermatt\n  * Full text: [Glacier Express](glacier-express.article.md)\n',
  'switzerland/hiking/index.md': '* [Morteratsch winter hike](morteratsch.md) - Glacier caves in the Engadin\n* [Fluhalp](../dining/fluhalp.md) - Winter hike with Matterhorn view\n',
  'switzerland/dining/index.md': '* [Fluhalp](fluhalp.md) - Winter hike with Matterhorn view\n',
  'italy/index.md': '* [Dolomites hike](dolomites.md) - A winter hike in Italy\n',
};
const fetcher = (pages = PAGES, failing = []) => async (url) => {
  const rel = url.slice(ROOT.length);
  return failing.includes(rel) ? null : (pages[rel] ?? null);
};
const q = (file, terms, kind = 'gap') => ({ id: file, site: 'travelmemo', kind, terms, expect: { file } });

describe('okf-discovery (#192)', () => {
  it('folds umlauts and accents so German terms match', () => {
    expect(fold('Vrenelisgärtli Wüste Café')).toBe('vrenelisgaertli wueste cafe');
    expect(score('Gletscher im Engadin', ['gletscher', 'engadin', 'zermatt'])).toBe(2);
  });

  it('splits indexes from documents and skips companions and collection pages', () => {
    const { indexes, documents } = parseLinks(PAGES['switzerland/index.md'], `${ROOT}switzerland/index.md`, ROOT);
    expect(indexes.map((i) => i.url)).toEqual([`${ROOT}switzerland/hiking/index.md`, `${ROOT}switzerland/dining/index.md`]);
    expect(documents.map((d) => d.url)).toEqual([`${ROOT}switzerland/glacier-express.md`]);
    expect(parseLinks(PAGES['index.md'], `${ROOT}index.md`, ROOT).documents).toEqual([]);
  });

  it('keeps a document whose description opens with a number (Codex on #215)', () => {
    const { documents } = parseLinks('* [Hike](wanted.md) - 10 km through the valley\n', `${ROOT}index.md`, ROOT);
    expect(documents.map((d) => d.url)).toEqual([`${ROOT}wanted.md`]);
  });

  it('resolves a secondary link to the document in its one canonical folder', () => {
    const { documents } = parseLinks(PAGES['switzerland/hiking/index.md'], `${ROOT}switzerland/hiking/index.md`, ROOT);
    expect(placeOf(documents[1].url, ROOT)).toEqual({ file: 'fluhalp.md', folder: 'switzerland/dining' });
  });

  it('records the first hit and ranks the expected document', async () => {
    const r = await walk(q('morteratsch.md', ['switzerland', 'hiking', 'winter', 'morteratsch']), ROOT, fetcher());
    expect(r).toMatchObject({ complete: true, found: true, path: 'switzerland/hiking/morteratsch.md', first_hit: { fetches: 3 }, rank: 1, top1: true, top3_hit: true, other_top_folder: 0 });
    expect(r.scan.fetches).toBe(5); // the walk goes on to every reachable index
  });

  it('ranks over the whole budget, so a hit can still sit outside the top three (Codex on #215)', async () => {
    const pages = {
      'index.md': '* [A](a/index.md) - 2 documents\n* [B](b/index.md) - 3 documents\n',
      'a/index.md': '* [Wanted](wanted.md) - a hike\n',
      'b/index.md': '* [One](one.md) - hike glacier winter\n* [Two](two.md) - hike glacier winter\n* [Three](three.md) - hike glacier winter\n',
    };
    const r = await walk(q('wanted.md', ['hike', 'glacier', 'winter', 'a']), ROOT, fetcher(pages));
    expect(r).toMatchObject({ found: true, first_hit: { fetches: 2 }, rank: 4, top1: false, top3_hit: false, other_top_folder: 3 });
  });

  it('keeps the strongest entry when two indexes link the same document (Codex on #215)', async () => {
    const pages = {
      'index.md': '* [A](a/index.md) - 1 documents\n* [B](b/index.md) - 2 documents\n',
      'a/index.md': '* [Wanted](../c/wanted.md) - a hike\n',
      'b/index.md': '* [Rival](rival.md) - a winter hike\n* [Wanted](../c/wanted.md) - winter hike to the glacier\n',
    };
    const r = await walk(q('wanted.md', ['hike', 'glacier', 'winter']), ROOT, fetcher(pages));
    expect(r).toMatchObject({ rank: 1, top1: true });
    expect(r.top3[0]).toMatchObject({ file: 'wanted.md', score: 3 });
  });

  it('counts top-three entries under another top folder', async () => {
    // Italy's winter hike outranks the expected Fluhalp entry on these terms.
    const r = await walk(q('fluhalp.md', ['italy', 'dolomites', 'winter', 'hike', 'matterhorn']), ROOT, fetcher());
    expect(r).toMatchObject({ found: true, path: 'switzerland/dining/fluhalp.md', rank: 2, other_top_folder: 1 });
    expect(r.top3.map((d) => d.folder)).toEqual(['italy', 'switzerland/dining', 'switzerland/hiking']);
  });

  it('tells a failed root, an empty root and an exhausted budget apart (Codex on #215)', async () => {
    const terms = ['switzerland', 'hiking'];
    const failedRoot = await walk(q('morteratsch.md', terms), ROOT, fetcher(PAGES, ['index.md']));
    const emptyRoot = await walk(q('morteratsch.md', terms), ROOT, fetcher({ 'index.md': '# Nothing here\n' }));
    const exhausted = await walk(q('dolomites.md', terms), ROOT, fetcher(), 2);
    expect(failedRoot).toMatchObject({ complete: false, found: false, failed: [`${ROOT}index.md`] });
    expect(emptyRoot).toMatchObject({ complete: true, found: false, scan: { fetches: 1, documents: 0 } });
    expect(exhausted).toMatchObject({ complete: true, found: false, scan: { fetches: 2 }, other_top_folder: null });
    const s = summarise([failedRoot, emptyRoot, exhausted]).all;
    expect(s).toMatchObject({ questions: 3, evaluable: 2, incomplete: 1, found: 0, unanswered: 2, other_top_folder: 0 });
  });

  it('totals first-hit cost and ranking hits per site and kind', () => {
    const hit = { site: 'travelmemo', kind: 'gap', complete: true, found: true, first_hit: { fetches: 3, bytes: 10 }, top1: true, top3_hit: true, other_top_folder: 1 };
    const s = summarise([hit, { ...hit, site: 'reisememo', kind: 'control', top1: false, other_top_folder: 0 }]);
    expect(s.all).toMatchObject({ questions: 2, evaluable: 2, found: 2, top1: 1, top3: 2, first_hit_fetches: 6, first_hit_bytes: 20, other_top_folder: 1 });
    expect(s['travelmemo:gap'].top1).toBe(1);
  });
});
