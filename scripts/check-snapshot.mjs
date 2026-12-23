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
// Each blog is also compared with its last complete snapshot, found in the
// baseline's Git history (okf_coverage.incomplete is false), so small losses
// cannot add up over several incomplete nights.
// Reviewed removals are listed in scripts/snapshot-removals.json.
//
// Usage: node scripts/check-snapshot.mjs [graph.json] [headings.json] [--baseline DIR | --no-baseline]
// Defaults: public/graph.json, the headings.json beside the graph, and public/
// as the baseline. Checking public/ itself (both files) skips the comparison;
// a missing baseline or unreadable Git history fails unless --no-baseline is given.
// Exit 1 with every problem listed; exit 0 with the per-blog post counts.

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { REQUIRED_SITES, completenessLosses, lastCompleteBySite, validateRemovals, validateSnapshot } from './guide/lib.mjs';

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

const git = (...a) => execFileSync('git', ['-C', baselineDir, ...a], { encoding: 'utf8', maxBuffer: 2 ** 28, stdio: 'pipe' });
/** The committed snapshots of the baseline directory, newest first, each read only when reached. */
function* committedSnapshots() {
  for (const commit of git('log', '--format=%H', '--', 'graph.json', 'headings.json').split('\n').filter(Boolean)) {
    yield { commit, graph: JSON.parse(git('show', `${commit}:./graph.json`)) };
  }
}

/** Losses since each blog's last complete snapshot, and a note naming what was compared. */
function lossesSinceComplete(next, removals) {
  const complete = lastCompleteBySite(committedSnapshots());
  const missing = REQUIRED_SITES.filter((s) => !complete.has(s));
  // A shallow clone may simply lack the commit, so "none found" proves nothing there.
  if (missing.length && git('rev-parse', '--is-shallow-repository').trim() === 'true')
    throw new Error(`no complete snapshot for ${missing.join(', ')} in a shallow clone; fetch the full history`);
  const found = [];
  for (const [site, { commit, graph: g }] of complete) {
    const base = { graph: g, headings: JSON.parse(git('show', `${commit}:./headings.json`)) };
    const since = `since the last complete check, ${g.sites.find((s) => s.key === site).okf_coverage.as_of} (${commit.slice(0, 7)})`;
    found.push(...completenessLosses(base, next, removals, undefined, [site]).map((e) => `${e} [${since}]`));
  }
  return { found, note: missing.length ? `; no complete snapshot in history for ${missing.join(', ')}, compared with the previous one only` : '' };
}

const errors = validateSnapshot(graph, headings);
let compared = '';
const baseGraph = join(baselineDir, 'graph.json');
const baseHeadings = join(baselineDir, 'headings.json');
// Only a check of the baseline itself (both files) skips the comparison; a missing
// baseline is an error, not a silent pass: --no-baseline is the one opt-out (Codex on #210).
const selfCheck = graphPath === baseGraph && headingsPath === baseHeadings;
if (!errors.length && !noBaseline && !selfCheck) {
  const missing = [baseGraph, baseHeadings].filter((f) => !existsSync(f));
  if (missing.length) errors.push(`baseline missing: ${missing.join(', ')} (pass --no-baseline to skip the comparison)`);
  else {
    const removalsPath = join(root, 'scripts/snapshot-removals.json');
    const removals = existsSync(removalsPath) ? read(removalsPath) : { removals: [] };
    const listErrors = validateRemovals(removals);
    errors.push(...listErrors);
    if (!listErrors.length) {
      const base = { graph: read(baseGraph), headings: read(baseHeadings) };
      errors.push(...completenessLosses(base, { graph, headings }, removals));
      compared = `, complete against ${baselineDir}`;
      try {
        const { found, note } = lossesSinceComplete({ graph, headings }, removals);
        errors.push(...found);
        compared += note;
      } catch (e) {
        errors.push(`cannot compare with the last complete snapshot: ${String(e.stderr || e.message).trim()}`);
      }
    }
  }
}
if (errors.length) {
  console.error(`check-snapshot: ${graphPath} failed ${errors.length} check(s).`);
  for (const e of errors) console.error(`  ${e}`);
  process.exit(1);
}
console.log(`check-snapshot: ok, ${graph.sites.map((s) => `${s.key} ${s.posts}`).join(', ')} posts${compared}`);
