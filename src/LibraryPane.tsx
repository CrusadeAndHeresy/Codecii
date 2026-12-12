import { useEffect, useState } from 'react';
import { db } from './db';
import type { Edition, GameSystem, Source } from './model';
import { csvToImport, FORMAT, planImport, type ImportFile, type ImportPlan } from './importer';
import { BUNDLE_FORMAT, combine, libraryFile, unpack, withdrawnIn, type Picked } from './bundle';
import { applyImport, listPrintedDifferently, removeSource, removeSystem, removeWithdrawn } from './store';
import { keepStorage } from './backup';
import { srcLabel } from './common';
import { supabase } from './auth';
import { chosenAddons, knownAddons, pickFromLibrary, setAddonChosen } from './addons';

// The shared library lives in a private bucket that only people let into Codecii can read.
export const LATEST = { bucket: 'codecii-library', file: 'codecii-library.json' };

// size: the book's file in KB, and its pictures' share, so an oversized book shows before it goes into a library file
type Staged = { name: string; plan?: ImportPlan; file?: ImportFile; exists: boolean; error?: string; kb?: number; picKb?: number; also?: string };
const kb = (chars: number) => Math.round(chars / 1024);

// File picking and review for imports; the chooser button can be placed anywhere, the review list goes once.
function useImport(onDone: (editionId: string) => void, onChange?: () => void) {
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
      const text = await data.text();
      // books the library has withdrawn come off this device first
      const gone = await removeWithdrawn(db, withdrawnIn(JSON.parse(text)));
      await read([new File([text], 'Latest library')], (p) => pickFromLibrary(p, { allowAddons: true, only }));
      if (gone.length) { setResult(`Removed from this device, as the library has withdrawn ${gone.length === 1 ? 'it' : 'them'} for now: ${gone.join(', ')}.`); onChange?.(); }
    } catch {
      setResult('Couldn’t get the latest library. Check you’re signed in and online, then try again.');
    } finally { setReading(false); }
  };
  // Add on an add-on's row: fetch the library, take just that book and import it straight away (no review step).
  const [adding, setAdding] = useState<{ id: string; note: string }>();
  const addOne = async (id: string) => {
    setResult(undefined);
    if (typeof navigator !== 'undefined' && !navigator.onLine) { setAdding({ id, note: 'You’re offline. Adding needs a connection.' }); return; }
    setAdding({ id, note: 'Fetching the library…' });
    try {
      const { data, error } = await supabase.storage.from(LATEST.bucket).download(LATEST.file);
      if (error || !data) throw error ?? new Error('no file');
      const [one] = pickFromLibrary(unpack(JSON.parse(await data.text()), 'Latest library'), { allowAddons: true, only: id });
      if (!one) throw new Error('The library no longer has this add-on.');
      setAdding({ id, note: 'Adding…' });
      const plan = planImport(one.file);
      if (plan.errors.length) throw new Error(`The book has ${plan.errors.length} problem${plan.errors.length === 1 ? '' : 's'}; it wasn’t added.`);
      await applyImport(db, plan);
      keepStorage();
      setAdding(undefined);
      setResult(`Added ${plan.source.title}.`);
      onDone(plan.edition.id);
    } catch (e) {
      setAdding({ id, note: `Couldn’t add it: ${(e as Error).message || 'check you’re signed in and online.'}` });
    }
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
          <div className="bgrid" style={{ marginTop: 12 }}>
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
  return { chooser, latest, review, getLatest, addOne, adding, busy: busy || reading || !!adding && !adding.note.startsWith('Couldn') && !adding.note.startsWith('You’re') };
}

export function LibraryPane({ onChange, version, onDone, onErased, onOpen }: { onChange: () => void; version: number; onDone: (editionId: string) => void; onErased: () => void; onOpen: (editionId: string, nav: string) => void }) {
  const imp = useImport(onDone, onChange);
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
  const row = (s: Source) => (
    <li key={s.id} className="src-row">
      <span className="src-text"><span>{srcLabel(s)}</span><span className="muted small">{s.addon ? `${s.addon.type === 'fan' ? 'Fan-made' : 'Official'} add-on${s.addon.name ? ` by ${s.addon.name}` : ''}` : `${s.kind}${s.isCore ? ' · core' : ''}`} · {s.published} · {data.counts.get(s.id) ?? 0} entries</span></span>
      {confirmRow(`src:${s.id}`, 'Remove', async () => { if (s.addon) setAddonChosen(s.id, false); await removeSource(db, s.id); onChange(); })}
    </li>
  );
  const addAddon = (id: string) => { setAddonChosen(id, true); void imp.addOne(id); };
  return (
    <div className="pad">
      <h2>Library</h2>
      {!data.systems.length && <p className="muted">Nothing here yet. Choose one or more rules files (JSON or CSV). Each file replaces only its own source.</p>}
      <div className="import-top">{imp.latest()}{imp.chooser()}</div>
      {imp.review}
      {!data.systems.length && <AddonRows editionId={null} sources={[]} busy={imp.busy} adding={imp.adding} add={addAddon} />}
      {data.systems.map((sys) => {
        const eds = data.editions.filter((e) => e.systemId === sys.id && data.sources.some((s) => s.editionId === e.id)).sort((a, b) => b.name.localeCompare(a.name, undefined, { numeric: true }));
        const n = data.sources.filter((s) => eds.some((e) => e.id === s.editionId)).length;
        return (
          <details key={sys.id} className="lib-sys" open>
            <summary><span className="lib-name">{sys.name}</span><span className="muted small">{eds.length} edition{eds.length === 1 ? '' : 's'} · {n} book{n === 1 ? '' : 's'}</span></summary>
            {eds.map((ed, i) => {
              const books = data.sources.filter((s) => s.editionId === ed.id);
              const core = books.filter((s) => !s.addon).sort((a, b) => Number(b.isCore) - Number(a.isCore) || a.published.localeCompare(b.published));
              const addons = books.filter((s) => s.addon);
              return (
                <details key={ed.id} className="lib-ed" open={i === 0}>
                  <summary><span>Edition {ed.name}</span><span className="muted small">{core.length} book{core.length === 1 ? '' : 's'}{addons.length ? ` · ${addons.length} add-on${addons.length === 1 ? '' : 's'}` : ''}</span></summary>
                  <details className="lib-group">
                    <summary><span>Core and official books</span><span className="muted small">{core.length}</span></summary>
                    {!core.length && <p className="muted small">None on this device.</p>}
                    <ul className="plain">{core.map((s) => row(s))}</ul>
                  </details>
                  <details className="lib-group" open>
                    <summary><span>Add-ons</span><span className="muted small">{addons.length ? `${addons.length} on this device` : ''}</span></summary>
                    <AddonRows editionId={ed.id} sources={addons} busy={imp.busy} adding={imp.adding} add={addAddon} row={row} />
                  </details>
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
                </details>
              );
            })}
            <div className="src-row lib-remove">
              <span className="muted small">{confirm === `sys:${sys.id}` ? `Deletes ${sys.name} and every book in it from this device.` : ''}</span>
              {confirmRow(`sys:${sys.id}`, 'Remove game', async () => { await removeSystem(db, sys.id); onErased(); }, 'Delete game')}
            </div>
          </details>
        );
      })}
      {data.systems.length > 0 && <div className="import-top">{imp.latest()}{imp.chooser()}</div>}
    </div>
  );
}

// An edition's add-ons: the ones on this device, then the ones the library offers that this device hasn't added.
function AddonRows({ editionId, sources, busy, adding, add, row }: { editionId: string | null; sources: Source[]; busy: boolean; adding?: { id: string; note: string }; add: (id: string) => void; row?: (s: Source) => JSX.Element }) {
  const chosen = chosenAddons();
  const offered = knownAddons().filter((k) => (editionId ? k.id.startsWith(`${editionId}/`) : true) && !sources.some((s) => s.id === k.id));
  if (!editionId && !offered.length) return null;
  return (
    <>
      {!sources.length && !offered.length && <p className="muted small">None yet. Optional books such as fan-made armies show here after Get latest library.</p>}
      <ul className="plain">
        {row && sources.map((s) => row(s))}
        {offered.map((k) => (
          <li key={k.id} className="src-row">
            <span className="src-text"><span>{k.title}{k.version ? ` v${k.version}` : ''}</span>
              <span className="muted small">{k.type === 'fan' ? 'Fan-made' : 'Official'}{k.name ? ` by ${k.name}` : ''}{k.summary ? ` · ${k.summary}` : ''}{k.kb ? ` · ${k.kb >= 1024 ? `${(k.kb / 1024).toFixed(1)} MB` : `${k.kb} KB`}` : ''}{chosen.has(k.id) && adding?.id !== k.id ? ' · chosen, not added yet' : ' · not on this device'}</span>
              {adding?.id === k.id && <span className="small addon-note">{adding.note}</span>}</span>
            <button className="small-btn" disabled={busy} onClick={() => add(k.id)}>{adding?.id === k.id && !/^Couldn|^You’re/.test(adding.note) ? 'Adding…' : 'Add'}</button>
          </li>
        ))}
      </ul>
    </>
  );
}
