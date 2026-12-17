/** A live row's classes: `arrive` while newly observed (#170), `following` while live follow shows it. */
export function rowClass(id: string, active: string | null | undefined, fresh: ReadonlySet<string> | undefined): string | undefined {
  return [fresh?.has(id) && 'arrive', id === active && 'following'].filter(Boolean).join(' ') || undefined;
}
