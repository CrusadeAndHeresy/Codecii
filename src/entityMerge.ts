// When more than one book prints the same unit or wargear, the newest book's version is the one shown.
// Books that print it identically are just listed as also printing it; books that print it differently are kept
// as variants, so nothing is lost and the difference can be reviewed.
import type { Entity, Source } from './model';
import { sortSourcesNewestFirst } from './sourceOrder';

export type EntityReading = Omit<Entity, 'variants' | 'alsoSourceIds'>;

// The parts of an entry that count as "printed differently". Page numbers, notes and aliases do not.
export function entityFingerprint(e: EntityReading): string {
  return JSON.stringify([e.stats, e.profiles, e.rules, e.traits, e.wargearIds, e.unitType, e.subTypes, e.options, e.swaps, e.points, e.composition]);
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
