// What this release asks of each device. Replaced, not added to, with every release: it describes the current state,
// so a phone that skipped releases is still told exactly what it is missing, worked out from what is on it.
import type { Source } from './model';

export const RELEASE = {
  version: '0.9.6',
  notes: [
    'Get latest library: one tap in Library & import downloads the newest books on any device. No more saving files.',
    'The library download is smaller: about 7 MB.',
    'Every map and slot chart is a clean drawing, sharp in dark mode. No photos left. Zone Mortalis has its deployment and sector maps.',
    'Host a game: all 32 missions, grouped as Pitched Battle, Zone Mortalis and Leviathan, each with its own deployment maps.',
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
    "Additional Rules: Arvus Lighter": '2026-12-10.5',
    "Additional Rules: Warsmith Dominus": '2026-12-10.5',
    "Age of Darkness Core Rulebook": '2026-12-10.5',
    "Age of Darkness Rulebook FAQ & Errata": '2026-12-10.5',
    "Core Mission Pack: Imperium at War": '2026-12-10.5',
    "Core Rulebook - Crusade Force Organisation Chart (p.284)": '2026-12-10.5',
    "Daemons of the Ruinstorm": '2026-12-10.5',
    "Journal Tactica: Battle for the Signus Cluster": '2026-12-10.5',
    "Journal Tactica: Mailed Fist": '2026-12-10.5',
    "Journal Tactica: Prospero Burns – The Judgement of Valdor": '2026-12-10.5',
    "Journal Tactica: The Battle for the Signus Cluster - Assault on Kol": '2026-12-10.5',
    "Journal Tactica: The Forges of Saturn": '2026-12-10.5',
    "Journal Tactica: The Isstvan V Dropsite Massacre - Part One": '2026-12-10.5',
    "Journal Tactica: The Steel Hand of Mars": '2026-12-10.5',
    "Journal Tactica: Zone Mortalis (scan pages)": '2026-12-10.5',
    "Journal Tactica: Zone Mortalis Errata": '2026-12-10.5',
    "Legacies of the Age of Darkness": '2026-12-10.5',
    "Legacies of the Age of Darkness - The Legiones Inductii (Version 1.0)": '2026-12-10.5',
    "Legacies of the Age of Darkness: The Imperialis Militia": '2026-12-10.5',
    "Legiones Astartes Generic Auxiliary Detachments": '2026-12-10.5',
    "Legiones Astartes Primary Detachments": '2026-12-10.5',
    "Legiones Astartes: Blackshields": '2026-12-10.5',
    "Liber Addenda": '2026-12-10.5',
    "Liber Astartes - Special Rules": '2026-12-10.5',
    "Liber Astartes 3.0 - Blood Angels (Loyalist Legion Rules)": '2026-12-10.5',
    "Liber Astartes 3.0 - Dark Angels (Loyalist Legion Rules)": '2026-12-10.5',
    "Liber Astartes 3.0 - Imperial Fists (Loyalist Legion Rules)": '2026-12-10.5',
    "Liber Astartes 3.0 - Iron Hands (Loyalist Legion Rules)": '2026-12-10.5',
    "Liber Astartes 3.0 - Raven Guard (Loyalist Legion Rules)": '2026-12-10.5',
    "Liber Astartes 3.0 - Salamanders (Loyalist Legion Rules)": '2026-12-10.5',
    "Liber Astartes 3.0 - Space Wolves (Loyalist Legion Rules)": '2026-12-10.5',
    "Liber Astartes 3.0 - Ultramarines (Loyalist Legion Rules)": '2026-12-10.5',
    "Liber Astartes 3.0 - White Scars (Loyalist Legion Rules)": '2026-12-10.5',
    "Liber Auxilia: Solar Auxilia Army Book": '2026-12-10.5',
    "Liber Custodes": '2026-12-10.5',
    "Liber Hereticus": '2026-12-10.5',
    "Liber Hereticus 3.0 - Death Guard (Traitor Legion Rules)": '2026-12-10.5',
    "Liber Hereticus 3.0 - Emperor's Children (Traitor Legion Rules)": '2026-12-10.5',
    "Liber Hereticus 3.0 - Iron Warriors (Traitor Legion Rules)": '2026-12-10.5',
    "Liber Hereticus 3.0 - Night Lords (Traitor Legion Rules)": '2026-12-10.5',
    "Liber Hereticus 3.0 - Sons of Horus (Traitor Legion Rules)": '2026-12-10.5',
    "Liber Hereticus 3.0 - Thousand Sons (Traitor Legion Rules)": '2026-12-10.5',
    "Liber Hereticus 3.0 - Word Bearers (Traitor Legion Rules)": '2026-12-10.5',
    "Liber Hereticus 3.0 - World Eaters (Traitor Legion Rules)": '2026-12-10.5',
    "Liber Mechanicum": '2026-12-10.5',
    "Liber Questoris": '2026-12-10.5',
    "The Shattered Legions": '2026-12-10.5',
    "Traitor Legions - Alpha Legion (Liber / Traitor Legion Rules, pp.292-303)": '2026-12-10.5',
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
