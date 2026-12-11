import { useEffect, useRef, useState } from 'react';
import { compressSearchablePdf, MAX_DPI, probeBook } from './pdfCompressor';
import { bookFile, mergePages, pagePrompt, pageList, readReply } from './codeciiParse';
import { planImport } from './importer';
import { applyImport } from './store';
import { db } from './db';
import { downloadText } from './backup';
import { askClaude, downloadBook, listBooks, parserReady, pdfTools, removeBook, saveBook, saveResult, setStatus, type SourceFile } from './books';

// Owner only (the database refuses anyone else): set the limits, pick a book, compress it on this device so it stays
// searchable, keep it in private storage, then have Claude read it into Codecii's book format, page by page.
/* eslint-disable @typescript-eslint/no-explicit-any */
type Tools = Awaited<ReturnType<typeof pdfTools>>;
const mb = (b: number) => (b / 1048576).toFixed(b < 10485760 ? 2 : 1) + ' MB';
const slug = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'book';
const today = () => new Date().toLocaleDateString('en-CA');
const SECRETS = 'https://supabase.com/dashboard/project/fjgsdltxevbvvewkkvbl/functions/secrets';
// "LegaciesOfTheSilentSisterhood v1-compressed.pdf" → "Legacies Of The Silent Sisterhood"
export const titleFrom = (name: string) => name.replace(/\.pdf$/i, '').replace(/[-_ ]*(compressed|searchable|final|copy)\b/gi, '').replace(/[-_ ]+v\d+(\.\d+)*$/i, '')
  .replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();

const TEXT_MODES: Record<string, [string, string]> = {
  auto: ['Use the book’s text, read scans', 'Pages that already carry text keep it exactly. Pages that are only a picture (scans, photos) are read with text recognition so they can be searched and parsed. Best for most books.'],
  preserve: ['Use the book’s text only', 'Quicker. Pages that are only a picture get no text, so search misses them; the parse still sees the picture. Use for books you know have no scanned pages.'],
  'force-ocr': ['Read every page again', 'Slowest. Ignores the book’s own text and reads every page with text recognition. Use when copying text out of the PDF gives gibberish or jumbled words.'],
};

// A number box you can clear and retype; the value is only checked when you leave the box.
function NumberBox({ label, value, min, max, step = 1, onChange }: { label: string; value: number; min: number; max: number; step?: number; onChange: (n: number) => void }) {
  const [text, setText] = useState(String(value));
  useEffect(() => { setText(String(value)); }, [value]);
  const commit = () => { const n = Math.round(+text / step) * step; const v = Number.isFinite(n) && text.trim() ? Math.min(max, Math.max(min, n)) : value; setText(String(v)); onChange(v); };
  return <label>{label}<input type="number" inputMode="numeric" min={min} max={max} step={step} value={text}
    onChange={(e) => { setText(e.target.value); const n = +e.target.value; if (e.target.value.trim() && n >= min && n <= max) onChange(n); }}
    onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} /></label>;
}

export default function AddBook({ onBack, onLibraryChange }: { onBack: () => void; onLibraryChange: (editionId: string) => void }) {
  const [targetMB, setTarget] = useState(28);
  const [floor, setFloor] = useState(110);
  const [gray, setGray] = useState(false);
  const [textMode, setTextMode] = useState('auto');
  const [file, setFile] = useState<File>();
  const [probe, setProbe] = useState<any>();
  const [meta, setMeta] = useState({ system: 'Horus Heresy', edition: '3.0', title: '', faction: '', kind: 'supplement', published: today(), addon: '', addonName: '' });
  const [progress, setProgress] = useState<any>();
  const [strip, setStrip] = useState<string[]>([]);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const [books, setBooks] = useState<SourceFile[]>();
  const [parsing, setParsing] = useState<SourceFile>();
  const tools = useRef<Tools>();
  const ctrl = useRef<AbortController>();

  const getTools = async () => (tools.current ??= await pdfTools());
  const refresh = () => listBooks().then(setBooks).catch((e) => setMsg(e.message));
  useEffect(() => { void refresh(); }, []);

  const pick = async (f?: File) => {
    if (!f) return;
    setFile(f); setProbe(undefined); setMsg(''); setStrip([]); setProgress(undefined);
    setMeta((m) => ({ ...m, title: titleFrom(f.name) }));
    try { setBusy('Measuring a few pages…'); setProbe(await probeBook(f, { libs: await getTools() } as any)); }
    catch (e) { setMsg('Could not read this PDF: ' + (e as Error).message); }
    finally { setBusy(''); }
  };

  const dpi = probe ? probe.dpiFor(targetMB, gray) : 0;
  const other = probe ? probe.dpiFor(targetMB, !gray) : 0;
  const capped = !!probe && dpi >= MAX_DPI && other >= MAX_DPI;
  const low = !!probe && dpi < floor;

  const compress = async () => {
    if (!file || !probe) return;
    ctrl.current = new AbortController();
    setMsg(''); setStrip(Array(probe.totalPages).fill('')); setBusy('Compressing');
    let counts = { n: 0, s: 0 };
    try {
      let r: any = await compressSearchablePdf(file, { mode: 'auto', targetMB, dpi, quality: 0.68, grayscale: gray, textLayerMode: textMode, signal: ctrl.current.signal, libs: await getTools() }, {
        onProgress: (p: any) => {
          setProgress(p);
          const done = p.nativePages + p.ocrPages;
          if (done > counts.n + counts.s) { const kind = p.nativePages > counts.n ? 'n' : 's'; counts = { n: p.nativePages, s: p.ocrPages }; setStrip((s) => s.map((x, i) => (i === done - 1 ? kind : x))); }
        },
      });
      const st = r.stats;
      // a book that already fits and already has all its text is better left as printed than redrawn bigger
      if (st.ocrPages === 0 && st.originalBytes <= targetMB * 1048576 && st.compressedBytes >= st.originalBytes) r = { ...r, blob: file, keptOriginal: true, stats: { ...st, compressedBytes: st.originalBytes } };
      setBusy('Saving to Codecii…');
      const title = meta.title.trim() || titleFrom(file.name);
      const editionId = `${slug(meta.system)}@${slug(meta.edition)}`;
      const addon = meta.addon ? { type: meta.addon, name: meta.addonName.trim() || undefined } : null;
      const saved = await saveBook(r.blob, {
        storage_path: `${editionId}/${addon ? 'addons/' : ''}${slug(title)}.pdf`,
        edition_id: editionId, system: meta.system.trim(), edition: meta.edition.trim(), title, kind: meta.kind, published: meta.published || today(),
        addon, original_name: file.name, original_bytes: st.originalBytes, compressed_bytes: r.stats.compressedBytes, page_count: st.totalPages,
        native_pages: st.nativePages, ocr_pages: st.ocrPages, settings: { ...st.settings, keptOriginal: !!r.keptOriginal, faction: meta.faction.trim() || undefined },
      });
      setMsg(`${r.keptOriginal ? 'Kept the original (it already fits and has its own text)' : `${mb(st.originalBytes)} → ${mb(st.compressedBytes)} at ${dpi} DPI`}. Saved to Codecii.${st.overBudget ? ` Still over ${targetMB} MB: try black and white.` : ''}`);
      void refresh();
      setParsing({ ...saved, _blob: r.blob } as any);
    } catch (e) {
      setMsg((e as Error).name === 'AbortError' ? 'Cancelled. Nothing was kept.' : (e as Error).message);
    } finally { setBusy(''); ctrl.current = undefined; }
  };

  const remove = async (b: SourceFile) => {
    if (!window.confirm(`Remove ${b.title} and its parse from storage?`)) return;
    if (parsing?.id === b.id) setParsing(undefined);
    await removeBook(b).catch((e) => setMsg(e.message));
    void refresh();
  };

  const mode = TEXT_MODES[textMode];
  return (
    <div className="pad addbook">
      <button className="back" onClick={onBack}>‹ About</button>
      <h2>Add a book</h2>
      <p className="muted small">Only you see this. The book is compressed on this device, kept in Codecii's private storage, then read by Claude into a book file for you to check.</p>

      <section className="plan">
        <h3>Limits</h3>
        <div className="ab-grid">
          <NumberBox label="Largest file size (MB)" value={targetMB} min={1} max={50} onChange={setTarget} />
          <NumberBox label="Lowest readable DPI" value={floor} min={60} max={MAX_DPI} step={5} onChange={setFloor} />
        </div>
        <label className="ab-check"><input type="checkbox" checked={gray} onChange={(e) => setGray(e.target.checked)} /> Black and white</label>
        <label>Text in the PDF<select value={textMode} onChange={(e) => setTextMode(e.target.value)}>{Object.entries(TEXT_MODES).map(([k, [name]]) => <option key={k} value={k}>{name}</option>)}</select></label>
        <p className="muted small">{mode[1]}</p>
        <p className="muted small">The resolution is worked out from these, up to {MAX_DPI} DPI. Storage takes files up to 50 MB.</p>
      </section>

      <section className="plan">
        <h3>Book</h3>
        <label className="file-btn">{file ? `${file.name} · ${mb(file.size)}` : 'Choose a PDF'}<input type="file" accept="application/pdf,.pdf" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} /></label>
        <div className="ab-grid">
          <label>Game system<input value={meta.system} onChange={(e) => setMeta({ ...meta, system: e.target.value })} /></label>
          <label>Edition<input value={meta.edition} onChange={(e) => setMeta({ ...meta, edition: e.target.value })} /></label>
          <label className="ab-full">Title<input value={meta.title} onChange={(e) => setMeta({ ...meta, title: e.target.value })} /></label>
          <label className="ab-full">Army or faction<input value={meta.faction} placeholder="e.g. Sisters of Silence (empty for a mixed book)" onChange={(e) => setMeta({ ...meta, faction: e.target.value })} /></label>
          <label>Kind<select value={meta.kind} onChange={(e) => setMeta({ ...meta, kind: e.target.value })}>{['rulebook', 'supplement', 'download', 'faq', 'errata'].map((k) => <option key={k} value={k}>{k[0].toUpperCase() + k.slice(1)}</option>)}</select></label>
          <label>Published<input type="date" value={meta.published} onChange={(e) => setMeta({ ...meta, published: e.target.value })} /></label>
          <label>Add-on<select value={meta.addon} onChange={(e) => setMeta({ ...meta, addon: e.target.value })}><option value="">Not an add-on</option><option value="fan">Fan-made</option><option value="official">Official</option></select></label>
          {meta.addon && <label>Add-on author<input value={meta.addonName} onChange={(e) => setMeta({ ...meta, addonName: e.target.value })} /></label>}
        </div>
      </section>

      {file && (
        <section className="plan">
          <h3>Plan</h3>
          {probe ? <>
            <p className="ab-dpi">{dpi}<small> DPI</small> <span>about {mb(probe.sizeFor(dpi, gray))}</span></p>
            <p className="muted small">{probe.totalPages} pages, {gray ? 'black and white' : 'colour'}, limit {targetMB} MB.{' '}
              {capped
                ? `This book already fits at ${MAX_DPI} DPI, the most Codecii uses, so ${gray ? 'colour would make it bigger' : 'black and white would make it smaller'} (about ${mb(probe.sizeFor(dpi, !gray))}), not sharper.`
                : `${gray ? 'In colour' : 'In black and white'} it would be ${other} DPI.`}
              {probe.scanShare > 0 && ` Some pages look scanned; they are read at ${Math.max(150, dpi)} DPI first.`}</p>
            {low && <div className="note warnline">{dpi} DPI is below your lowest readable {floor} DPI. {!gray && other >= floor ? 'Turn on black and white' : `Raise the limit to about ${Math.ceil(targetMB * (floor / dpi) ** 2)} MB`}, or compress anyway.</div>}
          </> : <p className="muted small">{busy || 'Measuring…'}</p>}
          <div className="bgrid">
            <button className="primary" disabled={!probe || !!busy} onClick={() => void compress()}>{low ? 'Compress anyway' : 'Compress and save'}</button>
            {ctrl.current && <button className="small-btn" onClick={() => ctrl.current?.abort()}>Cancel</button>}
          </div>
          {strip.length > 0 && <div className="ab-strip">{strip.map((k, i) => <i key={i} className={`${k}${progress && !k && i === progress.page - 1 && busy ? ' now' : ''}`} />)}</div>}
          {busy && progress && <p className="muted small">{busy === 'Compressing' ? `Page ${progress.page} of ${progress.totalPages}: ${String(progress.status).toLowerCase()} · ${mb(progress.bytesSoFar)} so far` : busy}</p>}
        </section>
      )}
      {msg && <div className="note">{msg}</div>}

      {parsing && <Parse key={parsing.id} book={parsing} getTools={getTools} onDone={() => { void refresh(); }} onClose={() => setParsing(undefined)} onLibraryChange={onLibraryChange} />}

      <section>
        <h3>Books added</h3>
        {books?.length === 0 && <p className="muted small">None yet.</p>}
        {books?.map((b) => (
          <div className="ab-book" key={b.id}>
            <div><b>{b.title}</b><div className="muted small">{b.system} {b.edition}{b.addon ? ` · ${b.addon.type === 'fan' ? 'fan-made' : 'official'} add-on` : ''} · {b.page_count} pages · {mb(b.compressed_bytes)} · {b.parse_status === 'parsed' ? `parsed ${b.parsed_pages.length} pages` : b.parse_status}</div>
              {b.parse_note && <div className="muted small">{b.parse_note}</div>}</div>
            <div className="bgrid">
              <button className="small-btn" onClick={() => setParsing(b)}>{b.result_path ? 'Open' : 'Parse'}</button>
              <button className="small-btn danger" onClick={() => void remove(b)}>Remove</button>
            </div>
          </div>
        ))}
      </section>
    </div>
  );
}

function Parse({ book, getTools, onDone, onClose, onLibraryChange }: { book: SourceFile & { _blob?: Blob }; getTools: () => Promise<Tools>; onDone: () => void; onClose: () => void; onLibraryChange: (editionId: string) => void }) {
  const [ready, setReady] = useState<{ ready: boolean; model?: string; message?: string }>();
  const [pages, setPages] = useState('1-5');
  const [cells, setCells] = useState<string[]>([]);
  const [status, setStatusText] = useState('');
  const [report, setReport] = useState<Report>();
  const [running, setRunning] = useState(false);
  const [note, setNote] = useState('');
  const stop = useRef<AbortController>();
  const faction = (book.settings as any)?.faction as string | undefined;
  useEffect(() => { void parserReady().then(setReady); }, []);
  // a book parsed before: show its saved file straight away
  useEffect(() => {
    if (!book.result_path) return;
    void downloadBook(book.result_path).then(async (b) => setReport(summarise(JSON.parse(await b.text())))).catch(() => {});
  }, [book.result_path]);
  const count = pageList(pages, book.page_count).length;

  const run = async () => {
    stop.current = new AbortController(); setRunning(true); setNote('');
    const signal = stop.current.signal;
    setReport(undefined); setStatusText('Fetching the book…');
    const list = pageList(pages, book.page_count);
    setCells(list.map(() => ''));
    const got: any[] = [], failed: string[] = [];
    let doc: any;
    try {
      const { pdfjsLib } = await getTools();
      const blob = book._blob ?? await downloadBook(book.storage_path);
      doc = await pdfjsLib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()), isEvalSupported: false }).promise;
      await setStatus(book.id, 'parsing');
      const meta = { system: book.system, edition: book.edition, title: book.title, faction, kind: book.kind, isCore: book.kind === 'rulebook', published: book.published, addon: book.addon ?? undefined };
      for (let i = 0; i < list.length && !signal.aborted; i++) {
        const n = list[i];
        setStatusText(`Page ${n} (${i + 1} of ${list.length})`);
        let mark = 'x';
        try {
          const page = await doc.getPage(n);
          const text = lines((await page.getTextContent()).items), picture = await pagePicture(page);
          page.cleanup();
          const reply = readReply(await askClaude(pagePrompt({ ...meta, pdfPage: n, text }), picture));
          got.push({ ...reply, pdfPage: n });
          mark = reply.rules.length + reply.entities.length + reply.amendments.length ? 'f' : 'e';
        } catch (e) { failed.push(`page ${n}: ${(e as Error).message}`); }
        setCells((c) => c.map((x, j) => (j === i ? mark : x)));
        if (got.length) setReport(summarise(build(meta, got), failed));
      }
      if (got.length) {
        const withExtra = build(meta, got), final = summarise(withExtra, failed);
        setReport(final);
        await saveResult(book, JSON.stringify(final.file, null, 2), got.map((p) => p.pdfPage), `${final.counts}. ${final.check}`, 'parsed');
      } else await setStatus(book.id, 'failed', failed[0] ?? 'No pages read');
      setStatusText(`${signal.aborted ? 'Stopped' : 'Done'}: ${got.length} pages read${failed.length ? `, ${failed.length} failed` : ''}.${got.length ? ' Saved with the book.' : ''}`);
      onDone();
    } catch (e) {
      setStatusText((e as Error).message);
      await setStatus(book.id, 'failed', (e as Error).message).catch(() => {});
    } finally { doc?.destroy(); stop.current = undefined; setRunning(false); }
  };

  const addToDevice = async () => {
    if (!report) return;
    try {
      const plan = planImport(report.file);
      await applyImport(db, plan);
      setNote(`Added to this device as ${plan.source.title}. Find it under ${plan.system.name} · ${plan.edition.name} in Search and Library.`);
      onLibraryChange(plan.edition.id);
    } catch (e) { setNote((e as Error).message); }
  };
  const share = async () => {
    if (!report) return;
    const name = `${slug(book.title)}.json`, text = JSON.stringify(report.file, null, 2);
    const f = new File([text], name, { type: 'application/json' });
    try {
      if (navigator.canShare?.({ files: [f] })) { await navigator.share({ files: [f], title: book.title }); return; }
    } catch (e) { if ((e as Error).name === 'AbortError') return; }
    downloadText(name, text);
  };

  return (
    <section className="plan">
      <h3>Parse: {book.title}</h3>
      <p className="muted small">Each page goes to Claude as a picture with its text and comes back as rules, units, weapons and wargear. Rules get a summary in Claude's own words; the full text stays blank, as in the current book files. Each page uses API credits.{faction ? ` Army: ${faction}.` : ''}</p>
      {ready && !ready.ready && <div className="note warnline">{ready.message ?? 'The parser is not set up.'} <a href={SECRETS} target="_blank" rel="noreferrer">Open the Supabase secrets page</a> and add ANTHROPIC_API_KEY.</div>}
      <label>Pages (e.g. 1-5, 9 or all)<input value={pages} onChange={(e) => setPages(e.target.value)} /></label>
      <p className="muted small">{count} page{count === 1 ? '' : 's'} of {book.page_count}, one request each.{book.result_path ? ' Parsing again replaces the saved file.' : ' Start with a few to check the output.'}</p>
      <div className="bgrid">
        <button className="primary" disabled={!ready?.ready || running || !count} onClick={() => void run()}>Parse</button>
        {running ? <button className="small-btn" onClick={() => stop.current?.abort()}>Stop</button> : <button className="small-btn" onClick={onClose}>Close</button>}
      </div>
      {cells.length > 0 && <div className="ab-strip">{cells.map((k, i) => <i key={i} className={k} />)}</div>}
      {status && <p className="muted small">{status}</p>}
      {report && <>
        <p className="small"><b>{report.counts}.</b> <span className={report.ok ? 'ab-ok' : 'ab-bad'}>{report.check}</span></p>
        {report.issues.length > 0 && <ul className="ab-issues">{report.issues.map((x, i) => <li key={i}>{x}</li>)}</ul>}
        <div className="bgrid">
          <button className="small-btn" disabled={!report.ok || running} onClick={() => void addToDevice()}>Add to this device</button>
          <button className="small-btn" disabled={running} onClick={() => void share()}>Share file</button>
        </div>
        {note && <p className="muted small">{note}</p>}
        <p className="muted small">Only you see this book. Add to this device to check it in Search; nobody else gets it until it goes into the shared library.</p>
      </>}
    </section>
  );
}

const build = (meta: any, got: any[]) => {
  const merged = mergePages(got);
  return { ...bookFile(meta, merged), _extra: { duplicates: merged.duplicates, unreadable: merged.unreadable, checks: merged.checks } };
};
type Report = ReturnType<typeof summarise>;
export function summarise(withExtra: any, failed: string[] = []) {
  const { _extra, ...file } = withExtra;
  const plan = planImport(file);
  const by = (t: string) => (file.entities ?? []).filter((e: any) => e.type === t).length;
  const links = plan.warnings.filter((w) => /isn't in this file/.test(w.message));
  const other = plan.warnings.filter((w) => !links.includes(w));
  const e = plan.errors.length;
  return {
    file,
    counts: `${(file.rules ?? []).length} rules, ${by('unit')} units, ${by('weapon')} weapons, ${by('wargear')} wargear`,
    check: e ? `Codecii's importer found ${e} problem${e === 1 ? '' : 's'}` : `Codecii's importer accepts it`,
    ok: !e,
    issues: [
      ...plan.errors.map((x) => `Problem, ${x.path}: ${x.message}`),
      ...(_extra?.checks ?? []).map((c: string) => `Check: ${c}`),
      ...(_extra?.duplicates ?? []).map((d: string) => `Printed twice, differently: ${d}`),
      ...(_extra?.unreadable ?? []).map((u: string) => `Could not read, ${u}`),
      ...failed.map((f) => `Failed, ${f}`),
      ...other.map((x) => `Note, ${x.path}: ${x.message}`),
      ...(links.length ? [`${links.length} mentions of rules from other books. They link up once those books are on the device.`] : []),
    ].slice(0, 40),
  };
}

function lines(items: any[]) {
  const rows: string[] = [];
  let y: number | null = null, row: string[] = [];
  for (const it of items) { const iy = Math.round(it.transform[5]); if (y !== null && Math.abs(iy - y) > 2) { rows.push(row.join(' ')); row = []; } y = iy; if (it.str.trim()) row.push(it.str.trim()); }
  if (row.length) rows.push(row.join(' '));
  return rows.join('\n');
}

async function pagePicture(page: any): Promise<Blob> {
  const vp1 = page.getViewport({ scale: 1 });
  const vp = page.getViewport({ scale: Math.min(1600 / Math.max(vp1.width, vp1.height), 3) });
  const c = document.createElement('canvas'); c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
  const ctx = c.getContext('2d', { alpha: false })!; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: ctx, viewport: vp }).promise;
  const blob = await new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('Could not draw the page.'))), 'image/jpeg', 0.85));
  c.width = c.height = 0;
  return blob;
}
