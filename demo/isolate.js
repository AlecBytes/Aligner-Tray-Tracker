// Pages cannot set COOP/COEP. Only rewrite this demo's document and worker
// responses. No offline cache or interception of sibling Pages sites.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (!request.url.startsWith(self.registration.scope) ||
      !['document', 'worker'].includes(request.destination)) return;
  if (request.destination === 'document' &&
      new URL(request.url).pathname !== new URL(self.registration.scope).pathname) {
    event.respondWith(Response.redirect(self.registration.scope));
    return;
  }
  event.respondWith(fetch(request).then((response) => {
    const headers = new Headers(response.headers);
    headers.set('Cross-Origin-Opener-Policy', 'same-origin');
    headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
    return new Response(response.body, {
      headers, status: response.status, statusText: response.statusText,
    });
  }));
});
