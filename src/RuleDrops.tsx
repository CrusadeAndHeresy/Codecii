// Dropdowns that keep you on the unit: a rule opens in place, and the rules it refers to open inside it.
import { createContext, useContext, useEffect, useState } from 'react';
import { db } from './db';
import type { Rule, Source, Stat } from './model';
import type { EditionIndex } from './search';
import { loadRuleView, type RuleView } from './store';
import { statText } from './importer';
import { splitIntro } from './ruleText';
import { sameName, type ChoiceItem, type GearItem, type RuleItem } from './unitCard';

const srcLabel = (s: Source, page?: string) => `${s.title}${s.version ? ` v${s.version}` : ''}${page ? `, p.${page}` : ''}`;
const MAX_DEPTH = 5;

// The rules we are already inside, so A → B → A can never loop.
export const Trail = createContext<string[]>([]);
// Inside a mission: the book that mission is printed in.
export const Book = createContext<string | undefined>(undefined);

// Drops other books' own variants from a mission's links: their pack rules ("Leviathan Missions"), and their
// "Reserves Mission Special Rule" where the plain "Reserves" is also linked.
export async function forBook(v: RuleView, book: string) {
  const here = new Set((await db.printings.where('sourceId').equals(book).toArray()).map((p) => p.ruleId));
  const suffix = / Mission Special Rule$/i;
  const plain = new Set([...v.related, ...v.mentions].map((r) => r.name.toLowerCase()));
  const keep = (r: Rule) => here.has(r.id)
    || (r.category !== 'Mission Pack Rules' && !(suffix.test(r.name) && plain.has(r.name.replace(suffix, '').toLowerCase())));
  v.related = v.related.filter(keep);
  v.mentions = v.mentions.filter(keep);
}

interface Ctx { index: EditionIndex; open: (nav: string) => void }

export function StatLine({ stats }: { stats: Stat[] }) {
  if (!stats.length) return null;
  return <div className="statline">{stats.map((s) => <div key={s.label}><span>{s.label}</span><b>{statText(s.value)}</b></div>)}</div>;
}

const ruleLabel = (r: RuleItem) => (r.value ? `${r.name} (${r.value})` : r.name);

// A rule as a dropdown row. Its text and its sub-rules are only loaded once it is opened.
export function RuleDrop({ item, index, open }: { item: RuleItem } & Ctx) {
  const [opened, setOpened] = useState(false);
  return (
    <details className="dd rule-dd" onToggle={(e) => { if ((e.currentTarget as HTMLDetailsElement).open) setOpened(true); }}>
      <summary>
        <span>{ruleLabel(item)}</span>
        {item.tag && <span className="tag">{item.tag}</span>}
        {item.faction && <span className="badge faction">{item.faction}</span>}
      </summary>
      <div className="ddbody">
        {item.missing
          ? (item.trait ? opened && <TraitBody item={item} index={index} open={open} /> : <p className="muted small">This rule is not in your library yet.</p>)
          : opened && <RuleBody ruleId={item.ruleId} index={index} open={open} />}
      </div>
    </details>
  );
}

// The rule's text, where it is printed, and the rules it refers to as links that open right here.
export function RuleBody({ ruleId, index, open }: { ruleId: string } & Ctx) {
  const trail = useContext(Trail);
  const book = useContext(Book);
  const [v, setV] = useState<RuleView | null>();
  useEffect(() => {
    let live = true;
    setV(undefined);
    (async () => {
      const x = await loadRuleView(db, ruleId, index.mentions, book);
      if (x && book) await forBook(x, book);
      if (live) setV(x ?? null);
    })();
    return () => { live = false; };
  }, [ruleId, index, book]);
  if (v === undefined) return <p className="muted small">Loading…</p>;
  if (v === null) return <p className="muted small">Not in your library yet.</p>;

  const cur = v.current;
  const seen = new Set<string>([ruleId, ...trail]);
  const subs = trail.length >= MAX_DEPTH ? [] : [...v.related, ...v.mentions].filter((r) => !seen.has(r.id) && seen.add(r.id));
  return (
    <Trail.Provider value={[...trail, ruleId]}>
      {cur ? <RuleText summary={cur.printing.summary} fullText={cur.printing.fullText} text={cur.text} /> : <p className="muted small">No text for this rule in your library yet.</p>}
      {cur && <div className="source">{srcLabel(cur.source, cur.printing.page)}</div>}
      {v.applied.length > 0 && <div className="note">Amended by {v.applied.map((x) => srcLabel(x.source, x.a.page)).join('; ')}.</div>}
      {v.clarifications.slice(0, 3).map((x, i) => (
        <div className="note" key={i}>FAQ ({srcLabel(x.source, x.a.page)}): {x.a.question ? `Q: ${x.a.question} ` : ''}A: {x.a.text}</div>
      ))}
      {v.otherReadings.length > 0 && <div className="note">Printed differently in another book. Open the rule page to compare.</div>}
      <SubRuleChips label="Related rules" rules={subs} index={index} open={open} />
      <button className="link inline" onClick={() => open('r:' + ruleId)}>Open the rule page ›</button>
    </Trail.Provider>
  );
}

// The rule's own wording first; any background paragraph before it is one tap away (the rule page has it all).
export function RuleText({ summary, fullText, text }: { summary?: string; fullText?: string; text: string }) {
  const { intro, body } = splitIntro(summary, fullText);
  if (!intro.length) return <p className="ruletext small-text">{text}</p>;
  return (
    <>
      <p className="ruletext small-text">{body.join('\n\n')}</p>
      <details className="intro"><summary>Background</summary><p className="ruletext small-text muted">{intro.join('\n\n')}</p></details>
    </>
  );
}

// Chips that open the rule right underneath them, inside the rule you are reading.
export function SubRuleChips({ label, rules, index, open }: { label: string; rules: Rule[] } & Ctx) {
  const [shown, setShown] = useState<string[]>([]);
  if (!rules.length) return null;
  const toggle = (id: string) => setShown((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  return (
    <div className="subrules">
      <div className="dlabel">{label}</div>
      <div className="chips">
        {rules.map((r) => (
          <button key={r.id} className={`chip${shown.includes(r.id) ? ' on' : ''}`} aria-expanded={shown.includes(r.id)} onClick={() => toggle(r.id)}>{r.name}{r.faction ? ` (${r.faction})` : ''}</button>
        ))}
      </div>
      {rules.filter((r) => shown.includes(r.id)).map((r) => (
        <div className="nested" key={r.id}>
          <div className="nested-h"><span>{r.name}</span><button className="x" aria-label={`Close ${r.name}`} onClick={() => toggle(r.id)}>×</button></div>
          <RuleBody ruleId={r.id} index={index} open={open} />
        </div>
      ))}
    </div>
  );
}

// A trait ("Allegiance", "Master of the Legion") is a keyword, usually with no rule of its own: show the general rule on traits
// and the rules that name it, so there is still something to read.
function TraitBody({ item, index, open }: { item: RuleItem } & Ctx) {
  const [rules, setRules] = useState<Rule[]>();
  useEffect(() => {
    let live = true;
    (async () => {
      const general = await db.rules.get(item.ruleId.split(':')[0] + ':traits');
      const re = new RegExp(`\\b${item.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
      const ids = new Set<string>();
      // Only this edition's rules: a rule from another game or edition is not a reading of this trait.
      const mine = await db.rules.where('editionId').equals(item.ruleId.split(':')[0]).primaryKeys();
      await db.printings.where('ruleId').anyOf(mine).until(() => ids.size >= 6).each((p) => {
        if (p.ruleId !== general?.id && re.test(p.fullText ?? p.summary ?? '')) ids.add(p.ruleId);
      });
      const named = (await db.rules.bulkGet([...ids])).filter((r): r is Rule => !!r);
      if (live) setRules([...(general ? [general] : []), ...named]);
    })();
    return () => { live = false; };
  }, [item.ruleId, item.name]);
  return (
    <>
      <p className="muted small">“{item.name}” is a trait, a keyword that other rules look for. The library has no rule of its own for it.</p>
      {rules === undefined ? <p className="muted small">Loading…</p>
        : rules.length ? <SubRuleChips label="About traits, and rules that name it" rules={rules} index={index} open={open} />
          : <p className="muted small">No rule in your library names it yet.</p>}
    </>
  );
}

export function RuleSection({ label, items, index, open, none = 'None listed for this unit.' }: { label: string; items: RuleItem[]; none?: string } & Ctx) {
  return (
    <div className="dgroup">
      <div className="dlabel">{label}</div>
      {items.length === 0 && <p className="muted small">{none}</p>}
      {items.map((r) => <RuleDrop key={`${r.ruleId}|${r.value ?? ''}`} item={r} index={index} open={open} />)}
    </div>
  );
}

// Opens a profile line of the unit page and scrolls to it (used by swap links).
export function openProfile(index: number) {
  const el = document.getElementById(`profile-${index}`) as HTMLDetailsElement | null;
  if (!el) return;
  el.open = true;
  el.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// A link to a wargear entry, a profile line, or plain text when neither is in the library.
export function ChoiceLink({ c, open }: { c: ChoiceItem; open: (nav: string) => void }) {
  if (c.entityId) return <button className="link inline" onClick={() => open('e:' + c.entityId)}>{c.name} ›</button>;
  if (c.profileIndex >= 0) return <button className="link inline" onClick={() => openProfile(c.profileIndex)}>{c.name} ›</button>;
  return <span>{c.name} <span className="muted small">(not in your library yet)</span></span>;
}

export function ProfileLink({ index, name }: { index: number; name: string }) {
  return <button className="link inline" onClick={() => openProfile(index)}>{name} ›</button>;
}

export function ChoiceList({ items, open }: { items: ChoiceItem[]; open: (nav: string) => void }) {
  return (
    <ul className="opts">{items.map((c, i) => (
      <li key={i}><ChoiceLink c={c} open={open} />{c.points && <span className="muted"> {c.points} pts</span>}</li>
    ))}</ul>
  );
}

// A weapon or piece of wargear: its profile and its rules inside one dropdown.
export function GearDrop({ g, index, open }: { g: GearItem } & Ctx) {
  const [opened, setOpened] = useState(false);
  const body = g.lines.some((l) => l.stats.length || l.rules.length) || g.children.length > 0 || !!g.choices?.length;
  // Wargear that is nothing but one rule ("Nuncio-vox"): open the rule itself, not a dropdown inside the dropdown.
  const allRules = g.lines.flatMap((l) => l.rules);
  const solo = !g.rule && allRules.length === 1 && g.lines.every((l) => l.stats.length === 0) && g.children.length === 0 && !allRules[0].missing ? allRules[0] : undefined;
  return (
    <details className="dd gear-dd" onToggle={(e) => { if ((e.currentTarget as HTMLDetailsElement).open) setOpened(true); }}>
      <summary>
        <span>{g.count && g.count > 1 ? `${g.count}× ` : ''}{g.name}</span>
        {g.by && <span className="tag">{g.by}</span>}
        {g.tag && <span className="tag">{g.tag}</span>}
        {g.missing && <span className="tag warn">not in library</span>}
      </summary>
      <div className="ddbody">
        {g.matched && <p className="muted small">Matched to “{g.matched}” in your library.</p>}
        {g.note && <p className="muted small">{g.note}</p>}
        {g.rule && opened && <RuleBody ruleId={g.rule.ruleId} index={index} open={open} />}
        {solo && opened && <RuleBody ruleId={solo.ruleId} index={index} open={open} />}
        {!g.rule && !solo && g.lines.map((l, i) => (
          <div className="gline" key={i}>
            {l.label && (g.lines.length > 1 || !sameName(l.label, g.name)) && <div className="muted small">{l.label}</div>}
            <StatLine stats={l.stats} />
            {l.rules.map((r) => <RuleDrop key={`${r.ruleId}|${r.value ?? ''}`} item={r} index={index} open={open} />)}
          </div>
        ))}
        {g.children.length > 0 && (
          <div className="dgroup">
            <div className="dlabel">Also carries</div>
            {g.children.map((c) => <GearDrop key={c.key} g={c} index={index} open={open} />)}
          </div>
        )}
        {!!g.choices?.length && (
          <div className="dgroup">
            <div className="dlabel">Options</div>
            <ChoiceList items={g.choices} open={open} />
          </div>
        )}
        {!g.rule && !g.missing && !g.note && !body && <p className="muted small">The library has no profile or rules for this item.</p>}
        {g.missing && !body && <p className="muted small">No book in your library has “{g.name}” yet, so there is no profile to show.</p>}
        {g.entityId && !solo && <button className="link inline" onClick={() => open('e:' + g.entityId)}>Open {g.name} ›</button>}
      </div>
    </details>
  );
}
