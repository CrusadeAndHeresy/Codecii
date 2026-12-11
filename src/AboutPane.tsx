import { useState } from 'react';
import { db } from './db';
import { eraseAll } from './store';
import Invites from './Invites';
import { downloadText, keepStorage, makeBackup, restoreBackup } from './backup';
import { myRole, signOut } from './auth';
import { getTheme, setTheme, type Theme } from './theme';


export function AboutPane({ onErased, onAddBook }: { onErased: () => void; onAddBook?: () => void }) {
  const [confirm, setConfirm] = useState(false);
  return (
    <div className="pad">
      <h2>About</h2>
      <AboutCard />
      <ThemePicker />
      <InstallHint />
      <p className="muted small">Stored on this device and works offline. Your transcribed rules text is for your own use; it isn't shared.</p>
      {myRole() === 'owner' && <Invites />}
      {myRole() === 'owner' && onAddBook && (
        <section>
          <h3>Add a book</h3>
          <p className="muted small">Compress a rulebook PDF, keep it in private storage and have Claude read it into a book file. Only you see this.</p>
          <button className="small-btn" onClick={onAddBook}>Add a book</button>
        </section>
      )}
      <section>
        <h3>Account</h3>
        <button className="small-btn" onClick={() => { void signOut(); }}>Sign out</button>
      </section>
      <BackupSection />
      <section className="plan">
        <h3>Erase everything</h3>
        <p className="muted small">Removes every game, book, rule and unit stored on this device. Your rules files are not touched, so you can import them again.</p>
        {confirm
          ? <span className="btns"><button className="small-btn danger" onClick={async () => { await eraseAll(db); setConfirm(false); onErased(); }}>Yes, erase everything</button><button className="small-btn" onClick={() => setConfirm(false)}>Cancel</button></span>
          : <button className="small-btn" onClick={() => setConfirm(true)}>Erase everything on this device</button>}
      </section>
    </div>
  );
}

// Everything on this device in one file, and putting it back. Keep a copy somewhere safe (Files, iCloud, email to yourself).
function BackupSection() {
  const [msg, setMsg] = useState('');
  return (
    <section>
      <h3>Back up</h3>
      <p className="muted small">Saves every book, rule, unit and saved army on this device as one file. If this device ever loses its data, restore it here.</p>
      <div className="row-btns">
        <button className="small-btn" onClick={async () => { downloadText(`codecii-backup-${new Date().toLocaleDateString('en-CA')}.json`, JSON.stringify(await makeBackup(db))); setMsg('Backup saved. Keep the file somewhere safe.'); }}>Save a backup</button>
        <label className="file-btn">Restore a backup
          <input type="file" accept=".json,application/json" onChange={async (e) => {
            const f = e.target.files?.[0]; e.target.value = '';
            if (!f) return;
            try { const c = await restoreBackup(db, await f.text()); keepStorage(); setMsg(`Restored ${c.rules} rules, ${c.entities} units and gear, ${c.armies} armies. Reopen the app to see them everywhere.`); }
            catch (err) { setMsg((err as Error).message || 'Could not restore that file.'); }
          }} />
        </label>
      </div>
      {msg && <div className="note">{msg}</div>}
    </section>
  );
}

// Shown only in a normal browser tab (address bar visible), never in the installed app.
function InstallHint() {
  const standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem('install-hint') === 'off'; } catch { return false; } });
  if (standalone || hidden) return null;
  return (
    <section className="plan">
      <h3>Hide the address bar</h3>
      <p className="muted small">You're in a browser tab. On iPhone: Share, then Add to Home Screen, keep "Open as Web App" on, and open Codecii from the new icon. On Android: menu, then Install app.</p>
      <button className="small-btn" onClick={() => { try { localStorage.setItem('install-hint', 'off'); } catch { /* storage unavailable */ } setHidden(true); }}>Got it</button>
    </section>
  );
}

declare const __APP_VERSION__: string, __APP_COMMIT__: string, __APP_BUILT__: string;
// Which build is this phone running? Compare the build line with the latest deploy.
function AboutCard() {
  const built = new Date(__APP_BUILT__);
  return (
    <section>
      <h3>About Codecii</h3>
      <p className="small">Version {__APP_VERSION__}{__APP_COMMIT__ ? ` (${__APP_COMMIT__})` : ''}</p>
      <p className="muted small">Built {isNaN(built.getTime()) ? 'unknown' : built.toLocaleString()}. The app updates itself when you open it after a new release; if the build line looks old, close it fully and open it again.</p>
    </section>
  );
}

function ThemePicker() {
  const [t, setT] = useState<Theme>(getTheme());
  return (
    <section>
      <h3>Theme</h3>
      <div className="filters" role="group" aria-label="Theme">
        {(['auto', 'dark', 'light'] as Theme[]).map((x) => (
          <button key={x} className={t === x ? 'on' : ''} aria-pressed={t === x} onClick={() => { setTheme(x); setT(x); }}>{x === 'auto' ? 'Auto (phone)' : x[0].toUpperCase() + x.slice(1)}</button>
        ))}
      </div>
    </section>
  );
}
