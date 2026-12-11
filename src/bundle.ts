// A library file holds many books in one: each keeps its own title, version, date and kind,
// so citations, "newest wins" and replacing one book work exactly as with separate files.
import { FORMAT, type ImportFile } from './importer';
import { ids } from './normalize';

export const BUNDLE_FORMAT = 'rules-library/bundle-v1';
// withdrawn: books taken out of the shared library; a device that gets the latest library removes its copy.
export interface Withdrawn { title: string; edition?: string }
export interface BundleFile { format: typeof BUNDLE_FORMAT; books: ImportFile[]; withdrawn?: Withdrawn[] }
export const withdrawnIn = (raw: unknown): Withdrawn[] => {
  const w = (raw as Partial<BundleFile> | null)?.withdrawn;
  return Array.isArray(w) ? w.filter((x) => typeof x?.title === 'string' && x.title.trim()) : [];
};
export interface Picked { file: ImportFile; name: string; fromLibrary: boolean }

const editionOf = (f: ImportFile) => ids.edition(ids.system(f.system?.name ?? ''), f.edition?.name ?? '');
export const sourceIdOf = (f: ImportFile) => ids.source(editionOf(f), f.source?.title ?? '', f.source?.version);

// Older copies a book says it takes over from: a version of the same title ("1.0", "" for none), or another title,
// or the same book filed under another edition of the game by mistake ({ title, version, edition: "2.0" }).
export function replacedIds(f: ImportFile): string[] {
  const list = f.source?.replaces;
  if (!Array.isArray(list)) return [];
  const sys = ids.system(f.system?.name ?? '');
  return list.map((r) => (typeof r === 'string'
    ? ids.source(editionOf(f), f.source.title ?? '', r || undefined)
    : ids.source(r.edition ? ids.edition(sys, r.edition) : editionOf(f), r.title, r.version || undefined)))
    .filter((id) => id !== sourceIdOf(f));
}

// One picked file → the books in it. Anything that is not a library file is passed on as a single book.
export function unpack(raw: unknown, name: string): Picked[] {
  const b = raw as Partial<BundleFile> | null;
  if (b?.format !== BUNDLE_FORMAT) return [{ file: raw as ImportFile, name, fromLibrary: false }];
  if (!Array.isArray(b.books) || !b.books.length) throw new Error('This library file has no books in it.');
  return b.books.map((file) => ({ file, name, fromLibrary: true }));
}

// Several files picked together: one copy of each book (a single book file beats the copy inside a library file,
// otherwise the later pick wins), replaced versions dropped, core books first and then oldest to newest.
export function combine(picked: Picked[]): Picked[] {
  const by = new Map<string, Picked>();
  for (const p of [...picked].sort((a, b) => Number(b.fromLibrary) - Number(a.fromLibrary))) {
    by.set(p.file?.format === FORMAT ? sourceIdOf(p.file) : `unread:${by.size}`, p);
  }
  for (const p of [...by.values()]) if (p.file?.format === FORMAT) replacedIds(p.file).forEach((id) => by.delete(id));
  const core = (p: Picked) => Number(!!p.file?.source?.isCore);
  const date = (p: Picked) => p.file?.source?.published ?? '';
  return [...by.values()].sort((a, b) => core(b) - core(a) || date(a).localeCompare(date(b)));
}

export const libraryFile = (books: ImportFile[]): string => JSON.stringify({ format: BUNDLE_FORMAT, books } satisfies BundleFile);
