import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { combine, libraryFile, replacedIds, sourceIdOf, unpack, withdrawnIn } from './bundle';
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

describe('a book moved to another edition', () => {
  it('names the copy filed under the old edition, so importing it removes that copy', () => {
    const f = { format: 'rules-library/v1', system: { name: 'Horus Heresy' }, edition: { name: '3.0' },
      source: { title: 'Additional Rules: Arvus Lighter', kind: 'supplement', version: '1.0', published: '2025-01-01', replaces: [{ title: 'Additional Rules: Arvus Lighter', version: '1.0', edition: '2.0' }] } } as any;
    const old = { ...f, edition: { name: '2.0' }, source: { ...f.source, replaces: undefined } };
    expect(replacedIds(f)).toEqual([sourceIdOf(old)]);
  });
});

describe('moving a book to its right edition on a device', () => {
  it('removes the old copy and the edition it leaves empty', async () => {
    const { planImport } = await import('./importer');
    const { applyImport } = await import('./store');
    const db = new LibraryDB('moved');
    const mk = (ed: string, extra = {}) => ({ format: 'rules-library/v1', system: { name: 'Horus Heresy' }, edition: { name: ed },
      source: { title: 'Additional Rules: Arvus Lighter', kind: 'supplement', version: '1.0', published: '2025-01-01', ...extra },
      rules: [{ name: 'Flare Launchers', category: 'Wargear', summary: 'x' }] });
    await applyImport(db, planImport(mk('2.0')));
    await applyImport(db, planImport(mk('3.0', { replaces: [{ title: 'Additional Rules: Arvus Lighter', version: '1.0', edition: '2.0' }] })));
    expect((await db.sources.toArray()).map((s) => s.editionId)).toEqual(['horus-heresy@3-0']);
    expect((await db.editions.toArray()).map((e) => e.name)).toEqual(['3.0']);
  });
});

describe('a book withdrawn from the library', () => {
  it('comes off the device; other books stay', async () => {
    const { planImport } = await import('./importer');
    const { applyImport, removeWithdrawn } = await import('./store');
    const db = new LibraryDB('withdrawn');
    const mk = (title: string) => ({ format: 'rules-library/v1', system: { name: 'Horus Heresy' }, edition: { name: '3.0' },
      source: { title, kind: 'supplement', published: '2025-01-01' }, rules: [{ name: `${title} rule`, category: 'Special Rule', summary: 'x' }] });
    await applyImport(db, planImport(mk('Additional Rules: Warsmith Dominus')));
    await applyImport(db, planImport(mk('Liber Custodes')));
    const raw = { format: 'rules-library/bundle-v1', books: [], withdrawn: [{ title: 'Additional Rules: Warsmith Dominus' }] };
    expect(await removeWithdrawn(db, withdrawnIn(raw))).toEqual(['Additional Rules: Warsmith Dominus']);
    expect((await db.sources.toArray()).map((s) => s.title)).toEqual(['Liber Custodes']);
  });
});
