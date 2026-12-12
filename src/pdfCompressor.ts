// @ts-nocheck
// Same code as the published test model (pdfCompressor.js). Plain JS kept as is so both stay identical.
// Searchable PDF compressor. Runs on the device, in the browser: nothing is sent anywhere while it works.
// Each page is drawn to a canvas with pdf.js and saved as a JPEG sized to fit the target, then the page's words are
// laid over it as invisible text (text rendering mode 3, "Tr 3") so the result can still be searched and copied.
// Pages that already carry text keep that text; pages that are only a picture (scans) are read with Tesseract.
//
// compressSearchablePdf(file, options, callbacks) → { blob, fileName, stats }
//   options:  mode 'auto' | 'manual', targetMB (28), dpi (120), quality (0.68), grayscale (false),
//             textLayerMode 'auto' | 'preserve' | 'force-ocr', ocrLang ('eng'), signal (AbortSignal),
//             libs: { pdfjsLib, PDFLib, createOcrWorker(lang) }   (the host loads these, so they load only when needed)
//   callbacks: onProgress({ page, totalPages, pct, status, bytesSoFar, nativePages, ocrPages })
//   stats:    { originalBytes, compressedBytes, totalPages, nativePages, ocrPages, overBudget, settings }

export const MIN_NATIVE_TEXT_CHARS = 10;      // fewer characters than this on a page = treat it as a scan
export const MAX_CANVAS_PIXELS = 4_200_000;   // keeps phones from running out of memory on big pages
export const OCR_DPI = 150;                   // scans are read at this resolution at least, then scaled down to save
const MIN_QUALITY = 0.4;
const MIN_SCALE = 0.5;                        // auto mode never shrinks a page below half the chosen resolution
const PAGE_FLOOR = 25_000;                    // the smallest share of the budget a page is given, in bytes
const RESERVE = 0.96;                         // keeps 4% of the target for the PDF structure and text layers

const abortError = () => new DOMException('Compression was cancelled.', 'AbortError');
const check = (signal) => { if (signal?.aborted) throw abortError(); };

// WinAnsi fallback for the standard Helvetica font: anything it cannot encode is swapped or dropped, so one odd
// character never stops a page. The text is invisible, so only searching and copying depend on it.
const SWAPS = { 'ﬁ': 'fi', 'ﬂ': 'fl', 'ﬀ': 'ff', 'ﬃ': 'ffi', 'ﬄ': 'ffl', ' ': ' ', '‐': '-',
  '‑': '-', '‒': '-', '−': '-', '′': "'", '″': '"', ' ': ' ', ' ': ' ', ' ': ' ', ' ': ' ', ' ': ' ' };
export function sanitizeForFont(text, font, cache = new Map()) {
  let out = '';
  for (const ch of String(text).normalize('NFC')) {
    if (ch < ' ') continue;
    let v = cache.get(ch);
    if (v === undefined) {
      v = SWAPS[ch] ?? ch;
      try { font.encodeText(v); } catch {
        const plain = ch.normalize('NFD').replace(/[̀-ͯ]/g, '');
        try { font.encodeText(plain); v = plain; } catch { v = ''; }
      }
      cache.set(ch, v);
    }
    out += v;
  }
  return out.replace(/\s+/g, ' ').trim();
}

// Text a page already has, as runs placed in PDF space (origin bottom left).
function nativeRuns(content, viewport, Util) {
  const runs = [];
  for (const item of content.items) {
    if (!item.str || !item.str.trim()) continue;
    const tx = Util.transform(viewport.transform, item.transform);
    const size = Math.hypot(tx[2], tx[3]);
    if (!(size > 0.5)) continue;
    const angle = -Math.atan2(tx[1], tx[0]);
    runs.push({ text: item.str, x: tx[4], y: viewport.height - tx[5], w: item.width * viewport.scale, size, angle });
  }
  return runs;
}

// Words read from a scan, placed in PDF space. bbox is in canvas pixels.
function ocrRuns(blocks, sx, sy, pageHeight) {
  const runs = [];
  for (const b of blocks ?? []) for (const p of b.paragraphs ?? []) for (const l of p.lines ?? []) for (const w of l.words ?? []) {
    const text = (w.text ?? '').trim();
    if (!text || (w.confidence ?? 100) < 20) continue;
    const { x0, y0, x1, y1 } = w.bbox;
    const h = (y1 - y0) / sy;
    if (!(h > 0.5)) continue;
    runs.push({ text, x: x0 / sx, y: pageHeight - y1 / sy, w: (x1 - x0) / sx, size: h, angle: 0 });
  }
  return runs;
}

// One invisible text object per page. Each run is stretched to the width it covers on the picture, so a
// search highlight lands on the right words.
export function embedTextLayer(page, font, runs, PDFLib, cache) {
  const { beginText, endText, setFontAndSize, setTextRenderingMode, setTextMatrix, showText, TextRenderingMode } = PDFLib;
  const ops = [];
  for (const r of runs) {
    const text = sanitizeForFont(r.text, font, cache);
    if (!text) continue;
    const natural = font.widthOfTextAtSize(text, r.size);
    const stretch = r.w > 0 && natural > 0 ? Math.min(Math.max(r.w / natural, 0.05), 20) : 1;
    const c = Math.cos(r.angle), s = Math.sin(r.angle);
    ops.push(setFontAndSize(key(page, font), r.size), setTextMatrix(c * stretch, s * stretch, -s, c, r.x, r.y), showText(font.encodeText(text)));
  }
  if (ops.length) page.pushOperators(beginText(), setTextRenderingMode(TextRenderingMode.Invisible), ...ops, endText());
  return ops.length / 3;
}
const keys = new WeakMap();
function key(page, font) {
  let k = keys.get(page);
  if (!k) { k = page.node.newFontDictionary(font.name, font.ref); keys.set(page, k); }
  return k;
}

const newCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.floor(w)); c.height = Math.max(1, Math.floor(h)); return c; };
const free = (c) => { if (c) { c.width = 0; c.height = 0; } };

async function renderPage(page, width, height, dpi, readBack = false) {
  let scale = dpi / 72;
  if (width * height * scale * scale > MAX_CANVAS_PIXELS) scale = Math.sqrt(MAX_CANVAS_PIXELS / (width * height));
  const viewport = page.getViewport({ scale });
  const canvas = newCanvas(viewport.width, viewport.height);
  // readBack: the pixels will be read (black and white), so the browser keeps them on the CPU side
  const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: readBack });
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport }).promise;
  return canvas;
}

function scaled(src, f) {
  const c = newCanvas(src.width * f, src.height * f);
  const ctx = c.getContext('2d', { alpha: false });
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

function toGray(canvas) {
  const ctx = canvas.getContext('2d');
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) { const y = (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8; d[i] = d[i + 1] = d[i + 2] = y; }
  ctx.putImageData(img, 0, 0);
}

const jpeg = (canvas, q) => new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('This browser could not save a page as JPEG.'))), 'image/jpeg', q));

// Saves the page as a JPEG no bigger than its share of the target: lower quality first, then lower resolution.
// In manual mode it saves once, at the chosen quality.
export async function encodeToBudget(canvas, budget, { mode, quality }) {
  let q = quality, f = 1, blob = await jpeg(canvas, q), tries = 0;
  while (mode === 'auto' && blob.size > budget && tries++ < 10) {
    if (q > MIN_QUALITY + 0.001) q = Math.max(MIN_QUALITY, q - 0.1);
    else if (f > MIN_SCALE + 0.001) f = Math.max(MIN_SCALE, f * 0.85);
    else break;
    if (f < 1) {
      const small = scaled(canvas, f);
      blob = await jpeg(small, q);
      free(small);
    } else blob = await jpeg(canvas, q);
  }
  return { bytes: new Uint8Array(await blob.arrayBuffer()), quality: q, scale: f };
}

// Works out the resolution from the boundaries, so the DPI is never set by hand. A few pages spread through the book
// are drawn at a test resolution and saved as JPEG, in colour and in black and white, to learn how many bytes a pixel
// costs in this book. dpiFor() then turns a size limit into the highest resolution that fits it.
export const MAX_DPI = 200;                   // more than this adds size without helping anyone read the page
export const PROBE_DPI = 100;
export async function probeBook(file, { libs, samples = 4, quality = 0.68, signal } = {}) {
  const { pdfjsLib } = libs;
  const doc = await pdfjsLib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise;
  try {
    const n = doc.numPages;
    const picks = [...new Set(Array.from({ length: Math.min(samples, n) }, (_, i) => 1 + Math.round((i * (n - 1)) / Math.max(1, Math.min(samples, n) - 1))))];
    let area = 0, scanPages = 0;
    const per = { colour: 0, gray: 0 };
    for (const p of picks) {
      check(signal);
      const page = await doc.getPage(p);
      const vp = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      if (content.items.reduce((t, i) => t + (i.str ? i.str.replace(/\s/g, '').length : 0), 0) < MIN_NATIVE_TEXT_CHARS) scanPages++;
      area += vp.width * vp.height;
      const canvas = await renderPage(page, vp.width, vp.height, PROBE_DPI, true);
      const px = canvas.width * canvas.height;
      per.colour += (await jpeg(canvas, quality)).size / px;
      toGray(canvas);
      per.gray += (await jpeg(canvas, quality)).size / px;
      free(canvas); page.cleanup();
    }
    area /= picks.length; // average page area in points², from the sampled pages (close enough for books with one page size)
    // the date the PDF says it was made (YYYY-MM-DD), read here so the file isn't opened again for it
    let made = null;
    try { const info = (await doc.getMetadata())?.info ?? {}; const d = /^D:(\d{4})(\d{2})(\d{2})/.exec(info.CreationDate || info.ModDate || ''); if (d) made = `${d[1]}-${d[2]}-${d[3]}`; } catch { /* none */ }
    const bpp = { colour: per.colour / picks.length, gray: per.gray / picks.length };
    return {
      totalPages: n, sampled: picks, scanShare: scanPages / picks.length, bytesPerPixel: bpp, pageArea: area, made,
      // JPEG gets a little cheaper per pixel as resolution rises, so this errs on the low side; the per-page budget check catches the rest
      dpiFor(targetMB, grayscale) {
        const perPage = (targetMB * 1048576 * RESERVE) / n;
        const px = perPage / (grayscale ? bpp.gray : bpp.colour);
        const dpi = 72 * Math.sqrt(px / area);
        const cap = 72 * Math.sqrt(MAX_CANVAS_PIXELS / area);
        return Math.max(40, Math.floor(Math.min(dpi, MAX_DPI, cap) / 5) * 5);
      },
      // roughly how big the file comes out at a resolution (bytes); used to show what black and white saves
      sizeFor(dpi, grayscale) {
        return n * (grayscale ? bpp.gray : bpp.colour) * area * (dpi / 72) ** 2 / RESERVE;
      },
    };
  } finally { doc.destroy(); }
}

export async function compressSearchablePdf(file, options = {}, callbacks = {}) {
  const o = { mode: 'auto', targetMB: 28, dpi: 120, quality: 0.68, grayscale: false, textLayerMode: 'auto', ocrLang: 'eng', ...options };
  const { pdfjsLib, PDFLib, createOcrWorker } = o.libs ?? {};
  if (!pdfjsLib || !PDFLib) throw new Error('The PDF tools have not loaded.');
  const { signal } = o;
  const say = (x) => callbacks.onProgress?.(x);
  const target = o.targetMB * 1024 * 1024;

  check(signal);
  const src = await pdfjsLib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise;
  const totalPages = src.numPages;
  const out = await PDFLib.PDFDocument.create();
  const font = await out.embedFont(PDFLib.StandardFonts.Helvetica);
  const cache = new Map();
  let ocr = null, bytesSoFar = 0, nativePages = 0, ocrPages = 0, lowest = { quality: o.quality, scale: 1 };
  const progress = (page, status) => say({ page, totalPages, pct: Math.round(((page - 1) / totalPages) * 100), status, bytesSoFar, nativePages, ocrPages });

  try {
    for (let n = 1; n <= totalPages; n++) {
      check(signal);
      progress(n, 'Reading the page');
      const page = await src.getPage(n);
      const vp = page.getViewport({ scale: 1 });
      const W = vp.width, H = vp.height;

      let runs = null;
      if (o.textLayerMode !== 'force-ocr') {
        const content = await page.getTextContent();
        const chars = content.items.reduce((t, i) => t + (i.str ? i.str.replace(/\s/g, '').length : 0), 0);
        if (chars >= MIN_NATIVE_TEXT_CHARS || o.textLayerMode === 'preserve') runs = nativeRuns(content, vp, pdfjsLib.Util);
      }
      const isScan = runs === null;

      progress(n, isScan ? 'Drawing the scan' : 'Drawing the page');
      let canvas = await renderPage(page, W, H, isScan ? Math.max(o.dpi, OCR_DPI) : o.dpi, !!o.grayscale);
      check(signal);

      if (isScan) {
        if (!createOcrWorker) throw new Error('Text recognition is not available here.');
        progress(n, ocr ? 'Reading the scan' : 'Preparing text recognition');
        ocr ??= await createOcrWorker(o.ocrLang);
        progress(n, 'Reading the scan');
        const { data } = await ocr.recognize(canvas, {}, { blocks: true, text: false });
        check(signal);
        runs = ocrRuns(data.blocks, canvas.width / W, canvas.height / H, H);
        ocrPages++;
        // read at the higher resolution, saved at the chosen one
        const f = (o.dpi / 72) * W / canvas.width;
        if (f < 0.999) { const small = scaled(canvas, f); free(canvas); canvas = small; }
      } else nativePages++;

      if (o.grayscale) toGray(canvas);
      progress(n, 'Saving the page');
      const share = o.mode === 'auto' ? Math.max(PAGE_FLOOR, (target * RESERVE - bytesSoFar) / (totalPages - n + 1)) : Infinity;
      const enc = await encodeToBudget(canvas, share, o);
      free(canvas);
      page.cleanup();
      if (enc.quality < lowest.quality || enc.scale < lowest.scale) lowest = { quality: Math.min(lowest.quality, enc.quality), scale: Math.min(lowest.scale, enc.scale) };

      const img = await out.embedJpg(enc.bytes);
      const p = out.addPage([W, H]);
      p.drawImage(img, { x: 0, y: 0, width: W, height: H });
      embedTextLayer(p, font, runs, PDFLib, cache);
      bytesSoFar += enc.bytes.byteLength;
    }
  } finally {
    if (ocr) await ocr.terminate().catch(() => {});
    src.destroy();
  }

  check(signal);
  say({ page: totalPages, totalPages, pct: 99, status: 'Putting the PDF together', bytesSoFar, nativePages, ocrPages });
  out.setProducer('Codecii');
  out.setCreator('Codecii PDF compressor');
  const bytes = await out.save({ useObjectStreams: true });
  const blob = new Blob([bytes], { type: 'application/pdf' });
  const stem = String(file.name || 'book').replace(/\.pdf$/i, '');
  say({ page: totalPages, totalPages, pct: 100, status: 'Done', bytesSoFar: bytes.byteLength, nativePages, ocrPages });
  return {
    blob, fileName: `${stem}-searchable.pdf`,
    stats: {
      originalBytes: file.size, compressedBytes: bytes.byteLength, totalPages, nativePages, ocrPages,
      overBudget: o.mode === 'auto' && bytes.byteLength > target,
      settings: { mode: o.mode, targetMB: o.targetMB, dpi: o.dpi, quality: o.quality, grayscale: o.grayscale, textLayerMode: o.textLayerMode, lowestQuality: +lowest.quality.toFixed(2), lowestScale: +lowest.scale.toFixed(2) },
    },
  };
}
