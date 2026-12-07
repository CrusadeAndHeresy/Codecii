// A full copy of what is stored on this device (books, rules, units, images and saved armies) as one file,
// so a lost or cleared browser store is not a lost library. Restoring puts everything back by id.
import type { LibraryDB } from './db';

export const BACKUP_FORMAT = 'codecii-backup/v1';
const TABLES = ['systems', 'editions', 'sources', 'rules', 'printings', 'amendments', 'entities', 'images', 'armies'] as const;
type Name = (typeof TABLES)[number];

export interface Backup { format: typeof BACKUP_FORMAT; at: string; tables: Record<Name, unknown[]> }

export async function makeBackup(db: LibraryDB): Promise<Backup> {
  const tables = {} as Record<Name, unknown[]>;
  for (const t of TABLES) tables[t] = await db.table(t).toArray();
  return { format: BACKUP_FORMAT, at: new Date().toISOString(), tables };
}

export function parseBackup(text: string): Backup {
  let data: unknown;
  try { data = JSON.parse(text); } catch { throw new Error('That file isn’t a Codecii backup (it isn’t valid JSON).'); }
  const b = data as Partial<Backup> | null;
  if (!b || b.format !== BACKUP_FORMAT || !b.tables) throw new Error('That file isn’t a Codecii backup. Use “Save a backup” to make one.');
  for (const t of TABLES) if (!Array.isArray(b.tables[t])) throw new Error(`The backup is missing its “${t}” section.`);
  return b as Backup;
}

// Everything in the file is written over anything with the same id; whatever else is on this device stays.
export async function restoreBackup(db: LibraryDB, text: string): Promise<Record<Name, number>> {
  const b = parseBackup(text);
  const counts = {} as Record<Name, number>;
  await db.transaction('rw', TABLES.map((t) => db.table(t)), async () => {
    for (const t of TABLES) { await db.table(t).bulkPut(b.tables[t]); counts[t] = b.tables[t].length; }
  });
  return counts;
}

export function downloadText(name: string, text: string, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

// Asks the browser not to clear this site's data when the phone is short on space (iOS may otherwise).
export const keepStorage = () => { try { void navigator.storage?.persist?.(); } catch { /* not supported */ } };
