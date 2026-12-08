import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { LibraryDB } from './db';
import { planImport } from './importer';
import { applyImport, listPrintedDifferently, removeSource } from './store';

const book = (title: string, published: string, bolter: Record<string, string | number>) => ({
  format: 'rules-library/v1', system: { name: 'G' }, edition: { name: '1' },
  source: { title, kind: 'rulebook', published },
  entities: [{ name: 'Bolter', type: 'weapon', page: 10, stats: bolter, rules: [] }],
});
const get = async (d: LibraryDB) => (await d.entities.toArray())[0];
const title = async (d: LibraryDB, id: string) => (await d.sources.get(id))!.title;
const val = (e: { stats: { label: string; value: string }[] }, l: string) => e.stats.find((s) => s.label === l)!.value;

describe('the same unit or wargear in several books', () => {
  it('shows the newest book whatever order they were imported in, and keeps the other as a variant', async () => {
    for (const order of [['Old', 'New'], ['New', 'Old']]) {
      const d = new LibraryDB('merge-' + order.join(''));
      const files: Record<string, ReturnType<typeof book>> = { Old: book('Old', '2025-01-01', { S: 4 }), New: book('New', '2026-01-01', { S: 5 }) };
      for (const o of order) await applyImport(d, planImport(files[o]));
      const e = await get(d);
      expect(val(e, 'S')).toBe('5');
      expect(await title(d, e.sourceId)).toBe('New');
      expect(e.variants).toHaveLength(1);
      expect(val(e.variants![0], 'S')).toBe('4');
      expect((await listPrintedDifferently(d, e.editionId)).map((f) => f.name)).toEqual(['Bolter']);
    }
  });

  it('books that print it the same are not flagged', async () => {
    const d = new LibraryDB('merge-same');
    await applyImport(d, planImport(book('Old', '2025-01-01', { S: 4 })));
    await applyImport(d, planImport(book('New', '2026-01-01', { S: 4 })));
    const e = await get(d);
    expect(e.variants).toBeUndefined();
    expect(e.alsoSourceIds).toHaveLength(1);
    expect(await listPrintedDifferently(d, e.editionId)).toEqual([]);
  });

  it('removing the newest book falls back to the older one and clears the flag', async () => {
    const d = new LibraryDB('merge-remove');
    await applyImport(d, planImport(book('Old', '2025-01-01', { S: 4 })));
    await applyImport(d, planImport(book('New', '2026-01-01', { S: 5 })));
    const nw = (await d.sources.toArray()).find((s) => s.title === 'New')!;
    await removeSource(d, nw.id);
    const e = await get(d);
    expect(val(e, 'S')).toBe('4');
    expect(await title(d, e.sourceId)).toBe('Old');
    expect(e.variants).toBeUndefined();
  });

  it('re-importing the newest book keeps the older book’s version as a variant', async () => {
    const d = new LibraryDB('merge-reimport');
    await applyImport(d, planImport(book('Old', '2025-01-01', { S: 4 })));
    await applyImport(d, planImport(book('New', '2026-01-01', { S: 5 })));
    await applyImport(d, planImport(book('New', '2026-01-01', { S: 6 })));
    const e = await get(d);
    expect(val(e, 'S')).toBe('6');
    expect(e.variants).toHaveLength(1);
    expect(val(e.variants![0], 'S')).toBe('4');
  });

  it('does not flag a book that only lays the entry out differently (one profile line vs plain stats)', async () => {
    const d = new LibraryDB('merge-layout');
    await applyImport(d, planImport(book('Old', '2025-01-01', { S: 4 })));
    const asProfile = book('New', '2026-01-01', {});
    asProfile.entities = [{ name: 'Bolter', type: 'weapon', page: 12, profiles: [{ names: ['Bolter'], stats: { S: 4 }, rules: [], subTypes: [], wargear: [] }] }] as never;
    await applyImport(d, planImport(asProfile));
    const e = await get(d);
    expect(e.variants).toBeUndefined();
    expect(e.alsoSourceIds).toHaveLength(1);
  });
});
