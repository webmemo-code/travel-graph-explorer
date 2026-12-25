#!/usr/bin/env node
// Write dist/changes.json for the Coverage panel's "Changes since [date]" (#231): what changed since
// each blog's newest complete snapshot that is at least 30 days old, read from Git history. Runs at
// the end of `pnpm build`.
//
// History that cannot be read (no Git, or a shallow clone that ends too early) is a warning, not a
// failure: the file then says "unavailable" and the site still deploys.
//
// Usage: node scripts/build-changes.mjs [--days 30] [--out dist/changes.json] [--public public]
// A short window shows real changes while the history is young: `pnpm build:changes --days 4`.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildChanges, findBaselines } from './guide/changes.mjs';
import { committedSnapshots, isShallow } from './guide/history.mjs';
import { REQUIRED_SITES } from './guide/lib.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const option = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i < 0 ? fallback : process.argv[i + 1];
};
const days = Number(option('--days', 30));
if (!Number.isInteger(days) || days < 1) {
  console.error('build-changes: --days needs a whole number of at least 1');
  process.exit(1);
}
const publicDir = resolve(option('--public', join(root, 'public')));
const out = resolve(option('--out', join(root, 'dist/changes.json')));
const current = JSON.parse(readFileSync(join(publicDir, 'graph.json'), 'utf8'));

const scopes = [...REQUIRED_SITES, 'both'];
let baselines;
try {
  baselines = findBaselines(current, committedSnapshots(publicDir), days);
  // A shallow clone may simply lack the older snapshot, so it cannot say the history is too short.
  if (scopes.some((s) => baselines[s].state === 'short') && isShallow(publicDir)) {
    for (const s of scopes) if (baselines[s].state === 'short') baselines[s] = { state: 'unavailable' };
    console.warn('build-changes: WARNING, shallow clone without an old enough snapshot; fetch the full history');
  }
} catch (e) {
  baselines = Object.fromEntries(scopes.map((s) => [s, { state: 'unavailable' }]));
  console.warn(`build-changes: WARNING, cannot read the snapshot history: ${String(e.stderr || e.message).trim()}`);
}

const changes = buildChanges(current, baselines, days);
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(changes));
const say = (s) => (s.state === 'ok' ? `since ${s.since}` : s.state === 'short' ? `history too short until ${s.available ?? 'a complete snapshot exists'}` : 'unavailable');
console.log(
  `build-changes: ${Object.keys(changes.entities).length} entities changed (${REQUIRED_SITES.map((s) => `${s} ${say(changes.sites[s])}`).join(', ')}, shared ${say(changes.shared)})`,
);
