// OKF discovery baseline (#192, section 4). For a fixed bilingual question set, walk each
// blog's OKF bundle from /okf/index.md the way an agent with a fetch budget would: open the
// folder index whose link best matches the question first. For each question it records
// whether the expected document turns up, after how many fetches and bytes, and which three
// documents match best. No model is involved, so the same bundle gives the same result.
//
//   node scripts/okf-discovery.mjs                 run, print a summary, write results/<date>.json
//   node scripts/okf-discovery.mjs --budget 25     folder indexes per question (default 25)
//   node scripts/okf-discovery.mjs --out FILE      where to write the result
//   node scripts/okf-discovery.mjs --label TEXT    what the run measures, e.g. "after entity-map#628"
//
// Only public bundle files are fetched: no analytics, no queries, nothing private.

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const SITES = { travelmemo: 'https://travelmemo.com/okf/', reisememo: 'https://reisememo.ch/okf/' };
export const DEFAULT_BUDGET = 25;

/** Lowercase, umlauts as ae/oe/ue, other accents dropped: "Vrenelisgärtli" → "vrenelisgaertli". */
export function fold(s) {
  return s
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/** How many of the question's terms the text contains (each term once). */
export function score(text, terms) {
  const t = fold(text);
  return terms.filter((term) => t.includes(fold(term))).length;
}

/**
 * The links of one bundle page, split into folder indexes to walk and documents to rank.
 * A document is a list entry linking a .md file that is not an index, a full-text companion
 * (.article.md), a collection page (destination-*.md, the Collection: line) or outside the bundle.
 */
export function parseLinks(md, pageUrl, root) {
  const indexes = [];
  const documents = [];
  for (const line of md.split('\n')) {
    if (/^\s*Collection:/.test(line)) continue;
    const m = /^\s*\*\s+\[([^\]]+)\]\(([^)\s]+)\)(?:\s+-\s+(.*))?$/.exec(line);
    if (!m) continue;
    const [, text, href, desc = ''] = m;
    let url;
    try {
      url = new URL(href, pageUrl).href;
    } catch {
      continue;
    }
    if (!url.startsWith(root) || !url.endsWith('.md')) continue;
    if (url.endsWith('.article.md')) continue;
    const entry = { url, text: `${text} ${desc}`.trim() };
    if (url.endsWith('/index.md')) indexes.push(entry);
    else if (!/\/destination-[^/]+\.md$/.test(url) && !/^\d+\s/.test(desc)) documents.push(entry);
  }
  return { indexes, documents };
}

/** A document's file name and its folder under the bundle root ('' at the root). */
export function placeOf(url, root) {
  const rel = url.slice(root.length);
  const cut = rel.lastIndexOf('/');
  return { file: rel.slice(cut + 1), folder: cut < 0 ? '' : rel.slice(0, cut) };
}

const hrefTerms = (url, root) => url.slice(root.length).replace(/[/_.-]+/g, ' ');

/**
 * Walk one site's bundle for one question. `fetchPage(url)` resolves to the page text or
 * null (a failed fetch is recorded, never treated as an empty page). Best-first: the
 * folder index whose link text and path match most terms opens next; ties keep link order.
 */
export async function walk(question, root, fetchPage, budget = DEFAULT_BUDGET) {
  const queue = [{ url: `${root}index.md`, score: Infinity, order: 0 }];
  const queued = new Set([queue[0].url]);
  const seen = new Map(); // document url → { score, order }
  let order = 1;
  let fetches = 0;
  let bytes = 0;
  const failed = [];
  let found = null;
  while (queue.length && fetches < budget) {
    queue.sort((a, b) => b.score - a.score || a.order - b.order);
    const { url } = queue.shift();
    const page = await fetchPage(url);
    fetches++;
    if (page == null) {
      failed.push(url);
      continue;
    }
    bytes += Buffer.byteLength(page, 'utf8');
    const { indexes, documents } = parseLinks(page, url, root);
    for (const d of documents) {
      if (seen.has(d.url)) continue;
      seen.set(d.url, { score: score(`${d.text} ${hrefTerms(d.url, root)}`, question.terms), order: order++ });
      if (!found && placeOf(d.url, root).file === question.expect.file) found = { url: d.url, fetches, bytes };
    }
    for (const i of indexes) {
      if (queued.has(i.url)) continue;
      queued.add(i.url);
      queue.push({ url: i.url, score: score(`${i.text} ${hrefTerms(i.url, root)}`, question.terms), order: order++ });
    }
    if (found) break;
  }
  const ranked = [...seen.entries()].sort((a, b) => b[1].score - a[1].score || a[1].order - b[1].order);
  const top3 = ranked.slice(0, 3).map(([url, s]) => ({ ...placeOf(url, root), score: s.score }));
  const expectedFolder = found ? placeOf(found.url, root).folder : null;
  return {
    id: question.id,
    site: question.site,
    kind: question.kind,
    found: !!found,
    path: found ? found.url.slice(root.length) : null,
    fetches: found ? found.fetches : fetches,
    bytes: found ? found.bytes : bytes,
    failed,
    top3,
    // A top-three document filed under another top folder than the expected one (only knowable once found).
    wrong_destinations: expectedFolder == null ? null : top3.filter((d) => d.folder.split('/')[0] !== expectedFolder.split('/')[0]).length,
    top_matches_expected: expectedFolder == null ? null : top3[0]?.file === question.expect.file,
  };
}

/** Totals per site and kind (gap: a known index gap; control: a placement that already works). */
export function summarise(results) {
  const groups = {};
  for (const r of results) {
    for (const key of [`${r.site}`, `${r.site}:${r.kind}`, 'all']) {
      const g = (groups[key] ??= { questions: 0, found: 0, unanswered: 0, fetches: 0, bytes: 0, wrong_destinations: 0 });
      g.questions++;
      if (r.found) g.found++;
      else g.unanswered++;
      g.fetches += r.fetches;
      g.bytes += r.bytes;
      g.wrong_destinations += r.wrong_destinations ?? 0;
    }
  }
  return groups;
}

/** A fetcher that counts each page once per run and reports failures as null. */
function liveFetcher() {
  const cache = new Map();
  return async (url) => {
    if (cache.has(url)) return cache.get(url);
    let text = null;
    for (let attempt = 0; attempt < 2 && text == null; attempt++) {
      try {
        const res = await fetch(url, { headers: { 'User-Agent': 'okf-discovery-baseline/1' }, redirect: 'follow' });
        if (res.ok) text = await res.text();
      } catch {
        /* retried once, then recorded as failed */
      }
      if (text == null) await new Promise((r) => setTimeout(r, 1000));
    }
    cache.set(url, text);
    await new Promise((r) => setTimeout(r, 150)); // polite to the blogs
    return text;
  };
}

async function main(argv) {
  const arg = (name, fallback) => {
    const i = argv.indexOf(name);
    return i >= 0 ? argv[i + 1] : fallback;
  };
  const budget = Number(arg('--budget', DEFAULT_BUDGET));
  const { questions } = JSON.parse(readFileSync(join(HERE, 'okf-discovery', 'questions.json'), 'utf8'));
  const fetchPage = liveFetcher();
  const results = [];
  for (const q of questions) results.push(await walk(q, SITES[q.site], fetchPage, budget));
  const date = new Date().toISOString().slice(0, 10);
  const out = arg('--out', join(HERE, 'okf-discovery', 'results', `${date}.json`));
  const summary = summarise(results);
  writeFileSync(out, JSON.stringify({ schema: 'okf-discovery/result@1', run_at: new Date().toISOString(), label: arg('--label', null), budget, summary, results }, null, 2) + '\n');
  for (const r of results)
    console.log(`${r.found ? 'found ' : 'MISSED'} ${r.id.padEnd(22)} ${String(r.fetches).padStart(2)} fetches ${String(Math.round(r.bytes / 1024)).padStart(4)} KB  ${r.path ?? '-'}`);
  for (const [k, g] of Object.entries(summary)) console.log(`${k.padEnd(22)} ${g.found}/${g.questions} found, ${g.fetches} fetches, ${Math.round(g.bytes / 1024)} KB, ${g.wrong_destinations} wrong in top 3`);
  console.log(`wrote ${out}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
