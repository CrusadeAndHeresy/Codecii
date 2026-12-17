// Android: lists shared to Codecii from another app (New Recruit, Quartermaster, Files...) arrive here as a POST.
// They are kept in a cache for the app to pick up on the Armies screen, then the app is opened.
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'POST' || url.pathname !== '/share-target') return;
  event.respondWith((async () => {
    try {
      const data = await event.request.formData();
      const files = data.getAll('list').filter((f) => f && typeof f !== 'string');
      const text = ['title', 'text', 'url'].map((k) => data.get(k)).filter((v) => typeof v === 'string' && v.trim()).join('\n');
      const cache = await caches.open('shared-list');
      for (const k of await cache.keys()) await cache.delete(k);
      let i = 0;
      for (const f of files) {
        await cache.put(`/shared/${i++}`, new Response(f, { headers: { 'x-name': encodeURIComponent(f.name || 'list'), 'content-type': f.type || 'application/octet-stream' } }));
      }
      if (!files.length && text) await cache.put('/shared/text', new Response(text, { headers: { 'content-type': 'text/plain' } }));
    } catch (e) { /* the app says there was nothing to read */ }
    return Response.redirect('/?shared=1', 303);
  })());
});
