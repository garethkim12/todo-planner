/* 투두 플래너 서비스 워커 (sw.js) — Cloudflare 배포본
   tools/build.py가 이 틀에 버전(c3865305f5)과 파일 목록(["/", "/app.js?v=9e62d3e942", "/fonts/fonts.css?v=a1ec724d81", "/manifest.webmanifest", "/icons/icon-192.png", "/icons/icon-512.png", "/icons/icon-maskable-512.png", "/icons/apple-touch-icon.png", "/privacy", "/privacy.js", "/qr.js"])을 채워 public/sw.js를 만든다.
   - 앱 파일을 기기 안 보관함(Cache Storage)에 넣어 두고, 인터넷이 없을 때도 앱을 연다.
   - 기록(할 일·루틴 등)은 여기서 다루지 않는다. 기록은 앱이 IndexedDB에 저장하고, 서버와는 /api/로 직접 맞춘다.
   - /api/ 요청과 다른 사이트(사람 확인 Turnstile 등) 요청은 가로채지 않는다. */
const VER = 'c3865305f5';
const SHELL = 'planner-shell-' + VER;   // 앱 파일 보관함 (버전마다 새로 만든다)
const FONTS = 'planner-fonts';          // 글꼴 보관함 (버전과 상관없이 유지)
const FILES = ["/", "/app.js?v=9e62d3e942", "/fonts/fonts.css?v=a1ec724d81", "/manifest.webmanifest", "/icons/icon-192.png", "/icons/icon-512.png", "/icons/icon-maskable-512.png", "/icons/apple-touch-icon.png", "/privacy", "/privacy.js", "/qr.js"];

// 1) 설치: 앱 파일을 미리 보관함에 넣는다 (브라우저의 HTTP 캐시를 건너뛰고 새로 받는다)
self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(SHELL)
      .then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

// 2) 활성화: 예전 버전 보관함을 지우고, 이미 열려 있는 화면도 바로 맡는다
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith('planner-shell-') && k !== SHELL).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

// 3) 요청 가로채기: 요청 종류마다 다른 방법을 쓴다
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;             // 다른 사이트는 브라우저에 맡긴다
  if (url.pathname.startsWith('/api/')) return;           // 서버와 맞추기는 언제나 인터넷으로
  if (req.mode === 'navigate'){
    if (url.pathname === '/' || url.pathname === '/index.html') pageFirst(e);
    else netThenCache(e);                                 // 개인정보 처리방침 등
    return;
  }
  if (url.pathname.startsWith('/fonts/')) cacheFirst(e, FONTS);
  else cachedThenUpdate(e, SHELL);
});

// 앱 화면(HTML): 인터넷 우선. 새 버전을 받으면 보관해 두고,
// 인터넷이 끊겼거나 4초 넘게 걸리면 보관해 둔 화면을 보여 준다.
function pageFirst(e){
  const net = fetch(e.request);
  const store = net.then(res => {
    if (!res.ok || res.redirected) return;
    const copy = res.clone();
    return caches.open(SHELL).then(c => c.put('/', copy));
  }).catch(() => {});
  e.waitUntil(store);
  const late = new Promise(r => setTimeout(() => r(null), 4000));
  e.respondWith(
    Promise.race([net.catch(() => null), late]).then(async res => {
      if (res && res.ok) return res;
      const saved = await caches.match('/');
      return saved || res || net;              // 보관본이 없으면 인터넷 응답을 끝까지 기다린다
    })
  );
}

// 다른 페이지: 인터넷 우선, 안 되면 보관본
function netThenCache(e){
  e.respondWith(fetch(e.request).catch(async () => (await caches.match(e.request, { ignoreSearch: true })) || Response.error()));
}

// 앱 파일(app.js?v=… 등): 보관본을 바로 쓰고, 뒤에서 새 파일로 바꿔 둔다
function cachedThenUpdate(e, name){
  const net = fetch(e.request);
  const store = net.then(res => {
    if (!res.ok) return;
    const copy = res.clone();
    return caches.open(name).then(c => c.put(e.request, copy));
  }).catch(() => {});
  e.waitUntil(store);
  e.respondWith(caches.match(e.request).then(hit => hit || net));
}

// 글꼴 파일: 한 번 받으면 바뀌지 않으므로 보관본이 있으면 그것만 쓴다
function cacheFirst(e, name){
  e.respondWith(
    caches.match(e.request).then(hit => hit || fetch(e.request).then(res => {
      if (res.ok){
        const copy = res.clone();
        e.waitUntil(caches.open(name).then(c => c.put(e.request, copy)));
      }
      return res;
    }))
  );
}
