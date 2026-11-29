import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { combine, libraryFile, sourceIdOf, unpack } from './bundle';
import { LibraryDB } from './db';
import { planImport, type ImportFile } from './importer';
import { applyImport } from './store';

// Invented text only: the repository is public.
const book = (title: string, published: string, extra: Partial<ImportFile['source']> = {}, text = `Fog in ${title}.`): ImportFile => ({
  format: 'rules-library/v1', system: { name: 'Test' }, edition: { name: '1' },
  source: { title, kind: 'supplement', published, ...extra },
  rules: [{ name: 'Fog', category: 'Special Rule', fullText: text, page: 1 }],
});
const titles = (p: ReturnType<typeof combine>) => p.map((x) => `${x.file.source.title} ${x.file.source.published}`);

describe('library file', () => {
  const core = book('Core', '2025-01-01', { isCore: true });
  const saved = () => unpack(JSON.parse(libraryFile([book('Late', '2026-05-01'), core, book('Early', '2025-06-01')])), 'lib.json');

  it('unpacks to its books, core first then by date', () => {
    expect(titles(combine(saved()))).toEqual(['Core 2025-01-01', 'Early 2025-06-01', 'Late 2026-05-01']);
  });
  it('takes a single book file over the copy inside the library, whichever is picked first', () => {
    const fix = unpack(book('Early', '2025-07-01'), 'early.json');
    for (const picked of [[...fix, ...saved()], [...saved(), ...fix]]) expect(titles(combine(picked))).toContain('Early 2025-07-01');
    expect(combine([...fix, ...saved()])).toHaveLength(3);
  });
  it('drops a version that a newer one replaces, in the files and in the app', async () => {
    const v1 = book('Early', '2025-06-01', { version: '1.0' });
    const v2 = book('Early', '2026-06-01', { version: '1.1', replaces: ['1.0'] });
    expect(combine([...unpack(v1, 'a'), ...unpack(v2, 'b')]).map((p) => p.file.source.version)).toEqual(['1.1']);
    const db = new LibraryDB('bundle-test');
    await applyImport(db, planImport(core));
    await applyImport(db, planImport(v1));
    await applyImport(db, planImport(v2));
    expect((await db.sources.toArray()).map((s) => s.id).sort()).toEqual([sourceIdOf(core), sourceIdOf(v2)].sort());
    expect(await db.printings.count()).toBe(2);
  });
  it('refuses an empty library file', () => {
    expect(() => unpack({ format: 'rules-library/bundle-v1', books: [] }, 'x')).toThrow();
  });
});
