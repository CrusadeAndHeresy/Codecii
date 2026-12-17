// A list shared to Codecii from another app (Android share sheet, or the iPhone app's Share menu and Open in). public/share-target.js keeps it in a cache and
// opens /?shared=1; the Armies screen takes it from here and reads it like an uploaded file.
// The iPhone app (ios/) hands files over by calling window.codeciiReceiveFiles, then this event fires.
export const SHARED_EVENT = 'codecii-shared';
let nativeFiles: File[] | null = null;
interface NativeFile { name: string; type: string; data: string }
if (typeof window !== 'undefined') {
  (window as unknown as { codeciiReceiveFiles: (l: NativeFile[]) => void }).codeciiReceiveFiles = (list) => {
    nativeFiles = list.map((f) => new File([Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0))], f.name, { type: f.type }));
    window.dispatchEvent(new Event(SHARED_EVENT));
  };
}

export const sharedPending = () => nativeFiles !== null || (typeof location !== 'undefined' && new URLSearchParams(location.search).has('shared'));

export async function takeShared(): Promise<{ files: File[]; text?: string }> {
  if (nativeFiles) { const files = nativeFiles; nativeFiles = null; return { files }; }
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
