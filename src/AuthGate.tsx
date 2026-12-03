import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { cleanCode } from './access';
import { hideSplash } from './splash';
import { checkAccess, onSignedOut, sendCode, verifyCode, type Access } from './auth';

const WAIT = 60; // seconds before another code can be asked for

// Shows the app only to invited people. Everyone else sees the sign-in screen.
export default function AuthGate({ children }: { children: ReactNode }) {
  const [access, setAccess] = useState<Access | 'loading'>('loading');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [left, setLeft] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    let live = true;
    checkAccess().then((a) => {
      if (!live) return;
      setAccess(a);
      if (a === 'not-invited') setMessage('This address isn’t on the invite list.');
    });
    const off = onSignedOut(() => { if (live) { setAccess('sign-in'); setSent(false); setCode(''); } });
    return () => { live = false; off(); };
  }, []);

  useEffect(() => {
    if (left <= 0) return;
    const t = setTimeout(() => setLeft(left - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);

  useEffect(() => { if (access !== 'loading' && access !== 'allowed' && access !== 'offline-allowed') hideSplash(); }, [access]); // the sign-in screen is ready; the app itself says so when its rules have loaded

  if (access === 'loading') return <div className="auth" aria-busy="true" />;
  if (access === 'allowed' || access === 'offline-allowed') return <>{children}</>;

  const send = async (e?: FormEvent) => {
    e?.preventDefault();
    setBusy(true); setMessage('');
    const r = await sendCode(email);
    setBusy(false);
    if (r.ok) { setSent(true); setLeft(WAIT); } else setMessage(r.message);
  };
  const verify = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setMessage('');
    const r = await verifyCode(email, code);
    setBusy(false);
    if (r.ok) { setCode(''); setSent(false); setAccess('allowed'); } else setMessage(r.message);
  };

  return (
    <main className="auth">
      <form onSubmit={sent ? verify : send} className="auth-card">
        <h1 className="wordmark">Codecii</h1>
        {!sent ? (
          <>
            <p className="muted">Sign in with the email you were invited on.</p>
            <label key="email">Email
              <input type="email" inputMode="email" autoComplete="email" autoCapitalize="none" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
          </>
        ) : (
          <>
            <p className="muted">If <b>{email.trim()}</b> is invited, a code is on its way.</p>
            <label key="code">Code
              <input inputMode="numeric" autoComplete="one-time-code" required value={code} onChange={(e) => setCode(cleanCode(e.target.value))} />
            </label>
          </>
        )}
        {message && <p className="auth-error" role="alert">{message}</p>}
        <button type="submit" className="auth-go" disabled={busy || (sent ? code.length < 6 : !email.trim())}>
          {busy ? 'One moment…' : sent ? 'Sign in' : 'Email me a code'}
        </button>
        {sent && (
          <>
            <button type="button" className="small-btn wide" disabled={busy || left > 0} onClick={() => void send()}>{left > 0 ? `Send again in ${left}s` : 'Send again'}</button>
            <button type="button" className="small-btn wide" onClick={() => { setSent(false); setCode(''); setMessage(''); }}>Use a different email</button>
            <p className="muted small">No email? Check junk mail.</p>
          </>
        )}
      </form>
    </main>
  );
}
