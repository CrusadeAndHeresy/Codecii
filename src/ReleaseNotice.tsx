// After an update: what changed, and what this device still needs (books whose corrected file hasn't been imported here).
// The list is worked out from this device's own library each time, so it is right however many releases it skipped.
import { useEffect, useState } from 'react';
import { db } from './db';
import type { Source } from './model';
import { pref } from './common';
import { RELEASE, staleBooks } from './release';

export default function ReleaseNotice({ version, onLibrary }: { version: number; onLibrary: () => void }) {
  const [stale, setStale] = useState<Source[]>();
  const [seen, setSeen] = useState(() => pref.get('release.seen') ?? '');
  // "Hide": the reminder stays away until the next release (the app works without the newer books, minus their fixes)
  const [hidden, setHidden] = useState(() => pref.get('release.hide') === RELEASE.version);
  useEffect(() => { void db.sources.toArray().then((s) => setStale(staleBooks(s))); }, [version]);
  if (!stale) return null;
  const isNew = seen !== RELEASE.version;
  if (!isNew && (!stale.length || hidden)) return null;
  const done = () => { pref.set('release.seen', RELEASE.version); setSeen(RELEASE.version); };

  const todo = stale.length > 0 && (
    <>
      <p><b>On this device:</b> update {stale.length === 1 ? 'this book' : `these ${stale.length} books`}: in Library &amp; import, tap <b>Get latest library</b>, then Import.</p>
      <ul className="rn-books">{stale.map((s) => <li key={s.id}>{s.title}{s.version ? ` v${s.version}` : ''}</li>)}</ul>
      <div className="row-btns">
        <button className="small-btn" onClick={onLibrary}>Go to Library &amp; import</button>
        {!isNew && <button className="small-btn" onClick={() => { pref.set('release.hide', RELEASE.version); setHidden(true); }}>Hide until next update</button>}
      </div>
      {<p className="muted small">Everything still works with the books you have. Updating adds this release’s corrections.</p>}
    </>
  );
  if (!isNew) return <div className="release-notice small-notice">{todo}</div>;
  return (
    <div className="release-notice" role="dialog" aria-label={`What’s new in ${RELEASE.version}`}>
      <h3>What’s new in {RELEASE.version}</h3>
      <ul>{RELEASE.notes.map((n) => <li key={n}>{n}</li>)}</ul>
      {todo || <p><b>On this device:</b> nothing to do. Your books are up to date.</p>}
      <button className="primary" onClick={done}>Got it</button>
    </div>
  );
}
