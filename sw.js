// オフライン用のしくみ（サービスワーカー）
// GitHub Pages で開いたとき、画面のファイル（index.html・tejun.html）をタブレットに入れておき、
// ネットがなくても開けるようにします。ネットがあるときは新しい版を取りに行き、入れ直します。
// GAS（手順書の読込）など、ほかのサイトへの通信はさわりません。
const CACHE = 'dasshi-v1';
const FILES = ['./', 'index.html', 'tejun.html'];
const WAIT = 4000;   // ネットが遅いときは、4秒でタブレットの中の版を出す（待たせるムダをなくす）

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const net = fetch(req).then(res => {
      if (res.ok) cache.put(req, res.clone());
      return res;
    });
    net.catch(() => {});
    const timer = new Promise(ok => setTimeout(ok, WAIT));
    try {
      const res = await Promise.race([net, timer]);
      if (res) return res;
    } catch (x) {}
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    return net;   // タブレットにもないとき（はじめて開く画面）は、ネットを待つ
  })());
});
