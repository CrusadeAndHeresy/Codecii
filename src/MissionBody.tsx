// A mission opened up: its parts as dropdowns, with the rules each part names opening inside it.
import { useEffect, useMemo, useState } from 'react';
import { db } from './db';
import type { Rule } from './model';
import type { EditionIndex } from './search';
import { loadRuleView, type RuleView } from './store';
import { Book, forBook, RuleDrop, SubRuleChips, Trail } from './RuleDrops';
import { missionSections, placeRules, type Section } from './missionSections';

type Ctx = { index: EditionIndex; open: (nav: string) => void };

export default function MissionBody({ ruleId, index, open }: { ruleId: string } & Ctx) {
  const [v, setV] = useState<RuleView | null>();
  useEffect(() => {
    let live = true;
    setV(undefined);
    loadRuleView(db, ruleId, index.mentions).then(async (x) => {
      if (x?.current) await forBook(x, x.current.source.id);
      if (live) setV(x ?? null);
    });
    return () => { live = false; };
  }, [ruleId, index]);
  const parts = useMemo(() => {
    if (!v) return undefined;
    const cur = v.current;
    // maps have their own section on the Game tab, and other missions are not rules of this one
    const keep = (r: Rule) => r.category !== 'Deployment Map' && !r.mission;
    return placeRules(missionSections(cur ? cur.printing.fullText ?? cur.text : ''), v.related.filter(keep), v.mentions.filter(keep));
  }, [v]);
  if (v === undefined) return <p className="muted small">Loading…</p>;
  if (!v || !parts) return <p className="muted small">Not in your library yet.</p>;
  const cur = v.current;
  return (
    <Book.Provider value={cur?.source.id}>
    <Trail.Provider value={[ruleId]}>
      {parts.sections.map((s) => (
        <SectionDrop key={s.kind} section={s} rows={parts.rows.get(s.kind) ?? []} chips={parts.chips.get(s.kind) ?? []} index={index} open={open} />
      ))}
      {!parts.sections.length && <p className="muted small">No text for this mission in your library yet.</p>}
      <SubRuleChips label="Related rules" rules={parts.other} index={index} open={open} />
      {cur && <div className="source">{cur.source.title}{cur.printing.page ? `, p.${cur.printing.page}` : ''}</div>}
      {v.applied.length > 0 && <div className="note">This mission has been amended. Open the rule page for the details.</div>}
      {v.clarifications.slice(0, 3).map((x, i) => <div className="note" key={i}>FAQ: {x.a.question ? `Q: ${x.a.question} ` : ''}A: {x.a.text}</div>)}
      <button className="link inline" onClick={() => open('r:' + ruleId)}>Open the rule page ›</button>
    </Trail.Provider>
    </Book.Provider>
  );
}

function SectionDrop({ section, rows, chips, index, open }: { section: Section; rows: Rule[]; chips: Rule[] } & Ctx) {
  return (
    <details className="dd mission-sec">
      <summary><span>{section.title}</span>{rows.length > 0 && <span className="tag">{rows.length} rule{rows.length === 1 ? '' : 's'}</span>}</summary>
      <div className="ddbody">
        {section.paras.length > 0 && <p className="ruletext small-text">{section.paras.join('\n\n')}</p>}
        {rows.map((r) => <RuleDrop key={r.id} item={{ ruleId: r.id, name: r.name, faction: r.faction }} index={index} open={open} />)}
        <SubRuleChips label="Related rules" rules={chips} index={index} open={open} />
      </div>
    </details>
  );
}
