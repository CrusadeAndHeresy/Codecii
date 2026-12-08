// One-phone hosting: the opponent has no copy of the app, so the host adds their list here.
// It is read on this phone, matched to the host's library, and kept with the game (not in the host's saved armies).
import { useState } from 'react';
import { buildArmy, makeLookup, SURE, unitPoints, type Army, type Reading } from './army';
import { readArmyText } from './armyRead';
import type { Entity } from './model';
import type { EditionIndex } from './search';

export const armySummary = (a: Army) => `${a.name} · ${a.units.length} unit${a.units.length === 1 ? '' : 's'} · ${a.units.reduce((t, u) => t + unitPoints(u), 0)} pts`;

// Turn a reading of their list into an army matched to this phone's library.
export const buildOpponent = (reading: Reading, editionId: string, ents: Map<string, Entity>, index: EditionIndex, sourceName: string): Army => {
  if (!reading.units.length) throw new Error('No units found. Try pasting the text of their list or choosing a clearer screenshot.');
  const all = [...ents.values()];
  return buildArmy(reading, { editionId, units: all.filter((e) => e.type === 'unit'), look: makeLookup(all, [...index.rules.values()]) }, sourceName);
};

export default function OpponentList({ value, onChange, armies, editionId, ents, index }: {
  value?: Army; onChange: (a?: Army) => void; armies: Army[]; editionId: string; ents: Map<string, Entity>; index: EditionIndex;
}) {
  const [paste, setPaste] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean }>();

  const read = async (job: () => Promise<Reading>, sourceName: string) => {
    setBusy(true); setMsg(undefined);
    try {
      onChange(buildOpponent(await job(), editionId, ents, index, sourceName));
      setPaste(''); setMsg(undefined);
    } catch (e) {
      setMsg({ text: (e as Error).message || 'Could not read that.', bad: true });
    } finally { setBusy(false); }
  };

  if (value) {
    const missing = value.units.filter((u) => !u.entityId).length;
    const unsure = value.units.filter((u) => u.entityId && (u.matchScore ?? 0) < SURE).length;
    return (
      <>
        <div className="note">{armySummary(value)}</div>
        {missing > 0 && <div className="note">{missing} unit{missing === 1 ? ' isn’t' : 's aren’t'} in your library, so {missing === 1 ? 'it shows' : 'they show'} without rules.</div>}
        {unsure > 0 && <div className="note">{unsure} unit{unsure === 1 ? ' is' : 's are'} marked “Check match”. Compare {unsure === 1 ? 'it' : 'them'} with their list.</div>}
        <ul className="opp-units">
          {value.units.map((u) => {
            const e = u.entityId ? ents.get(u.entityId) : undefined;
            const flag = !e ? 'Not in library' : (u.matchScore ?? 0) < SURE ? 'Check match' : '';
            return (
              <li key={u.id}>
                <span className="opp-name">{e?.name ?? u.listName}{u.copies.length > 1 ? ` ×${u.copies.length}` : ''}
                  {e && e.name !== u.listName && <span className="muted small"> (list: {u.listName})</span>}
                  {flag && <span className="badge warn">{flag}</span>}</span>
                <span className="muted small">{unitPoints(u) > 0 ? `${unitPoints(u)} pts` : ''}</span>
                <button className="chip-x" aria-label={`Remove ${u.listName}`} title="Remove"
                  onClick={() => onChange({ ...value, units: value.units.filter((x) => x.id !== u.id) })}>×</button>
              </li>
            );
          })}
        </ul>
        <button className="small-btn wide" onClick={() => onChange(undefined)}>Change opponent’s list</button>
      </>
    );
  }

  return (
    <>
      {armies.length > 0 && (
        <label className="field">One of your saved armies
          <select value="" disabled={busy} onChange={(e) => onChange(armies.find((a) => a.id === e.target.value))}>
            <option value="">Choose…</option>
            {armies.map((a) => <option key={a.id} value={a.id}>{armySummary(a)}</option>)}
          </select>
        </label>
      )}
      <label className="field">Or paste their list
        <textarea className="paste" rows={4} placeholder="Paste the text of their list here" value={paste} onChange={(e) => setPaste(e.target.value)} />
      </label>
      <button className="small-btn wide" disabled={busy || !paste.trim()} onClick={() => void read(async () => readArmyText(paste), 'pasted text')}>Read pasted list</button>
      {msg && <div className={msg.bad ? 'error' : 'note'} role={msg.bad ? 'alert' : undefined}>{msg.text}</div>}
    </>
  );
}
