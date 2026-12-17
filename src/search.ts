import MiniSearch from 'minisearch';
import type { LibraryDB } from './db';
import type { Entity, Rule, SourceKind } from './model';
import { normName, parseRuleRef } from './normalize';
import { buildMentionIndex, resolveRule, type MentionIndex } from './store';

export type HitKind = 'rule' | 'unit' | 'weapon' | 'wargear' | 'other';
// Narrows rule hits by their category: cats = only these; notCats = all except these.
export interface Scope { cats?: string[]; notCats?: string[] }
export interface Hit { id: string; ref: string; kind: HitKind; name: string; category: string; group?: string; faction?: string; score: number; snippet: string; page?: string; book?: string }
export interface Book { id: string; title: string; version?: string; kind: SourceKind; isCore?: boolean; rules: number; entities: number }

interface Doc { id: string; kind: HitKind; name: string; aliases: string; tags: string; category: string; group?: string; text: string; faction: string; faq?: string;
  pg: Record<string, string>; cur: string } // pg: book id → page, for every book that prints (or amends) this entry; cur: the book of the current reading

export interface EditionIndex {
  search: (q: string, limit?: number, kinds?: HitKind[], bookId?: string, scope?: Scope) => Hit[];
  list: (bookId: string, kinds?: HitKind[], scope?: Scope) => Hit[]; // everything from one book, in page order
  books: Book[];
  bookPages: Map<string, Record<string, string>>; // rule or unit id → book id → page
  mentions: MentionIndex;
  rules: Map<string, Rule>;
  categories: string[];
  pages: Map<string, string>; // rule id → page of current printing (book order)
  count: number;
  entityCount: number;
}

// Every book that prints the item, so a book filter finds it even when another book's printing won the merge.
const entityPages = (e: Entity): Record<string, string> => {
  const pg: Record<string, string> = { [e.sourceId]: e.page ?? '' };
  for (const id of e.alsoSourceIds ?? []) if (!(id in pg)) pg[id] = e.page ?? '';
  for (const v of e.variants ?? []) if (!(v.sourceId in pg)) pg[v.sourceId] = v.page ?? '';
  return pg;
};

export const shadowedByRule = (e: Entity, ruleNames: Set<string>) =>
  e.type === 'wargear' && !e.stats.length && !e.profiles?.length && ruleNames.has(normName(e.name));

// Reactions sit together in Browse: Core, then Advanced, then Psychic.
const CAT_KEYS: Record<string, string> = { 'Core Reaction': 'Reaction 1', 'Advanced Reaction': 'Reaction 2', 'Psychic Reaction': 'Reaction 3' };
const catKey = (c: string) => CAT_KEYS[c] ?? c;

export async function buildEditionIndex(db: LibraryDB, editionId: string): Promise<EditionIndex> {
  const [rules, sources, entities] = await Promise.all([
    db.rules.where('editionId').equals(editionId).toArray(),
    db.sources.where('editionId').equals(editionId).toArray(),
    db.entities.where('editionId').equals(editionId).toArray(),
  ]);
  const srcMap = new Map(sources.map((s) => [s.id, s]));
  const ruleIds = rules.map((r) => r.id);
  const [printings, amendments] = await Promise.all([
    db.printings.where('ruleId').anyOf(ruleIds).toArray(),
    db.amendments.where('ruleId').anyOf(ruleIds).toArray(),
  ]);
  const group = <T extends { ruleId: string }>(xs: T[]) => {
    const m = new Map<string, T[]>();
    xs.forEach((x) => m.set(x.ruleId, [...(m.get(x.ruleId) ?? []), x]));
    return m;
  };
  const pBy = group(printings), aBy = group(amendments);
  const alsoBy = new Map<string, typeof amendments>(); // an FAQ answer that covers several rules counts for each of them
  amendments.forEach((a) => (a.alsoRuleIds ?? []).forEach((id) => alsoBy.set(id, [...(alsoBy.get(id) ?? []), a])));

  // FAQ answers that name a rule without being filed under it ("…Shooting Attacks as part of a Reaction…" filed under
  // Moved vs Stationary) are linked to every rule they name, by name or alias, so they show on those rules and are found by search.
  const clar = amendments.filter((a) => a.type === 'clarification');
  const faqOf = new Map<string, string[]>();
  {
    const names = rules.flatMap((r) => [r.name, ...r.aliases].map((name) => ({ id: r.id, name, text: '' })));
    const mi = buildMentionIndex([...names, ...clar.map((a) => ({ id: 'q:' + a.id, name: '', text: `${a.question ?? ''} ${a.text ?? ''}` }))]);
    for (const a of clar) {
      const own = new Set([a.ruleId, ...(a.alsoRuleIds ?? [])]);
      for (const id of new Set(mi.mentions.get('q:' + a.id) ?? [])) if (!own.has(id)) faqOf.set(id, [...(faqOf.get(id) ?? []), a.id]);
    }
  }
  const clarById = new Map(clar.map((a) => [a.id, a]));
  const faqText = (ruleId: string) => [...(aBy.get(ruleId) ?? []), ...(alsoBy.get(ruleId) ?? []), ...(faqOf.get(ruleId) ?? []).map((id) => clarById.get(id)!)]
    .filter((a) => a.type === 'clarification').map((a) => `${a.question ?? ''} ${a.text ?? ''}`).join(' ');

  const pages = new Map<string, string>();
  const docs: Doc[] = rules
    .filter((r) => pBy.has(r.id)) // only rules that are actually printed somewhere
    .map((r) => {
      const res = resolveRule(r, pBy.get(r.id) ?? [], aBy.get(r.id) ?? [], srcMap);
      if (res.current?.printing.page) pages.set(r.id, res.current.printing.page);
      const pg: Record<string, string> = {};
      (pBy.get(r.id) ?? []).forEach((p) => { pg[p.sourceId] = p.page ?? ''; });
      [...(aBy.get(r.id) ?? []), ...(alsoBy.get(r.id) ?? [])].forEach((a) => { if (!(a.sourceId in pg)) pg[a.sourceId] = a.page ?? ''; });
      return {
        id: 'r:' + r.id, kind: 'rule' as HitKind, name: r.name, aliases: r.aliases.join(' '), tags: r.tags.join(' '), category: r.category, group: r.section?.split(' > ').pop(),
        faction: r.faction ?? '', pg, cur: res.current?.source.id ?? '',
        text: [res.current?.printing.summary, res.current?.text].filter(Boolean).join(' '),
        faq: faqText(r.id),
      };
    });

  // A piece of wargear whose entry only points to a rule of the same name shows once, as that rule.
  const ruleNames = new Set(rules.filter((r) => pBy.has(r.id)).map((r) => r.normName));
  const entityDocs: Doc[] = entities.filter((e) => !shadowedByRule(e, ruleNames)).map((e) => ({
    id: 'e:' + e.id, kind: e.type as HitKind, name: e.name, aliases: (e.aliases ?? []).join(' '), faction: e.faction ?? '', pg: entityPages(e), cur: e.sourceId,
    tags: [e.unitType, ...e.subTypes, ...e.keywords, e.role].filter(Boolean).join(' '),
    category: [e.unitType ? `${e.unitType}${e.subTypes.length ? ` (${e.subTypes.join(', ')})` : ''}` : e.type].join(''),
    text: e.stats.map((s) => `${s.label} ${s.value}`).join(' · '),
  }));

  const ms = new MiniSearch<Doc>({
    fields: ['name', 'aliases', 'tags', 'category', 'text', 'faction', 'faq'],
    storeFields: ['kind', 'name', 'category', 'group', 'faction', 'text', 'pg', 'cur'],
    searchOptions: {
      boost: { name: 4, aliases: 4, tags: 1.5, category: 1, faction: 1, text: 0.4, faq: 0.3 },
      prefix: true,
      fuzzy: (term) => (term.length <= 3 ? 0 : term.length <= 5 ? 1 : 0.25),
      combineWith: 'AND',
    },
  });
  ms.addAll(docs);
  ms.addAll(entityDocs);
  const byNorm = new Map(docs.map((d) => [normName(d.name), d.id]));
  const aliasNorm = new Map<string, string>();
  rules.forEach((r) => r.aliases.forEach((a) => aliasNorm.set(normName(a), 'r:' + r.id)));

  const mkFilter = (kinds?: HitKind[], bookId?: string, scope?: Scope) =>
    kinds?.length || bookId || scope?.cats?.length || scope?.notCats?.length
      ? ((r: { kind: HitKind; category?: string; pg?: Record<string, string> }) =>
        (!kinds?.length || kinds.includes(r.kind)) && (!bookId || bookId in (r.pg ?? {}))
        && (!scope?.cats?.length || scope.cats.includes(r.category ?? ''))
        && (!scope?.notCats?.length || !scope.notCats.includes(r.category ?? ''))) as never
      : undefined;
  const toHit = (r: Record<string, any>, terms: string[], bookId: string | undefined, score: number): Hit => { // eslint-disable-line @typescript-eslint/no-explicit-any
    const sid: string = bookId ?? r.cur;
    return {
      ref: r.id as string, id: (r.id as string).slice(2), kind: r.kind as HitKind, name: r.name, category: r.category, group: r.group || undefined, faction: r.faction || undefined,
      score, snippet: snippet(r.text as string, terms),
      page: r.pg?.[sid] || undefined, book: srcMap.get(sid)?.title,
    };
  };
  const pageNo = (h: Hit) => parseFloat(h.page ?? '') || 9999;

  const search = (q: string, limit = 30, kinds?: HitKind[], bookId?: string, scope?: Scope): Hit[] => {
    const query = parseRuleRef(q).name.trim(); // "rending (4+)" searches "rending"
    if (!query) return [];
    const filter = mkFilter(kinds, bookId, scope);
    let res = ms.search(query, { filter });
    if (!res.length) res = ms.search(query, { combineWith: 'OR', filter });
    const exact = byNorm.get(normName(query)) ?? aliasNorm.get(normName(query));
    const hits = res.map((r) => toHit(r, r.terms, bookId,
      r.score * (r.id === exact ? 100 : 1) * (normName(r.name).startsWith(normName(query)) ? 3 : 1) * (r.faction ? 0.8 : 1))); // universal version first
    return hits.sort((a, b) => b.score - a.score).slice(0, limit);
  };

  const list = (bookId: string, kinds?: HitKind[], scope?: Scope): Hit[] =>
    ms.search(MiniSearch.wildcard, { filter: mkFilter(kinds, bookId, scope) }).map((r) => toHit(r, [], bookId, 0))
      .sort((a, b) => pageNo(a) - pageNo(b) || a.name.localeCompare(b.name));

  const bookPages = new Map<string, Record<string, string>>([...docs, ...entityDocs].map((d) => [d.id.slice(2), d.pg]));
  const books: Book[] = [...sources]
    .sort((a, b) => Number(b.isCore) - Number(a.isCore) || a.published.localeCompare(b.published) || a.title.localeCompare(b.title))
    .map((s) => ({ id: s.id, title: s.title, version: s.version, kind: s.kind, isCore: s.isCore,
      rules: docs.filter((d) => s.id in d.pg).length, entities: entityDocs.filter((d) => s.id in d.pg).length }))
    .filter((b) => b.rules + b.entities > 0);

  return {
    search, list, books, bookPages,
    mentions: { ...buildMentionIndex(docs.map((d) => ({ id: d.id.slice(2), name: d.name, text: d.text }))), faqs: faqOf },
    entityCount: entities.length,
    rules: new Map(rules.map((r) => [r.id, r])),
    pages,
    categories: [...new Set(docs.map((d) => d.category))].sort((a, b) => catKey(a).localeCompare(catKey(b))),
    count: docs.length,
  };
}

function snippet(text: string, terms: string[]): string {
  if (!text) return '';
  const lower = text.toLowerCase();
  const at = terms.map((t) => lower.indexOf(t)).filter((i) => i >= 0).sort((a, b) => a - b)[0] ?? 0;
  const start = Math.max(0, at - 30);
  return (start ? '…' : '') + text.slice(start, start + 110).replace(/\s+/g, ' ') + (text.length > start + 110 ? '…' : '');
}
