// Splits a mission's text into the parts a player looks for, keeping the book's order and every word of it.
export type SectionKind = 'overview' | 'armies' | 'setup' | 'length' | 'victory' | 'sectors' | 'objectives' | 'maps' | 'special';
export interface Section { kind: SectionKind; title: string; paras: string[] }

const TITLES: Record<SectionKind, string> = {
  overview: 'Overview', armies: 'Armies', setup: 'Setting up', length: 'Game length', victory: 'Victory conditions',
  sectors: 'Sectors', objectives: 'Objective markers', maps: 'Terrain and sectors', special: 'Mission special rules',
};

// `strip`: the heading only repeats the section title, so it is dropped from the text.
const HEADS: { re: RegExp; kind: SectionKind; strip: boolean }[] = [
  { re: /^(the )?armies\b/i, kind: 'armies', strip: true },
  { re: /^playing (this )?(legendary )?mission\b/i, kind: 'setup', strip: true },
  { re: /^game length\b/i, kind: 'length', strip: true },
  { re: /^victory conditions\b/i, kind: 'victory', strip: true },
  { re: /^((attacker|defender)['’]s )?(primary|secondary)( mission)? objectives?\b/i, kind: 'victory', strip: false },
  { re: /^the following mission objectives\b/i, kind: 'victory', strip: false },
  { re: /^sectors\b/i, kind: 'sectors', strip: true },
  { re: /^objective markers\b/i, kind: 'objectives', strip: true },
  { re: /^objectives\b/i, kind: 'objectives', strip: true },
  { re: /^deployment (&|and) sector maps\b/i, kind: 'maps', strip: true },
  { re: /^mission special rules\b/i, kind: 'special', strip: true },
];

// A heading is either a line of its own ("Game Length") or the start of a paragraph followed by a colon.
function headingOf(para: string) {
  const first = para.split('\n')[0].trim();
  const alone = first.length < 55 && !/[.;,]$/.test(first);
  for (const h of HEADS) {
    const m = h.re.exec(first);
    if (!m) continue;
    const rest = first.slice(m[0].length);
    if (!/^\s*:/.test(rest) && !(alone && /^\s*(:.*)?$/.test(rest))) continue;
    if (!h.strip) return { kind: h.kind, text: para };
    return { kind: h.kind, text: para.slice(para.indexOf(m[0]) + m[0].length).replace(/^\s*:?\s*/, '') };
  }
  return undefined;
}

export function missionSections(text: string): Section[] {
  let paras = text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  // Some books print a whole mission as one paragraph with the headings run into it.
  if (paras.length === 1) paras = paras[0].split(/(?<=\.)\s+(?=(?:Victory Conditions|Objectives|Objective Markers|Mission Special Rules):)/);
  const out: Section[] = [];
  let kind: SectionKind = 'overview';
  for (const p of paras) {
    const h = headingOf(p);
    if (h) kind = h.kind;
    const body = h ? h.text : p;
    let s = out.find((x) => x.kind === kind);
    if (!s) out.push((s = { kind, title: TITLES[kind], paras: [] }));
    if (body) s.paras.push(body);
  }
  return out;
}

// "Sector Domination (X)" and "No Quarter Mission Special Rule" are printed as "Sector Domination" and "No Quarter".
const bare = (name: string) => name.replace(/\s*\([^)]*\)\s*$/, '').replace(/\s+(Mission )?Special Rule$/i, '').trim();
const names = (text: string, name: string) => new RegExp(`(?<![\\w-])${bare(name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`, 'i').test(text);

// Which section each linked rule belongs under: the rule lists first, then wherever else it is named.
// Only these open in place; general core rules that are merely named in passing stay as chips.
const OPENS = /objective|mission special rule|mission pack/i;

export function placeRules<T extends { id: string; name: string; category?: string }>(sections: Section[], related: T[], mentions: T[]) {
  const rank = (s: Section) => (s.kind === 'special' ? 0 : s.kind === 'victory' ? 1 : s.kind === 'overview' ? 3 : 2);
  const ordered = [...sections].sort((a, b) => rank(a) - rank(b));
  const home = (r: T) => ordered.find((s) => names(s.paras.join('\n'), r.name))?.kind;
  const rows = new Map<SectionKind, T[]>(), chips = new Map<SectionKind, T[]>(), other: T[] = [], seen = new Set<string>();
  const add = (m: Map<SectionKind, T[]>, k: SectionKind, r: T) => m.set(k, [...(m.get(k) ?? []), r]);
  for (const r of related) {
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    add(rows, home(r) ?? 'special', r);
  }
  // the mission pack's own "Reserves Mission Special Rule" already covers a passing "Reserves"
  const key = (r: T) => bare(r.name).toLowerCase();
  const listed = new Set(related.map(key));
  const longer = mentions.filter((r) => / Mission Special Rule$/i.test(r.name)).map(key);
  for (const r of mentions) {
    if (seen.has(r.id) || listed.has(key(r)) || (longer.includes(key(r)) && !/ Mission Special Rule$/i.test(r.name))) continue;
    seen.add(r.id);
    const k = home(r);
    if (!k) other.push(r);
    else add((k === 'special' || k === 'victory') && OPENS.test(r.category ?? '') ? rows : chips, k, r);
  }
  const all = [...sections];
  if (rows.has('special') && !all.some((s) => s.kind === 'special')) all.push({ kind: 'special', title: TITLES.special, paras: [] });
  return { sections: all, rows, chips, other };
}
