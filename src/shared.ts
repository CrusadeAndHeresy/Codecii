// A list shared to Codecii from another app (Android share sheet). public/share-target.js keeps it in a cache and
// opens /?shared=1; the Armies screen takes it from here and reads it like an uploaded file.
export const sharedPending = () => typeof location !== 'undefined' && new URLSearchParams(location.search).has('shared');

export async function takeShared(): Promise<{ files: File[]; text?: string }> {
  history.replaceState(null, '', location.pathname);
  if (typeof caches === 'undefined') return { files: [] };
  const cache = await caches.open('shared-list');
  const files: File[] = [];
  let text: string | undefined;
  for (const req of await cache.keys()) {
    const res = await cache.match(req);
    if (!res) continue;
    if (req.url.endsWith('/shared/text')) text = await res.text();
    else files.push(new File([await res.blob()], decodeURIComponent(res.headers.get('x-name') ?? 'list'), { type: res.headers.get('content-type') ?? '' }));
    await cache.delete(req);
  }
  return { files, text };
}
