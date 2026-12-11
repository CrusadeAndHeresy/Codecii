import { beforeEach, describe, expect, it } from 'vitest';
import { planImport, type ImportFile } from './importer';
import { chosenAddons, knownAddons, pickFromLibrary, setAddonChosen } from './addons';
import { sourceIdOf, unpack } from './bundle';

const mem = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };

const book = (title: string, addon?: ImportFile['source']['addon']): ImportFile => ({
  format: 'rules-library/v1', system: { name: 'Horus Heresy' }, edition: { name: '3.0' },
  source: { title, kind: 'supplement', published: '2026-01-01', ...(addon ? { addon } : {}) },
  rules: [{ name: `${title} rule`, category: 'Special Rule', summary: 'Does a thing.' }],
});
const library = { format: 'rules-library/bundle-v1', books: [book('Core'), book('Orks Army List', { type: 'fan', name: 'Always Strikes First' }), book('Silent Sisterhood', { type: 'fan' })] };

describe('add-ons', () => {
  beforeEach(() => mem.clear());
  it('keeps the add-on mark on the book', () => {
    const p = planImport(book('Orks Army List', { type: 'fan', name: ' Always Strikes First ' }));
    expect(p.errors).toEqual([]);
    expect(p.source.addon).toEqual({ type: 'fan', name: 'Always Strikes First' });
    expect(planImport(book('X', { type: 'homebrew' } as never)).errors[0].path).toBe('source.addon');
  });
  it('a device gets core books, and only the add-ons it chose', () => {
    const picked = unpack(library, 'Latest library');
    expect(pickFromLibrary(picked, { allowAddons: true }).map((p) => p.file.source.title)).toEqual(['Core']);
    expect(knownAddons().map((a) => a.title)).toEqual(['Orks Army List', 'Silent Sisterhood']);
    setAddonChosen(sourceIdOf(picked[1].file), true);
    expect(pickFromLibrary(picked, { allowAddons: true }).map((p) => p.file.source.title)).toEqual(['Core', 'Orks Army List']);
    expect(pickFromLibrary(picked, { allowAddons: false }).map((p) => p.file.source.title)).toEqual(['Core']);
    expect(pickFromLibrary(picked, { allowAddons: true, only: sourceIdOf(picked[2].file) }).map((p) => p.file.source.title)).toEqual(['Silent Sisterhood']);
    setAddonChosen(sourceIdOf(picked[1].file), false);
    expect(chosenAddons().size).toBe(0);
  });
  it('a book file picked by hand is never filtered', () => {
    const own = unpack(book('Orks Army List', { type: 'fan' }), 'orks.json');
    expect(pickFromLibrary(own, { allowAddons: false })).toHaveLength(1);
  });
});
