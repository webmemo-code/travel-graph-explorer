import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

// The checker as the nightly refresh runs it, on a copy of the committed snapshot (#192, Codex on #210).
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const cli = join(root, 'scripts/check-snapshot.mjs');
const pub = join(root, 'public');
const run = (...args) => {
  try {
    return { code: 0, out: execFileSync(process.execPath, [cli, ...args], { encoding: 'utf8', stdio: 'pipe' }) };
  } catch (e) {
    return { code: e.status, out: `${e.stdout}${e.stderr}` };
  }
};

describe('check-snapshot CLI', () => {
  let tmp;
  beforeAll(() => {
    tmp = mkdtempSync(join(tmpdir(), 'check-snapshot-'));
    copyFileSync(join(pub, 'graph.json'), join(tmp, 'graph.json'));
    // Every Reisememo Markdown link gone; titles and post counts unchanged.
    const h = JSON.parse(readFileSync(join(pub, 'headings.json'), 'utf8'));
    for (const [k, v] of Object.entries(h.posts)) if (k.startsWith('reisememo:')) v.okf = '';
    writeFileSync(join(tmp, 'headings.json'), JSON.stringify(h));
  });
  afterAll(() => rmSync(tmp, { recursive: true, force: true }));

  it('passes the committed snapshot checked against itself', () => {
    expect(run().code).toBe(0);
  });
  it('rejects a snapshot that lost its Markdown links', () => {
    const r = run(join(tmp, 'graph.json'), join(tmp, 'headings.json'));
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/reisememo: \d+ of \d+ articles lost their Markdown link/);
  });
  it('compares when only the headings differ from the baseline', () => {
    const r = run(join(pub, 'graph.json'), join(tmp, 'headings.json'));
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/lost their Markdown link/);
  });
  it('fails on a missing baseline instead of skipping the guard', () => {
    const r = run(join(tmp, 'graph.json'), join(tmp, 'headings.json'), '--baseline', join(tmp, 'missing'));
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/baseline missing/);
  });
  it('skips the comparison only with --no-baseline', () => {
    expect(run(join(tmp, 'graph.json'), join(tmp, 'headings.json'), '--no-baseline').code).toBe(0);
  });
});

// Ten more Reisememo links gone each night, every night within the limit of 13 (#192).
// Many Git commits and Node starts per test, which can pass the default five seconds on Windows.
describe('losses that add up over incomplete nights', { timeout: 30_000 }, () => {
  let repo;
  let staged;
  const read = (f) => JSON.parse(readFileSync(join(pub, f), 'utf8'));
  const git = (...a) => execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...a], { stdio: 'pipe' });
  /** The committed snapshot with `lost` Reisememo links gone; `incomplete` applies to Reisememo only. */
  const write = (dir, lost, incomplete) => {
    const graph = read('graph.json');
    const headings = read('headings.json');
    for (const s of graph.sites) s.okf_coverage = { as_of: '2026-12-22', incomplete: s.key === 'reisememo' && incomplete };
    const keys = Object.keys(headings.posts).filter((k) => k.startsWith('reisememo:') && headings.posts[k].okf);
    for (const k of keys.slice(0, lost)) headings.posts[k].okf = '';
    writeFileSync(join(dir, 'graph.json'), JSON.stringify(graph));
    writeFileSync(join(dir, 'headings.json'), JSON.stringify(headings));
  };
  const publish = (lost, incomplete) => {
    write(repo, lost, incomplete);
    git('add', '.');
    git('commit', '--allow-empty', '-m', `${lost} lost`);
  };
  const check = (lost, incomplete = true) => {
    write(staged, lost, incomplete);
    return run(join(staged, 'graph.json'), join(staged, 'headings.json'), '--baseline', repo);
  };
  beforeEach(() => {
    repo = mkdtempSync(join(tmpdir(), 'snapshot-repo-'));
    staged = mkdtempSync(join(tmpdir(), 'snapshot-staged-'));
    git('init', '-q');
    publish(0, false);
  });
  afterEach(() => {
    for (const d of [repo, staged]) rmSync(d, { recursive: true, force: true });
  });

  it('passes the first night and rejects the second and third', () => {
    expect(check(10).code).toBe(0);
    publish(10, true);
    const second = check(20);
    expect(second.code).toBe(1);
    expect(second.out).toMatch(/reisememo: 20 of \d+ articles lost their Markdown link .*since the last complete check, 2026-12-22/);
    publish(20, true);
    expect(check(30).out).toMatch(/reisememo: 30 of \d+ articles lost their Markdown link/);
  });
  it('moves the baseline on after a complete night', () => {
    publish(10, false);
    expect(check(20).code).toBe(0);
  });
  it('fails when the history cannot be read', () => {
    rmSync(join(repo, '.git'), { recursive: true, force: true });
    const r = check(0);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/cannot compare with the last complete snapshot/);
  });
});
