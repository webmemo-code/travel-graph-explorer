// OKF discovery measurement (#192, section 4): index-entry ranking. For a fixed bilingual
// question set, walk each blog's OKF bundle from /okf/index.md the way an agent with a fetch
// budget would, opening the folder index whose link best matches the question first. Two
// separate readings per question (Codex on #215):
//   first hit  fetches and bytes until the expected document's index entry first appears
//   ranking    every document entry seen within the full budget, ranked by term match;
//              the walk never stops early, so the answer key cannot pick the competitors
// This ranks index entries, not passages. No model is involved: the same bundle gives the
// same result. A question with a failed fetch is incomplete and counted apart.
//
//   node scripts/okf-discovery.mjs                 run, write results/<date>.m2.json
//   node scripts/okf-discovery.mjs --budget 25     folder indexes per question (default 25)
//   node scripts/okf-discovery.mjs --out FILE      where to write the result
//   node scripts/okf-discovery.mjs --label TEXT    what the run measures, e.g. "after entity-map#628"
//   node scripts/okf-discovery.mjs --force         overwrite an existing result file
//   node scripts/okf-discovery.mjs --set hard      questions-hard.json, written to <date>.m2.hard.json
//
// Exit code 2 when a question is incomplete. Only public bundle files are fetched.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const SITES = { travelmemo: 'https://travelmemo.com/okf/', reisememo: 'https://reisememo.ch/okf/' };
export const DEFAULT_BUDGET = 25;
/** The scoring method; a result file names it, and a comparison needs the same one on both sides. */
export const METHOD = 'okf-discovery/2 index-entry ranking, full budget';
const METHOD_TAG = 'm2';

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
 * (.article.md), a collection page (destination-*.md, the Collection: line) or outside the
 * bundle. Collections are told apart by their links, not their text: a description may well
 * open with a number ("10 km through the valley", Codex on #215).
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
    else if (!/\/destination-[^/]+\.md$/.test(url)) documents.push(entry);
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
 * null (a failed fetch is recorded, never treated as an empty page). Best-first: the folder
 * index whose link text and path match most terms opens next; ties keep link order. The walk
 * uses the whole budget (or every reachable index) whatever it finds. A document linked from
 * several indexes keeps its strongest entry.
 */
export async function walk(question, root, fetchPage, budget = DEFAULT_BUDGET) {
  const queue = [{ url: `${root}index.md`, score: Infinity, order: 0 }];
  const queued = new Set([queue[0].url]);
  const seen = new Map(); // document url → { score, order }
  let order = 1;
  let fetches = 0;
  let bytes = 0;
  const failed = [];
  let firstHit = null;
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
      const s = score(`${d.text} ${hrefTerms(d.url, root)}`, question.terms);
      const prev = seen.get(d.url);
      if (!prev) seen.set(d.url, { score: s, order: order++ });
      else if (s > prev.score) prev.score = s;
      if (!firstHit && placeOf(d.url, root).file === question.expect.file) firstHit = { url: d.url, fetches, bytes };
    }
    for (const i of indexes) {
      if (queued.has(i.url)) continue;
      queued.add(i.url);
      queue.push({ url: i.url, score: score(`${i.text} ${hrefTerms(i.url, root)}`, question.terms), order: order++ });
    }
  }
  const ranked = [...seen.entries()].sort((a, b) => b[1].score - a[1].score || a[1].order - b[1].order);
  const at = ranked.findIndex(([url]) => placeOf(url, root).file === question.expect.file);
  const rank = at < 0 ? null : at + 1;
  const top3 = ranked.slice(0, 3).map(([url, s]) => ({ ...placeOf(url, root), score: s.score }));
  const topFolder = (folder) => folder.split('/')[0];
  const expectedTop = firstHit ? topFolder(placeOf(firstHit.url, root).folder) : null;
  return {
    id: question.id,
    site: question.site,
    kind: question.kind,
    complete: failed.length === 0,
    failed,
    found: !!firstHit,
    path: firstHit ? firstHit.url.slice(root.length) : null,
    first_hit: firstHit ? { fetches: firstHit.fetches, bytes: firstHit.bytes } : null,
    scan: { fetches, bytes, documents: seen.size },
    rank,
    top1: rank === 1,
    top3_hit: rank != null && rank <= 3,
    top3,
    // Top-three entries filed under another top folder than the expected document (unknown until it is seen).
    other_top_folder: expectedTop == null ? null : top3.filter((d) => topFolder(d.folder) !== expectedTop).length,
  };
}

/**
 * Totals per site, per site and kind (gap: a known index gap; control: a placement that
 * already works) and overall. Incomplete questions (a failed fetch) are counted apart:
 * found, unanswered, top-1 and top-3 cover the evaluable ones only.
 */
export function summarise(results) {
  const groups = {};
  for (const r of results) {
    for (const key of [`${r.site}`, `${r.site}:${r.kind}`, 'all']) {
      const g = (groups[key] ??= { questions: 0, evaluable: 0, incomplete: 0, found: 0, unanswered: 0, top1: 0, top3: 0, first_hit_fetches: 0, first_hit_bytes: 0, other_top_folder: 0 });
      g.questions++;
      if (!r.complete) {
        g.incomplete++;
        continue;
      }
      g.evaluable++;
      if (!r.found) {
        g.unanswered++;
        continue;
      }
      g.found++;
      if (r.top1) g.top1++;
      if (r.top3_hit) g.top3++;
      g.first_hit_fetches += r.first_hit.fetches;
      g.first_hit_bytes += r.first_hit.bytes;
      g.other_top_folder += r.other_top_folder;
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
  const set = arg('--set', null);
  if (set != null && !/^[a-z0-9-]+$/.test(set)) throw new Error(`--set takes a short name, got ${set}`);
  const { questions } = JSON.parse(readFileSync(join(HERE, 'okf-discovery', set ? `questions-${set}.json` : 'questions.json'), 'utf8'));
  const date = new Date().toISOString().slice(0, 10);
  const out = arg('--out', join(HERE, 'okf-discovery', 'results', `${date}.${METHOD_TAG}${set ? `.${set}` : ''}.json`));
  if (existsSync(out) && !argv.includes('--force')) throw new Error(`${out} exists: a run is kept as recorded (pass --force or --out)`);
  const fetchPage = liveFetcher();
  const results = [];
  for (const q of questions) results.push(await walk(q, SITES[q.site], fetchPage, budget));
  const summary = summarise(results);
  writeFileSync(out, JSON.stringify({ schema: 'okf-discovery/result@2', method: METHOD, set: set ?? 'default', run_at: new Date().toISOString(), label: arg('--label', null), budget, summary, results }, null, 2) + '\n');
  for (const r of results) {
    const state = !r.complete ? 'INCOMPLETE' : r.found ? `rank ${r.rank}` : 'MISSED';
    const hit = r.first_hit ? `${r.first_hit.fetches} fetches ${Math.round(r.first_hit.bytes / 1024)} KB` : '-';
    console.log(`${state.padEnd(10)} ${r.id.padEnd(22)} first hit ${hit.padEnd(20)} ${r.path ?? '-'}`);
  }
  for (const [k, g] of Object.entries(summary))
    console.log(`${k.padEnd(20)} ${g.evaluable}/${g.questions} evaluable, ${g.found} found, top-1 ${g.top1}, top-3 ${g.top3}, first hit ${g.first_hit_fetches} fetches ${Math.round(g.first_hit_bytes / 1024)} KB, ${g.other_top_folder} other top folder`);
  console.log(`wrote ${out}`);
  if (summary.all.incomplete) {
    console.error(`WARNING: ${summary.all.incomplete} question(s) incomplete: a fetch failed, so this run is not comparable`);
    process.exitCode = 2;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
