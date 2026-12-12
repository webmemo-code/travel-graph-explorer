import { describe, expect, it } from 'vitest';
import { articleView, updatedLabel } from './articleDetail';

// The article panel's excerpt, update date and Markdown link (#149).
const URL_TM = 'https://travelmemo.com/gordes/';

describe('articleView (#149)', () => {
  it('renders an old snapshot as before: outline only, no new parts', () => {
    const v = articleView({ title: 'T', h2: ['A', 'B'] }, URL_TM);
    expect(v).toEqual({ excerpt: null, outline: ['A', 'B'], inThisArticle: true, updated: null, markdown: null });
  });

  it('shows the section for an excerpt-only article', () => {
    const v = articleView({ title: 'T', excerpt: ' A walk. ' }, URL_TM);
    expect(v.inThisArticle).toBe(true);
    expect(v.excerpt).toBe('A walk.');
    expect(v.outline).toEqual([]);
  });

  it('shows both excerpt and outline, the excerpt first', () => {
    const v = articleView({ title: 'T', excerpt: 'Intro', h2: ['A'] }, URL_TM);
    expect([v.excerpt, v.outline]).toEqual(['Intro', ['A']]);
  });

  it('hides the section with neither, and before headings.json loads', () => {
    expect(articleView({ title: 'T', excerpt: '  ' }, URL_TM).inThisArticle).toBe(false);
    expect(articleView(undefined, URL_TM).inThisArticle).toBe(false);
  });

  it('links Markdown only on https and the article own blog', () => {
    expect(articleView({ title: 'T', okf: 'https://travelmemo.com/okf/places/gordes.md' }, URL_TM).markdown).toBe(
      'https://travelmemo.com/okf/places/gordes.md',
    );
    expect(articleView({ title: 'T', okf: 'https://example.com/gordes.md' }, URL_TM).markdown).toBeNull();
    expect(articleView({ title: 'T', okf: 'http://travelmemo.com/okf/gordes.md' }, URL_TM).markdown).toBeNull();
    expect(articleView({ title: 'T', okf: 'javascript:alert(1)' }, URL_TM).markdown).toBeNull();
  });
});

describe('updatedLabel (#149)', () => {
  it('formats a YYYY-MM-DD date and rejects anything else', () => {
    expect(updatedLabel('2026-12-03')).toBe('Updated 3 Dec 2026');
    expect(updatedLabel('2026-12-03T09:15:00')).toBeNull();
    expect(updatedLabel('2026-13-45')).toBeNull();
    expect(updatedLabel('2026-02-30')).toBeNull();
    expect(updatedLabel('2028-02-29')).toBe('Updated 29 Feb 2028');
    expect(updatedLabel(undefined)).toBeNull();
  });
});
