// @ts-nocheck
// Reading a whole book into Codecii, the same steps as the Add a book test model:
// 1 book sheet (every page's text in one read), 2 pages (picture + text each), 3 rework (failed pages again, anything the
// sheet names that the pages missed, weapons with modes joined, wargear linked to its entries, look-ups for the rest),
// 4 book check (the whole draft at once), 5 checks in code, 6 pictures drawn in house style.
// Progress is kept on this device per book, so Read carries on where it stopped.
import { baseReference, sheetPrompt, pagePrompt2, readJson, mergePages, codeChecks, checkPrompt, applyFixes, bookFile, pageList,
  coverage, pagesFor, mergeModes, reworkWargear, findPrompt, applyFound, rolesFromSlots, examplePrompt, dropExamples } from './codeciiParse2';
import { buildPictures } from './pictures';
import { buildTemplate } from './qmExport';

const ADDBOOK = () => `${import.meta.env.BASE_URL}addbook/`;

// The Quartermaster lists a book can be read against (the army it changes). Only Chris Curtis's Anathema Psykana
// template may be exported as a changed copy; the others are used to match names only.
export const BASES = [
  ['anathema-psykana', 'Anathema Psykana (template by Chris Curtis)'], ['battlefield-fortifications', 'Battlefield Fortifications'], ['blackshields', 'Blackshields'],
  ['cults-abominatio', 'Cults Abominatio'], ['daemons', 'Daemons'], ['divisio-assassinorum', 'Divisio Assassinorum'], ['imperialis-militia', 'Imperialis Militia'],
  ['legio-custodes', 'Legio Custodes'], ['legio-titanicus', 'Legio Titanicus'], ['loyalist-legiones-astartes', 'Loyalist Legiones Astartes'],
  ['mechanicum-taghmata', 'Mechanicum Taghmata'], ['orks', 'Orks'], ['questoris-familia', 'Questoris Familia'], ['shattered-legions', 'Shattered Legions'],
  ['skitarii-conclaves', 'Skitarii Conclaves'], ['solar-auxilia', 'Solar Auxilia'], ['traitor-legiones-astartes', 'Traitor Legiones Astartes'],
];
export async function loadBase(id) {
  if (!id || id === 'none') return { ref: { army: null, units: [], detachments: [], rules: [] }, refData: null };
  const refData = await (await fetch(`${ADDBOOK()}qm/${id}.json`)).json();
  return { ref: baseReference(refData.template), refData };
}

let icons = null, font = null;
async function houseArt() {
  icons ??= await (await fetch(`${ADDBOOK()}core-icons.json`)).json();
  if (font === null) {
    try {
      const b = new Uint8Array(await (await fetch(`${import.meta.env.BASE_URL}fonts/cinzel-latin-700-normal.woff2`)).arrayBuffer());
      let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
      font = `@font-face{font-family:Cinzel;font-weight:700;src:url(data:font/woff2;base64,${btoa(s)}) format('woff2')}`;
    } catch { font = ''; }
  }
  return { coreIcons: icons, fontCss: font };
}

const lines = (items) => { const rows = []; let y = null, row = []; for (const it of items) { const iy = Math.round(it.transform[5]); if (y !== null && Math.abs(iy - y) > 2) { rows.push(row.join(' ')); row = []; } y = iy; if (it.str.trim()) row.push(it.str.trim()); } if (row.length) rows.push(row.join(' ')); return rows.join('\n'); };
async function canvasOf(doc, n, px) {
  const p = await doc.getPage(n);
  const v1 = p.getViewport({ scale: 1 }), vp = p.getViewport({ scale: Math.min(px / Math.max(v1.width, v1.height), 4) });
  const c = document.createElement('canvas'); c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
  const ctx = c.getContext('2d', { alpha: false, willReadFrequently: true }); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  await p.render({ canvasContext: ctx, viewport: vp }).promise; p.cleanup(); return c;
}
async function jpeg(doc, n, px) {
  const c = await canvasOf(doc, n, px);
  const b = await new Promise((ok, no) => c.toBlob((x) => (x ? ok(x) : no(new Error('Could not draw the page.'))), 'image/jpeg', 0.85));
  c.width = c.height = 0; return b;
}

// Progress per book is kept in IndexedDB (a long book outgrows localStorage's few megabytes). Copies kept in localStorage
// by earlier versions are still read, and moved over on the next save.
const memKey = (id) => `codecii-read2:${id}`;
const idb = () => new Promise((ok, bad) => { const r = indexedDB.open('codecii-read', 1); r.onupgradeneeded = () => r.result.createObjectStore('progress'); r.onsuccess = () => ok(r.result); r.onerror = () => bad(r.error); });
const idbDo = async (mode, f) => { const db = await idb(); return new Promise((ok, bad) => { const tx = db.transaction('progress', mode), q = f(tx.objectStore('progress')); tx.oncomplete = () => { ok(q?.result); db.close(); }; tx.onerror = () => { bad(tx.error); db.close(); }; }); };
export async function loadProgress(id) {
  try { const v = await idbDo('readonly', (st) => st.get(memKey(id))); if (v) return v; } catch { /* no IndexedDB */ }
  try { return JSON.parse(localStorage.getItem(memKey(id)) || 'null') ?? { sheet: null, pages: {} }; } catch { return { sheet: null, pages: {} }; }
}
const saveProgress = (id, st, onFull) => {
  const v = JSON.parse(JSON.stringify(st));
  idbDo('readwrite', (s) => s.put(v, memKey(id))).then(() => { try { localStorage.removeItem(memKey(id)); } catch { /* */ } })
    .catch(() => { try { localStorage.setItem(memKey(id), JSON.stringify(v)); } catch { onFull?.(); } });
};
export async function forgetProgress(id) {
  try { localStorage.removeItem(memKey(id)); } catch { /* */ }
  try { await idbDo('readwrite', (s) => s.delete(memKey(id))); } catch { /* */ }
}

// meta: { system, edition, title, faction, kind, published, addon }
// ask(prompt, pictures[]) → reply text. on: { step(n, state), status(text), cells(list of marks) }
export async function readBook({ bookId, doc, meta: meta0, ref, refData, pagesSpec, ask, on, signal }) {
  let meta = meta0;
  const st = await loadProgress(bookId);
  let warned = false;
  const save = () => saveProgress(bookId, st, () => { if (!warned) { warned = true; on.status('Progress could not be kept on this device (storage is full). The read carries on, but stopping loses it.'); } });
  const total = doc.numPages;
  let texts = null;
  const pageTexts = async () => { if (!texts) { texts = []; for (let n = 1; n <= total; n++) { const p = await doc.getPage(n); texts.push({ n, text: lines((await p.getTextContent()).items) }); p.cleanup(); } } return texts; };

  // 1. book sheet
  if (!st.sheet) {
    on.step(1, 'now'); on.status('Reading the text of every page…');
    st.sheet = readJson(await ask(sheetPrompt({ ...meta, ref, pages: await pageTexts() }), []));
    if (meta.faction) st.sheet.army = meta.faction;
    save();
  }
  on.step(1, 'done');
  // the date and version printed in the book replace the PDF's own date
  meta = { ...meta };
  if (/^\d{4}-\d{2}-\d{2}$/.test(st.sheet.published ?? '')) meta.published = st.sheet.published;
  if (st.sheet.version && !meta.version) meta.version = st.sheet.version;

  // 2. pages
  on.step(2, 'now');
  const list = pageList(pagesSpec, total), icons = new Set((st.sheet.iconPages ?? []).map(Number));
  const named = !/^\s*(all)?\s*$/i.test(String(pagesSpec ?? ''));
  const marks = list.map((n) => (st.pages[n] && !st.pages[n].failed && !named ? 'f' : ''));
  on.cells([...marks]);
  // a read asked to look for missed entries adds to what the page had; if it fails, the page keeps what it had
  const readPage = async (n, focus) => {
    const prev = st.pages[n], good = prev && !prev.failed;
    try {
      const p = await doc.getPage(n);
      const t = lines((await p.getTextContent()).items); p.cleanup();
      const pic = await jpeg(doc, n, icons.has(n) ? 2400 : 2000);
      const r = readJson(await ask(pagePrompt2({ ...meta, sheet: st.sheet, ref, pdfPage: n, text: t, focus }), [pic]));
      const both = (k) => [...(prev?.[k] ?? []), ...(r[k] ?? [])];
      st.pages[n] = focus && good
        ? { ...prev, ...r, pdfPage: n, rules: both('rules'), entities: both('entities'), lists: both('lists'), amendments: both('amendments'), maps: both('maps'), examples: both('examples'), unreadable: both('unreadable'), roleKey: r.roleKey ?? prev.roleKey }
        : { ...r, pdfPage: n };
      save();
      const cur = st.pages[n];
      return (cur.rules?.length || cur.entities?.length || cur.lists?.length || cur.amendments?.length) ? 'f' : 'e';
    } catch (e) {
      if (signal.aborted) throw e;
      if (!(focus && good)) { st.pages[n] = { failed: String(e?.message || e), pdfPage: n }; save(); }
      return 'xf';
    }
  };
  for (let i = 0; i < list.length && !signal.aborted; i++) {
    const n = list[i];
    if (st.pages[n] && !st.pages[n].failed && !named) continue; // pages named one by one are always read again
    on.status(`Page ${n} (${i + 1} of ${list.length})${icons.has(n) ? ', with icons' : ''}`);
    marks[i] = 'now'; on.cells([...marks]);
    marks[i] = await readPage(n); on.cells([...marks]);
  }
  if (signal.aborted) { on.step(2, 'bad'); return null; }
  on.step(2, 'done');

  // 3. rework
  on.step(3, 'now');
  const fixed = [], whole = list.length === total;
  for (let round = 0; round < 2 && !signal.aborted; round++) {
    const again = list.filter((n) => st.pages[n]?.failed);
    if (!again.length) break;
    for (const n of again) {
      on.status(`Reading page ${n} again (it failed)…`);
      const mark = await readPage(n), at = list.indexOf(n);
      if (at >= 0) { marks[at] = mark; on.cells([...marks]); }
      if (mark !== 'xf') fixed.push(`Page ${n} read on a second try.`);
    }
  }
  if (whole && !signal.aborted) {
    const miss = coverage(mergePages(Object.values(st.pages).filter((p) => !p.failed), st.sheet), st.sheet);
    const byPage = new Map();
    // the page the sheet gives for an entry first, then pages whose text names it
    const sheetPage = (name) => { const e = [...(st.sheet.units ?? []), ...(st.sheet.detachments ?? []), ...(st.sheet.rules ?? [])].find((x) => (x?.name ?? x) === name); const n = Number(e?.pdfPage ?? e?.page); return n >= 1 && n <= total ? [n] : []; };
    for (const x of miss) for (const n of [...new Set([...sheetPage(x.name), ...pagesFor(x.name, await pageTexts())])].slice(0, 2)) byPage.set(n, [...(byPage.get(n) ?? []), x.name]);
    for (const [n, names] of [...byPage].slice(0, 8)) { if (signal.aborted) break; on.status(`Page ${n} again, for ${names.join(', ')}…`); await readPage(n, names); }
    const still = coverage(mergePages(Object.values(st.pages).filter((p) => !p.failed), st.sheet), st.sheet).map((x) => x.name);
    const found = miss.map((x) => x.name).filter((n) => !still.includes(n));
    if (found.length) fixed.push(`Found on a second read: ${found.join(', ')}.`);
    if (still.length) fixed.push(`Still not found after a second read: ${still.join(', ')}.`);
  }
  const got = Object.values(st.pages).filter((p) => !p.failed);
  let merged = mergePages(got, st.sheet);
  const known = (refData?.template?.Items ?? []).flatMap((it) => [it.Name, ...(it.Items ?? []).map((x) => x?.Name)]).filter(Boolean);
  if (merged.examples?.length) fixed.push(`Left out, as they only appear in worked examples: ${merged.examples.join(', ')}.`);
  // a core rulebook (or a book with no army): one more look for sample units and weapons that only explain rules
  if ((meta.kind === 'rulebook' || !st.sheet.army) && merged.entities.length && !signal.aborted) {
    try {
      on.status('Checking for sample units and weapons used only in examples…');
      const all = await pageTexts(), onPage = new Set(merged.entities.map((e) => String(e.page)));
      const pages = all.filter((p) => onPage.has(String(p.n)) || merged.entities.some((e) => pagesFor(e.name, [p]).length)).slice(0, 12);
      const ex = readJson(await ask(examplePrompt({ title: meta.title, entries: merged.entities.map((e) => ({ name: e.name, type: e.type, page: e.page })), pages }), []));
      const res = dropExamples(merged, ex.examples); merged = res.m;
      if (res.gone.length) fixed.push(`Left out, as they only appear in worked examples: ${res.gone.join(', ')}.`);
    } catch (e) { if (signal.aborted) throw e; fixed.push(`The check for example entries did not run: ${e?.message || e}`); }
  }
  const mm = mergeModes(merged); merged = mm.m;
  if (mm.merged.length) fixed.push(`One weapon with modes instead of one entry per mode: ${mm.merged.join('; ')}.`);
  let rw = reworkWargear(merged, known); merged = rw.m; fixed.push(...rw.fixes.map((f) => `Wargear linked: ${f}`));
  const lookFor = [...rw.unknown.keys(), ...mm.partial];
  if (lookFor.length && !signal.aborted) {
    try {
      on.status(`Looking up ${lookFor.length} item${lookFor.length === 1 ? '' : 's'} with no entry…`);
      const all = await pageTexts(), want = new Set();
      for (const n of lookFor) for (const pg of pagesFor(n.replace(/\s*\(only its .*$/, ''), all)) want.add(pg);
      const res = applyFound(merged, readJson(await ask(findPrompt({ ...meta, sheet: st.sheet, names: lookFor, pages: all.filter((p) => want.has(p.n)).slice(0, 6) }), [])));
      merged = res.m;
      if (res.added.length) fixed.push(`Entries added from their pages: ${res.added.join(', ')}.`);
      if (res.renamed.length) fixed.push(`Linked: ${res.renamed.join('; ')}.`);
      if (res.elsewhere.length) fixed.push(`Defined in the core rules or another book, so left to link there: ${res.elsewhere.join(', ')}.`);
      rw = reworkWargear(merged, known); merged = rw.m;
    } catch (e) { if (signal.aborted) throw e; fixed.push(`The look-up did not run: ${e?.message || e}`); }
  }
  on.step(3, signal.aborted ? 'bad' : 'done');
  if (signal.aborted) return null;

  // 4. book check, 5. checks in code
  let checks = codeChecks(merged, st.sheet, ref);
  on.step(4, 'now'); on.status('Checking the whole book…');
  try { merged = applyFixes(merged, readJson(await ask(checkPrompt({ title: meta.title, sheet: st.sheet, merged, checks }), []))); on.step(4, 'done'); }
  catch (e) { if (signal.aborted) throw e; on.step(4, 'bad'); merged.notes = [`The book check did not run: ${e?.message || e}`]; }
  merged = reworkWargear(merged, known).m;
  on.step(5, 'now'); checks = codeChecks(merged, st.sheet, ref); on.step(5, 'done');

  // 6. pictures
  on.step(6, 'now'); on.status('Drawing the pictures…');
  let pics;
  try {
    const art = await houseArt();
    pics = await buildPictures(merged, { army: merged.army || st.sheet.army || meta.faction, coreIcons: art.coreIcons, fontCss: art.fontCss, renderPage: (n) => canvasOf(doc, n, 4000) });
    on.step(6, 'done');
  } catch (e) { on.step(6, 'bad'); pics = { images: [], attach: new Map(), roles: [], notes: [`The pictures were not drawn: ${e?.message || e}`] }; }
  const slotRoles = rolesFromSlots(merged);
  checks = codeChecks(merged, st.sheet, ref); // roles may have been settled by their badges or the detachments
  merged.fixed = [...fixed, ...(pics.fixed ?? []).map((f) => (f.startsWith('Unit role:') ? f : `Slot chart: ${f}`)), ...slotRoles.map((f) => `Unit role: ${f}`)];
  const failed = Object.values(st.pages).filter((p) => p.failed).map((p) => `page ${p.pdfPage}: ${p.failed}`);
  return { file: bookFile(meta, merged, pics), merged, checks, fixed: merged.fixed, failed, pics, sheet: st.sheet, pagesRead: got.map((p) => p.pdfPage), whole, published: meta.published, version: meta.version };
}

// The Quartermaster file: a full copy of the base army with this book's units, lists and detachments added.
export function quartermasterFile({ refData, merged, sheet, title }) {
  return buildTemplate({ base: refData.template, borrowed: refData.borrowed, merged, sheet, title, credit: refData.credit });
}
