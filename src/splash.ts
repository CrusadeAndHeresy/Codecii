// The splash lives in index.html and covers the app. Whoever knows the app is ready (sign-in screen shown, or rules loaded) calls hideSplash.
// index.html raises 'splashend' when the animation reaches its last frame (the clean logo, no smoke); the fade waits for that.
let started = false;

export function hideSplash() {
  const el = document.getElementById('splash');
  if (!el || started) return;
  started = true;
  const fade = () => { el.classList.add('out'); window.setTimeout(() => el.remove(), 400); };
  if ((window as unknown as { __splashDone?: boolean }).__splashDone) fade();
  else window.addEventListener('splashend', fade, { once: true });
}

// If something never reports ready, don't trap the person behind the logo.
window.setTimeout(hideSplash, 10000);
