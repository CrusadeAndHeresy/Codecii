// Tells a running app that a newer build is live. Installed apps (iPhone especially) keep running the copy they
// loaded, sometimes for days; this checks /version.json on launch, whenever the app comes back to the screen, and
// every 15 minutes, and offers a one-tap update. Offline, or in a preview without the file, it stays quiet.
import { useEffect, useState } from 'react';

declare const __APP_BUILT__: string;
interface Live { version: string; built: string }

async function latest(): Promise<Live | null> {
  try {
    const r = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) return null;
    const j = await r.json();
    return typeof j?.built === 'string' ? j : null;
  } catch { return null; }
}

// Fetch the new service worker and let it take over, then reload into the new build.
async function applyUpdate() {
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) {
      await reg.update();
      const sw = reg.installing ?? reg.waiting;
      if (sw) {
        await new Promise<void>((done) => {
          const t = setTimeout(done, 15000);
          navigator.serviceWorker.addEventListener('controllerchange', () => { clearTimeout(t); done(); }, { once: true });
          sw.postMessage?.({ type: 'SKIP_WAITING' });
        });
      }
    }
  } catch { /* reload anyway */ }
  location.reload();
}

export default function UpdateBanner() {
  const [live, setLive] = useState<Live>();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const check = async () => { const l = await latest(); if (l && l.built > __APP_BUILT__) setLive(l); };
    void check();
    const onShow = () => { if (document.visibilityState === 'visible') void check(); };
    document.addEventListener('visibilitychange', onShow);
    const t = setInterval(check, 15 * 60 * 1000);
    return () => { document.removeEventListener('visibilitychange', onShow); clearInterval(t); };
  }, []);
  if (!live) return null;
  return (
    <div className="update-banner" role="status">
      <span>Codecii {live.version} is out.</span>
      <button className="primary" disabled={busy} onClick={() => { setBusy(true); void applyUpdate(); }}>{busy ? 'Updating…' : 'Update now'}</button>
    </div>
  );
}
