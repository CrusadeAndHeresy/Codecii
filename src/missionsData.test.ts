import 'fake-indexeddb/auto';
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LibraryDB } from './db';
import { planImport } from './importer';
import { applyImport } from './store';
import { buildEditionIndex } from './search';
import { missionTree, allMissions, findMap } from './missions';

const file = '/home/claude/library/codecii-library.json';
describe.skipIf(!fs.existsSync(file))('full library', () => {
  it('imports every book cleanly; every mission is offered and every listed map is a Deployment Map', async () => {
    const db = new LibraryDB('missions-data');
    const { books } = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const b of books) {
      const pl = planImport(b);
      expect(pl.errors, b.source.title).toEqual([]);
      await applyImport(db, pl);
    }
    const ed = (await db.editions.toArray()).find((e) => e.name === '3.0')!.id;
    const ix = await buildEditionIndex(db, ed);
    const tree = missionTree(ix.rules.values());
    const all = tree.flatMap(allMissions);
    expect(Object.fromEntries(tree.map((t) => [t.name, allMissions(t).length]))).toEqual({ 'Pitched Battle': 21, 'Zone Mortalis': 7, Leviathan: 4 });
    expect(all).toHaveLength(32);
    for (const m of all) for (const n of [...(m.maps ?? []), ...(m.mapDefault ? [m.mapDefault] : [])]) {
      const r = findMap(ix.rules.values(), n);
      expect(r && ix.rules.get(r.id)?.category, `${m.name} → ${n}`).toBe('Deployment Map');
    }
  }, 300000);
});

describe.skipIf(!fs.existsSync(file))('reactions in the full library', () => {
  it('splits Core / Advanced / Psychic, gives every reaction a group and keeps one entry per reaction', async () => {
    const db = new LibraryDB('reactions-data');
    const { books } = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const b of books) await applyImport(db, planImport(b));
    const ed = (await db.editions.toArray()).find((e) => e.name === '3.0')!.id;
    const rs = (await db.rules.where('editionId').equals(ed).toArray()).filter((r) => /Reaction$/.test(r.category));
    const names = (cat: string) => rs.filter((r) => r.category === cat).map((r) => r.name).sort();
    expect(names('Core Reaction')).toEqual(['Overwatch', 'Reposition', 'Return Fire']);
    expect(rs.filter((r) => !r.section)).toEqual([]);
    expect(rs.filter((r) => /Shieldwall|Smokescreen/.test(r.name)).map((r) => r.name).sort()).toEqual(['Shieldwall!', 'Smokescreen']);
    expect(rs.find((r) => r.name === 'Fortress of the Mind')?.section).toBe('Legiones Astartes > Thousand Sons');
    expect(rs.find((r) => r.name === 'Kine Shield')?.category).toBe('Psychic Reaction');
    expect(rs.find((r) => r.name === 'Battlelust')?.section).toBe('Daemons');
  }, 300000);
});
