import { describe, expect, it } from 'vitest';
import { traceRows } from './articleTrace';
import type { GraphPost } from '../data/types';

const post = (over: Partial<GraphPost> = {}): GraphPost => ({
  site: 'travelmemo', id: 1, url: 'https://travelmemo.com/a', entities: ['places/zermatt'], cluster: '_unclustered', perf: 'seen', ...over,
});
const row = (rows: ReturnType<typeof traceRows>, label: string) => rows.find((r) => r.label === label)!;

describe('traceRows (#192)', () => {
  it('marks what the snapshot holds as present, with evidence', () => {
    const pair = post({ site: 'reisememo', id: 9, url: 'https://reisememo.ch/a' });
    const rows = traceRows(post({ pair: 'reisememo:9', geo: { lat: 46.0201, lon: 7.7491 } }), { title: 'A', okf: 'https://travelmemo.com/okf/a.md' }, pair, 'Zermatt');
    expect(row(rows, 'Article page')).toMatchObject({ status: 'present', href: 'https://travelmemo.com/a' });
    expect(row(rows, 'Translation')).toMatchObject({ status: 'present', detail: 'Reisememo · Zermatt', pick: 'post:reisememo:9' });
    expect(row(rows, 'OKF document')).toMatchObject({ status: 'present', href: 'https://travelmemo.com/okf/a.md' });
    expect(row(rows, 'Tags')).toMatchObject({ status: 'present', detail: '1 ontology entry; expected tags not checked yet' });
    expect(row(rows, 'Photo location').detail).toBe('46.02, 7.75 · median of the photos’ GPS, about 1 km');
  });

  it('says missing for what the snapshot lacks', () => {
    const rows = traceRows(post({ entities: [] }), { title: 'A', okf: '' });
    expect(row(rows, 'Translation')).toMatchObject({ status: 'missing', detail: 'No translation linked' });
    expect(row(rows, 'OKF document').status).toBe('missing');
    expect(row(rows, 'Tags').status).toBe('missing');
    expect(row(rows, 'Photo location').status).toBe('missing');
  });

  it('names a translation the snapshot does not hold', () => {
    expect(row(traceRows(post({ pair: 'reisememo:9' }), { title: 'A' }), 'Translation')).toMatchObject({ status: 'missing', detail: 'Linked to reisememo:9, which is not in the snapshot' });
  });

  it('rejects an OKF link on another blog, as Read in Markdown does', () => {
    expect(row(traceRows(post(), { title: 'A', okf: 'https://reisememo.ch/okf/a.md' }), 'OKF document').status).toBe('missing');
  });

  it('never guesses: unloaded details and unexported checks read not checked yet', () => {
    const rows = traceRows(post(), undefined);
    expect(row(rows, 'OKF document').status).toBe('unchecked');
    for (const label of ['JSON-LD IDs', 'EntityMap references', 'llms.txt category']) expect(row(rows, label).status).toBe('unchecked');
  });
});
