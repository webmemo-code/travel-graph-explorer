import { describe, expect, it } from 'vitest';
import type { ChangeState, Changes } from '../data/types';
import { changeParts, changeStates, changeTotal, changesLabel, unchangedText } from './changeText';

const ok = (since: string): ChangeState => ({ state: 'ok', since });
const make = (travelmemo: ChangeState, reisememo: ChangeState, shared: ChangeState, entities: Changes['entities'] = {}): Changes => ({
  schema: 'ontology-cube/changes@1', days: 30, sites: { travelmemo, reisememo }, shared, entities, removed: [],
});

describe('changes in words (#231)', () => {
  it('names one date when the blogs share it, else each blog with its own', () => {
    expect(changesLabel(make(ok('2026-12-20'), ok('2026-12-20'), ok('2026-12-20')))).toBe('Changes since 20 Dec 2026');
    expect(changesLabel(make(ok('2026-12-20'), ok('2026-12-24'), ok('2026-12-20')))).toBe('Changes since 20 Dec 2026 (EN), 24 Dec 2026 (DE)');
    expect(changesLabel(make({ state: 'unavailable' }, ok('2026-12-24'), { state: 'unavailable' }))).toBe('Changes since 24 Dec 2026 (DE)');
    expect(changesLabel(null)).toBe('Changes');
  });

  it('tells too little history, no comparison and no changes apart', () => {
    const c = make({ state: 'short', available: '2027-01-19' }, ok('2026-12-20'), { state: 'unavailable' });
    expect(changeStates(c).map((s) => `${s.name}: ${s.text}`)).toEqual([
      'EN: not enough history, available from about 19 Jan 2027',
      'DE: no changes since 20 Dec 2026',
      'Parents: comparison unavailable',
    ]);
    expect(unchangedText(c, 'en')).toBe('not compared');
    expect(unchangedText(c, 'de')).toBe('no change');
    expect(changeStates(null)[0].text).toBe('comparison unavailable');
  });

  it('counts entities per blog', () => {
    const c = make(ok('2026-12-20'), ok('2026-12-20'), ok('2026-12-20'), { 'places/a': { travelmemo: { added: 1, removed: 0, links: 0 }, parents: true } });
    expect(changeStates(c).map((s) => s.text)).toEqual(['1 entity changed since 20 Dec 2026', 'no changes since 20 Dec 2026', '1 entity changed since 20 Dec 2026']);
  });

  it('reports a removed entity, which has no row, in the total and with its own date', () => {
    const gone = { key: 'places/gone', label: { en: 'Gone', de: 'Weg' } };
    const only = { ...make(ok('2026-12-24'), ok('2026-12-24'), ok('2026-12-20')), removed: [gone] };
    expect(changeTotal(only)).toBe(1);
    expect(changeStates(only).map((s) => `${s.name}: ${s.text}`)).toEqual([
      'EN: no changes since 24 Dec 2026',
      'DE: no changes since 24 Dec 2026',
      'Parents: no changes since 20 Dec 2026',
      'Removed: 1 entity since 20 Dec 2026, listed below the table',
    ]);
    const mixed = { ...only, entities: { 'places/a': { travelmemo: { added: 1, removed: 0, links: 0 } } } };
    expect(changeTotal(mixed)).toBe(2);
  });

  it('has a total of 0 only when something was compared', () => {
    expect(changeTotal(make(ok('2026-12-20'), { state: 'short', available: null }, { state: 'unavailable' }))).toBe(0);
    expect(changeTotal(make({ state: 'unavailable' }, { state: 'short', available: null }, { state: 'unavailable' }))).toBeNull();
    expect(changeTotal(undefined)).toBeNull();
  });

  it('keeps additions and removals apart, and a missing entry apart from an orphan', () => {
    expect(changeParts({ added: 1, removed: 1, links: 1, status: ['thin', 'covered'] })).toEqual(['+1 −1 articles', 'thin → covered', '1 link']);
    expect(changeParts({ added: 0, removed: 0, links: 0, status: [null, 'orphan'] })).toEqual(['not listed → orphan']);
  });
});
