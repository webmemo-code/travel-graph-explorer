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
const fetcher = (failing = []) => async (url) => {
  const rel = url.slice(ROOT.length);
  return failing.includes(rel) ? null : (PAGES[rel] ?? null);
};
const q = (file, terms) => ({ id: 't', site: 'travelmemo', kind: 'gap', terms, expect: { file } });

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

  it('resolves a secondary link to the document in its one canonical folder', () => {
    const { documents } = parseLinks(PAGES['switzerland/hiking/index.md'], `${ROOT}switzerland/hiking/index.md`, ROOT);
    expect(placeOf(documents[1].url, ROOT)).toEqual({ file: 'fluhalp.md', folder: 'switzerland/dining' });
  });

  it('walks best-first and stops when the expected document turns up', async () => {
    const r = await walk(q('morteratsch.md', ['switzerland', 'hiking', 'winter', 'morteratsch']), ROOT, fetcher());
    expect(r).toMatchObject({ found: true, path: 'switzerland/hiking/morteratsch.md', fetches: 3, wrong_destinations: 0, top_matches_expected: true });
  });

  it('counts a top-three document under another top folder as a wrong destination', async () => {
    // Italy's winter hike outranks the expected Fluhalp document on these terms.
    const r = await walk(q('fluhalp.md', ['italy', 'dolomites', 'winter', 'hike', 'matterhorn']), ROOT, fetcher());
    expect(r).toMatchObject({ found: true, path: 'switzerland/dining/fluhalp.md', fetches: 4, top_matches_expected: false });
    expect(r.top3.map((d) => d.folder)).toEqual(['italy', 'switzerland/dining', 'switzerland/hiking']);
    expect(r.wrong_destinations).toBe(1);
  });

  it('leaves wrong destinations unknown when the budget runs out first', async () => {
    const miss = await walk(q('dolomites.md', ['switzerland', 'winter', 'hike']), ROOT, fetcher(), 3);
    expect(miss).toMatchObject({ found: false, fetches: 3, wrong_destinations: null });
  });

  it('records a failed fetch instead of reading it as an empty page', async () => {
    const r = await walk(q('morteratsch.md', ['switzerland', 'hiking']), ROOT, fetcher(['switzerland/hiking/index.md']));
    expect(r.failed).toEqual([`${ROOT}switzerland/hiking/index.md`]);
    expect(r.found).toBe(false);
  });

  it('totals per site and kind', () => {
    const s = summarise([
      { site: 'travelmemo', kind: 'gap', found: true, fetches: 3, bytes: 10, wrong_destinations: 1 },
      { site: 'reisememo', kind: 'control', found: false, fetches: 5, bytes: 20, wrong_destinations: null },
    ]);
    expect(s.all).toEqual({ questions: 2, found: 1, unanswered: 1, fetches: 8, bytes: 30, wrong_destinations: 1 });
    expect(s['travelmemo:gap'].found).toBe(1);
  });
});
