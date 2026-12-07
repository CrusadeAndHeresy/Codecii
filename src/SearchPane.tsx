import { useEffect, useMemo, useRef, useState } from 'react';
import { type EditionIndex, type Hit, type HitKind, type Scope } from './search';
import { db } from './db';
import type { Entity, Rule, Tier } from './model';
import { KIND_LABEL, ListRow, pref, type Nav } from './common';
import { RuleDrop as InlineRule } from './RuleDrops';

// Every rule category the books use, grouped so each filter covers a whole area of the rules.
const MISSION_CATS = ['Mission', 'Mission Special Rule', 'Primary Objective', 'Secondary Objective', 'Objectives', 'Deployment Map', 'Leviathan Mission', 'Mission Objective', 'Mission Pack Rules', 'Battlefield Asset'];
const DETACHMENT_CATS = ['Detachment', 'Primary Detachment', 'Prime Advantage', 'Army Selection'];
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
  const tier: Tier | undefined = undefined; // tier filter removed from the search bar (2026-11-16)
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { pref.set('q', q); }, [q]);
  const searching = q.trim().length >= 2;
  const hits = useMemo(() => {
    if (!index || !searching) return [];
    return index.search(q, 40, KIND_FILTERS[filter].kinds, tier, bookId, KIND_FILTERS[filter].scope);
  }, [index, q, filter, tier, bookId, searching]);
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
        <span className="hit-meta">{[h.kind === 'rule' ? h.category : `${KIND_LABEL[h.kind]} · ${h.category}`, showBook && h.book, h.page && `p.${h.page}`].filter(Boolean).join(' · ')}</span>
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
  const bookEntities = entities.filter((e) => inBook(e.id));
  const groups: { key: string; label: string; count: number }[] = [
    ...index.categories.map((c) => ({ key: 'r:' + c, label: c, count: all.filter((r) => r.category === c).length })),
    ...(['unit', 'weapon', 'wargear'] as const).map((t) => ({ key: 'e:' + t, label: { unit: 'Units', weapon: 'Weapons', wargear: 'Wargear' }[t], count: bookEntities.filter((e) => e.type === t).length })),
  ].filter((g) => g.count).filter((g) => {
    if (filter === 'All') return true;
    const k = g.key.startsWith('e:') ? ({ 'e:unit': 'Units', 'e:weapon': 'Wargear', 'e:wargear': 'Wargear' } as Record<string, string>)[g.key] : MISSION_CATS.includes(g.key.slice(2)) ? 'Missions' : DETACHMENT_CATS.includes(g.key.slice(2)) ? 'Detachments' : 'Rules';
    return k === filter;
  });
  const ruleRow = (r: Rule) => <InlineRule key={r.id} index={index} open={onOpen} item={{ ruleId: r.id, name: r.name, faction: r.faction, tag: [r.phase && r.phase !== 'Any' ? r.phase : '', pageIn(r.id) ? `p.${pageIn(r.id)}` : ''].filter(Boolean).join(' · ') || undefined }} />;

  const body = (key: string): JSX.Element => {
    if (key.startsWith('e:')) {
      const list = bookEntities.filter((e) => e.type === key.slice(2)).sort((a, b) => (a.faction ?? '').localeCompare(b.faction ?? '') || a.name.localeCompare(b.name));
      return <ul className="results">{list.map((e) => (
        <ListRow key={e.id} name={e.name} faction={e.faction} meta={[e.unitType && `${e.unitType}${e.subTypes.length ? ` (${e.subTypes.join(', ')})` : ''}`, e.role, pageIn(e.id) && `p.${pageIn(e.id)}`].filter(Boolean).join(' · ')} onClick={() => onOpen('e:' + e.id)} />
      ))}</ul>;
    }
    const rules = all.filter((r) => r.category === key.slice(2));
    if (rules.some((r) => r.section)) {
      // Core rules read in book order, grouped by section.
      const pg = (r: Rule) => parseFloat(r.section ? (index.pages.get(r.id) ?? '') : '') || 9999;
      rules.sort((a, b) => (a.section ? 0 : 1) - (b.section ? 0 : 1) || pg(a) - pg(b));
      const sections = new Map<string, Rule[]>();
      rules.forEach((r) => sections.set(r.section ?? 'Other', [...(sections.get(r.section ?? 'Other') ?? []), r]));
      return <>{[...sections.entries()].map(([sec, rs]) => <div key={sec}><h3 className="pad section-h">{sec}</h3>{rs.map(ruleRow)}</div>)}</>;
    }
    return <>{rules.sort((a, b) => a.name.localeCompare(b.name)).map(ruleRow)}</>;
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
