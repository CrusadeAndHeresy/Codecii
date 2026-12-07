import type { Source } from './model';

// Newest book first: by published date, then by version.
export function sortSourcesNewestFirst(a: Source, b: Source) {
  if (a.published !== b.published) return a.published < b.published ? 1 : -1;
  return (parseFloat(b.version ?? '0') || 0) - (parseFloat(a.version ?? '0') || 0);
}
