// 価格チェック（本の画面とは別のアプリ）のサービスワーカー。本の画面（../sw.js）とは別のキャッシュ名で持つ。
// ネットワーク優先（更新をすぐ反映）で、つながらないときだけキャッシュを使う。開いたファイルは自動でキャッシュに入る。
const CACHE = 'price-v3';
const SHELL = ['./', 'index.html', 'app.js', 'manifest.webmanifest', '../css/app.css', '../icons/icon.svg', '../js/views/wishlist.js', '../js/wishlist-data.js', '../core/wishlist.js'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k.startsWith('price-')).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.includes('/api/') || url.pathname.includes('/llm/')) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('index.html'))),
  );
});
