import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildChanges, findBaselines, sharedChanges, siteChanges } from './changes.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

/** A small graph. `posts`: [site, id, entities, pair?]; `status`: { key: { site: status } }. */
const graph = ({ en = '2026-12-20', de = '2026-12-20', enOk = true, deOk = true, posts = [], status = { a: {} }, parents = [] } = {}) => ({
  sites: [
    { key: 'travelmemo', ...(en ? { okf_coverage: { as_of: en, incomplete: !enOk } } : {}) },
    { key: 'reisememo', ...(de ? { okf_coverage: { as_of: de, incomplete: !deOk } } : {}) },
  ],
  nodes: Object.entries(status).map(([key, s]) => ({ key, label: { en: key, de: key }, sites: Object.fromEntries(Object.entries(s).map(([k, v]) => [k, { status: v }])) })),
  edges: parents.map(([from, to]) => ({ from, to, rel: 'parent' })),
  posts: posts.map(([site, id, entities, pair]) => ({ site, id, entities, ...(pair ? { pair } : {}) })),
});
const on = (day, opts = {}) => graph({ en: day, de: day, ...opts });
const feed = (...graphs) => graphs.map((g) => ({ graph: g }));
const states = (b) => Object.fromEntries(Object.entries(b).map(([k, v]) => [k, v.since ?? v.available ?? v.state]));

describe('findBaselines (#231)', () => {
  it('takes a snapshot 30 days old, not one 29 days old', () => {
    const b = findBaselines(on('2027-01-19'), feed(on('2026-12-21'), on('2026-12-20')), 30);
    expect(states(b)).toEqual({ travelmemo: '2026-12-20', reisememo: '2026-12-20', both: '2026-12-20' });
  });
  it('says when a short history will be long enough', () => {
    const b = findBaselines(on('2027-01-18'), feed(on('2026-12-24'), on('2026-12-20'), graph({ en: null, de: null })), 30);
    expect(b.travelmemo).toEqual({ state: 'short', available: '2027-01-19' });
    expect(b.both).toEqual({ state: 'short', available: '2027-01-19' });
    expect(findBaselines(on('2027-01-18'), [], 30).travelmemo).toEqual({ state: 'short', available: null });
  });
  it('skips an incomplete candidate, for its blog and for both, and dates each blog itself', () => {
    const b = findBaselines(on('2027-02-01'), feed(on('2026-12-24', { enOk: false }), on('2026-12-20')), 30);
    expect(states(b)).toEqual({ travelmemo: '2026-12-20', reisememo: '2026-12-24', both: '2026-12-20' });
  });
  it('accepts a current snapshot with partial OKF results, not one without a check date', () => {
    expect(states(findBaselines(on('2027-02-01', { enOk: false }), feed(on('2026-12-20')), 30)).travelmemo).toBe('2026-12-20');
    const b = findBaselines(on('2027-02-01', { de: null }), feed(on('2026-12-20')), 30);
    expect(states(b)).toEqual({ travelmemo: '2026-12-20', reisememo: 'unavailable', both: 'unavailable' });
  });
  it('keeps one blog usable when the other, and so the two together, lack history', () => {
    const b = findBaselines(on('2027-02-01'), feed(on('2026-12-20', { deOk: false })), 30);
    expect([b.travelmemo.state, b.reisememo.state, b.both.state]).toEqual(['ok', 'short', 'short']);
  });
  it('reads no further than it needs', () => {
    let read = 0;
    const history = function* () {
      for (const day of ['2026-12-24', '2026-12-20']) {
        read++;
        yield { graph: on(day) };
      }
    };
    findBaselines(on('2027-02-01'), history(), 30);
    expect(read).toBe(1);
  });
});

describe('siteChanges (#231)', () => {
  const T = 'travelmemo';
  const diff = (before, after) => Object.fromEntries(siteChanges(graph(before), graph(after), T));

  it('shows a one-for-one swap as an addition and a removal', () => {
    expect(diff({ posts: [[T, 1, ['a']]] }, { posts: [[T, 2, ['a']]] })).toEqual({ a: { added: 1, removed: 1, links: 0 } });
  });
  it('counts a link added, removed or switched once', () => {
    for (const [was, is] of [[undefined, 'reisememo:1'], ['reisememo:1', undefined], ['reisememo:1', 'reisememo:2']])
      expect(diff({ posts: [[T, 1, ['a'], was]] }, { posts: [[T, 1, ['a'], is]] })).toEqual({ a: { added: 0, removed: 0, links: 1 } });
  });
  it('does not count a linked article joining the entity as a new link', () => {
    expect(diff({ posts: [[T, 1, []]] }, { posts: [[T, 1, ['a'], 'reisememo:1']] })).toEqual({ a: { added: 1, removed: 0, links: 0 } });
  });
  it('tells a blog without an entry from an orphan', () => {
    expect(diff({ status: { a: {} } }, { status: { a: { [T]: 'orphan' } } })).toEqual({ a: { added: 0, removed: 0, links: 0, status: [null, 'orphan'] } });
    expect(diff({ status: { a: { [T]: 'thin' } } }, { status: { a: { [T]: 'covered' } } }).a.status).toEqual(['thin', 'covered']);
  });
  it('ignores the other blog, Markdown links, GPS, perf and AI weights', () => {
    const before = graph({ status: { a: { [T]: 'hub' } }, posts: [[T, 1, ['a']], ['reisememo', 1, ['a']]] });
    const after = graph({ status: { a: { [T]: 'hub' } }, posts: [[T, 1, ['a']]] });
    Object.assign(before.posts[0], { geo: { lat: 1, lon: 1 }, perf: 'top10', okf: 'x' });
    Object.assign(before.nodes[0].sites[T], { ai: 0.9, perf: 'top10' });
    expect(siteChanges(before, after, T).size).toBe(0);
  });
});

describe('shared changes (#231)', () => {
  it('finds new, removed and reparented entities, whatever the edge order', () => {
    const before = graph({ status: { a: {}, b: {}, c: {}, gone: {} }, parents: [['a', 'b'], ['a', 'c'], ['b', 'c']] });
    const after = graph({ status: { a: {}, b: {}, c: {}, fresh: {} }, parents: [['a', 'c'], ['a', 'b'], ['b', 'a'], ['fresh', 'a']] });
    expect(sharedChanges(before, after)).toEqual({ added: ['fresh'], removed: [{ key: 'gone', label: { en: 'gone', de: 'gone' } }], reparented: ['b'] });
  });
  it('reports a deletion as the only change, and beside a changed entity', () => {
    const post = ['travelmemo', 1, ['gone']];
    const before = on('2026-12-20', { status: { a: {}, gone: {} }, posts: [post] });
    const removed = [{ key: 'gone', label: { en: 'gone', de: 'gone' } }];
    const run = (current) => buildChanges(current, findBaselines(current, feed(before), 30), 30);
    expect(run(on('2027-02-01'))).toMatchObject({ entities: {}, removed });
    expect(run(on('2027-02-01', { posts: [['travelmemo', 1, ['a']]] }))).toMatchObject({ entities: { a: { travelmemo: { added: 1, removed: 0, links: 0 } } }, removed });
  });
  it('dates a reparenting between two blog baselines by the snapshot both share', () => {
    // EN is complete only on the 20th, DE on the 24th too; the parent changed on the 22nd.
    const status = { a: {}, b: {} };
    const current = on('2027-02-01', { status, parents: [['a', 'b']] });
    const b = findBaselines(current, feed(on('2026-12-24', { enOk: false, status, parents: [['a', 'b']] }), on('2026-12-20', { status })), 30);
    const out = buildChanges(current, b, 30);
    expect(out.sites.reisememo.since).toBe('2026-12-24');
    expect(out.shared).toEqual({ state: 'ok', since: '2026-12-20' });
    expect(out.entities).toEqual({ a: { parents: true } });
  });
  it('leaves only the parent comparison out when the blogs share no baseline', () => {
    const current = on('2027-02-01', { posts: [['travelmemo', 1, ['a']]], status: { a: {}, b: {} }, parents: [['a', 'b']] });
    const b = findBaselines(current, feed(on('2026-12-24', { enOk: false }), on('2026-12-20', { deOk: false })), 30);
    const out = buildChanges(current, b, 30);
    expect(out.shared.state).toBe('short');
    expect(out.entities).toEqual({ a: { travelmemo: { added: 1, removed: 0, links: 0 } } });
  });
});

// Committed snapshots of 20 and 24 December 2026, verified in the review on #231. A shallow clone lacks them.
const committed = (commit) => JSON.parse(execFileSync('git', ['-C', root, 'show', `${commit}:public/graph.json`], { encoding: 'utf8', maxBuffer: 2 ** 28, stdio: 'pipe' }));
const shallow = execFileSync('git', ['-C', root, 'rev-parse', '--is-shallow-repository'], { encoding: 'utf8' }).trim() === 'true';
describe.skipIf(shallow)('the bulk tag change of December 2026', () => {
  it('is the only change over four days', () => {
    const current = committed('619018f');
    const b = findBaselines(current, [{ graph: current }, { graph: committed('f257491') }], 4);
    const out = buildChanges(current, b, 4);
    expect(out.shared).toEqual({ state: 'ok', since: '2026-12-20' });
    expect(out.entities).toEqual({
      'topics/luxury-travel': { travelmemo: { added: 0, removed: 49, links: 0 }, reisememo: { added: 0, removed: 47, links: 0 } },
    });
    expect(out.removed).toEqual([]);
    expect(current.nodes.find((n) => n.key === 'topics/luxury-travel').sites).toMatchObject({ travelmemo: { status: 'hub' }, reisememo: { status: 'hub' } });
  });
});

// Git and Node start several times per test, which can pass the default five seconds on Windows.
describe('build-changes CLI', { timeout: 30_000 }, () => {
  let tmp;
  const cli = join(root, 'scripts/build-changes.mjs');
  const git = (dir, ...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...a], { stdio: 'pipe' });
  /** Runs the script on `dir`; throws on a non-zero exit. */
  const build = (dir) => {
    const out = join(tmp, 'out', 'changes.json');
    execFileSync(process.execPath, [cli, '--public', dir, '--out', out], { stdio: 'pipe' });
    return JSON.parse(readFileSync(out, 'utf8'));
  };
  const commit = (dir, day) => {
    writeFileSync(join(dir, 'graph.json'), JSON.stringify(on(day)));
    git(dir, 'add', '.');
    git(dir, 'commit', '-m', day);
  };
  beforeAll(() => {
    tmp = mkdtempSync(join(tmpdir(), 'build-changes-'));
  });
  afterAll(() => rmSync(tmp, { recursive: true, force: true }));

  it('still succeeds without a readable history, and says so in the file', () => {
    writeFileSync(join(tmp, 'graph.json'), JSON.stringify(on('2027-02-01')));
    const out = build(tmp);
    expect([out.sites.travelmemo, out.sites.reisememo, out.shared]).toEqual(Array(3).fill({ state: 'unavailable' }));
  });
  it('compares in a full clone, and never calls a shallow one short of history', () => {
    const repo = mkdtempSync(join(tmp, 'repo-'));
    git(repo, 'init', '-q');
    commit(repo, '2026-12-20');
    commit(repo, '2027-02-01');
    expect(build(repo).sites.travelmemo).toEqual({ state: 'ok', since: '2026-12-20' });
    const clone = join(tmp, 'clone');
    git(tmp, 'clone', '-q', '--depth', '1', pathToFileURL(repo).href, clone);
    expect(build(clone).sites.travelmemo).toEqual({ state: 'unavailable' });
  });
});
