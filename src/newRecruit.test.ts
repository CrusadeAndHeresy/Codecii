import 'fake-indexeddb/auto';
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readArmyText } from './armyRead';
import { readNewRecruitText, readRosterText, unzipFirst } from './newRecruit';
import { LibraryDB } from './db';
import { planImport } from './importer';
import { applyImport } from './store';
import { buildEditionIndex } from './search';
import { buildArmy, makeLookup, matchUnit, SURE } from './army';

const td = (f: string) => new URL(`./testdata/${f}`, import.meta.url);
const EXPECT = [
  ['High Command', 'Praetor', 1, 160], ['Command', 'Vigilator', 1, 95], ['Elites', 'Seeker Squad', 7, 161],
  ['Elites', 'Veteran Assault Squad', 7, 214], ['Elites', 'Veteran Heavy Support Squad', 7, 315], ['Fast Attack', 'Javelin Speeder Squadron', 2, 160],
  ['Recon', 'Reconnaissance Squad', 5, 155], ['Fast Attack', 'Land Speeder Squadron', 3, 240],
];
const shape = (r: any) => r.units.map((u: any) => [u.slot, u.name, u.models, u.pts]);

describe('New Recruit lists', () => {
  it('reads the copied text: units only, no army settings, models counted, total checked', () => {
    const r = readArmyText(fs.readFileSync(td('newrecruit-blackshields.txt'), 'utf8'));
    expect(shape(r)).toEqual(EXPECT);
    expect(r.check).toMatchObject({ total: 1500, sum: 1500 });
    expect(r.units.every((u) => u.legion === 'Blackshields')).toBe(true);
    const seek = r.units[2].details!;
    expect(seek).toContain('Seeker Sergeant: Bolt pistol, Kraken bolter');
    expect(seek).toContain('Prime Advantage: Logistical Benefit (Fast Attack)');
    expect(seek).toContain('Seeker: Bolt pistol, Kraken bolter, Nuncio-vox, Augury scanner');
    expect(r.units[7].details).toContain('Land Speeder: 2× Graviton gun, 2× Hunter-killer missile');
  });
  it('reads the .json roster and the .rosz file the same way', async () => {
    const j = readRosterText(fs.readFileSync(td('newrecruit-blackshields.json'), 'utf8'))!;
    expect(shape(j)).toEqual(EXPECT);
    expect(j.check).toMatchObject({ total: 1500, sum: 1500 });
    const buf = fs.readFileSync(td('newrecruit-blackshields.rosz'));
    const x = readRosterText(await unzipFirst(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)))!;
    expect(shape(x)).toEqual(EXPECT);
    expect(x.units[7].details).toEqual(j.units[7].details);
    expect(j.units[0].details).toContain('Jump Pack Praetor: Jump Pack, Bolt pistol (default), Thunder hammer, Frag grenades, Krak grenades, Melta bombs');
    expect(j.check!.notes).toContain('Rite of War: Blackshields');
  });
  it('the text reader ignores a list with no New Recruit markers', () => {
    expect(readNewRecruitText('x').units).toEqual([]);
  });
});

describe('unit matching never picks a different word for you', () => {
  const lib = ['Praetor', 'Praetorian Command Squad', 'Heavy Support Squad', 'Assault Squad'].map((name) => ({ id: name, name } as any));
  it('Praetor is Praetor, and Praetorian is only offered', () => {
    expect(matchUnit('Praetor', lib).entity?.name).toBe('Praetor');
    const m = matchUnit('Praetor', lib.slice(1));
    expect(m.score).toBeLessThan(0.5);
  });
  it('a list name with an extra word is asked about, not trusted', () => {
    expect(matchUnit('Veteran Heavy Support Squad', lib).score).toBeLessThan(SURE);
  });
});

const dir = '/home/claude/out';
describe.skipIf(!fs.existsSync(`${dir}/hh3-core-rulebook.json`))('a New Recruit roster against the real library', () => {
  it('matches every unit and links its wargear', async () => {
    const db = new LibraryDB('nr-test');
    for (const f of ['hh3-core-rulebook', 'hh3-liber-hereticus', 'hh3-liber-astartes', 'hh3-legacies-of-the-age-of-darkness', 'hh3-blackshields'])
      if (fs.existsSync(`${dir}/${f}.json`)) await applyImport(db, planImport(JSON.parse(fs.readFileSync(`${dir}/${f}.json`, 'utf8'))));
    const edId = (await db.editions.toArray())[0].id;
    const index = await buildEditionIndex(db, edId);
    const ents = await db.entities.where('editionId').equals(edId).toArray();
    const a = buildArmy(readRosterText(fs.readFileSync(td('newrecruit-blackshields.json'), 'utf8'))!, { editionId: edId, units: ents.filter((e) => e.type === 'unit'), look: makeLookup(ents, [...index.rules.values()]) });
    const named = a.units.map((u) => [u.listName, ents.find((e) => e.id === u.entityId)?.name]);
    console.log(named, a.units.map((u) => u.copies[0].gear.map((g) => `${g.kind}:${g.forModel ?? ''}:${g.count ?? ''}:${g.name}`)));
    expect(named.find((n) => n[0] === 'Praetor')![1]).toBe('Praetor');
    expect(named.find((n) => n[0] === 'Veteran Heavy Support Squad')![1]).toBe('Veteran Heavy Support Squad');
    const ls = a.units.find((u) => u.listName === 'Land Speeder Squadron')!.copies[0].gear;
    expect(ls.find((g) => /graviton/i.test(g.name))).toMatchObject({ kind: 'weapon', count: 2 });
  }, 60000);
});
