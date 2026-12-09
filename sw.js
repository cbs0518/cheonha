// 오프라인 실행용 서비스 워커
const VERSION = 'cheonha-v113';
const ASSETS = [
  './',
  './index.html',
  './style.css',
  './sfx.js',
  './lines.js',
  './fx.js',
  './net.js',
  './vendor/peerjs.min.js',
  './game.js',
  './board.jpg',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
]
  .concat(["slash", "dodge", "herb", "feast", "fire", "ambush", "duel", "supply", "steal", "sabotage", "sword", "spear", "bow", "crossbow", "armor", "horse", "scout"].map((k) => `./cardart/${k}.png`))
  .concat(["slash", "dodge", "herb", "feast", "fire", "ambush", "duel", "supply", "steal", "sabotage", "sword", "spear", "bow", "crossbow", "armor", "rattan", "scale", "mingguang", "kurou", "levy", "tuntian", "horse", "scout"].map((k) => `./cardimg/${k}.jpg`))
  .concat(["caocao", "diaochan", "guanyu", "huangzhong", "huatuo", "liubei", "lubu", "luxun", "simayi", "sunquan", "zhangfei", "zhangliao", "zhaoyun", "zhouyu", "zhuge"].flatMap((h) => ["", "_angry", "_hurt", "_smile", "_down"].map((e) => `./portraits/${h}${e}.jpg`)))
  .concat(["chibi", "changban", "guandu", "wuzhang", "luoyang"].map((f) => `./bg/${f}.jpg`))
  .concat(["caocao", "diaochan", "guanyu", "huangzhong", "huatuo", "liubei", "lubu", "luxun", "simayi", "sunquan", "zhangfei", "zhangliao", "zhaoyun", "zhouyu", "zhuge"].map((h) => `./art/${h}.jpg`))
  .concat(["arrowhit", "bell1", "bell2", "block1", "block2", "burn", "card", "chat", "chop", "clash1", "clash2", "click", "close", "coins", "discard1", "discard2", "draw1", "draw2", "equip1", "equip2", "error", "heal", "hit1", "hit2", "miss", "open", "plank", "select", "shatter", "slash1", "slash2", "steal", "thud", "tick", "unsheathe", "whoosh"].map((n) => `./sounds/${n}.wav`))
  .concat(["bgm", "bgm_chibi", "bgm_changban", "bgm_guandu", "bgm_wuzhang", "bgm_luoyang"].map((n) => `./sounds/${n}.mp3`));

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// 온라인이면 새 파일을 받아 캐시를 갱신하고, 오프라인이면 캐시로 실행한다
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== self.location.origin) return;
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' }) // 브라우저 HTTP 캐시에 묵은 파일이 있어도 서버에 한 번 확인
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(VERSION).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true })),
  );
});
