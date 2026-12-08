// New Recruit and BattleScribe lists, read exactly: the roster file (.json from New Recruit, .ros/.rosz from
// either), and New Recruit's "copy as text" layout. Every unit, model and option is named in these, so nothing
// is guessed: units are units, models are models, and army settings (Allegiance, Rite of War) are left out.
import type { Reading, ReadUnit } from './army';

/* eslint-disable @typescript-eslint/no-explicit-any */
interface Sel { name: string; type?: string; number: number; pts: number; primary?: string; children: Sel[] }
interface Force { name: string; catalogue?: string; selections: Sel[]; forces: Force[] }

const ownPts = (costs: any[] | undefined) =>
  (costs ?? []).filter((c) => /^(pts?|points?|point\(s\))$/i.test(String(c.name ?? '').trim())).reduce((t, c) => t + (+c.value || 0), 0);
const total = (s: Sel): number => s.pts + s.children.reduce((t, c) => t + total(c), 0);

// ---------- Roster: one shape for the JSON and the XML ----------

function selFromJson(s: any): Sel {
  return {
    name: String(s.name ?? '').trim(), type: s.type, number: +s.number || 1, pts: ownPts(s.costs),
    primary: (s.categories ?? []).find((c: any) => c.primary === true || c.primary === 'true')?.name,
    children: (s.selections ?? []).map(selFromJson),
  };
}
function forceFromJson(f: any): Force {
  return { name: String(f.name ?? ''), catalogue: f.catalogueName, selections: (f.selections ?? []).map(selFromJson), forces: (f.forces ?? []).map(forceFromJson) };
}

// A small XML reader: elements, attributes and nesting are all a roster needs.
interface XNode { tag: string; attr: Record<string, string>; kids: XNode[] }
const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescape = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) =>
  e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e] ?? m);
export function parseXml(xml: string): XNode {
  const root: XNode = { tag: '#root', attr: {}, kids: [] };
  const stack = [root];
  const re = /<!\[CDATA\[[\s\S]*?\]\]>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<\/([\w:.-]+)\s*>|<([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    if (m[1]) { if (stack.length > 1) stack.pop(); continue; }
    if (!m[2]) continue;
    const attr: Record<string, string> = {};
    for (const a of m[3].matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attr[a[1]] = unescape(a[2] ?? a[3] ?? '');
    const node: XNode = { tag: m[2].replace(/^.*:/, ''), attr, kids: [] };
    stack[stack.length - 1].kids.push(node);
    if (!m[4]) stack.push(node);
  }
  return root;
}
const kids = (n: XNode | undefined, tag: string) => (n?.kids ?? []).filter((k) => k.tag === tag);
const kid = (n: XNode | undefined, tag: string) => n?.kids.find((k) => k.tag === tag);
function selFromXml(n: XNode): Sel {
  return {
    name: (n.attr.name ?? '').trim(), type: n.attr.type, number: +n.attr.number || 1,
    pts: ownPts(kids(kid(n, 'costs'), 'cost').map((c) => c.attr)),
    primary: kids(kid(n, 'categories'), 'category').find((c) => c.attr.primary === 'true')?.attr.name,
    children: kids(kid(n, 'selections'), 'selection').map(selFromXml),
  };
}
function forceFromXml(n: XNode): Force {
  return { name: n.attr.name ?? '', catalogue: n.attr.catalogueName, selections: kids(kid(n, 'selections'), 'selection').map(selFromXml), forces: kids(kid(n, 'forces'), 'force').map(forceFromXml) };
}
interface Roster { name: string; system?: string; total?: number; limit?: number; forces: Force[] }
export function rosterFromJson(d: any): Roster | null {
  const r = d?.roster ?? d;
  if (!r || !Array.isArray(r.forces)) return null;
  return { name: r.name, system: r.gameSystemName, total: ownPts(r.costs), limit: ownPts(r.costLimits) || undefined, forces: r.forces.map(forceFromJson) };
}
export function rosterFromXml(xml: string): Roster | null {
  const r = kids(parseXml(xml), 'roster')[0];
  if (!r) return null;
  return {
    name: r.attr.name, system: r.attr.gameSystemName, total: ownPts(kids(kid(r, 'costs'), 'cost').map((c) => c.attr)),
    limit: ownPts(kids(kid(r, 'costLimits'), 'costLimit').map((c) => c.attr)) || undefined,
    forces: kids(kid(r, 'forces'), 'force').map(forceFromXml),
  };
}

// ---------- Roster → reading ----------

// "Seeker: Bolt pistol, Kraken bolter" three times over (one with a Nuncio-vox, one with an Augury scanner) is one line:
// "Seeker: Bolt pistol, Kraken bolter, Nuncio-vox, Augury scanner"
function mergeModels(details: string[]): string[] {
  const out: string[] = [], at = new Map<string, number>();
  for (const d of details) {
    const m = /^([^:]{2,60}):\s*(.+)$/.exec(d);
    if (!m || /^prime advantage$/i.test(m[1])) { out.push(d); continue; }
    const i = at.get(m[1]);
    if (i === undefined) { at.set(m[1], out.length); out.push(d); continue; }
    const have = splitItems(out[i].slice(m[1].length + 1));
    for (const x of splitItems(m[2])) if (!have.includes(x)) have.push(x);
    out[i] = `${m[1]}: ${have.join(', ')}`;
  }
  return out;
}

// "Primary - Crusade Primary Detachment" → "Crusade Primary Detachment"
const forceLabel = (s: string) => s.replace(/^(primary|auxiliary|apex|allied)\s*-\s*/i, '').trim();
// "Recon - Reconnaissance Squad Only" is a slot in a demi-company: its role is the part before the dash
const slotLabel = (s?: string) => (s ?? '').split(/\s+-\s+/)[0].trim() || undefined;

// what a model carries: options with their count per model ("2× Graviton gun" on each of 3 Land Speeders)
function modelItems(m: Sel): string[] {
  const by = new Map<string, number>();
  for (const c of m.children) {
    const n = c.number / Math.max(1, m.number);
    by.set(c.name, (by.get(c.name) ?? 0) + n);
  }
  return [...by].map(([name, n]) => (n > 1 && Number.isInteger(n) ? `${n}× ${name}` : name));
}
// "Prime Unit" → "Paragon of Battle"; "Logistical Benefit" → "LB - Fast Attack" → "Logistical Benefit (Fast Attack)"
function primeAdvantage(s: Sel): string | undefined {
  const a = s.children[0];
  if (!a) return;
  const b = a.children[0];
  return b ? `${a.name} (${b.name.replace(/^LB\s*-\s*/i, '')})` : a.name;
}

function unitFromSel(s: Sel, slot: string | undefined, legion: string | undefined): ReadUnit {
  const models = s.children.filter((c) => c.type === 'model');
  const details: string[] = [];
  for (const c of s.children) {
    if (c.type === 'model') continue;
    if (/^prime unit$/i.test(c.name)) {
      details.push('Prime Unit');
      const adv = primeAdvantage(c);
      if (adv) details.push(`Prime Advantage: ${adv}`);
      continue;
    }
    details.push(c.children.length && !c.pts ? `${c.name} (${c.children.map((x) => x.name).join(', ')})` : c.name);
  }
  for (const m of models) {
    const items = modelItems(m);
    if (items.length) details.push(`${m.name}: ${items.join(', ')}`);
  }
  const n = models.reduce((t, m) => t + m.number, 0);
  return { slot, legion, name: s.name, models: n || 1, countSrc: n ? 'listed' : 'guessed', pts: total(s), details: mergeModels(details) };
}

export function readingFromRoster(r: Roster): Reading {
  const units: ReadUnit[] = [];
  const notes: string[] = [];
  const walk = (f: Force) => {
    for (const s of f.selections) {
      // a unit, or a single model taken on its own; options with no models (Allegiance, Rite of War) are army settings
      if (s.type === 'unit' || s.type === 'model' || s.children.some((c) => c.type === 'model')) {
        units.push(unitFromSel(s.type === 'model' && !s.children.some((c) => c.type === 'model') ? { ...s, pts: 0, children: [s] } : s,
          slotLabel(s.primary) ?? forceLabel(f.name), f.catalogue));
      } else if (/rite of war/i.test(s.name) && s.children[0]) notes.push(`Rite of War: ${s.children[0].name.replace(/^rite of war:\s*/i, '')}`);
    }
    f.forces.forEach(walk);
  };
  r.forces.forEach(walk);
  const sum = units.reduce((t, u) => t + (u.pts ?? 0), 0);
  if (r.total != null && sum !== r.total) notes.push(`Units add up to ${sum} points; the list says ${r.total}`);
  return { name: r.name || 'Imported list', system: r.system, units, check: { total: r.total ?? null, sum, notes } };
}

// ---------- New Recruit text ("copy as text") ----------

const PT = /\s*\[\s*(\d[\d,]*)\s*Point\(s\)\s*\]/i;
export const isNewRecruitText = (text: string) => /^#\s*\+\+.*\+\+/m.test(text) && /\[\s*\d[\d,]*\s*Point\(s\)/i.test(text);

// split on commas outside brackets: "Two lascannon (2x Lascannon), Heavy bolter"
function splitItems(s: string): string[] {
  const out: string[] = []; let depth = 0, cur = '';
  for (const ch of s) {
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
    if (ch === ',' && !depth) { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur);
  return out.map((x) => x.replace(new RegExp(PT.source, 'gi'), '').replace(/\s*\(default\)\s*$/i, ' (default)').trim()).filter(Boolean);
}
// "Prime Unit (Logistical Benefit (LB - Fast Attack))" → ["Prime Unit", "Prime Advantage: Logistical Benefit (Fast Attack)"]
function primeItems(item: string): string[] | null {
  const m = /^prime unit\s*(?:\((.*)\))?$/i.exec(item.trim());
  if (!m) return null;
  if (!m[1]) return ['Prime Unit'];
  const adv = m[1].replace(/\(\s*LB\s*-\s*/i, '(').trim();
  return ['Prime Unit', `Prime Advantage: ${adv}`];
}
const itemsOf = (s: string) => splitItems(s).flatMap((x) => primeItems(x) ?? [x]);

export function readNewRecruitText(text: string): Reading {
  const lines = text.replace(/\r/g, '').split('\n');
  const units: ReadUnit[] = [];
  let name = '', faction: string | undefined, listTotal: number | undefined;
  let force = '', slot: string | undefined, unit: ReadUnit | null = null, inSettings = false;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (!name) {
      // "Blackshields - Ashen Claws … - [1 Primary Detachment, 1500 Point(s), …]"
      const t = /^(.*?)\s*-\s*\[([^\]]*)\]\s*$/.exec(line);
      const head = t ? t[1] : line;
      const dash = head.indexOf(' - ');
      faction = dash > 0 ? head.slice(0, dash).trim() : undefined;
      name = (dash > 0 ? head.slice(dash + 3) : head).trim();
      const p = t && /(\d[\d,]*)\s*Point\(s\)/i.exec(t[2]);
      if (p) listTotal = +p[1].replace(/,/g, '');
      continue;
    }
    let m: RegExpExecArray | null;
    if ((m = /^#\s*\+\+\s*(.*?)\s*\+\+/.exec(line)) && !line.startsWith('##')) { force = forceLabel(m[1]); slot = undefined; unit = null; inSettings = /organi[sz]ation chart/i.test(m[1]); continue; }
    if ((m = /^##\s*(.*?)(?:\s*\[[^\]]*\])?\s*$/.exec(line))) { slot = slotLabel(m[1]); unit = null; inSettings = /^(allegiance|army configuration)$/i.test(m[1].trim()); continue; }
    if (inSettings) continue;
    const bullet = /^[•·▪●◦*-]\s*(.*)$/.exec(line);
    if (bullet && unit) {
      // "4x Seeker [18 Point(s)]: Bolt pistol, Kraken bolter"
      const bm = /^(\d+)\s*[x×]\s*(.*?)(?:\s*\[[^\]]*\])?\s*(?::\s*(.*))?$/i.exec(bullet[1]);
      if (bm) {
        unit.models += +bm[1]; unit.countSrc = 'listed';
        const items = itemsOf(bm[3] ?? '').map((x) => {
          const c = /^(\d+)\s*[x×]\s+(.+)$/i.exec(x);
          return c ? `${c[1]}× ${c[2]}` : x;
        });
        if (items.length) unit.details!.push(`${bm[2].trim()}: ${items.join(', ')}`);
      } else unit.details!.push(...itemsOf(bullet[1]));
      continue;
    }
    if (/^\s/.test(raw) && unit) { unit.details!.push(...itemsOf(line)); continue; }   // "  Prime Unit (…)" under a unit
    const um = /^(.*?)\s*\[\s*(\d[\d,]*)\s*Point\(s\)\s*\]\s*(?::\s*(.*))?$/i.exec(line);
    if (um && um[1]) {
      unit = { slot: slot ?? (force || undefined), legion: faction, name: um[1].trim(), models: 0, countSrc: 'guessed', pts: +um[2].replace(/,/g, ''), details: itemsOf(um[3] ?? '') };
      units.push(unit);
      continue;
    }
    if (unit && /:/.test(line)) unit.details!.push(...itemsOf(line.split(':').slice(1).join(':')));
  }
  for (const u of units) { if (!u.models) { u.models = 1; u.countSrc = 'guessed'; } u.details = mergeModels(u.details ?? []); }
  const sum = units.reduce((t, u) => t + (u.pts ?? 0), 0), notes: string[] = [];
  if (listTotal != null && sum !== listTotal) notes.push(`Units add up to ${sum} points; the list says ${listTotal}`);
  if (listTotal == null) notes.push('No army total found to check against');
  return { name: name || 'Imported list', system: 'Horus Heresy 3.0', units, check: { total: listTotal ?? null, sum, notes } };
}

// ---------- .rosz: a zip holding one .ros ----------

export async function unzipFirst(buf: ArrayBuffer): Promise<string> {
  const v = new DataView(buf), u8 = new Uint8Array(buf);
  // the central directory has the true sizes even when the local header leaves them out
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('This file is not a roster (.rosz) file.');
  const cd = v.getUint32(eocd + 16, true);
  if (v.getUint32(cd, true) !== 0x02014b50) throw new Error('This roster file is damaged.');
  const method = v.getUint16(cd + 10, true), csize = v.getUint32(cd + 20, true), local = v.getUint32(cd + 42, true);
  const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
  const data = u8.slice(start, start + csize);
  if (method === 0) return new TextDecoder().decode(data);
  if (method !== 8) throw new Error('This roster file is packed in a way the app cannot read.');
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new TextDecoder().decode(await new Response(stream).arrayBuffer());
}

// Any New Recruit / BattleScribe roster as text: JSON or XML. Null if it isn't one.
export function readRosterText(text: string): Reading | null {
  const t = text.trim();
  if (t.startsWith('{')) { try { const r = rosterFromJson(JSON.parse(t)); return r ? readingFromRoster(r) : null; } catch { return null; } }
  if (t.startsWith('<')) { const r = rosterFromXml(t); return r ? readingFromRoster(r) : null; }
  return null;
}
