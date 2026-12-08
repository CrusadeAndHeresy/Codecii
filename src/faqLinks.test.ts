import 'fake-indexeddb/auto';
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LibraryDB } from './db';
import { planImport } from './importer';
import { applyImport, loadRuleView } from './store';
import { buildEditionIndex } from './search';

const dir = '/home/claude/out';
describe.skipIf(!fs.existsSync(`${dir}/hh3-faq-1-3-core.json`))('FAQ answers reach every rule they name', () => {
  it('links "Moved vs Stationary" Q&A to Shooting Attacks and Using Reactions, and search finds it', async () => {
    const db = new LibraryDB('faq-links');
    for (const f of ['hh3-core-rulebook', 'hh3-faq-1-3-core']) await applyImport(db, planImport(JSON.parse(fs.readFileSync(`${dir}/${f}.json`, 'utf8'))));
    const ed = (await db.editions.toArray())[0].id;
    const ix = await buildEditionIndex(db, ed);
    const byName = (n: string) => [...ix.rules.values()].find((r) => r.name === n)!;
    for (const n of ['Using Reactions', 'Shooting Attacks']) {
      const v = (await loadRuleView(db, byName(n).id, ix.mentions))!;
      expect(v.faqMentions.some((x) => /first Player Turn/.test(x.a.question ?? '')), n).toBe(true);
      expect(v.faqMentions.find((x) => /first Player Turn/.test(x.a.question ?? ''))!.ruleName).toBe('Moved vs Stationary');
    }
    expect(ix.search('reaction stationary first turn', 5).map((h) => h.name)).toContain('Moved vs Stationary');
  }, 60000);
});
