// The splash lives in index.html and covers the app. Whoever knows the app is ready (sign-in screen shown, or rules loaded) calls hideSplash.
const MIN_MS = 1800; // shown at least this long since the page began loading, so the animation gets to play (it loops every 3s)
let started = false;

export function hideSplash() {
  const el = document.getElementById('splash');
  if (!el || started) return;
  started = true;
  const wait = Math.max(0, MIN_MS - performance.now());
  window.setTimeout(() => { el.classList.add('out'); window.setTimeout(() => el.remove(), 400); }, wait);
}

// If something never reports ready, don't trap the person behind the logo.
window.setTimeout(hideSplash, 10000);
