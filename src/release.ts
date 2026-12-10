// What this release asks of each device. Replaced, not added to, with every release: it describes the current state,
// so a phone that skipped releases is still told exactly what it is missing, worked out from what is on it.
import type { Source } from './model';

export const RELEASE = {
  version: '0.9.5',
  notes: [
    'Maps and slot charts redrawn: clean, sharp in dark mode, and the library file is a third of the size. Zone Mortalis now has its deployment and sector maps.',
    'Host a game: missions from every book, grouped by type (Core, Imperium at War, Legendary, Clearance Protocol, Leviathan, Onslaught, Relic Hunt), each with its own deployment maps.',
    'Codecii now tells you when an update is out: tap Update now. It checks when you open the app and every 15 minutes.',
    'New Recruit and BattleScribe lists: upload the .json or .rosz file, or paste the copied text. Units come in exactly, with no extras.',
    'Praetor is no longer read as Praetorian Command Squad. Close names are offered, never picked for you.',
    'Remove any unit that isn’t a unit in one tap, on the Army and Game tabs.',
    '📌 Pin rules and units. The pin at the top left opens them from any screen.',
    'FAQ answers show on every rule they mention, and their text is searchable.',
    'Unit cards: stats, then weapons, then the unit’s rules in one dropdown.',
    'Host a game: one choice for how the opponent’s army gets in, and Choose or Roll for the mission.',
  ],
  // Books whose file was corrected: the revision a device needs. A copy with an older (or no) revision is flagged.
  books: {
    'Age of Darkness Core Rulebook': '2026-12-10.3',
    'Core Mission Pack: Imperium at War': '2026-12-10.3',
    'Core Rulebook - Crusade Force Organisation Chart (p.284)': '2026-12-10.2',
    'Journal Tactica: Mailed Fist': '2026-12-10.3',
    'Journal Tactica: The Isstvan V Dropsite Massacre - Part One': '2026-12-10.3',
    'Journal Tactica: The Steel Hand of Mars': '2026-12-10.3',
    'Legacies of the Age of Darkness': '2026-12-08',
    'Liber Astartes - Special Rules': '2026-12-08',
    'Liber Astartes 3.0 - Blood Angels (Loyalist Legion Rules)': '2026-12-09.2',
    'Liber Astartes 3.0 - Dark Angels (Loyalist Legion Rules)': '2026-12-09.2',
    'Liber Astartes 3.0 - Imperial Fists (Loyalist Legion Rules)': '2026-12-09.2',
    'Liber Astartes 3.0 - Iron Hands (Loyalist Legion Rules)': '2026-12-09.2',
    'Liber Astartes 3.0 - Raven Guard (Loyalist Legion Rules)': '2026-12-09.2',
    'Liber Astartes 3.0 - Salamanders (Loyalist Legion Rules)': '2026-12-09.2',
    'Liber Astartes 3.0 - Space Wolves (Loyalist Legion Rules)': '2026-12-09.2',
    'Liber Astartes 3.0 - Ultramarines (Loyalist Legion Rules)': '2026-12-09.2',
    'Liber Astartes 3.0 - White Scars (Loyalist Legion Rules)': '2026-12-09.2',
    'Liber Hereticus': '2026-12-08',
    "Liber Hereticus 3.0 - Emperor's Children (Traitor Legion Rules)": '2026-12-09.2',
    'Liber Hereticus 3.0 - Iron Warriors (Traitor Legion Rules)': '2026-12-09.2',
    'Liber Hereticus 3.0 - Night Lords (Traitor Legion Rules)': '2026-12-09.2',
    'Liber Hereticus 3.0 - Sons of Horus (Traitor Legion Rules)': '2026-12-08',
    'Liber Hereticus 3.0 - World Eaters (Traitor Legion Rules)': '2026-12-08',
    'The Forges of Saturn': '2026-12-10.3',
    'Traitor Legions - Alpha Legion (Liber / Traitor Legion Rules, pp.292-303)': '2026-12-09.2',
    'Journal Tactica: Zone Mortalis (scan pages)': '2026-12-10.3',
  } as Record<string, string>,
};

// Matched on the book's title (its version is kept apart), ignoring case and punctuation.
const key = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// The books on this device that are older than this release needs.
export function staleBooks(sources: Source[]): Source[] {
  const need = new Map(Object.entries(RELEASE.books).map(([t, r]) => [key(t), r]));
  return sources.filter((s) => { const r = need.get(key(s.title)); return !!r && (s.revision ?? '') < r; })
    .sort((a, b) => a.title.localeCompare(b.title));
}
