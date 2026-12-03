const SHARE_CACHE_NAME = 'vk-share-target-v1';

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method === 'POST' && url.pathname === '/share-target') {
    event.respondWith(
      (async () => {
        try {
          const formData = await event.request.formData();
          const title = String(formData.get('title') || '');
          const text = String(formData.get('text') || '');
          const sharedUrl = String(formData.get('url') || '');
          const receipt = formData.get('receipt');

          const cache = await caches.open(SHARE_CACHE_NAME);
          const meta = {
            title,
            text,
            url: sharedUrl,
            hasFile: Boolean(receipt && typeof receipt === 'object' && 'size' in receipt && receipt.size > 0),
            fileName: receipt && typeof receipt === 'object' && 'name' in receipt ? String(receipt.name || 'shared-receipt') : '',
            fileType: receipt && typeof receipt === 'object' && 'type' in receipt ? String(receipt.type || 'image/jpeg') : '',
            createdAt: Date.now(),
          };

          await cache.put(
            '/__vk_shared_meta',
            new Response(JSON.stringify(meta), {
              headers: { 'Content-Type': 'application/json' },
            }),
          );

          if (meta.hasFile && receipt) {
            await cache.put(
              '/__vk_shared_file',
              new Response(receipt, {
                headers: {
                  'Content-Type': meta.fileType || 'application/octet-stream',
                },
              }),
            );
          } else {
            await cache.delete('/__vk_shared_file');
          }
        } catch {
          // Allow navigation cleanly even if FormData parsing fails
        }
        return Response.redirect('/share-target?shared=1', 303);
      })(),
    );
  }
});
