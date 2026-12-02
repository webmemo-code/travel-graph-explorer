// ?select=<key> opens the globe with one node or article selected, and the
// address bar follows every selection so the current view can be shared.
// Keys are the graph's own: `places/saint-tropez`, `post:travelmemo:41308`.

const PARAM = 'select';

/** The key named by ?select=, or null when absent or not in the graph. */
export function readSelect(search: string, known: (key: string) => boolean): string | null {
  const key = new URLSearchParams(search).get(PARAM);
  return key && known(key) ? key : null;
}

/** `href` with ?select= set to `key`, or removed when `key` is null.
 *  Other parameters are kept byte for byte (a bare `?live` stays bare). */
export function withSelect(href: string, key: string | null): string {
  const url = new URL(href);
  const parts = url.search
    .slice(1)
    .split('&')
    .filter((p) => p && p !== PARAM && !p.startsWith(`${PARAM}=`));
  // Keys are path-like; ':' and '/' are legal in a query, so keep them readable.
  if (key) parts.push(`${PARAM}=${encodeURIComponent(key).replace(/%3A/gi, ':').replace(/%2F/gi, '/')}`);
  url.search = parts.length ? `?${parts.join('&')}` : '';
  return url.toString();
}
