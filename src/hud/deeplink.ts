// ?select=<key> opens the globe with one node or article selected, and the
// address bar follows every selection so the current view can be shared.
// Keys are the graph's own: `places/saint-tropez`, `post:travelmemo:41308`.

const PARAM = 'select';

/** The key named by ?select=, or null when absent or not in the graph. */
export function readSelect(search: string, known: (key: string) => boolean): string | null {
  const key = new URLSearchParams(search).get(PARAM);
  return key && known(key) ? key : null;
}

/** A query segment's parameter name, decoded the way URLSearchParams reads it,
 *  so `?sel%65ct=` is recognised (and replaced) as `select` too. */
function paramName(segment: string): string {
  const raw = segment.split('=', 1)[0].split('+').join(' ');
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/** `href` with ?select= set to `key`, or removed when `key` is null.
 *  Other parameters keep their spelling (a bare `?live` stays bare); empty
 *  segments such as a doubled `&&` are dropped. */
export function withSelect(href: string, key: string | null): string {
  return withParam(href, PARAM, key);
}

/** `href` with ?`name`= set to `value`, or removed when `value` is null; as withSelect. */
export function withParam(href: string, name: string, value: string | null): string {
  const url = new URL(href);
  const parts = url.search
    .slice(1)
    .split('&')
    .filter((p) => p && paramName(p) !== name);
  // Keys are path-like; ':' and '/' are legal in a query, so keep them readable.
  if (value) parts.push(`${name}=${encodeURIComponent(value).replace(/%3A/gi, ':').replace(/%2F/gi, '/')}`);
  url.search = parts.length ? `?${parts.join('&')}` : '';
  return url.toString();
}
