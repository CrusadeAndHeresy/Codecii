// One-phone hosting: the opponent has no copy of the app, so the host adds their list here.
// It is read on this phone, matched to the host's library, and kept with the game (not in the host's saved armies).
import { useState } from 'react';
import { buildArmy, makeLookup, SURE, unitPoints, type Army, type Reading } from './army';
import { readArmyFiles, readArmyText } from './armyRead';
import type { Entity } from './model';
import type { EditionIndex } from './search';

export const armySummary = (a: Army) => `${a.name} · ${a.units.length} unit${a.units.length === 1 ? '' : 's'} · ${a.units.reduce((t, u) => t + unitPoints(u), 0)} pts`;

export default function OpponentList({ value, onChange, armies, editionId, ents, index }: {
  value?: Army; onChange: (a?: Army) => void; armies: Army[]; editionId: string; ents: Map<string, Entity>; index: EditionIndex;
}) {
  const [paste, setPaste] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean }>();

  const read = async (job: () => Promise<Reading>, sourceName: string) => {
    setBusy(true); setMsg(undefined);
    try {
      const reading = await job();
      if (!reading.units.length) throw new Error('No units found. Try pasting the text of their list or choosing a clearer screenshot.');
      const all = [...ents.values()];
      onChange(buildArmy(reading, { editionId, units: all.filter((e) => e.type === 'unit'), look: makeLookup(all, [...index.rules.values()]) }, sourceName));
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
        <button className="small-btn wide" onClick={() => onChange(undefined)}>Change opponent’s list</button>
      </>
    );
  }

  return (
    <>
      <p className="muted small">They don’t need the app. Add their list here, or leave it out.</p>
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
      <label className={`file-btn wide${busy ? ' disabled' : ''}`}>{busy ? 'Reading…' : 'Choose their PDF or screenshots'}
        <input type="file" multiple disabled={busy} accept="application/pdf,image/*,.txt,text/plain"
          onChange={(e) => {
            const f = Array.from(e.target.files ?? []); e.target.value = '';
            if (f.length) void read(() => readArmyFiles(f, (t) => setMsg({ text: t })), f[0].name);
          }} />
      </label>
      {msg && <div className={msg.bad ? 'error' : 'note'} role={msg.bad ? 'alert' : undefined}>{msg.text}</div>}
    </>
  );
}
