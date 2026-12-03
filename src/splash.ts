// The splash lives in index.html and covers the app. Whoever knows the app is ready (sign-in screen shown, or rules loaded) calls hideSplash.
const LOOP_MS = 3000; // one full loop of the animation, counted from the moment its first frame appeared (index.html notes the time)
let started = false;

export function hideSplash() {
  const el = document.getElementById('splash');
  if (!el || started) return;
  started = true;
  const t0 = (window as unknown as { __splashT?: number }).__splashT ?? 0;
  const wait = Math.max(0, t0 + LOOP_MS - performance.now());
  window.setTimeout(() => { el.classList.add('out'); window.setTimeout(() => el.remove(), 400); }, wait);
}

// If something never reports ready, don't trap the person behind the logo.
window.setTimeout(hideSplash, 10000);
