import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { LibraryDB } from './db';
import { planImport } from './importer';
import { applyImport, removeSource } from './store';
import { demoImports } from './fixtures';
import { makeBackup, parseBackup, restoreBackup } from './backup';

const book = (title: string, pistol: string) => ({
  format: 'rules-library/v1', system: { name: 'Shared Gear' }, edition: { name: '1' },
  source: { title, kind: 'supplement', published: '2026-01-01' }, rules: [],
  entities: [{ name: 'Bolt Pistol', type: 'weapon', page: 1, stats: { Range: pistol }, rules: [] }],
});

describe('backup', () => {
  it('restores a whole library into an empty device', async () => {
    const a = new LibraryDB('bk-a');
    for (const f of demoImports) await applyImport(a, planImport(f));
    const file = JSON.stringify(await makeBackup(a));
    const b = new LibraryDB('bk-b');
    const counts = await restoreBackup(b, file);
    expect(counts.rules).toBe(await a.rules.count());
    expect(await b.entities.count()).toBe(await a.entities.count());
    expect(await b.printings.count()).toBe(await a.printings.count());
  });

  it('says what is wrong with a file that is not a backup', () => {
    expect(() => parseBackup('nope')).toThrow(/valid JSON/);
    expect(() => parseBackup('{"format":"x"}')).toThrow(/isn’t a Codecii backup/);
    expect(() => parseBackup(JSON.stringify({ format: 'codecii-backup/v1', tables: {} }))).toThrow(/missing/);
  });
});

describe('items printed by two books', () => {
  it('removing the book that holds the record keeps the item for the other book', async () => {
    const d = new LibraryDB('shared-a');
    await applyImport(d, planImport(book('Book A', '12"')));
    await applyImport(d, planImport(book('Book B', '9"')));
    const [e] = await d.entities.toArray();
    const sources = await d.sources.toArray();
    const b = sources.find((s) => s.title === 'Book B')!;
    const a = sources.find((s) => s.title === 'Book A')!;
    expect(e.sourceId).toBe(b.id);
    expect(e.variants!.map((v) => v.sourceId)).toEqual([a.id]); // printed differently, so kept as a variant
    await removeSource(d, b.id);
    const left = await d.entities.toArray();
    expect(left).toHaveLength(1);
    expect(left[0].sourceId).toBe(a.id);
    await removeSource(d, a.id);
    expect(await d.entities.count()).toBe(0);
  });

  it('removing the other book leaves the record alone', async () => {
    const d = new LibraryDB('shared-b');
    await applyImport(d, planImport(book('Book A', '12"')));
    await applyImport(d, planImport(book('Book B', '9"')));
    const a = (await d.sources.toArray()).find((s) => s.title === 'Book A')!;
    await removeSource(d, a.id);
    const [e] = await d.entities.toArray();
    expect(e.variants).toBeUndefined();
    expect(await d.entities.count()).toBe(1);
  });
});

describe('edit log', () => {
  it('keeps only the latest entries', async () => {
    const { pruneLog } = await import('./store');
    const d = new LibraryDB('log-prune');
    for (let i = 0; i < 12; i++) await d.editLog.add({ at: i, recordType: 'rule', recordId: `r${i}`, action: 'status' });
    await pruneLog(d, 5);
    const left = await d.editLog.toArray();
    expect(left.map((l) => l.at)).toEqual([7, 8, 9, 10, 11]);
  });
});
