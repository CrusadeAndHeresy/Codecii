import { useEffect, useState, type FormEvent } from 'react';
import { addInvite, listInvites, removeInvite } from './auth';

// The owner's invite list. The database refuses these actions for anyone else.
export default function Invites() {
  const [list, setList] = useState<string[]>();
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');

  const run = async (change?: () => Promise<void>) => {
    setMessage('');
    try { await change?.(); setList(await listInvites()); } catch (e) { setMessage((e as Error).message); }
  };
  useEffect(() => { void run(); }, []);

  const add = (e: FormEvent) => { e.preventDefault(); void run(async () => { await addInvite(email); setEmail(''); }); };

  return (
    <section className="invites">
      <h3>Invites</h3>
      {list?.length === 0 && <p className="muted small">No testers yet.</p>}
      {!!list?.length && (
        <details className="dd">
          <summary><span>Invited emails</span><span className="tag">{list.length}</span></summary>
          <div className="ddbody">{list.map((x) => (
            <div className="invite" key={x}><span>{x}</span><button className="small-btn" onClick={() => void run(() => removeInvite(x))}>Remove</button></div>
          ))}</div>
        </details>
      )}
      <form onSubmit={add}>
        <input type="email" inputMode="email" autoCapitalize="none" required placeholder="Email to invite" aria-label="Email to invite" value={email} onChange={(e) => setEmail(e.target.value)} />
        <button className="small-btn wide" disabled={!email.trim()}>Add invite</button>
      </form>
      {message && <p className="auth-error" role="alert">{message}</p>}
    </section>
  );
}
