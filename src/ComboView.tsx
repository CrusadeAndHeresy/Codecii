import { useEffect, useState } from 'react';
import { db } from './db';
import type { EditionIndex } from './search';
import { buildCombo, type Combo, type InPlay, type TrayRef } from './views';
import { srcLabel, type NavProps } from './common';
import { UnitCompareCard } from './EntityCard';

// One rule shown inline (unit page, rules together).
function RuleBlock({ r, nav, showFrom }: { r: InPlay; nav: NavProps; showFrom?: boolean }) {
  const values = [...new Set(r.from.map((f) => f.value).filter(Boolean))];
  const param = r.rule?.parameters[0]?.name;
  const cur = r.resolved?.current;
  return (
    <div className="ruleblock">
      <button className="rb-name" onClick={() => nav.open('r:' + r.ruleId)} disabled={!r.rule}>
        {r.name}{values.length ? ` (${values.join(' / ')})` : r.rule?.parameters.length ? ` (${r.rule.parameters.map((p) => p.name).join(', ')})` : ''}
        {r.rule?.faction && <span className="badge faction">{r.rule.faction}</span>}
        {r.rule && <span className="rb-go">›</span>}
      </button>
      {param && values.length > 0 && <div className="muted small">{param} = {values.join(' / ')}</div>}
      {cur ? <p className="ruletext small-text">{cur.text}</p> : <p className="muted small">Not in your library yet.</p>}
      <div className="source">
        {cur && srcLabel(cur.source, cur.printing.page)}
        {r.resolved?.applied.length ? ' · amended by FAQ' : ''}
        {r.resolved?.otherReadings.length ? ' · printed differently elsewhere' : ''}
        {r.replaced ? ` · replaces universal ${r.replaced.name}` : ''}
      </div>
      {showFrom && <div className="from">From: {r.from.map((f) => f.label + (f.value ? ` ${f.value}` : '')).join('; ')}</div>}
    </div>
  );
}

const INTERPLAY_ICON = { mentions: '↔', stacking: '⧉', faction: '⚑', faq: '?', missing: '…' };

export function ComboView({ refs, fromTray, index, nav, onClear }: { refs: TrayRef[]; fromTray: boolean; index: EditionIndex; nav: NavProps; onClear: () => void }) {
  const [c, setC] = useState<Combo>();
  const [byPhase, setByPhase] = useState(true);
  useEffect(() => { buildCombo(db, refs, index.mentions).then(setC); }, [refs.join(), index]);
  if (!c) return <div className="empty">Loading…</div>;
  const units = c.items.filter((it) => it.ref.startsWith('e:'));
  return (
    <article className="card">
      {nav.back && <button className="back" onClick={nav.back}>‹ Back</button>}
      <h1>{units.length > 1 ? 'Compare' : 'Rules together'}</h1>
      <div className="chips">
        {c.items.map((it) => (
          <span key={it.ref} className="chip static">
            <button className="link-plain" onClick={() => nav.open(it.ref)}>{it.label}</button>
            {fromTray && <button className="x" aria-label={`Remove ${it.label}`} onClick={() => nav.toggleTray(it.ref)}>×</button>}
          </span>
        ))}
      </div>
      {fromTray && <p className="muted small">Add more with “+ Rules together” on any rule or unit. <button className="link" onClick={onClear}>Clear all</button></p>}
      {!c.items.length && <div className="empty">Nothing added yet.</div>}

      {units.length > 0 && (
        <section>
          {units.length > 1 && <p className="muted small">Side by side on a wide screen, stacked on a phone. Open the dropdowns to compare.</p>}
          <div className={`cmp-grid n${Math.min(units.length, 3)}`}>
            {units.map((it) => (
              <UnitCompareCard key={it.ref} entityId={it.ref.slice(2)} index={index} nav={nav}
                onRemove={fromTray ? () => nav.toggleTray(it.ref) : undefined} />
            ))}
          </div>
        </section>
      )}

      {c.interplay.length > 0 && (
        <section><h3>How these interact</h3>
          {c.interplay.map((i, n) => (
            <div key={n} className={`interplay ${i.kind}`}><span className="ic">{INTERPLAY_ICON[i.kind]}</span><span>{i.text}</span></div>
          ))}
          <p className="muted small">Found automatically: rules that refer to each other, the same rule from two places, faction versions and FAQ answers.</p>
        </section>
      )}

      {c.rules.length > 0 && (
        <details className="dd" open={units.length === 0}>
          <summary>{c.rules.length} rules in play, all together</summary>
          <div className="ddbody">
          <p className="h-row"><button className="link" onClick={() => setByPhase((x) => !x)}>{byPhase ? 'A–Z' : 'By phase'}</button></p>
          {byPhase
            ? c.byPhase.map(([phase, rs]) => (
              <div key={phase}><div className="phase">{phase}</div>{rs.map((r) => <RuleBlock key={r.ruleId} r={r} nav={nav} showFrom />)}</div>
            ))
            : c.rules.map((r) => <RuleBlock key={r.ruleId} r={r} nav={nav} showFrom />)}
          </div>
        </details>
      )}
    </article>
  );
}
