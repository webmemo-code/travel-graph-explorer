import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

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
