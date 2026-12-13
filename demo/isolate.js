// Pages cannot set COOP/COEP. Only rewrite this demo's document and worker
// responses. No offline cache or interception of sibling Pages sites.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (!request.url.startsWith(self.registration.scope) ||
      !['document', 'worker'].includes(request.destination)) return;
  const demo = new URL('demo', self.registration.scope);
  const documentRequest = request.destination === 'document';
  if (documentRequest && new URL(request.url).pathname !== demo.pathname) {
    event.respondWith(Response.redirect(demo.href));
    return;
  }
  // Keep the navigation URL and revalidate HTML so a cached shell can't
  // reference bundles that disappeared with the previous Pages deployment.
  const responsePromise = documentRequest
    ? fetch(new URL('demo.html', self.registration.scope), { cache: 'no-cache' })
    : fetch(request);
  event.respondWith(responsePromise.then((response) => {
    const headers = new Headers(response.headers);
    headers.set('Cross-Origin-Opener-Policy', 'same-origin');
    headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
    return new Response(response.body, {
      headers, status: response.status, statusText: response.statusText,
    });
  }));
});
