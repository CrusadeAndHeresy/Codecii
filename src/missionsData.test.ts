import 'fake-indexeddb/auto';
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LibraryDB } from './db';
import { planImport } from './importer';
import { applyImport } from './store';
import { buildEditionIndex } from './search';
import { missionTree, allMissions, findMap } from './missions';

const dir = '/home/claude/out';
const books = ['hh3-core-rulebook', 'hh3-core-mission-pack-imperium-at-war', 'forges-of-saturn', 'hh3-isstvan-v-dropsite-part-one', 'hh3-mailed-fist', 'hh3-steel-hand-of-mars', 'hh3-zone-mortalis', 'hh3-core-aux-detachment-charts'];
describe.skipIf(!fs.existsSync(`${dir}/hh3-zone-mortalis.json`))('missions from every book', () => {
  it('each book with missions offers them, same-named missions stay apart, and every listed map is a Deployment Map', async () => {
    const db = new LibraryDB('missions-data');
    for (const f of books) { const pl = planImport(JSON.parse(fs.readFileSync(`${dir}/${f}.json`, 'utf8'))); expect(pl.errors, f).toEqual([]); await applyImport(db, pl); }
    const ed = (await db.editions.toArray())[0].id;
    const ix = await buildEditionIndex(db, ed);
    const tree = missionTree(ix.rules.values());
    const count = Object.fromEntries(tree.map((t) => [t.name, allMissions(t).length]));
    expect(count).toEqual({ 'Imperium at War': 9, 'Clearance Protocol Missions': 6, 'Legendary Missions': 4, 'Leviathan Missions': 3, 'Relic Hunt Missions': 3, 'Core Missions': 3, 'Onslaught Missions': 2 });
    const byName = (n: string) => tree.flatMap(allMissions).find((m) => m.name === n)!;
    expect(byName('Sector Assault')).toMatchObject({ mapDefault: 'Configuration Primus', maps: ['Configuration Primus', 'Configuration Secundus', 'Configuration Tertius'] });
    expect(byName('Crucial Supplies').maps).toHaveLength(6);
    expect(byName('Salvage Site').maps).toEqual(['Relic Hunt Breakthrough']);
    for (const m of tree.flatMap(allMissions)) for (const n of m.maps ?? []) {
      const r = findMap(ix.rules.values(), n);
      expect(r && ix.rules.get(r.id)?.category, `${m.name} → ${n}`).toBe('Deployment Map');
    }
  }, 120000);
});
