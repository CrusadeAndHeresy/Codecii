import type { LibraryDB } from './db';
import { sortSourcesNewestFirst } from './sourceOrder';
import { combineReadings, readingsOf } from './entityMerge';
import type { Amendment, Entity, Printing, Rule, Source } from './model';
import type { ImportPlan } from './importer';

const uniq = <T,>(a: T[]) => [...new Set(a)];

// Writes an import plan. Same source re-imported → its old printings/amendments/entities are replaced.
// A rule reprinted in another book merges into one Rule (aliases/tags/links are combined).
export async function applyImport(db: LibraryDB, plan: ImportPlan) {
  if (plan.errors.length) throw new Error('Import has errors; fix them first.');
  await db.transaction('rw', [db.systems, db.editions, db.sources, db.rules, db.printings, db.amendments, db.entities, db.images, db.editLog], async () => {
    if (!(await db.systems.get(plan.system.id))) await db.systems.put(plan.system);
    if (!(await db.editions.get(plan.edition.id))) await db.editions.put(plan.edition);
    const replacing = !!(await db.sources.get(plan.source.id));
    await db.sources.put(plan.source);
    await db.printings.where('sourceId').equals(plan.source.id).delete();
    await db.amendments.where('sourceId').equals(plan.source.id).delete();
    await dropReadings(db, plan.source.editionId, plan.source.id);
    await db.images.where('sourceId').equals(plan.source.id).delete();
    if (plan.images.length) await db.images.bulkPut(plan.images);

    // one read and one write for all rules (a big book has hundreds), not one each
    const olds = await db.rules.bulkGet(plan.rules.map((r) => r.id));
    const mergedRules = plan.rules.map((r, i) => {
      const old = olds[i];
      const merged: Rule = old
        ? {
            ...old,
            aliases: uniq([...old.aliases, ...r.aliases]),
            tags: uniq([...old.tags, ...r.tags]),
            relatedRuleIds: uniq([...old.relatedRuleIds, ...r.relatedRuleIds]),
            parameters: r.parameters.length ? r.parameters : old.parameters,
            phase: r.phase ?? old.phase,
            category: r.category || old.category,
            section: r.section ?? old.section,
            supersedes: r.supersedes ?? old.supersedes,
            mission: r.mission ?? old.mission,
            overridesRuleId: r.overridesRuleId ?? old.overridesRuleId,
            updatedAt: r.updatedAt,
          }
        : r;
      return merged;
    });
    await db.rules.bulkPut(mergedRules);
    await db.printings.bulkPut(plan.printings);
    await db.amendments.bulkPut(plan.amendments);
    // A unit or weapon two books both print keeps one record: the newest book's version. Books that print it the same are
    // remembered as also printing it; books that print it differently are kept as variants (see entityMerge).
    const sources = new Map((await db.sources.toArray()).map((x) => [x.id, x]));
    const shared: Entity[] = [];
    const oldEnts = await db.entities.bulkGet(plan.entities.map((e) => e.id));
    plan.entities.forEach((e, i) => { const old = oldEnts[i]; shared.push(old ? combineReadings([e, ...readingsOf(old)], sources) ?? e : e); });
    await db.entities.bulkPut(shared);
    await db.editLog.add({
      at: Date.now(), recordType: 'source', recordId: plan.source.id, action: replacing ? 'reimport' : 'import',
      after: { rules: plan.rules.length, amendments: plan.amendments.length, entities: plan.entities.length },
    });
    // The books this one replaces go in the same transaction, so a closed app never leaves both behind.
    for (const id of plan.replaces ?? []) if (await db.sources.get(id)) await removeSource(db, id);
  });
}

export interface Reading { printing: Printing; source: Source; text: string }

export interface ResolvedRule {
  rule: Rule;
  current?: Reading;                 // what to play with
  applied: { a: Amendment; source: Source }[];
  failed: { a: Amendment; source: Source }[]; // couldn't be applied automatically: shown in full
  earlier: { a: Amendment; source: Source }[]; // older than the base printing: may already be included
  clarifications: { a: Amendment; source: Source }[];
  otherReadings: Reading[];          // printings whose wording differs from the current one
  samePrintings: Reading[];          // reprints with identical wording
}

const textOf = (p: Printing) => p.fullText ?? p.summary ?? '';

export { sortSourcesNewestFirst };

export function resolveRule(rule: Rule, printings: Printing[], amendments: Amendment[], sources: Map<string, Source>, book?: string): ResolvedRule {
  const readings = printings
    .map((p) => ({ printing: p, source: sources.get(p.sourceId)! }))
    .filter((r) => r.source)
    .sort((x, y) => sortSourcesNewestFirst(x.source, y.source))
    .map((r) => ({ ...r, text: textOf(r.printing) }));

  // Newest wins, but a printing nobody has checked (e.g. a raw AI extraction) never outranks one that has been:
  // it shows up as a differing reading instead, so a fresh dump can't quietly replace verified text.
  // A mission special rule read from inside a mission is that book's own wording, otherwise the core rulebook's:
  // the same name reprinted in another supplement belongs to that supplement's games.
  const inBook = book && rule.category === 'Mission Special Rule'
    ? readings.find((r) => r.source.id === book && r.printing.fullText) ?? readings.find((r) => r.source.isCore && r.printing.fullText)
    : undefined;
  const base = readings.find((r) => r.printing.id === rule.preferredPrintingId)
    ?? inBook
    ?? readings.find((r) => r.printing.fullText && r.printing.status !== 'unverified')
    ?? readings.find((r) => r.printing.fullText) ?? readings[0];
  const out: ResolvedRule = {
    rule, applied: [], failed: [], earlier: [], clarifications: [],
    otherReadings: [], samePrintings: [],
  };
  if (!base) return out;

  for (const r of readings) {
    if (r === base) continue;
    const same = r.printing.textHash && r.printing.textHash === base.printing.textHash;
    (same || (!r.printing.fullText && !base.printing.fullText) ? out.samePrintings : out.otherReadings).push(r);
  }

  let text = base.text;
  const ams = amendments
    .map((a) => ({ a, source: sources.get(a.sourceId)! }))
    .filter((x) => x.source)
    .sort((x, y) => -sortSourcesNewestFirst(x.source, y.source)); // oldest first

  for (const x of ams) {
    if (x.a.type === 'clarification') { out.clarifications.push(x); continue; }
    if (x.a.ruleId !== rule.id) continue; // text changes only apply to their own rule
    if (sortSourcesNewestFirst(x.source, base.source) > 0) { out.earlier.push(x); continue; } // amendment older than base
    if (!base.printing.fullText) { out.failed.push(x); continue; } // only a summary: can't patch text
    const before = text;
    if (x.a.type === 'insert') text = `${text}\n\n${x.a.text}`;
    else if (x.a.type === 'replace' && !x.a.find) text = x.a.text ?? text;
    else if (x.a.find && text.includes(x.a.find)) text = text.replace(x.a.find, x.a.type === 'delete' ? '' : x.a.text ?? '');
    (text === before ? out.failed : out.applied).push(x);
  }
  out.current = { ...base, text };
  return out;
}

export interface RuleView extends ResolvedRule {
  related: Rule[];
  mentions: Rule[];       // rules this text names
  mentionedBy: Rule[];    // rules whose text names this one
  factionVersions: Rule[];
  overrides?: Rule;
  previous?: Rule;        // same rule in an older edition
  next?: Rule;
  entities: { entity: Entity; value?: string; via?: string }[]; // via = carried on a weapon/wargear
  faqMentions: { a: Amendment; source: Source; ruleName?: string }[]; // FAQ answers filed under another rule that name this one
}

export async function loadRuleView(db: LibraryDB, ruleId: string, mentionIndex: MentionIndex, book?: string): Promise<RuleView | undefined> {
  const rule = await db.rules.get(ruleId);
  if (!rule) return;
  const [printings, amendments, entities, sources] = await Promise.all([
    db.printings.where('ruleId').equals(ruleId).toArray(),
    loadAmendments(db, ruleId),
    db.entities.where('ruleIds').equals(ruleId).toArray(),
    db.sources.toArray(),
  ]);
  const resolved = resolveRule(rule, printings, amendments, new Map(sources.map((s) => [s.id, s])), book);
  const get = async (ids: string[]) => (await db.rules.bulkGet(uniq(ids))).filter((r): r is Rule => !!r && r.id !== ruleId);
  return {
    ...resolved,
    related: await get(rule.relatedRuleIds),
    mentions: (await get(mentionIndex.mentions.get(ruleId) ?? [])).filter((r) => r.id !== rule.overridesRuleId),
    mentionedBy: await get(mentionIndex.mentionedBy.get(ruleId) ?? []),
    factionVersions: await db.rules.where('overridesRuleId').equals(ruleId).toArray(),
    overrides: rule.overridesRuleId ? await db.rules.get(rule.overridesRuleId) : undefined,
    previous: rule.supersedes ? await db.rules.get(rule.supersedes) : undefined,
    next: await db.rules.where('supersedes').equals(ruleId).first(),
    entities: await withCarriers(db, entities.map((entity) => ({ entity, value: entity.rules.find((r) => r.ruleId === ruleId)?.value }))),
    faqMentions: await faqMentions(db, mentionIndex.faqs?.get(ruleId) ?? [], sources),
  };
}

async function faqMentions(db: LibraryDB, ids: string[], sources: Source[]) {
  if (!ids.length) return [];
  const src = new Map(sources.map((s) => [s.id, s]));
  const as = (await db.amendments.bulkGet(uniq(ids))).filter((a): a is Amendment => !!a && src.has(a.sourceId));
  const names = new Map((await db.rules.bulkGet(uniq(as.map((a) => a.ruleId)))).filter((r): r is Rule => !!r).map((r) => [r.id, r.name]));
  return as.map((a) => ({ a, source: src.get(a.sourceId)!, ruleName: names.get(a.ruleId) }));
}

// Which rules name other rules in their text: computed per edition from current text.
export interface MentionIndex { mentions: Map<string, string[]>; mentionedBy: Map<string, string[]>; faqs?: Map<string, string[]> } // faqs: rule id → FAQ answers filed elsewhere that name it

export function buildMentionIndex(rules: { id: string; name: string; text: string }[]): MentionIndex {
  const mentions = new Map<string, string[]>();
  const mentionedBy = new Map<string, string[]>();
  const named = rules.filter((r) => r.name.length >= 4).sort((a, b) => b.name.length - a.name.length);
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // A name can only appear in a text if the text has the name's first word, so each text is only tested against the names
  // that start with one of its words (not against every name in the library).
  const firstWord = (s: string) => s.match(/\w+/)?.[0].toLowerCase();
  const byWord = new Map<string, { id: string; re: RegExp }[]>();
  for (const r of named) {
    const w = firstWord(r.name);
    if (!w) continue;
    const list = byWord.get(w) ?? [];
    list.push({ id: r.id, re: new RegExp(`\\b${esc(r.name)}\\b`, 'i') });
    byWord.set(w, list);
  }
  const order = new Map(named.map((r, i) => [r.id, i]));
  for (const r of rules) {
    const found: string[] = [];
    for (const w of new Set((r.text.toLowerCase().match(/\w+/g) ?? []))) {
      for (const p of byWord.get(w) ?? []) if (p.id !== r.id && p.re.test(r.text)) found.push(p.id);
    }
    if (!found.length) continue;
    found.sort((a, b) => order.get(a)! - order.get(b)!); // longest name first, as before
    mentions.set(r.id, found);
    for (const id of found) mentionedBy.set(id, [...(mentionedBy.get(id) ?? []), r.id]);
  }
  return { mentions, mentionedBy };
}

export async function setStatus(db: LibraryDB, printingId: string, status: Printing['status']) {
  const p = await db.printings.get(printingId);
  if (!p) return;
  await db.printings.update(printingId, { status, updatedAt: Date.now() });
  await db.editLog.add({ at: Date.now(), recordType: 'printing', recordId: printingId, action: 'status', before: p.status, after: status });
}

export async function preferPrinting(db: LibraryDB, ruleId: string, printingId: string | undefined) {
  const r = await db.rules.get(ruleId);
  if (!r) return;
  await db.rules.update(ruleId, { preferredPrintingId: printingId, updatedAt: Date.now() });
  await db.editLog.add({ at: Date.now(), recordType: 'rule', recordId: ruleId, action: 'prefer-printing', before: r.preferredPrintingId, after: printingId });
}

export async function loadAmendments(db: LibraryDB, ruleId: string) {
  const [own, shared] = await Promise.all([
    db.amendments.where('ruleId').equals(ruleId).toArray(),
    db.amendments.where('alsoRuleIds').equals(ruleId).toArray(),
  ]);
  const seen = new Set(own.map((a) => a.id));
  return [...own, ...shared.filter((a) => !seen.has(a.id))];
}

export async function resolveById(db: LibraryDB, ruleId: string, sources?: Map<string, Source>) {
  const rule = await db.rules.get(ruleId);
  if (!rule) return;
  const [printings, amendments] = await Promise.all([db.printings.where('ruleId').equals(ruleId).toArray(), loadAmendments(db, ruleId)]);
  if (!printings.length) return;
  sources ??= new Map((await db.sources.toArray()).map((s) => [s.id, s]));
  return resolveRule(rule, printings, amendments, sources);
}

// Units that get a rule through their weapons/wargear are listed too.
async function withCarriers(db: LibraryDB, direct: { entity: Entity; value?: string }[]) {
  const out: { entity: Entity; value?: string; via?: string }[] = [...direct];
  const seen = new Set(direct.map((d) => d.entity.id));
  for (const d of direct) {
    if (d.entity.type === 'unit') continue;
    const ids = [d.entity.id, d.entity.id.split('~')[0]];
    for (const u of await db.entities.where('wargearIds').anyOf(ids).toArray()) {
      if (seen.has(u.id)) continue;
      seen.add(u.id);
      out.push({ entity: u, value: d.value, via: d.entity.name });
    }
  }
  return out;
}

// Takes one book out of every unit/wargear entry it is part of. An entry another book still prints stays, with the
// newest remaining book's version; an entry nobody else prints is deleted.
async function dropReadings(db: LibraryDB, editionId: string, sourceId: string) {
  const sources = new Map((await db.sources.toArray()).map((x) => [x.id, x]));
  for (const e of await db.entities.where('editionId').equals(editionId).toArray()) {
    if (e.sourceId !== sourceId && !e.alsoSourceIds?.includes(sourceId) && !e.variants?.some((v) => v.sourceId === sourceId)) continue;
    const left = combineReadings(readingsOf(e).filter((r) => r.sourceId !== sourceId), sources);
    if (left) await db.entities.put(left); else await db.entities.delete(e.id);
  }
}

// Units and wargear that books print differently, for the Library's review list.
export async function listPrintedDifferently(db: LibraryDB, editionId: string) {
  const sources = new Map((await db.sources.toArray()).map((x) => [x.id, x]));
  return (await db.entities.where('editionId').equals(editionId).toArray())
    .filter((e) => e.variants?.length)
    .map((e) => ({ id: e.id, name: e.name, type: e.type, shown: sources.get(e.sourceId)?.title ?? '', others: e.variants!.map((v) => sources.get(v.sourceId)?.title ?? '') }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

// Removes one book. Rules that no longer have a printing anywhere are removed with it.
export async function removeSource(db: LibraryDB, sourceId: string) {
  await db.transaction('rw', [db.editions, db.sources, db.rules, db.printings, db.amendments, db.entities, db.images, db.editLog], async () => {
    const src = await db.sources.get(sourceId);
    if (src) await dropReadings(db, src.editionId, sourceId);
    await db.printings.where('sourceId').equals(sourceId).delete();
    await db.amendments.where('sourceId').equals(sourceId).delete();
    await db.images.where('sourceId').equals(sourceId).delete();
    await db.sources.delete(sourceId);
    if (src) {
      // rules with no printing left in any book go too: one pass over this edition, not a count per rule
      const rules = await db.rules.where('editionId').equals(src.editionId).primaryKeys();
      const printed = new Set((await db.printings.where('ruleId').anyOf(rules).toArray()).map((p) => p.ruleId));
      await db.rules.bulkDelete(rules.filter((id) => !printed.has(id)));
      // an edition left with no books goes too, so pickers don't offer an empty one
      if (!(await db.sources.where('editionId').equals(src.editionId).count())) await db.editions.delete(src.editionId);
    }
    await db.editLog.add({ at: Date.now(), recordType: 'source', recordId: sourceId, action: 'delete' });
  });
}

// Removes a game: every edition, book, rule, printing, FAQ change and unit that belongs to it.
export async function removeSystem(db: LibraryDB, systemId: string) {
  await db.transaction('rw', [db.systems, db.editions, db.sources, db.rules, db.printings, db.amendments, db.entities, db.images, db.editLog, db.armies], async () => {
    for (const ed of await db.editions.where('systemId').equals(systemId).toArray()) {
      for (const src of await db.sources.where('editionId').equals(ed.id).toArray()) {
        await db.printings.where('sourceId').equals(src.id).delete();
        await db.amendments.where('sourceId').equals(src.id).delete();
        await db.images.where('sourceId').equals(src.id).delete();
      }
      for (const r of await db.rules.where('editionId').equals(ed.id).toArray()) {
        await db.printings.where('ruleId').equals(r.id).delete();
        await db.amendments.where('ruleId').equals(r.id).delete();
      }
      await db.rules.where('editionId').equals(ed.id).delete();
      await db.entities.where('editionId').equals(ed.id).delete();
      await db.armies.where('editionId').equals(ed.id).delete();
      await db.sources.where('editionId').equals(ed.id).delete();
      await db.editions.delete(ed.id);
    }
    await db.systems.delete(systemId);
    await db.editLog.add({ at: Date.now(), recordType: 'system', recordId: systemId, action: 'delete' });
  });
}

// Empties the library on this device.
export async function eraseAll(db: LibraryDB) {
  await db.transaction('rw', [db.systems, db.editions, db.sources, db.rules, db.printings, db.amendments, db.entities, db.images, db.editLog, db.meta, db.armies], async () => {
    for (const t of [db.systems, db.editions, db.sources, db.rules, db.printings, db.amendments, db.entities, db.images, db.editLog, db.meta, db.armies]) await t.clear();
  });
}

// The edit log is a record for me, not something the app reads back: keep the latest few hundred entries.
export async function pruneLog(db: LibraryDB, keep = 500) {
  const n = await db.editLog.count();
  if (n > keep) await db.editLog.orderBy('seq').limit(n - keep).delete();
}

// Books the shared library has withdrawn: this device's copies go (matched on title, and edition when given).
export async function removeWithdrawn(db: LibraryDB, list: { title: string; edition?: string }[]): Promise<string[]> {
  const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const editions = new Map((await db.editions.toArray()).map((e) => [e.id, e.name]));
  const gone: string[] = [];
  for (const s of await db.sources.toArray()) {
    const hit = list.find((w) => norm(w.title) === norm(s.title) && (!w.edition || w.edition === editions.get(s.editionId)));
    if (hit) { await removeSource(db, s.id); gone.push(s.title); }
  }
  return gone;
}
