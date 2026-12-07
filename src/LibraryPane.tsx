import { useEffect, useState } from 'react';
import { db } from './db';
import type { Edition, GameSystem, Source, Tier } from './model';
import { csvToImport, FORMAT, planImport, type ImportFile, type ImportPlan } from './importer';
import { BUNDLE_FORMAT, combine, libraryFile, unpack, type Picked } from './bundle';
import { applyImport, removeSource, removeSystem, setSectionTier } from './store';
import { keepStorage } from './backup';
import { srcLabel } from './common';

type Staged = { name: string; plan?: ImportPlan; file?: ImportFile; exists: boolean; error?: string };

// File picking and review for imports; the chooser button can be placed anywhere, the review list goes once.
function useImport(onDone: (editionId: string) => void) {
  const [staged, setStaged] = useState<Staged[]>([]);
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const [result, setResult] = useState<string>();

  const failed = (name: string, error: string): Staged => ({ name, exists: false, error });
  const check = async ({ file, name }: Picked): Promise<Staged> => {
    try {
      if (file?.format !== FORMAT) return failed(name, `Needs "format": "${FORMAT}" or "${BUNDLE_FORMAT}" at the top.`);
      const plan = planImport(file);
      return { name, plan, file, exists: !!(await db.sources.get(plan.source.id)) };
    } catch (e) {
      return failed(name, `Couldn't read the file: ${(e as Error).message}`);
    }
  };

  const read = async (files: File[]) => {
    setResult(undefined);
    setReading(true);
    try {
      const picked: Picked[] = [], bad: Staged[] = [];
      for (const f of files) {
        try {
          const text = (await f.text()).replace(/^\uFEFF/, '');
          const raw = f.name.toLowerCase().endsWith('.csv') ? csvToImport(text) : JSON.parse(text);
          picked.push(...unpack(raw, f.name));
        } catch (e) {
          bad.push(failed(f.name, `Couldn't read the file: ${(e as Error).message}`));
        }
      }
      setStaged([...(await Promise.all(combine(picked).map(check))), ...bad]);
    } finally { setReading(false); }
  };

  const importable = staged.filter((s) => s.plan && s.plan.errors.length === 0);
  const blocked = staged.length - importable.length;

  const saveLibrary = () => {
    const url = URL.createObjectURL(new Blob([libraryFile(importable.map((s) => s.file!))], { type: 'application/json' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `codecii-library-${new Date().toLocaleDateString('en-CA')}.json` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };

  const importAll = async () => {
    setBusy(true);
    let editionId: string | undefined;
    let count = 0;
    try {
      // Core books first, then oldest to newest. Each replaces only its own source.
      for (const s of importable) {
        await applyImport(db, s.plan!);
        editionId = s.plan!.edition.id;
        count++;
      }
    } catch (e) {
      setBusy(false);
      setResult(`Import stopped after ${count} book${count === 1 ? '' : 's'}: ${(e as Error).message || 'something went wrong.'} Nothing from the failed book was kept.`);
      if (editionId) onDone(editionId);
      return;
    }
    setBusy(false);
    keepStorage();
    setResult(`Imported ${count} book${count === 1 ? '' : 's'}.`);
    setStaged([]);
    if (editionId) onDone(editionId);
  };

  const chooser = (label = 'Import files') => (
    <label className="file-btn">{label}
      <input type="file" multiple accept=".json,.csv,.txt,application/json,text/csv"
        onChange={(e) => { const f = Array.from(e.target.files ?? []); if (f.length) read(f); e.target.value = ''; }} />
    </label>
  );
  const review = (
    <div>
      {reading && <div className="muted">Checking files…</div>}
      {result && <div className="note">{result}</div>}

      {staged.length > 0 && (
        <>
          <div className="muted" style={{ marginTop: 12 }}>
            {importable.length} ready{blocked ? ` · ${blocked} need fixing and will be skipped` : ''}
          </div>
          {staged.map((s, i) => (
            <div className="plan" key={i} style={{ marginTop: 10 }}>
              <h3>{s.plan ? (s.plan.source.title || 'Untitled') : s.name}{s.plan?.source.version ? ` v${s.plan.source.version}` : ''}</h3>
              <div className="muted small">{s.name}</div>
              {s.error && <div className="error">{s.error}</div>}
              {s.plan && (
                <>
                  <div className="muted">{s.plan.system.name} · {s.plan.edition.name} · {s.plan.source.kind} · {s.plan.source.published}</div>
                  <div>{s.plan.rules.length} rules · {s.plan.amendments.length} FAQ changes · {s.plan.entities.length} units/wargear</div>
                  {s.exists && <div className="note">You already have this source. It will be replaced.</div>}
                  {!!s.plan.replaces?.length && <div className="note">Takes over from an older copy, which will be removed.</div>}
                  {s.plan.errors.length > 0 && (
                    <div className="error"><b>{s.plan.errors.length} problem{s.plan.errors.length > 1 ? 's' : ''} to fix:</b>
                      <ul>{s.plan.errors.slice(0, 50).map((e, j) => <li key={j}><code>{e.path || 'file'}</code> {e.message}</li>)}</ul></div>
                  )}
                  {s.plan.warnings.length > 0 && (
                    <details className="warn"><summary>{s.plan.warnings.length} note{s.plan.warnings.length > 1 ? 's' : ''}</summary>
                      <ul>{s.plan.warnings.slice(0, 200).map((e, j) => <li key={j}><code>{e.path}</code> {e.message}</li>)}</ul></details>
                  )}
                </>
              )}
            </div>
          ))}
          <div className="row" style={{ display: 'flex', gap: 8, marginTop: 12 }}>
            <button className="primary" disabled={busy || importable.length === 0} onClick={importAll}>
              {busy ? 'Importing…' : `Import ${importable.length} book${importable.length === 1 ? '' : 's'}`}
            </button>
            <button disabled={busy} onClick={() => setStaged([])}>Clear</button>
          </div>
          {importable.length > 1 && (
            <>
              <button className="small-btn wide save-library" disabled={busy} onClick={saveLibrary}>Save these {importable.length} books as one library file</button>
              {blocked > 0 && <p className="muted small">Books that need fixing are left out of the saved file.</p>}
            </>
          )}
        </>
      )}
    </div>
  );
  return { chooser, review };
}

export function LibraryPane({ onChange, version, onDone, onErased }: { onChange: () => void; version: number; onDone: (editionId: string) => void; onErased: () => void }) {
  const imp = useImport(onDone);
  const [data, setData] = useState<{ systems: GameSystem[]; editions: Edition[]; sources: Source[]; counts: Map<string, number> }>();
  const [confirm, setConfirm] = useState<string>();
  useEffect(() => {
    (async () => {
      const [systems, editions, sources, printings, entities] = await Promise.all([db.systems.toArray(), db.editions.toArray(), db.sources.toArray(), db.printings.toArray(), db.entities.toArray()]);
      const counts = new Map<string, number>();
      [...printings, ...entities].forEach((p) => counts.set(p.sourceId, (counts.get(p.sourceId) ?? 0) + 1));
      setData({ systems, editions, sources, counts });
    })();
  }, [version]);
  if (!data) return null;
  const confirmRow = (key: string, label: string, run: () => Promise<void>, ask = 'Delete', keep = 'Keep') => (
    confirm === key
      ? <span className="btns"><button className="small-btn danger" onClick={async () => { await run(); setConfirm(undefined); }}>{ask}</button><button className="small-btn" onClick={() => setConfirm(undefined)}>{keep}</button></span>
      : <button className="small-btn" onClick={() => setConfirm(key)}>{label}</button>
  );
  return (
    <div className="pad">
      <h2>Library</h2>
      {!data.systems.length && <p className="muted">Nothing here yet. Choose one or more rules files (JSON or CSV). Each file replaces only its own source.</p>}
      <div className="import-top">{imp.chooser()}</div>
      {imp.review}
      {data.systems.map((sys) => (
        <section key={sys.id}>
          <div className="src-row"><h3>{sys.name}</h3>
            {confirmRow(`sys:${sys.id}`, 'Remove game', async () => { await removeSystem(db, sys.id); onErased(); }, 'Delete game')}
          </div>
          {confirm === `sys:${sys.id}` && <p className="muted small">Deletes {sys.name} and every book in it from this device.</p>}
          {data.editions.filter((e) => e.systemId === sys.id).map((ed) => (
            <div key={ed.id} className="edition"><div className="muted">Edition {ed.name}</div>
              <TierEditor editionId={ed.id} version={version} onChange={onChange} />
              <ul className="plain">{data.sources.filter((s) => s.editionId === ed.id).sort((a, b) => a.published.localeCompare(b.published)).map((s) => (
                <li key={s.id} className="src-row">
                  <span className="src-text"><span>{srcLabel(s)}</span><span className="muted small">{s.kind}{s.isCore ? ' · core' : ''} · {s.published} · {data.counts.get(s.id) ?? 0} entries</span></span>
                  {confirmRow(`src:${s.id}`, 'Remove', async () => { await removeSource(db, s.id); onChange(); })}
                </li>
              ))}</ul>
            </div>
          ))}
        </section>
      ))}
      {data.systems.length > 0 && <div className="import-top">{imp.chooser()}</div>}
    </div>
  );
}

function TierEditor({ editionId, version, onChange }: { editionId: string; version: number; onChange: () => void }) {
  const [rows, setRows] = useState<{ section: string; n: number; core: number }[]>([]);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    (async () => {
      const [rules, printings, sources] = await Promise.all([
        db.rules.where('editionId').equals(editionId).toArray(), db.printings.toArray(), db.sources.where('editionId').equals(editionId).toArray(),
      ]);
      const coreSrc = new Set(sources.filter((s) => s.isCore).map((s) => s.id));
      const printed = new Set(printings.filter((p) => coreSrc.has(p.sourceId)).map((p) => p.ruleId));
      const by = new Map<string, { section: string; n: number; core: number }>();
      rules.filter((r) => r.section).forEach((r) => {
        const row = by.get(r.section!) ?? { section: r.section!, n: 0, core: 0 };
        row.n++; if ((r.tier ?? (printed.has(r.id) ? 'core' : 'expanded')) === 'core') row.core++;
        by.set(r.section!, row);
      });
      setRows([...by.values()].sort((a, b) => a.section.localeCompare(b.section)));
    })();
  }, [editionId, version]);
  if (!rows.length) return null;
  const set = async (section: string, tier: Tier) => { await setSectionTier(db, editionId, section, tier); onChange(); };
  return (
    <div className="tiers">
      <button className="small-btn" onClick={() => setOpen(!open)}>{open ? 'Hide' : 'Set'} Core / Expanded by section</button>
      {open && <ul className="plain">{rows.map((r) => (
        <li key={r.section} className="src-row">
          <span>{r.section} <span className="muted small">{r.n} · {r.core === r.n ? 'Core' : r.core === 0 ? 'Expanded' : `${r.core} Core / ${r.n - r.core} Expanded`}</span></span>
          <span><button className={`small-btn ${r.core === r.n ? 'on' : ''}`} onClick={() => set(r.section, 'core')}>Core</button>
            <button className={`small-btn ${r.core === 0 ? 'on' : ''}`} onClick={() => set(r.section, 'expanded')}>Expanded</button></span>
        </li>
      ))}</ul>}
    </div>
  );
}
