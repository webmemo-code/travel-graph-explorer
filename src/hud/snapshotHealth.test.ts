import { describe, expect, it } from 'vitest';
import type { OkfCoverage, SiteMeta } from '../data/types';
import { healthRows } from './snapshotHealth';

const site = (key: SiteMeta['key'], okf_coverage?: OkfCoverage): SiteMeta => ({ key, name: key, language: 'en', url: `https://${key}.example`, posts: 1, entities: 1, okf_coverage });
const complete: OkfCoverage = { as_of: '2026-12-23', last_complete: '2026-12-23', expected: 490, checked: 490, confirmed: 490, failed: 0, no_document: 0, with_gps: 104, no_public_gps: 386, excluded: 0, incomplete: false };
const partial: OkfCoverage = { as_of: '2026-12-23', last_complete: '2026-12-22', expected: 696, checked: 685, confirmed: 685, failed: 11, no_document: 0, with_gps: 360, no_public_gps: 325, excluded: 0, incomplete: true };

describe('healthRows (#192)', () => {
  it('shows an incomplete blog beside a complete one', () => {
    const [en, de] = healthRows({ sites: [site('travelmemo', complete), site('reisememo', partial)] });
    expect(en).toMatchObject({ state: 'complete', counts: '490/490 OKF confirmed · 0 failed', dates: 'Checked 23 Dec 2026 · last complete 23 Dec 2026' });
    expect(de).toMatchObject({ state: 'incomplete', counts: '685/696 OKF confirmed · 11 failed', dates: 'Checked 23 Dec 2026 · last complete 22 Dec 2026' });
  });

  it('says so when an older snapshot has no summary', () => {
    expect(healthRows({ sites: [site('travelmemo')] })[0]).toMatchObject({ state: 'unrecorded', dates: null, gps: null });
  });

  it('keeps missing public GPS apart from failed fetches', () => {
    const [de] = healthRows({ sites: [site('reisememo', partial)] });
    expect(de.gps).toBe('Photo location: 360 public · 325 no public GPS');
    expect(de.gps).not.toMatch(/failed/);
  });

  it('names articles without a document, unreached ones and a missing complete date', () => {
    const [de] = healthRows({ sites: [site('reisememo', { ...partial, last_complete: null, checked: 600, confirmed: 597, no_document: 3, failed: 0 })] });
    expect(de.counts).toBe('597/696 OKF confirmed · 0 failed · 96 not reached · 3 without a document');
    expect(de.dates).toMatch(/no complete check recorded/);
    expect(de.state).toBe('incomplete');
  });
});
