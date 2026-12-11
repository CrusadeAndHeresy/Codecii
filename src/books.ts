// Owner tools for adding a book: load the PDF tools, keep the compressed book in private storage, record it, and ask
// Claude (through the codecii-parse function) to read pages. The database refuses all of this for anyone but the owner.
import { supabase } from './auth';

/* eslint-disable @typescript-eslint/no-explicit-any */
export const BUCKET = 'codecii-sources';
const base = () => `${import.meta.env.BASE_URL}vendor/`;

const loaded = new Map<string, Promise<void>>();
function loadScript(src: string): Promise<void> {
  let p = loaded.get(src);
  if (!p) {
    p = new Promise<void>((ok, no) => {
      const s = document.createElement('script');
      s.src = src; s.onload = () => ok();
      s.onerror = () => { loaded.delete(src); no(new Error('The PDF tools could not be loaded. Check the connection and try again.')); };
      document.head.appendChild(s);
    });
    loaded.set(src, p);
  }
  return p;
}

// pdf.js, pdf-lib and Tesseract, only when this screen needs them (cached after first use, like the list reader).
export async function pdfTools() {
  await Promise.all([loadScript(base() + 'pdf-3.11.174.min.js'), loadScript(base() + 'pdf-lib-1.17.1.min.js'), loadScript(base() + 'tesseract-7.0.0/tesseract.min.js')]);
  const w = window as any;
  w.pdfjsLib.GlobalWorkerOptions.workerSrc = base() + 'pdf-3.11.174.worker.min.js';
  const root = new URL('vendor/tesseract-7.0.0/', new URL(import.meta.env.BASE_URL, location.href)).href;
  return {
    pdfjsLib: w.pdfjsLib, PDFLib: w.PDFLib,
    createOcrWorker: (lang: string) => w.Tesseract.createWorker(lang, 1, { workerPath: root + 'worker.min.js', corePath: root + 'core', langPath: root + 'lang', workerBlobURL: false, gzip: true }),
  };
}

export interface SourceFile {
  id: string; storage_path: string; edition_id: string; system: string; edition: string; title: string; kind: string; published: string;
  addon: { type: string; name?: string } | null; original_name: string; original_bytes: number; compressed_bytes: number;
  page_count: number; native_pages: number; ocr_pages: number; settings: Record<string, unknown>;
  parse_status: 'waiting' | 'parsing' | 'parsed' | 'failed'; parsed_pages: number[]; result_path: string | null; parse_note: string | null;
  created_at: string; updated_at: string;
}

const fail = (what: string, e: { message?: string } | null) => { if (e) throw new Error(`${what}: ${e.message ?? 'unknown error'}`); };

export async function listBooks(): Promise<SourceFile[]> {
  const { data, error } = await supabase.from('cdc_source_files').select('*').order('created_at', { ascending: false });
  fail('Could not list the books', error);
  return (data ?? []) as SourceFile[];
}

// Puts the PDF in storage, then records it. Adding the same title again replaces the file and its record.
export async function saveBook(blob: Blob, row: Omit<SourceFile, 'id' | 'created_at' | 'updated_at' | 'parse_status' | 'parsed_pages' | 'result_path' | 'parse_note'>): Promise<SourceFile> {
  const up = await supabase.storage.from(BUCKET).upload(row.storage_path, blob, { contentType: 'application/pdf', upsert: true });
  fail('Could not upload the book', up.error);
  const { data, error } = await supabase.from('cdc_source_files')
    .upsert({ ...row, parse_status: 'waiting', parsed_pages: [], result_path: null, parse_note: null }, { onConflict: 'storage_path' }).select().single();
  fail('Uploaded, but could not record the book', error);
  return data as SourceFile;
}

export async function downloadBook(path: string): Promise<Blob> {
  const { data, error } = await supabase.storage.from(BUCKET).download(path);
  fail('Could not fetch the book', error);
  return data as Blob;
}

export async function saveResult(book: SourceFile, json: string, pages: number[], note: string, status: SourceFile['parse_status']) {
  const resultPath = book.storage_path.replace(/\.pdf$/i, '') + '.json';
  const up = await supabase.storage.from(BUCKET).upload(resultPath, new Blob([json], { type: 'application/json' }), { contentType: 'application/json', upsert: true });
  fail('Could not save the parse', up.error);
  const { data, error } = await supabase.from('cdc_source_files').update({ parse_status: status, parsed_pages: pages, result_path: resultPath, parse_note: note || null }).eq('id', book.id).select('id');
  fail('Saved the parse, but could not update the record', error);
  if (!data?.length) {
    await supabase.storage.from(BUCKET).remove([resultPath]);
    throw new Error('This book was removed while it was being parsed, so the parse was not kept.');
  }
}

export async function setStatus(id: string, parse_status: SourceFile['parse_status'], parse_note?: string) {
  await supabase.from('cdc_source_files').update({ parse_status, ...(parse_note !== undefined ? { parse_note } : {}) }).eq('id', id);
}

export async function removeBook(book: SourceFile) {
  await supabase.storage.from(BUCKET).remove([book.storage_path, ...(book.result_path ? [book.result_path] : [])]);
  const { error } = await supabase.from('cdc_source_files').delete().eq('id', book.id);
  fail('Could not remove the record', error);
}

// Is the Claude key in place on the server?
export async function parserReady(): Promise<{ ready: boolean; model?: string; message?: string }> {
  const { data, error } = await supabase.functions.invoke('codecii-parse', { body: { check: true } });
  if (error) return { ready: false, message: await errorText(error) };
  return data;
}

// A prompt, with page pictures or none, goes to Claude; the reply text comes back.
export async function askClaude(prompt: string, pictures: Blob | Blob[] = []): Promise<string> {
  const images = await Promise.all((Array.isArray(pictures) ? pictures : [pictures]).map(toBase64));
  const { data, error } = await supabase.functions.invoke('codecii-parse', { body: { prompt, images } });
  if (error) throw new Error(await errorText(error));
  if (!data?.text) throw new Error(data?.message || 'Claude sent back nothing.');
  return data.text as string;
}

async function errorText(error: any): Promise<string> {
  try { const body = await error?.context?.json?.(); if (body?.message) return body.message; } catch { /* not JSON */ }
  return error?.message || String(error);
}

function toBase64(b: Blob): Promise<string> {
  return new Promise((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).replace(/^data:[^,]*,/, ''));
    r.onerror = () => no(r.error);
    r.readAsDataURL(b);
  });
}
