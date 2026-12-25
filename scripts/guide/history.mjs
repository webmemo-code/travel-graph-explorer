// The committed snapshots in a directory's Git history, for the scripts that compare with an
// earlier one: check-snapshot.mjs (#192) and build-changes.mjs (#231).

import { execFileSync } from 'node:child_process';

/** Run git in `dir` and return its output; throws when git or the history cannot be read. */
export const gitIn = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', maxBuffer: 2 ** 28, stdio: 'pipe' });

/** The committed snapshots of `dir`, newest first, each read only when reached. */
export function* committedSnapshots(dir) {
  for (const commit of gitIn(dir, 'log', '--format=%H', '--', 'graph.json', 'headings.json').split('\n').filter(Boolean)) {
    yield { commit, graph: JSON.parse(gitIn(dir, 'show', `${commit}:./graph.json`)) };
  }
}

/** Whether the clone may lack older commits, so that "none found" proves nothing. */
export const isShallow = (dir) => gitIn(dir, 'rev-parse', '--is-shallow-repository').trim() === 'true';
