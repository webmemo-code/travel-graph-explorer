#!/usr/bin/env node
// Check a graph snapshot with the guide's own validation, before it is
// committed (issue #84). The nightly refresh in entity-map
// (scripts/scheduled_viz_snapshot.ps1) runs this on its freshly exported files
// before copying them into public/; the Pages build runs the same
// validateSnapshot again on what was committed.
//
// It also compares each blog's completeness with the committed snapshot in
// public/ (#192): an export that keeps every article but loses many Markdown
// links or coordinates is rejected, so the last complete release stays online.
// Reviewed removals are listed in scripts/snapshot-removals.json.
//
// Usage: node scripts/check-snapshot.mjs [graph.json] [headings.json] [--baseline DIR | --no-baseline]
// Defaults: public/graph.json, the headings.json beside the graph, and public/
// as the baseline. Checking public/ itself skips the comparison.
// Exit 1 with every problem listed; exit 0 with the per-blog post counts.

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { completenessLosses, validateRemovals, validateSnapshot } from './guide/lib.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i < 0 ? undefined : args.splice(i, 2)[1];
};
const noBaseline = args.includes('--no-baseline') && args.splice(args.indexOf('--no-baseline'), 1);
const baselineDir = resolve(flag('--baseline') ?? join(root, 'public'));
const graphPath = resolve(args[0] ?? join(root, 'public/graph.json'));
const headingsPath = resolve(args[1] ?? join(dirname(graphPath), 'headings.json'));
const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
const graph = read(graphPath);
const headings = read(headingsPath);

const errors = validateSnapshot(graph, headings);
let compared = '';
const baseGraph = join(baselineDir, 'graph.json');
if (!errors.length && !noBaseline && baseGraph !== graphPath && existsSync(baseGraph)) {
  const removalsPath = join(root, 'scripts/snapshot-removals.json');
  const removals = existsSync(removalsPath) ? read(removalsPath) : { removals: [] };
  const listErrors = validateRemovals(removals);
  errors.push(...listErrors);
  if (!listErrors.length) {
    const base = { graph: read(baseGraph), headings: read(join(baselineDir, 'headings.json')) };
    errors.push(...completenessLosses(base, { graph, headings }, removals));
    compared = `, complete against ${baselineDir}`;
  }
}
if (errors.length) {
  console.error(`check-snapshot: ${graphPath} failed ${errors.length} check(s).`);
  for (const e of errors) console.error(`  ${e}`);
  process.exit(1);
}
console.log(`check-snapshot: ok, ${graph.sites.map((s) => `${s.key} ${s.posts}`).join(', ')} posts${compared}`);
