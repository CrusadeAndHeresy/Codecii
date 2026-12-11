// @ts-nocheck
// Same code as the published test model (codeciiParse.js): the page prompt, reading replies, merging pages into one book file.
// Codecii data parse: one page at a time, a page picture plus its text layer go to Claude, which returns that page's
// rules, units, weapons and wargear in the rules-library/v1 shape. The pages are then merged into one book file and
// checked with Codecii's own importer. The same prompt and merge are meant to run on the server in the real app.

export const CATEGORIES = ['Core Rule', 'Special Rule', 'Weapon Trait', 'Wargear', 'Model Type', 'Model Sub-Type', 'Primary Detachment',
  'Auxiliary Detachment', 'Apex Detachment', 'Rite of War', 'Mission', 'Mission Special Rule', 'Deployment Map', 'Psychic Power',
  'Warlord Trait', 'Reaction'];

export function pagePrompt({ system, edition, title, faction, pdfPage, text }) {
  return `You are reading one page of a tabletop wargame rulebook so its rules can go into Codecii, a private rules library app.
Book: "${title}" (${system} ${edition}). This is page ${pdfPage} of the PDF. The picture of the page is attached.
${faction ? `The book's army is "${faction}". Use exactly that as "faction" for every rule and entry that belongs to it; use another name only when the page clearly names a different army. Never use the book's title as a faction.` : 'Use the army name printed on the page as "faction", the same spelling every time. Never use the book\'s title as a faction.'}

Reply with ONLY one JSON object, no other words:
{"page":"<page number printed on the page, or \\"pdf ${pdfPage}\\" if none>","rules":[],"entities":[],"amendments":[],"unreadable":[]}
Use empty arrays when the page has no game rules (cover, contents, index, artwork, lore or story text).

rules: one object per rule, special rule, weapon trait, detachment, mission or deployment map:
 {"name": exactly as printed, "category": one of ${CATEGORIES.map((c) => `"${c}"`).join(', ')} (or the book's own heading if none fits),
  "section": for core rules, chapter > heading, "phase": if the rule names a phase,
  "parameters": [{"name":"X","kind":"number|roll|distance|text"}] only when the name has a value in brackets like (X),
  "summary": the rule's complete effect in your own words, keeping every number, condition, timing and exception; do not copy the book's sentences,
  "fullText": "", "faction": only if the rule belongs to one faction, "related": [other rules it names], "continued": true if it runs onto the next page or started on the last}

entities: one object per unit, weapon or piece of wargear:
 {"name": exactly as printed, "type": "unit"|"weapon"|"wargear"|"other", "faction", "unitType", "subTypes": [], "role": battlefield role or slot,
  "composition", "points": as printed, "stats": {label: value exactly as printed, in the printed order},
  "rules": [special rules as printed, with values, e.g. "Rending (4+)"], "traits": [], "wargear": [weapons and wargear it has],
  "options": [each option as one short line in your own words, with its points], "continued": true if it runs over a page}
 A unit with several profile lines uses "profiles": [{"names":[], "stats":{}, "rules":[], "unitType", "subTypes":[], "wargear":[]}] instead of one "stats".
 A weapon's stats keep the printed column names (for example R, FP, RS, AP, D); its special rules go in "rules".
 A weapon with several modes or parts gets one entry per profile, named "Weapon - Mode" (for example "Combi-Flamer - Bolter", "Plasma Pistol - Maximal"); never put a mode in brackets, because brackets mean a value such as (4+).
 A line in a weapons list that only gives a name and points, with no profile, is not an entry: leave it out.

amendments: only on FAQ or errata pages: {"rule", "type": "replace"|"insert"|"delete"|"clarification", "find", "text", "question"}.

Never invent a name or a number. If something cannot be read, leave it out and describe it in "unreadable".
Text found on the page follows. It may contain recognition errors: the picture is right when they disagree.
"""
${String(text || '').slice(0, 12000)}
"""`;
}

// Pulls the JSON object out of a reply, even if it came wrapped in a code fence or with words around it.
export function readReply(text) {
  const s = String(text);
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a < 0 || b <= a) throw new Error('The reply had no JSON in it.');
  const v = JSON.parse(s.slice(a, b + 1));
  return { page: v.page, rules: arr(v.rules), entities: arr(v.entities), amendments: arr(v.amendments), unreadable: arr(v.unreadable) };
}
const arr = (v) => (Array.isArray(v) ? v : []);
const norm = (s) => String(s ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[’'`]/g, '').replace(/\s+/g, ' ').trim();
const clean = (o) => Object.fromEntries(Object.entries(o).filter(([k, v]) => k !== 'continued' && v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && !v.length) && !(typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length)));
const union = (a = [], b = []) => [...new Set([...arr(a), ...arr(b)])];

// Merges the pages into one list each. A rule or unit split over two pages becomes one entry; the same name printed
// twice with different contents is kept twice and reported, so nothing is silently dropped.
export function mergePages(pages) {
  const rules = new Map(), entities = new Map(), amendments = [], unreadable = [], duplicates = [];
  for (const p of pages) {
    const page = p.page != null ? String(p.page) : String(p.pdfPage);
    for (const r of p.rules) {
      if (!r?.name) continue;
      const key = `${norm(r.name)}|${norm(r.faction)}`;
      const was = rules.get(key);
      if (!was) { rules.set(key, { ...r, page: r.page ?? page }); continue; }
      if (r.continued || was.continued) {
        rules.set(key, { ...was, ...clean(r), summary: [was.summary, r.summary].filter(Boolean).join(' '), related: union(was.related, r.related), page: was.page, continued: false });
      } else if (norm(r.summary) !== norm(was.summary)) duplicates.push(`${r.name} (pages ${was.page} and ${page})`);
    }
    for (const e of p.entities) {
      if (!e?.name || !e.type) continue;
      const key = `${norm(e.name)}|${e.type}|${norm(e.faction)}`;
      const was = entities.get(key);
      if (!was) { entities.set(key, { ...e, page: e.page ?? page }); continue; }
      entities.set(key, { ...was, ...clean(e), stats: { ...(was.stats ?? {}), ...(e.stats ?? {}) }, rules: union(was.rules, e.rules),
        wargear: union(was.wargear, e.wargear), options: union(was.options, e.options), page: was.page });
    }
    for (const a of p.amendments) if (a?.rule && a.type) amendments.push({ ...a, page: a.page ?? page });
    for (const u of p.unreadable) unreadable.push(`page ${page}: ${u}`);
  }
  // "Bolter (Primary)" would clash with "Bolter" in the importer, which reads brackets as a value: make it "Bolter - Primary"
  const ents = [...entities.values()].map((e) => {
    const m = /^(.*?)\s*\(([A-Za-z][A-Za-z '-]*)\)\s*$/.exec(e.name);
    return m && !/^[XYN]$/.test(m[2]) ? { ...e, name: `${m[1]} - ${m[2]}` } : e;
  });
  // profile lines named after a different unit usually mean a misread (or a slip in the book): flag them to check
  const checks = [];
  for (const e of ents) {
    if (e.type !== 'unit' || !Array.isArray(e.profiles)) continue;
    const own = new Set(String(e.name).toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 3 && !['cadre', 'squad', 'unit', 'covenant', 'retinue'].includes(w)));
    const odd = e.profiles.flatMap((p) => arr(p.names)).filter((n) => own.size && ![...own].some((w) => String(n).toLowerCase().includes(w)) && ![e.composition, ...arr(e.options)].some((t) => String(t ?? '').toLowerCase().includes(String(n).toLowerCase())));
    if (odd.length) checks.push(`${e.name} (page ${e.page}) has profile lines named ${odd.join(', ')}: check against the book.`);
  }
  return {
    rules: [...rules.values()].map((r) => clean({ ...r, fullText: undefined, parameters: arr(r.parameters).filter((x) => x?.name), related: arr(r.related) })),
    entities: ents.map((e) => clean({ ...e, rules: arr(e.rules) })).map((e) => ({ rules: [], ...e })),
    amendments, unreadable, duplicates, checks,
  };
}

export function bookFile(meta, merged) {
  const source = { title: meta.title, kind: meta.kind, isCore: meta.kind === 'rulebook' && !!meta.isCore, published: meta.published };
  if (meta.addon) source.addon = meta.addon;
  return { format: 'rules-library/v1', system: { name: meta.system }, edition: { name: meta.edition }, source,
    rules: merged.rules.map((r) => ({ extractedBy: 'claude', status: 'unverified', ...r })), amendments: merged.amendments, entities: merged.entities };
}

// "1-5, 8, 10-12" → [1,2,3,4,5,8,10,11,12], kept inside the book
export function pageList(spec, total) {
  if (!String(spec).trim() || /^all$/i.test(String(spec).trim())) return Array.from({ length: total }, (_, i) => i + 1);
  const out = new Set();
  for (const part of String(spec).split(',')) {
    const m = /^\s*(\d+)\s*(?:[-–]\s*(\d+))?\s*$/.exec(part);
    if (!m) continue;
    const a = +m[1], b = m[2] ? +m[2] : a;
    for (let i = Math.min(a, b); i <= Math.max(a, b); i++) if (i >= 1 && i <= total) out.add(i);
  }
  return [...out].sort((x, y) => x - y);
}
