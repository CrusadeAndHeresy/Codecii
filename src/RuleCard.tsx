import { useEffect, useState } from 'react';
import { db } from './db';
import type { LibImage, Rule } from './model';
import type { EditionIndex, HitKind } from './search';
import { loadRuleView, preferPrinting, setStatus, type RuleView } from './store';
import { KIND_LABEL, ListRow, PinButton, TrayButton, srcLabel, type NavProps } from './common';

const STATUS = { verified: '✓ Checked by you', 'ai-checked': 'AI double-checked', unverified: 'Not yet checked' };
const paramName = (r: Rule) => (r.parameters.length ? `${r.name} (${r.parameters.map((p) => p.name).join(', ')})` : r.name);

export function RuleCard({ ruleId, index, nav, onChange }: { ruleId: string; index: EditionIndex; nav: NavProps; onChange: () => void }) {
  const [v, setV] = useState<RuleView>();
  const [showOriginal, setShowOriginal] = useState(false);
  const [pics, setPics] = useState<LibImage[]>([]);
  useEffect(() => { loadRuleView(db, ruleId, index.mentions).then(setV); }, [ruleId, index]);
  useEffect(() => {
    const picIds = v?.current?.printing.imageIds ?? [];
    if (!picIds.length) return setPics([]);
    db.images.bulkGet(picIds).then((xs) => setPics(xs.filter((x): x is LibImage => !!x)));
  }, [v]);
  if (!v) return <div className="empty">{index.rules.has(ruleId) ? 'Loading…' : 'This rule isn’t in your library yet.'}</div>;
  const { rule, current } = v;
  const amended = v.applied.length > 0;
  const Links = ({ title, rules }: { title: string; rules: Rule[] }) => rules.length ? (
    <section><h3>{title}</h3><div className="chips">{rules.map((r) => (
      <button key={r.id} className="chip" onClick={() => nav.open('r:' + r.id)}>{r.name}{r.faction ? ` (${r.faction})` : ''}{r.editionId !== rule.editionId ? ` · ${r.editionId.split('@')[1].replace('-', '.')}` : ''}</button>
    ))}</div></section>
  ) : null;

  return (
    <article className="card">
      {nav.back && <button className="back" onClick={nav.back}>‹ Back</button>}
      <h1>{paramName(rule)}</h1>
      <div className="badges">
        <span className="badge">{rule.category}</span>
        {rule.section && <span className="badge">{rule.section}</span>}
        {rule.phase && <span className="badge">{rule.phase}</span>}
        {rule.faction && <span className="badge faction">{rule.faction}</span>}
      </div>
      <div className="row-btns">
        <PinButton refId={`r:${rule.id}`} name={paramName(rule)} nav={nav} />
        <TrayButton refId={`r:${rule.id}`} nav={nav} />
      </div>

      {v.overrides && <div className="note">Faction version of <button className="link" onClick={() => nav.open('r:' + v.overrides!.id)}>{v.overrides.name}</button>. Use this one for {rule.faction}.</div>}
      {v.factionVersions.length > 0 && <div className="note">Some factions use their own version: {v.factionVersions.map((f) => (
        <button key={f.id} className="link" onClick={() => nav.open('r:' + f.id)}>{f.faction}</button>))}</div>}

      {current && (
        <section>
          {amended && (
            <div className="amended">Amended by {v.applied.map((x) => srcLabel(x.source, x.a.page)).join('; ')}
              <button className="link" onClick={() => setShowOriginal((s) => !s)}>{showOriginal ? 'Show current' : 'Show original'}</button></div>
          )}
          {current.printing.summary && current.printing.fullText && <p className="summary">{current.printing.summary}</p>}
          <p className="ruletext">{showOriginal ? current.printing.fullText : current.text}</p>
          {pics.map((im) => (
            <figure key={im.id} className="rule-image">
              <img src={`data:${im.mimeType};base64,${im.data}`} alt={im.caption} />
              <figcaption>{im.caption}{im.page ? ` · p.${im.page}` : ''}</figcaption>
            </figure>
          ))}
          <div className="source">
            {srcLabel(current.source, current.printing.page)}
            {v.samePrintings.length > 0 && <> · also {v.samePrintings.map((r) => srcLabel(r.source, r.printing.page)).join('; ')}</>}
          </div>
          <div className="status">
            <span className={`st ${current.printing.status}`}>{STATUS[current.printing.status]}</span>
            {current.printing.status !== 'verified' && (
              <button className="small-btn" onClick={async () => { await setStatus(db, current.printing.id, 'verified'); onChange(); }}>Mark checked</button>
            )}
          </div>
        </section>
      )}

      {v.failed.map((x) => (
        <div key={x.a.id} className="warn"><b>Change not applied automatically.</b> Read together with the text above.<br />
          {srcLabel(x.source, x.a.page)}: {x.a.type} {x.a.find && <>“{x.a.find}”</>} {x.a.text && <>→ “{x.a.text}”</>}</div>
      ))}
      {v.earlier.map((x) => (
        <div key={x.a.id} className="note">An older change ({srcLabel(x.source, x.a.page)}) predates this printing and may already be included: {x.a.text}</div>
      ))}

      {v.clarifications.length > 0 && (
        <section><h3>FAQ</h3>{v.clarifications.map((x) => (
          <div key={x.a.id} className="qa"><b>Q: {x.a.question}</b><br />A: {x.a.text}<div className="source">{srcLabel(x.source, x.a.page)}</div></div>
        ))}</section>
      )}

      {v.faqMentions.length > 0 && (
        <details className="faq-more">
          <summary>{v.faqMentions.length} more FAQ answer{v.faqMentions.length === 1 ? '' : 's'} that mention{v.faqMentions.length === 1 ? 's' : ''} {rule.name}</summary>
          {v.faqMentions.map((x) => (
            <div key={x.a.id} className="qa"><b>Q: {x.a.question}</b><br />A: {x.a.text}
              <div className="source">{x.ruleName && <><button className="link" onClick={() => nav.open('r:' + x.a.ruleId)}>{x.ruleName}</button> · </>}{srcLabel(x.source, x.a.page)}</div></div>
          ))}
        </details>
      )}

      {v.otherReadings.length > 0 && (
        <section className="warn">
          <b>Printed differently elsewhere.</b> {rule.preferredPrintingId ? 'You chose the reading above.' : current && current.printing.status !== 'unverified' && v.otherReadings.some((r) => r.printing.status === 'unverified') ? 'Showing the checked reading; the ones below haven’t been checked. Compare:' : 'Showing the newest. Compare:'}
          {v.otherReadings.map((r) => (
            <div key={r.printing.id} className="reading">
              <p className="ruletext">{r.text}</p>
              <div className="source">{srcLabel(r.source, r.printing.page)} · {STATUS[r.printing.status]}{r.printing.extractedBy !== 'manual' ? ` · ${r.printing.extractedBy}` : ''}</div>
              <button className="small-btn" onClick={async () => { await preferPrinting(db, rule.id, r.printing.id); onChange(); }}>Use this reading</button>
            </div>
          ))}
          {rule.preferredPrintingId && <button className="small-btn" onClick={async () => { await preferPrinting(db, rule.id, undefined); onChange(); }}>Go back to newest</button>}
        </section>
      )}

      {rule.parameters.length > 0 && (
        <section><h3>Parameters</h3><ul className="plain">{rule.parameters.map((p) => <li key={p.name}><b>{p.name}</b>: {p.kind}{p.note ? ` · ${p.note}` : ''}</li>)}</ul></section>
      )}
      {rule.aliases.length > 0 && <div className="muted small">Also called: {rule.aliases.join(', ')}</div>}

      <Links title="Related" rules={v.related} />
      <Links title="This rule mentions" rules={v.mentions} />
      <Links title="Mentioned by" rules={v.mentionedBy} />
      {v.previous && <Links title="Previous edition" rules={[v.previous]} />}
      {v.next && <Links title="Newer edition" rules={[v.next]} />}

      {v.entities.length > 0 && (
        <section><h3>Units and wargear with this rule</h3><ul className="results flush">{v.entities.map(({ entity, value, via }) => (
          <ListRow key={entity.id + (via ?? '')} name={`${entity.name}${value ? ` (${value})` : ''}`} faction={entity.faction}
            meta={[KIND_LABEL[entity.type as HitKind], via && `via ${via}`].filter(Boolean).join(' · ')} onClick={() => nav.open('e:' + entity.id)} />
        ))}</ul></section>
      )}
    </article>
  );
}
