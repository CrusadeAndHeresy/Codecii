import { useEffect, useState } from 'react';
import { db } from './db';
import type { Edition, GameSystem, Source } from './model';
import { csvToImport, FORMAT, planImport, type ImportFile, type ImportPlan } from './importer';
import { BUNDLE_FORMAT, combine, libraryFile, unpack, type Picked } from './bundle';
import { applyImport, listPrintedDifferently, removeSource, removeSystem } from './store';
import { keepStorage } from './backup';
import { srcLabel } from './common';
import { myRole, supabase } from './auth';
import { chosenAddons, knownAddons, pickFromLibrary, setAddonChosen } from './addons';

// The shared library lives in a private bucket that only people let into Codecii can read.
export const LATEST = { bucket: 'codecii-library', file: 'codecii-library.json' };

// size: the book's file in KB, and its pictures' share, so an oversized book shows before it goes into a library file
type Staged = { name: string; plan?: ImportPlan; file?: ImportFile; exists: boolean; error?: string; kb?: number; picKb?: number; also?: string };
const kb = (chars: number) => Math.round(chars / 1024);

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
      const picKb = kb(plan.images.reduce((t, im) => t + im.data.length, 0));
      return { name, plan, file, exists: !!(await db.sources.get(plan.source.id)), kb: kb(JSON.stringify(file).length), picKb };
    } catch (e) {
      return failed(name, `Couldn't read the file: ${(e as Error).message}`);
    }
  };

  const read = async (files: File[], filter?: (p: Picked[]) => Picked[]) => {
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
      // one book at a time: a big library file holds dozens, and checking them all at once doubles the memory a phone needs
      const out: Staged[] = [];
      for (const p of combine(filter ? filter(picked) : picked)) out.push(await check(p));
      // two versions of the same book, neither replacing the other, would both be kept: say so
      const byTitle = new Map<string, Staged[]>();
      for (const st of out) if (st.plan) { const k = `${st.plan.edition.id}|${st.plan.source.title.toLowerCase()}`; byTitle.set(k, [...(byTitle.get(k) ?? []), st]); }
      for (const group of byTitle.values()) if (group.length > 1)
        for (const st of group) st.also = `Another version of this book is also here (${group.filter((g) => g !== st).map((g) => g.plan!.source.version ? `v${g.plan!.source.version}` : 'no version').join(', ')}). Both will be kept unless one replaces the other.`;
      setStaged([...out, ...bad]);
    } finally { setReading(false); }
  };

  const importable = staged.filter((s) => s.plan && s.plan.errors.length === 0);
  const blocked = staged.length - importable.length;

  const saveLibrary = async () => {
    const name = `codecii-library-${new Date().toLocaleDateString('en-CA')}.json`;
    const blob = new Blob([libraryFile(importable.map((s) => s.file!))], { type: 'application/json' });
    // An installed app on iPhone can't download a file: offer the share sheet (Save to Files, AirDrop) instead.
    const file = new File([blob], name, { type: 'application/json' });
    if (navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file], title: name }); return; }
      catch (e) { if ((e as Error).name === 'AbortError') return; }
    }
    const url = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement('a'), { href: url, download: name });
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

  // One tap on any device: download the shared library and stage it exactly like a picked file.
  // Add-ons in it come in only if this device chose them; `only` stages just that one add-on.
  const getLatest = async (only?: string) => {
    setResult(undefined);
    if (typeof navigator !== 'undefined' && !navigator.onLine) { setResult('You’re offline. Getting the latest library needs a connection; your books still work as they are.'); return; }
    setReading(true);
    try {
      const { data, error } = await supabase.storage.from(LATEST.bucket).download(LATEST.file);
      if (error || !data) throw error ?? new Error('no file');
      await read([new File([data], 'Latest library')], (p) => pickFromLibrary(p, { allowAddons: myRole() === 'owner', only }));
    } catch {
      setResult('Couldn’t get the latest library. Check you’re signed in and online, then try again.');
    } finally { setReading(false); }
  };
  const latest = () => <button className="primary" disabled={busy || reading} onClick={() => getLatest()}>Get latest library</button>;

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
                  {s.kb != null && <div className="muted small">{s.kb >= 1024 ? `${(s.kb / 1024).toFixed(1)} MB` : `${s.kb} KB`}{s.plan.images.length ? ` · ${s.plan.images.length} picture${s.plan.images.length === 1 ? '' : 's'}, ${s.picKb} KB` : ''}</div>}
                  {s.plan.images.some((im) => im.data.length > 600_000) && <div className="note">Has a picture over 450 KB. It works, but makes the library file large. Saving it as JPEG or WebP shrinks it about five times.</div>}
                  {s.also && <div className="note">{s.also}</div>}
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
  return { chooser, latest, review, getLatest, busy: busy || reading };
}

export function LibraryPane({ onChange, version, onDone, onErased, onOpen }: { onChange: () => void; version: number; onDone: (editionId: string) => void; onErased: () => void; onOpen: (editionId: string, nav: string) => void }) {
  const imp = useImport(onDone);
  const [data, setData] = useState<{ systems: GameSystem[]; editions: Edition[]; sources: Source[]; counts: Map<string, number> }>();
  const [confirm, setConfirm] = useState<string>();
  const [flags, setFlags] = useState<Record<string, Awaited<ReturnType<typeof listPrintedDifferently>>>>({});
  useEffect(() => {
    (async () => {
      const [systems, editions, sources, printings, entities] = await Promise.all([db.systems.toArray(), db.editions.toArray(), db.sources.toArray(), db.printings.toArray(), db.entities.toArray()]);
      const counts = new Map<string, number>();
      [...printings, ...entities].forEach((p) => counts.set(p.sourceId, (counts.get(p.sourceId) ?? 0) + 1));
      setData({ systems, editions, sources, counts });
      setFlags(Object.fromEntries(await Promise.all(editions.map(async (e) => [e.id, await listPrintedDifferently(db, e.id)] as const))));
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
      <div className="import-top">{imp.latest()}{imp.chooser()}</div>
      {imp.review}
      {myRole() === 'owner' && <Addons sources={data.sources} busy={imp.busy} add={(id) => { setAddonChosen(id, true); imp.getLatest(id); }}
        remove={async (id) => { setAddonChosen(id, false); if (data.sources.some((s) => s.id === id)) await removeSource(db, id); onChange(); }} />}
      {data.systems.map((sys) => (
        <section key={sys.id}>
          <div className="src-row"><h3>{sys.name}</h3>
            {confirmRow(`sys:${sys.id}`, 'Remove game', async () => { await removeSystem(db, sys.id); onErased(); }, 'Delete game')}
          </div>
          {confirm === `sys:${sys.id}` && <p className="muted small">Deletes {sys.name} and every book in it from this device.</p>}
          {data.editions.filter((e) => e.systemId === sys.id).map((ed) => (
            <div key={ed.id} className="edition"><div className="muted">Edition {ed.name}</div>
              <ul className="plain">{data.sources.filter((s) => s.editionId === ed.id).sort((a, b) => a.published.localeCompare(b.published)).map((s) => (
                <li key={s.id} className="src-row">
                  <span className="src-text"><span>{srcLabel(s)}</span><span className="muted small">{s.kind}{s.isCore ? ' · core' : ''}{s.addon ? ` · ${s.addon.type === 'fan' ? 'fan-made' : 'official'} add-on${s.addon.name ? ` by ${s.addon.name}` : ''}` : ''} · {s.published} · {data.counts.get(s.id) ?? 0} entries</span></span>
                  {confirmRow(`src:${s.id}`, 'Remove', async () => { await removeSource(db, s.id); onChange(); })}
                </li>
              ))}</ul>
              {!!flags[ed.id]?.length && (
                <details className="dd">
                  <summary>{flags[ed.id].length} unit{flags[ed.id].length > 1 ? 's' : ''} / wargear printed differently in different books</summary>
                  <div className="ddbody">
                    <p className="small-text">The newest book’s version is shown. Tap one to compare and decide whether the data needs correcting.</p>
                    <ul className="plain">{flags[ed.id].map((f) => (
                      <li key={f.id} className="src-row">
                        <button className="link inline" onClick={() => onOpen(ed.id, 'e:' + f.id)}>{f.name} ›</button>
                        <span className="muted small">{f.shown} vs {f.others.join(', ')}</span>
                      </li>
                    ))}</ul>
                  </div>
                </details>
              )}
            </div>
          ))}
        </section>
      ))}
      {data.systems.length > 0 && <div className="import-top">{imp.latest()}{imp.chooser()}</div>}
    </div>
  );
}

// Optional books from the library file. Owner only while it's tried out.
function Addons({ sources, busy, add, remove }: { sources: Source[]; busy: boolean; add: (id: string) => void; remove: (id: string) => Promise<void> }) {
  const [, redraw] = useState(0);
  const [confirm, setConfirm] = useState<string>();
  const known = knownAddons(), chosen = chosenAddons();
  const installed = sources.filter((s) => s.addon);
  const rows = [...known.map((k) => ({ ...k, here: installed.some((s) => s.id === k.id) })),
    ...installed.filter((s) => !known.some((k) => k.id === s.id)).map((s) => ({ id: s.id, title: s.title, version: s.version, type: s.addon!.type, name: s.addon!.name, published: s.published, kb: 0, summary: 'imported from a file', here: true }))];
  return (
    <section className="addons">
      <h3>Add-ons</h3>
      <p className="muted small">Optional books in the library, such as fan-made armies. This device has only the ones you add; Get latest library keeps them up to date.</p>
      {!rows.length && <p className="muted small">No add-ons seen yet. Tap Get latest library to see what's offered.</p>}
      <ul className="plain">{rows.map((r) => (
        <li key={r.id} className="src-row">
          <span className="src-text"><span>{r.title}{r.version ? ` v${r.version}` : ''}</span>
            <span className="muted small">{r.type === 'fan' ? 'Fan-made' : 'Official'}{r.name ? ` by ${r.name}` : ''}{r.summary ? ` · ${r.summary}` : ''}{r.kb ? ` · ${r.kb >= 1024 ? `${(r.kb / 1024).toFixed(1)} MB` : `${r.kb} KB`}` : ''}{!r.here && chosen.has(r.id) ? ' · chosen, not imported yet' : ''}</span></span>
          {r.here
            ? (confirm === r.id
              ? <span className="btns"><button className="small-btn danger" onClick={async () => { await remove(r.id); setConfirm(undefined); redraw((n) => n + 1); }}>Remove</button><button className="small-btn" onClick={() => setConfirm(undefined)}>Keep</button></span>
              : <button className="small-btn" onClick={() => setConfirm(r.id)}>Remove</button>)
            : <button className="small-btn" disabled={busy} onClick={() => add(r.id)}>Add</button>}
        </li>
      ))}</ul>
    </section>
  );
}
