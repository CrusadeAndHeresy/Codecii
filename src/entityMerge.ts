// When more than one book prints the same unit or wargear, the newest book's version is the one shown.
// Books that print it identically are just listed as also printing it; books that print it differently are kept
// as variants, so nothing is lost and the difference can be reviewed.
import type { Entity, Source } from './model';
import { sortSourcesNewestFirst } from './sourceOrder';

export type EntityReading = Omit<Entity, 'variants' | 'alsoSourceIds'>;

// The parts of an entry that count as "printed differently". Page numbers, notes and aliases do not, and neither does
// how a book lays the entry out: one book may give a weapon a single profile line where another lists plain stats.
// Dash style and capitals are typography, not a different value.
const dash = (v: string) => v.trim().replace(/[\u2012-\u2015\u2212]/g, '-');
const stats = (st: { label: string; value: string }[]) => st.map((x) => [x.label, dash(x.value)]);
const lower = (xs: string[]) => xs.map((x) => x.toLowerCase());
const refs = (rs: { ruleId: string; value?: string }[]) => rs.map((r) => `${r.ruleId}|${r.value ?? ''}`).sort();
export function entityFingerprint(e: EntityReading): string {
  const lines = e.profiles?.length
    ? e.profiles.map((p) => ({ names: e.profiles!.length > 1 ? lower(p.names) : [], stats: stats(p.stats), rules: refs(p.rules), traits: refs(p.traits), gear: [...p.wargearIds].sort(), type: p.unitType ?? null, sub: [...p.subTypes].sort() }))
    : [{ names: [], stats: stats(e.stats), rules: refs(e.rules), traits: refs(e.traits), gear: [...e.wargearIds].sort(), type: e.unitType ?? null, sub: [...e.subTypes].sort() }];
  return JSON.stringify([lines, e.options ?? null, e.swaps ?? null, e.points ?? null, e.composition ?? null]);
}

// Every book's reading of this entry: the shown one, the books that print it the same, and the ones that differ.
export function readingsOf(e: Entity): EntityReading[] {
  const { alsoSourceIds, variants, ...base } = e;
  return [base, ...(alsoSourceIds ?? []).map((sourceId) => ({ ...base, sourceId })), ...(variants ?? [])];
}

// Picks the newest book's reading (the first one listed wins a tie) and sorts the rest into same / different.
export function combineReadings(readings: EntityReading[], sources: Map<string, Source>): Entity | undefined {
  const known = readings.filter((r) => sources.has(r.sourceId));
  const sorted = known.map((r, i) => ({ r, i })).sort((a, b) => sortSourcesNewestFirst(sources.get(a.r.sourceId)!, sources.get(b.r.sourceId)!) || a.i - b.i).map((x) => x.r);
  const win = sorted[0];
  if (!win) return;
  const fp = entityFingerprint(win);
  const also: string[] = [];
  const variants: EntityReading[] = [];
  for (const r of sorted.slice(1)) {
    if (r.sourceId === win.sourceId || also.includes(r.sourceId) || variants.some((v) => v.sourceId === r.sourceId)) continue;
    if (entityFingerprint(r) === fp) also.push(r.sourceId); else variants.push(r);
  }
  const out: Entity = { ...win };
  if (also.length) out.alsoSourceIds = also;
  if (variants.length) out.variants = variants;
  return out;
}
