import { useEffect, useMemo, useRef, useState } from 'react';
import { shadowedByRule, type EditionIndex, type Hit, type HitKind, type Scope } from './search';
import { normName } from './normalize';
import { db } from './db';
import type { Entity, Rule } from './model';
import { KIND_LABEL, ListRow, pref, type Nav } from './common';
import { RuleDrop as InlineRule } from './RuleDrops';

// Every rule category the books use, grouped so each filter covers a whole area of the rules.
const MISSION_CATS = ['Mission', 'Mission Special Rule', 'Primary Objective', 'Secondary Objective', 'Objectives', 'Deployment Map', 'Leviathan Mission', 'Mission Objective', 'Mission Pack Rules', 'Battlefield Asset'];
const DETACHMENT_CATS = ['Detachment', 'Primary Detachment', 'Apex Detachment', 'Auxiliary Detachment', 'Attacker Detachment', 'Defender Detachment', 'Prime Advantage', 'Army Selection'];
const KIND_FILTERS: { label: string; kinds?: HitKind[]; scope?: Scope }[] = [
  { label: 'All' },
  { label: 'Rules', kinds: ['rule'], scope: { notCats: [...MISSION_CATS, ...DETACHMENT_CATS] } },
  { label: 'Missions', kinds: ['rule'], scope: { cats: MISSION_CATS } },
  { label: 'Detachments', kinds: ['rule'], scope: { cats: DETACHMENT_CATS } },
  { label: 'Units', kinds: ['unit'] },
  { label: 'Wargear', kinds: ['weapon', 'wargear', 'other'] },
];

export function SearchPane({ index, editionId, version, bookId, books, setBook, onOpen, selected, openCats, setOpenCats }: {
  index?: EditionIndex; editionId?: string; version: number; bookId?: string; books: EditionIndex['books']; setBook: (id?: string) => void;
  onOpen: (n: Nav) => void; selected?: string; openCats: string[]; setOpenCats: (c: string[]) => void;
}) {
  const [q, setQ] = useState(() => pref.get('q') ?? '');
  const [filter, setFilter] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { pref.set('q', q); }, [q]);
  const searching = q.trim().length >= 2;
  const hits = useMemo(() => {
    if (!index || !searching) return [];
    return index.search(q, 40, KIND_FILTERS[filter].kinds, bookId, KIND_FILTERS[filter].scope);
  }, [index, q, filter, bookId, searching]);
  const bookTitle = index?.books.find((b) => b.id === bookId)?.title;
  return (
    <div>
      <div className="searchhead">
        <div className="searchbar">
          <input ref={input} type="search" inputMode="search" placeholder="Search rules or units"
            value={q} onChange={(e) => setQ(e.target.value)} autoCapitalize="off" autoCorrect="off" spellCheck={false} />
          {q && <button className="clear" aria-label="Clear" onClick={() => { setQ(''); input.current?.focus(); }}>×</button>}
        </div>
        <div className="selectors">
          {books.length > 0 && (
            <select aria-label="Book" value={bookId ?? ''} onChange={(e) => setBook(e.target.value || undefined)}>
              <option value="">All books</option>
              {books.map((b) => <option key={b.id} value={b.id}>{b.title}{b.version ? ` v${b.version}` : ''}</option>)}
            </select>
          )}
          <select aria-label="Show" value={filter} onChange={(e) => setFilter(+e.target.value)}>
            {KIND_FILTERS.map((f, i) => <option key={f.label} value={i}>{i === 0 ? 'Everything' : f.label}</option>)}
          </select>
        </div>
      </div>
      {searching ? (
        <>
          {!hits.length && <div className="empty">Nothing matches “{q}”{bookTitle ? ' in this book' : ''}.</div>}
          <ul className="results">{hits.map((h) => <HitRow key={h.ref} h={h} showBook={!bookId} onOpen={onOpen} on={h.ref === selected} />)}</ul>
        </>
      ) : (
        <BrowsePane index={index} bookId={bookId} editionId={editionId} version={version} onOpen={onOpen} openCats={openCats} setOpenCats={setOpenCats} filter={KIND_FILTERS[filter].label} />
      )}
    </div>
  );
}

function HitRow({ h, showBook, onOpen, on }: { h: Hit; showBook: boolean; onOpen: (n: Nav) => void; on?: boolean }) {
  return (
    <li>
      <button className={`hit ${on ? 'on' : ''}`} onClick={() => onOpen(h.ref)}>
        <span className="hit-name">{h.name}{h.faction && <span className="badge faction">{h.faction}</span>}</span>
        <span className="hit-meta">{[h.kind === 'rule' ? [h.category, h.group].filter(Boolean).join(' · ') : `${KIND_LABEL[h.kind]} · ${h.category}`, showBook && h.book, h.page && `p.${h.page}`].filter(Boolean).join(' · ')}</span>
        {h.snippet && <span className="hit-snip">{h.snippet}</span>}
      </button>
    </li>
  );
}

// Every category is a dropdown that opens in place, so the page keeps its shape; rules open in place too.
function BrowsePane({ index, bookId, editionId, version, onOpen, openCats, setOpenCats, filter }: {
  index?: EditionIndex; bookId?: string; editionId?: string; version: number; onOpen: (n: Nav) => void;
  openCats: string[]; setOpenCats: (c: string[]) => void; filter: string;
}) {
  const [entities, setEntities] = useState<Entity[]>([]);
  useEffect(() => { if (editionId) db.entities.where('editionId').equals(editionId).toArray().then(setEntities); }, [editionId, version]);
  if (!index) return null;
  const inBook = (id: string) => !bookId || bookId in (index.bookPages.get(id) ?? {});
  const pageIn = (id: string) => (bookId ? index.bookPages.get(id)?.[bookId] : undefined);
  const all = [...index.rules.values()].filter((r) => inBook(r.id));
  const ruleNames = new Set(all.map((r) => r.normName));
  const bookEntities = entities.filter((e) => inBook(e.id) && !shadowedByRule(e, ruleNames));
  const groups: { key: string; label: string; count: number }[] = [
    ...index.categories.map((c) => ({ key: 'r:' + c, label: c, count: all.filter((r) => r.category === c).length })),
    ...(['unit', 'weapon', 'wargear'] as const).map((t) => ({ key: 'e:' + t, label: { unit: 'Units', weapon: 'Weapons', wargear: 'Wargear items' }[t], count: bookEntities.filter((e) => e.type === t).length })),
  ].filter((g) => g.count).filter((g) => {
    if (filter === 'All') return true;
    const k = g.key.startsWith('e:') ? ({ 'e:unit': 'Units', 'e:weapon': 'Wargear', 'e:wargear': 'Wargear' } as Record<string, string>)[g.key] : MISSION_CATS.includes(g.key.slice(2)) ? 'Missions' : DETACHMENT_CATS.includes(g.key.slice(2)) ? 'Detachments' : 'Rules';
    return k === filter;
  });
  const ruleRow = (r: Rule) => <InlineRule key={r.id} index={index} open={onOpen} item={{ ruleId: r.id, name: r.name, faction: r.faction, tag: [r.phase && r.phase !== 'Any' ? r.phase : '', pageIn(r.id) ? `p.${pageIn(r.id)}` : ''].filter(Boolean).join(' · ') || undefined }} />;

  const body = (key: string): JSX.Element => {
    if (key.startsWith('e:')) {
      const list = bookEntities.filter((e) => e.type === key.slice(2)).sort((a, b) => (a.faction ?? '').localeCompare(b.faction ?? '') || a.name.localeCompare(b.name));
      const row = (e: Entity) => <ListRow key={e.id} name={e.name} faction={e.faction} meta={[e.unitType && `${e.unitType}${e.subTypes.length ? ` (${e.subTypes.join(', ')})` : ''}`, e.role, pageIn(e.id) && `p.${pageIn(e.id)}`].filter(Boolean).join(' · ')} onClick={() => onOpen('e:' + e.id)} />;
      if (key === 'e:weapon') return <WeaponGroups weapons={list} index={index} row={row} />;
      return <ul className="results">{list.map(row)}</ul>;
    }
    const rules = all.filter((r) => r.category === key.slice(2));
    return <RuleGroups rules={rules} index={index} bookId={bookId} row={ruleRow} />;
  };

  return (
    <div className="cats">
      {groups.map((g) => {
        const isOpen = openCats.includes(g.key);
        return (
          <details key={g.key} className="dd cat-dd" open={isOpen}
            onToggle={(e) => { const o = (e.currentTarget as HTMLDetailsElement).open; if (o !== isOpen) setOpenCats(o ? [...openCats, g.key] : openCats.filter((k) => k !== g.key)); }}>
            <summary><span>{g.label}</span><span className="tag">{g.count}</span></summary>
            <div className="ddbody">{isOpen && body(g.key)}</div>
          </details>
        );
      })}
    </div>
  );
}

// Browse groups inside one category. A rule's group is its section ("Legiones Astartes > World Eaters"), or else the
// book that prints it, so nothing lands in a catch-all list. Core rulebook groups come first in page order; groups
// that any army can use come next, then armies A-Z. A group with sub-groups ("A > B") opens to them.
const FIRST = ['Core'];
const GENERAL = ['Flyers', 'Zone Mortalis', 'Special rules and wargear'];
const LAST = ['Other'];
const BOOK_GROUP: [RegExp, string][] = [
  [/^(?:Liber Astartes 3\.0|Liber Hereticus 3\.0|Traitor Legions) - ([^(]+?)\s*(?:\(|$)/, 'Legiones Astartes > $1'],
  [/^(?:The )?Shattered Legions/, 'Legiones Astartes > Shattered Legions'],
  [/^Legiones Astartes: Blackshields/, 'Legiones Astartes > Blackshields'],
  [/^Liber Auxilia: Solar Auxilia/, 'Solar Auxilia'],
  [/Imperialis Militia/, 'Imperialis Militia'],
  [/Legiones Inductii/, 'Legiones Inductii'],
  [/^Liber Custodes/, 'Legio Custodes'],
  [/^Liber Mechanicum/, 'Mechanicum'],
  [/^Liber Questoris/, 'Questoris Knights'],
  [/Signus Cluster/, 'Signus Cluster'],
  [/Isstvan V/, 'Isstvan V'],
  [/Prospero Burns/, 'Prospero Burns'],
];
// The group a book's rules fall under when the rule has no group of its own: its army, or a short book name.
export const bookGroup = (t: string) => {
  for (const [re, to] of BOOK_GROUP) { const m = t.match(re); if (m) return t.replace(/^.*$/, () => to.replace('$1', (m[1] ?? '').trim())); }
  return t.replace(/^Journal Tactica: (The )?/, '').replace(/\s*\([^)]*\)\s*$/, '').trim();
};

interface Group { name: string; rules: Rule[]; subs: Map<string, Rule[]>; corePage: number; count: number }

function RuleGroups({ rules, index, bookId, row }: { rules: Rule[]; index: EditionIndex; bookId?: string; row: (r: Rule) => JSX.Element }) {
  const coreId = index.books[0]?.isCore ? index.books[0].id : undefined;
  const order = new Map(index.books.map((b, i) => [b.id, i]));
  const titles = new Map(index.books.map((b) => [b.id, b.title]));
  const homeBook = (r: Rule) => Object.keys(index.bookPages.get(r.id) ?? {}).sort((a, b) => (order.get(a) ?? 99) - (order.get(b) ?? 99))[0];
  const corePage = (r: Rule) => parseFloat(coreId ? index.bookPages.get(r.id)?.[coreId] ?? '' : '') || 9999;
  const label = (r: Rule) => r.section ?? (bookId ? 'Other' : bookGroup(titles.get(homeBook(r)) ?? 'Other'));
  const byName = (a: Rule, b: Rule) => a.name.localeCompare(b.name);
  const sortRules = (rs: Rule[]) => rs.sort((a, b) => corePage(a) - corePage(b) || byName(a, b));

  const groups = new Map<string, Group>();
  for (const r of rules) {
    const [top, ...rest] = label(r).split(' > ');
    const g: Group = groups.get(top) ?? { name: top, rules: [], subs: new Map(), corePage: 9999, count: 0 };
    if (rest.length) g.subs.set(rest.join(' > '), [...(g.subs.get(rest.join(' > ')) ?? []), r]); else g.rules.push(r);
    g.corePage = Math.min(g.corePage, corePage(r)); g.count++;
    groups.set(top, g);
  }
  if (groups.size <= 1 && ![...groups.values()].some((g) => g.subs.size)) return <>{sortRules(rules).map(row)}</>;
  const rank = (g: Group) => FIRST.includes(g.name) ? 0 : g.corePage < 9999 ? 1 : GENERAL.includes(g.name) ? 2 + GENERAL.indexOf(g.name) / 10 : LAST.includes(g.name) ? 4 : 3;
  const list = [...groups.values()].sort((a, b) => rank(a) - rank(b) || (rank(a) === 1 ? a.corePage - b.corePage : 0) || a.name.localeCompare(b.name));
  return <>{list.map((g) => (
    <details key={g.name} className="dd group-dd">
      <summary><span>{g.name}</span><span className="tag">{g.count}</span></summary>
      <div className="ddbody">
        {sortRules(g.rules).map(row)}
        {[...g.subs.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([sub, rs]) => rs.length === 1 && g.subs.size > 3
          ? <div key={sub} className="sub-one"><div className="dlabel">{sub}</div>{rs.map(row)}</div>
          : <details key={sub} className="dd group-dd"><summary><span>{sub}</span><span className="tag">{rs.length}</span></summary><div className="ddbody">{sortRules(rs).map(row)}</div></details>)}
      </div>
    </details>
  ))}</>;
}

// Weapons open by Ranged / Melee, then by type: the weapon's first trait that names a kind of weapon
// (Bolt, Las, Chain, Power...). Paired weapons stay their own entries.
const NOT_A_TYPE = new Set(['assault', 'strategic', 'tactical', 'template', 'strike', 'guided']);
function weaponGroup(e: Entity, index: EditionIndex): [string, string] {
  const lines = e.profiles?.length ? e.profiles : [{ stats: e.stats, traits: e.traits }];
  const melee = lines.some((l) => l.stats.some((s) => s.label === 'AM' || s.label === 'SM'));
  const ranged = lines.some((l) => l.stats.some((s) => s.label === 'R' || s.label === 'FP'));
  const traitName = (id: string) => index.rules.get(id)?.name ?? id.slice(id.indexOf(':') + 1).replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  const types = lines.flatMap((l) => l.traits.map((t) => traitName(t.ruleId))).filter((n) => !NOT_A_TYPE.has(normName(n)));
  return [melee && !ranged ? 'Melee' : ranged && !melee ? 'Ranged' : melee ? 'Ranged and melee' : 'Other', types[0] ?? 'Other'];
}

function WeaponGroups({ weapons, index, row }: { weapons: Entity[]; index: EditionIndex; row: (e: Entity) => JSX.Element }) {
  const tops = new Map<string, Map<string, Entity[]>>();
  for (const w of weapons) {
    const [top, sub] = weaponGroup(w, index);
    const m = tops.get(top) ?? new Map<string, Entity[]>();
    m.set(sub, [...(m.get(sub) ?? []), w]);
    tops.set(top, m);
  }
  const ORDER = ['Ranged', 'Melee', 'Ranged and melee', 'Other'];
  const subOrder = ([a]: [string, Entity[]], [b]: [string, Entity[]]) => (a === 'Other' ? 1 : 0) - (b === 'Other' ? 1 : 0) || a.localeCompare(b);
  return <>{[...tops.entries()].sort(([a], [b]) => ORDER.indexOf(a) - ORDER.indexOf(b)).map(([top, subs]) => (
    <details key={top} className="dd group-dd">
      <summary><span>{top}</span><span className="tag">{[...subs.values()].reduce((n, l) => n + l.length, 0)}</span></summary>
      <div className="ddbody">{[...subs.entries()].sort(subOrder).map(([sub, ws]) => (
        <details key={sub} className="dd group-dd">
          <summary><span>{sub}</span><span className="tag">{ws.length}</span></summary>
          <div className="ddbody"><ul className="results">{ws.sort((a, b) => a.name.localeCompare(b.name) || (a.faction ?? '').localeCompare(b.faction ?? '')).map(row)}</ul></div>
        </details>
      ))}</div>
    </details>
  ))}</>;
}
