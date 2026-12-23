// The article panel's details (public/headings.json, #149): real title, H2 outline and,
// from newer snapshots, the excerpt, update date and OKF Markdown link. Every field but
// the title is optional, so a snapshot from before #149 renders as it always did.

export type ArticleDetail = { title: string; h2?: string[]; excerpt?: string; modified?: string; okf?: string };

/** What the panel shows for an article; empty parts are null or []. */
export type ArticleView = {
  /** The excerpt paragraph under "In this article". */
  excerpt: string | null;
  outline: string[];
  /** "In this article" shows when there is an excerpt or an outline. */
  inThisArticle: boolean;
  /** "Updated 3 Dec 2026", from `modified`. */
  updated: string | null;
  /** "Read in Markdown" target: an https URL on the article's own blog, else null. */
  markdown: string | null;
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** "3 Dec 2026" for a YYYY-MM-DD date; null for anything else. */
export function dayLabel(day?: string | null): string | null {
  if (!day || !DATE_RE.test(day)) return null;
  const d = new Date(`${day}T00:00:00Z`);
  // Round-trip: JS turns 2026-02-30 into 2 Mar, so a date that comes back different is rejected (Codex on #150).
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== day) return null;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/** "Updated 3 Dec 2026" for a YYYY-MM-DD date; null for anything else. */
export function updatedLabel(modified?: string): string | null {
  const day = dayLabel(modified);
  return day && `Updated ${day}`;
}

const originOf = (url: string): string | null => {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
};

/** The panel's parts for an article whose page is `postUrl`. */
export function articleView(detail: ArticleDetail | undefined, postUrl: string): ArticleView {
  const excerpt = detail?.excerpt?.trim() || null;
  const outline = detail?.h2 ?? [];
  const okf = detail?.okf;
  const markdown = okf && okf.startsWith('https://') && originOf(okf) === originOf(postUrl) ? okf : null;
  return { excerpt, outline, inThisArticle: !!excerpt || outline.length > 0, updated: updatedLabel(detail?.modified), markdown };
}
