// What changed in the ontology's coverage between two snapshots (#231): pure helpers, no file or
// Git access. scripts/build-changes.mjs reads the history and writes the result for the Coverage panel.
//
// Only editorial fields are compared: which articles an entity has, its status and parents, and the
// articles' translation links. Markdown links, GPS, perf and AI weights change without an editor.

import { REQUIRED_SITES, isCompleteFor } from './lib.mjs';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** `day` (YYYY-MM-DD) moved by `n` days. */
export function addDays(day, n) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** The date of a blog's nightly check in this snapshot; null when it has none. */
export function checkDate(graph, site) {
  const day = graph.sites.find((s) => s.key === site)?.okf_coverage?.as_of;
  return DAY.test(day ?? '') ? day : null;
}

/**
 * The snapshots to compare `current` with. Each blog gets its own newest complete snapshot at least
 * `days` older than its current check; `both` is the newest one that qualifies for every blog, for
 * what the blogs share (parents, the entities themselves). `snapshots` yields { graph } newest first
 * and is read no further than needed.
 *
 * Each result is { state: 'ok', since, graph }, { state: 'short', available } when the history is
 * too short (`available`: the first date a check can be compared, null when no complete one exists),
 * or { state: 'unavailable' } when the current snapshot has no check date.
 */
export function findBaselines(current, snapshots, days, sites = REQUIRED_SITES) {
  const now = new Map(sites.map((s) => [s, checkDate(current, s)]));
  const dated = sites.filter((s) => now.get(s));
  const scopes = [...dated.map((s) => [s, [s]]), ...(dated.length === sites.length ? [['both', sites]] : [])];
  const found = new Map();
  const oldest = new Map();
  if (scopes.length) {
    for (const { graph } of snapshots) {
      for (const [name, members] of scopes) {
        if (found.has(name)) continue;
        const dates = members.map((s) => (isCompleteFor(graph, s) ? checkDate(graph, s) : null));
        if (dates.includes(null)) continue;
        if (members.every((s, i) => dates[i] <= addDays(now.get(s), -days))) found.set(name, { state: 'ok', since: dates.sort()[0], graph });
        else oldest.set(name, dates.sort().at(-1));
      }
      if (found.size === scopes.length) break;
    }
  }
  return Object.fromEntries(
    [...sites, 'both'].map((name) => {
      if (!scopes.some(([n]) => n === name)) return [name, { state: 'unavailable' }];
      const from = oldest.get(name);
      return [name, found.get(name) ?? { state: 'short', available: from ? addDays(from, days) : null }];
    }),
  );
}

/** One blog's articles per entity: entity key → post ID → post. */
function membership(graph, site) {
  const out = new Map();
  for (const p of graph.posts) {
    if (p.site !== site) continue;
    for (const e of p.entities) {
      if (!out.has(e)) out.set(e, new Map());
      out.get(e).set(p.id, p);
    }
  }
  return out;
}

const NONE = new Map();
const nodesOf = (graph) => new Map(graph.nodes.map((n) => [n.key, n]));

/**
 * One blog's changes per entity still in the ontology: articles added and removed (by post ID, so a
 * swap shows as both), translation links changed on articles the entity had at both dates, and the
 * status as [from, to]. A null status means the blog had no entry for the entity: not an orphan.
 */
export function siteChanges(base, next, site) {
  const before = membership(base, site);
  const after = membership(next, site);
  const baseNodes = nodesOf(base);
  const out = new Map();
  for (const node of next.nodes) {
    const was = before.get(node.key) ?? NONE;
    const is = after.get(node.key) ?? NONE;
    let added = 0;
    let links = 0;
    for (const [id, p] of is) {
      if (!was.has(id)) added++;
      else if ((was.get(id).pair ?? null) !== (p.pair ?? null)) links++;
    }
    const removed = [...was.keys()].filter((id) => !is.has(id)).length;
    const from = baseNodes.get(node.key)?.sites[site]?.status ?? null;
    const to = node.sites[site]?.status ?? null;
    if (added || removed || links || from !== to) out.set(node.key, { added, removed, links, ...(from === to ? {} : { status: [from, to] }) });
  }
  return out;
}

/** What the blogs share: entities new to the ontology, removed from it, or under other parents. */
export function sharedChanges(base, next) {
  const baseNodes = nodesOf(base);
  const nextNodes = nodesOf(next);
  const parents = (graph) => {
    const out = new Map();
    for (const e of graph.edges) if (e.rel === 'parent') out.set(e.from, [...(out.get(e.from) ?? []), e.to]);
    return (key) => [...new Set(out.get(key))].sort().join('\n');
  };
  const was = parents(base);
  const is = parents(next);
  return {
    added: next.nodes.map((n) => n.key).filter((k) => !baseNodes.has(k)),
    removed: base.nodes.filter((n) => !nextNodes.has(n.key)).map((n) => ({ key: n.key, label: n.label })),
    reparented: next.nodes.map((n) => n.key).filter((k) => baseNodes.has(k) && was(k) !== is(k)),
  };
}

/** The content of changes.json: each comparison's state, and only the entities that changed. */
export function buildChanges(current, baselines, days, sites = REQUIRED_SITES) {
  const entities = {};
  const entry = (key) => (entities[key] ??= {});
  const stateOf = ({ state, since, available }) => (state === 'ok' ? { state, since } : state === 'short' ? { state, available } : { state });
  for (const site of sites) {
    if (baselines[site].state !== 'ok') continue;
    for (const [key, change] of siteChanges(baselines[site].graph, current, site)) entry(key)[site] = change;
  }
  let removed = [];
  if (baselines.both.state === 'ok') {
    const shared = sharedChanges(baselines.both.graph, current);
    for (const key of shared.added) entry(key).isNew = true;
    for (const key of shared.reparented) entry(key).parents = true;
    removed = shared.removed;
  }
  return {
    schema: 'ontology-cube/changes@1',
    days,
    sites: Object.fromEntries(sites.map((s) => [s, stateOf(baselines[s])])),
    shared: stateOf(baselines.both),
    entities,
    removed,
  };
}
