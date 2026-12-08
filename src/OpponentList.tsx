// Host a game: how the opponent's army gets in. One choice, and only that choice's controls show:
//   their phone  — they scan the host's game code in Codecii, and their army comes across by itself;
//   saved        — one of the armies already on this phone;
//   upload       — read their list here (New Recruit file, PDF, screenshots or pasted text).
// A list read or picked here is matched to this phone's library and kept with the game, not in the saved armies.
import { useRef, useState } from 'react';
import { buildArmy, makeLookup, SURE, unitPoints, type Army, type Reading } from './army';
import { readArmyFiles, readArmyText } from './armyRead';
import type { Entity } from './model';
import type { EditionIndex } from './search';

export type OppMode = 'phone' | 'saved' | 'upload';

export const armySummary = (a: Army) => `${a.name} · ${a.units.length} unit${a.units.length === 1 ? '' : 's'} · ${a.units.reduce((t, u) => t + unitPoints(u), 0)} pts`;

// Turn a reading of their list into an army matched to this phone's library.
export const buildOpponent = (reading: Reading, editionId: string, ents: Map<string, Entity>, index: EditionIndex, sourceName: string): Army => {
  if (!reading.units.length) throw new Error('No units found. Try pasting the text of their list or choosing a clearer screenshot.');
  const all = [...ents.values()];
  return buildArmy(reading, { editionId, units: all.filter((e) => e.type === 'unit'), look: makeLookup(all, [...index.rules.values()]) }, sourceName);
};

const CHOICES: { mode: OppMode; title: string; sub: string }[] = [
  { mode: 'phone', title: 'On their phone', sub: 'They open Codecii and scan your game code. Their army comes across by itself.' },
  { mode: 'saved', title: 'One of your saved armies', sub: 'An army already on this phone.' },
  { mode: 'upload', title: 'Upload or paste their list', sub: 'New Recruit file, PDF, screenshots or copied text. Read on this phone.' },
];

export default function OpponentList({ mode, setMode, value, onChange, armies, editionId, ents, index }: {
  mode: OppMode; setMode: (m: OppMode) => void; value?: Army; onChange: (a?: Army) => void;
  armies: Army[]; editionId: string; ents: Map<string, Entity>; index: EditionIndex;
}) {
  const [paste, setPaste] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean }>();
  const file = useRef<HTMLInputElement>(null);

  const read = async (job: () => Promise<Reading>, sourceName: string) => {
    setBusy(true); setMsg(undefined);
    try {
      onChange(buildOpponent(await job(), editionId, ents, index, sourceName));
      setPaste('');
    } catch (e) {
      setMsg({ text: (e as Error).message || 'Could not read that.', bad: true });
    } finally { setBusy(false); }
  };
  const choose = (m: OppMode) => { setMode(m); setMsg(undefined); if (m !== mode) onChange(undefined); };

  return (
    <>
      <div className="opp-choices" role="radiogroup" aria-label="Opponent’s army">
        {CHOICES.map((c) => (
          <button key={c.mode} role="radio" aria-checked={mode === c.mode} className={`opp-choice${mode === c.mode ? ' on' : ''}`} onClick={() => choose(c.mode)}>
            <span className="oc-title">{c.title}</span>
            <span className="oc-sub">{c.sub}</span>
          </button>
        ))}
      </div>

      {mode !== 'phone' && (value ? <Loaded value={value} onChange={onChange} ents={ents} /> : (
        <div className="opp-body">
          {mode === 'saved' && (armies.length ? (
            <label className="field">Their army
              <select value="" disabled={busy} onChange={(e) => onChange(armies.find((a) => a.id === e.target.value))}>
                <option value="">Choose…</option>
                {armies.map((a) => <option key={a.id} value={a.id}>{armySummary(a)}</option>)}
              </select>
            </label>
          ) : <p className="muted small">No saved armies yet. Read a list on the Army tab, or upload theirs here.</p>)}
          {mode === 'upload' && (
            <>
              <button className="small-btn wide" disabled={busy} onClick={() => file.current?.click()}>{busy ? 'Reading…' : 'Choose a file'}</button>
              <input ref={file} type="file" multiple hidden
                onChange={(e) => { const f = Array.from(e.target.files ?? []); e.target.value = ''; if (f.length) void read(() => readArmyFiles(f, () => {}), f[0].name); }} />
              <label className="field">Or paste their list
                <textarea className="paste" rows={4} placeholder="Paste the text of their list here" value={paste} onChange={(e) => setPaste(e.target.value)} />
              </label>
              <button className="small-btn wide" disabled={busy || !paste.trim()} onClick={() => void read(async () => readArmyText(paste), 'pasted text')}>Read pasted list</button>
            </>
          )}
        </div>
      ))}
      {msg && <div className={msg.bad ? 'error' : 'note'} role={msg.bad ? 'alert' : undefined}>{msg.text}</div>}
    </>
  );
}

// Their list, read: every unit with its match, each removable in one tap.
function Loaded({ value, onChange, ents }: { value: Army; onChange: (a?: Army) => void; ents: Map<string, Entity> }) {
  const missing = value.units.filter((u) => !u.entityId).length;
  const unsure = value.units.filter((u) => u.entityId && (u.matchScore ?? 0) < SURE).length;
  return (
    <div className="opp-body">
      <div className="note">{armySummary(value)}</div>
      {missing > 0 && <div className="note">{missing} unit{missing === 1 ? ' isn’t' : 's aren’t'} in your library, so {missing === 1 ? 'it shows' : 'they show'} without rules. Tap × to remove anything that isn’t a unit.</div>}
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
      <button className="small-btn wide" onClick={() => onChange(undefined)}>Use a different list</button>
    </div>
  );
}
