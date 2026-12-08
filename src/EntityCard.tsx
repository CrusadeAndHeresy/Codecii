import { useEffect, useState, type ReactNode } from 'react';
import { db } from './db';
import type { EditionIndex, HitKind } from './search';
import { loadEntityPage, type EntityPage, type PageProfile } from './entityPage';
import { ChoiceList, GearDrop, ProfileLink, RuleSection, StatLine } from './RuleDrops';
import type { TrayRef } from './views';
import { KIND_LABEL, ListRow, PinButton, TrayButton, srcLabel, type NavProps } from './common';

export function Dropdown({ title, children, open, id }: { title: string; children: ReactNode; open?: boolean; id?: string }) {
  return (
    <details className="dd unit-dd" open={open} id={id}>
      <summary>{title}</summary>
      <div className="ddbody">{children}</div>
    </details>
  );
}

// One profile line's rules and wargear. The same pieces an army-list card is made of.
export function ProfileBody({ p, index, nav }: { p: PageProfile; index: EditionIndex; nav: NavProps }) {
  const ctx = { index, open: nav.open };
  return (
    <>
      <RuleSection label="Special rules" items={p.rules} none="None listed" {...ctx} />
      {p.types.length > 0 && <RuleSection label="Unit type" items={p.types} {...ctx} />}
      {p.traits.length > 0 && <RuleSection label="Traits" items={p.traits} {...ctx} />}
      {p.wargear.length > 0 && (
        <div className="dgroup">
          <div className="dlabel">Weapons and wargear</div>
          {p.wargear.map((g) => <GearDrop key={g.key} g={g} {...ctx} />)}
        </div>
      )}
    </>
  );
}

export function EntityCard({ entityId, index, nav }: { entityId: string; index: EditionIndex; nav: NavProps }) {
  const [v, setV] = useState<EntityPage | null>();
  useEffect(() => { let live = true; loadEntityPage(db, entityId).then((x) => live && setV(x ?? null)); return () => { live = false; }; }, [entityId]);
  if (v === undefined) return <div className="empty">Loading…</div>;
  if (v === null) return <div className="empty">This entry isn’t in your library yet.</div>;
  const e = v.entity;
  const ref: TrayRef = `e:${e.id}`;
  // Swaps tied to a weapon sit under that weapon; the rest (e.g. the model swap) stay in Options and swaps.
  const wargearNames = new Set(v.profiles.flatMap((p) => p.wargear.map((w) => w.name)));
  const mainSwaps = v.swaps.filter((sw) => !wargearNames.has(sw.replaces));
  return (
    <article className="card unit">
      {nav.back && <button className="back" onClick={nav.back}>‹ Back</button>}
      <h1>{e.name}</h1>
      <div className="badges">
        <span className="badge">{KIND_LABEL[e.type as HitKind]}</span>
        {e.unitType && <span className="badge">{e.unitType}{e.subTypes.length ? ` (${e.subTypes.join(', ')})` : ''}</span>}
        {e.role && <span className="badge">{e.role}</span>}
        {e.faction && <span className="badge faction">{e.faction}</span>}
      </div>
      <div className="row-btns">
        <PinButton refId={ref} name={e.name} nav={nav} />
        <TrayButton refId={ref} nav={nav} />
        <button className="small-btn" onClick={() => nav.open('c:' + ref)}>See all rules together</button>
      </div>
      {!v.multi && <StatLine stats={e.stats} />}
      {v.source && <div className="source">{srcLabel(v.source, e.page)}</div>}
      {v.differs.length > 0 && (
        <details className="dd">
          <summary>Printed differently in {v.differs.length} other book{v.differs.length > 1 ? 's' : ''}</summary>
          <div className="ddbody">
            <p className="small-text">Showing {v.source?.title ?? 'the newest book'}, the most recent release. The other versions:</p>
            {v.differs.map((d, i) => (
              <div key={i} className="dgroup">
                <div className="dlabel">{d.source ? srcLabel(d.source, d.page) : 'Another book'}</div>
                {d.profiles?.length
                  ? d.profiles.map((p, k) => <div key={k}><div className="small-text">{p.names.join(' / ')}</div><StatLine stats={p.stats} /></div>)
                  : <StatLine stats={d.stats} />}
              </div>
            ))}
          </div>
        </details>
      )}

      {v.multi
        ? v.profiles.map((p, i) => (
          <Dropdown key={i} title={p.names.join(' / ')} open id={`profile-${i}`}>
            <StatLine stats={p.stats} />
            <ProfileBody p={p} index={index} nav={nav} />
          </Dropdown>
        ))
        : <ProfileBody p={v.profiles[0]} index={index} nav={nav} />}

      {(mainSwaps.length > 0 || v.options.length > 0) && (
        <Dropdown title="Options and swaps">
          {mainSwaps.map((sw, i) => (
            <details key={i} className="dd swap-dd">
              <summary>Replace {sw.replaces}</summary>
              <div className="ddbody">
                {sw.for.length > 0 && (
                  <p className="small-text swap-for">
                    For {sw.for.map((f, k) => (
                      <span key={k}>
                        {k > 0 && ', '}
                        {f.profileIndex >= 0 ? <ProfileLink index={f.profileIndex} name={f.name} /> : f.name}
                      </span>
                    ))}
                  </p>
                )}
                <ChoiceList items={sw.choices} open={nav.open} />
              </div>
            </details>
          ))}
          {v.options.length > 0 && (
            <div className="dgroup">
              <div className="dlabel">Other options</div>
              <ChoiceList items={v.options} open={nav.open} />
            </div>
          )}
        </Dropdown>
      )}
      {v.usedBy.length > 0 && (
        <section><h3>Carried by</h3><ul className="results flush">{v.usedBy.map((u) => (
          <ListRow key={u.id} name={u.name} faction={u.faction} meta={v.carriedFor[u.id] ? `${v.carriedFor[u.id]} only` : u.unitType} onClick={() => nav.open('e:' + u.id)} />
        ))}</ul></section>
      )}
      {(e.additionalNotes || e.composition || e.points || e.notes) && (
        <Dropdown title="Additional notes">
          {e.composition && <p className="small-text">Unit composition: {e.composition}</p>}
          {e.points && <p className="small-text">Points: {e.points} pts</p>}
          {e.notes && <p className="small-text">{e.notes}</p>}
          {(e.additionalNotes ?? '').split('\n').filter(Boolean).map((line, i) => <p key={i} className="small-text">{line}</p>)}
        </Dropdown>
      )}
    </article>
  );
}

// One unit in a comparison: its stats up top, then Options and Rules as dropdowns.
export function UnitCompareCard({ entityId, index, nav, onRemove }: { entityId: string; index: EditionIndex; nav: NavProps; onRemove?: () => void }) {
  const [v, setV] = useState<EntityPage | null>();
  useEffect(() => { let live = true; loadEntityPage(db, entityId).then((x) => live && setV(x ?? null)); return () => { live = false; }; }, [entityId]);
  if (v === undefined) return <div className="cmp-col empty">Loading…</div>;
  if (v === null) return <div className="cmp-col empty">Not in your library yet.</div>;
  const e = v.entity;
  const ctx = { index, open: nav.open };
  const wargearNames = new Set(v.profiles.flatMap((p) => p.wargear.map((w) => w.name)));
  const swaps = v.swaps.filter((sw) => !wargearNames.has(sw.replaces));
  const hasOptions = swaps.length > 0 || v.options.length > 0;
  const lines = v.profiles.map((p, i) => ({ p, i, name: p.names.join(' / ') }));
  const nRules = new Set(v.profiles.flatMap((p) => [...p.types, ...p.rules, ...p.traits].map((r) => r.ruleId))).size;
  const nGear = v.profiles.reduce((n, p) => n + p.wargear.length, 0);
  return (
    <div className="cmp-col">
      <div className="cmp-head">
        <button className="link-plain cmp-name" onClick={() => nav.open('e:' + e.id)}>{e.name} ›</button>
        {onRemove && <button className="x" aria-label={`Remove ${e.name}`} onClick={onRemove}>×</button>}
      </div>
      <div className="badges">
        {e.unitType && <span className="badge">{e.unitType}{e.subTypes.length ? ` (${e.subTypes.join(', ')})` : ''}</span>}
        {e.faction && <span className="badge faction">{e.faction}</span>}
        {e.points && <span className="badge">{e.points} pts</span>}
      </div>
      {lines.map(({ p, i, name }) => (
        <div key={i} className="cmp-stats">
          {v.multi && <div className="small-text cmp-pname">{name}</div>}
          <StatLine stats={p.stats} />
        </div>
      ))}
      {hasOptions && (
        <Dropdown title="Options and swaps">
          {swaps.map((sw, i) => (
            <div key={i} className="dgroup">
              <div className="dlabel">Replace {sw.replaces}</div>
              <ChoiceList items={sw.choices} open={nav.open} />
            </div>
          ))}
          {v.options.length > 0 && <div className="dgroup"><div className="dlabel">Other options</div><ChoiceList items={v.options} open={nav.open} /></div>}
        </Dropdown>
      )}
      <Dropdown title={`Rules (${nRules})`}>
        {v.multi ? lines.map(({ p, i, name }) => (
          <div key={i}><div className="dlabel">{name}</div><ProfileRules p={p} {...ctx} /></div>
        )) : <ProfileRules p={v.profiles[0]} {...ctx} />}
      </Dropdown>
      {nGear > 0 && (
        <Dropdown title={`Weapons and wargear (${nGear})`}>
          {lines.map(({ p, i, name }) => p.wargear.length > 0 && (
            <div key={i} className="dgroup">
              {v.multi && <div className="dlabel">{name}</div>}
              {p.wargear.map((g) => <GearDrop key={g.key} g={g} {...ctx} />)}
            </div>
          ))}
        </Dropdown>
      )}
    </div>
  );
}

function ProfileRules({ p, index, open }: { p: PageProfile; index: EditionIndex; open: (ref: string) => void }) {
  const ctx = { index, open };
  return (
    <>
      <RuleSection label="Special rules" items={p.rules} none="None listed" {...ctx} />
      {p.types.length > 0 && <RuleSection label="Unit type" items={p.types} {...ctx} />}
      {p.traits.length > 0 && <RuleSection label="Traits" items={p.traits} {...ctx} />}
    </>
  );
}
