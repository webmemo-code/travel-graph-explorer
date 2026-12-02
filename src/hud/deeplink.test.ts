import { describe, expect, it } from 'vitest';
import { readSelect, withSelect } from './deeplink';

const known = (k: string) => k === 'places/saint-tropez' || k === 'post:travelmemo:41308';

describe('readSelect', () => {
  it('returns a post or node key that is in the graph', () => {
    expect(readSelect('?select=post:travelmemo:41308', known)).toBe('post:travelmemo:41308');
    expect(readSelect('?live=demo&select=places/saint-tropez', known)).toBe('places/saint-tropez');
    expect(readSelect('?select=post%3Atravelmemo%3A41308', known)).toBe('post:travelmemo:41308');
  });
  it('ignores a missing, empty or unknown key', () => {
    expect(readSelect('', known)).toBeNull();
    expect(readSelect('?select=', known)).toBeNull();
    expect(readSelect('?select=places/atlantis', known)).toBeNull();
  });
});

describe('withSelect', () => {
  const base = 'https://example.test/travel-graph-explorer/';
  it('sets the key readably and keeps other parameters', () => {
    expect(withSelect(`${base}?live=demo`, 'post:travelmemo:41308')).toBe(
      `${base}?live=demo&select=post:travelmemo:41308`,
    );
    expect(withSelect(base, 'places/saint-tropez')).toBe(`${base}?select=places/saint-tropez`);
  });
  it('replaces an earlier key and removes it on deselect', () => {
    expect(withSelect(`${base}?select=places/saint-tropez`, 'post:travelmemo:41308')).toBe(
      `${base}?select=post:travelmemo:41308`,
    );
    expect(withSelect(`${base}?live&select=places/saint-tropez`, null)).toBe(`${base}?live`);
    expect(withSelect(`${base}?select=places/saint-tropez`, null)).toBe(base);
  });
  it('round-trips through readSelect', () => {
    const href = withSelect(base, 'post:travelmemo:41308');
    expect(readSelect(new URL(href).search, known)).toBe('post:travelmemo:41308');
  });
});
