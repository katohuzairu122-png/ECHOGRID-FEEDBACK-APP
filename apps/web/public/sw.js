// The version bump updates existing installations in place. Only the static
// offline page is cached; similarly named third-party caches are untouched.
const CACHE_NAME = 'echo-grid-shell-v3';
const OLD_OFFLINE_SHELL_CACHES = new Set(['echo-grid-shell-v0', 'echo-grid-shell-v1', 'echo-grid-shell-v2']);
// Cloudflare's static-asset serving 307-redirects this to the extension-
// less /offline in production (its default html_handling behavior) -- kept
// as /offline.html anyway since that's the one path that resolves in both
// environments (Next's local dev server has no such redirect, so /offline
// alone would 404 there). fetch()'s default redirect:'follow' resolves the
// production hop transparently before Cache.put() stores it, so this isn't
// an opaque-redirect response Cache.add() would reject.
const OFFLINE_URL = '/offline.html';

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.add(OFFLINE_URL)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => OLD_OFFLINE_SHELL_CACHES.has(key)).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

// Network-first for page navigations, falling back to a cached offline shell
// when the network is unreachable. Every other request (API calls, dashboard
// data, anything carrying a session) passes straight through untouched --
// this app is almost entirely dynamic and authenticated, so caching
// responses beyond the static offline shell would risk serving stale or
// cross-session data on a shared device. This worker exists to satisfy
// PWA install criteria and give a graceful offline screen, not to make the
// app usable offline.
// Last-resort body for the one case the cached shell cannot cover: the
// network is gone AND the cached copy is missing (install's cache.add()
// failed, storage was evicted under pressure, or the user cleared site
// data). Inline rather than a second cache entry -- anything that lives in
// the cache can be absent for exactly the same reasons, so a fallback that
// needs a cache hit is not a fallback.
const LAST_RESORT_HTML = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Offline · Tentaship</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;
font:16px/1.5 system-ui,sans-serif;color:#1f2937;background:#f9fafb;padding:24px}
main{text-align:center;max-width:32rem}h1{font-size:1.25rem;margin:0 0 .5rem}
p{margin:0;color:#6b7280}
@media (prefers-color-scheme:dark){body{color:#eef7fb;background:#031824}p{color:#a3bfcd}}</style></head>
<body><main><h1 data-offline-heading>You're offline</h1>
<p data-offline-message>Tentaship needs a connection. Reconnect and try again.</p></main>
<!-- BEGIN GENERATED OFFLINE LANGUAGE -->
<script data-tentaship-offline-language>
(() => {
  const messages = {"en":["ltr","You're offline","Tentaship needs a connection. Reconnect and try again.","Retry"],"es":["ltr","Sin conexión","Tentaship necesita conexión. Vuelve a conectarte e inténtalo de nuevo.","Reintentar"],"fr":["ltr","Vous êtes hors ligne","Tentaship a besoin d’une connexion. Reconnectez-vous, puis réessayez.","Réessayer"],"ar":["rtl","أنت غير متصل بالإنترنت","يحتاج Tentaship إلى اتصال بالإنترنت. أعد الاتصال وحاول مرة أخرى.","إعادة المحاولة"],"hi":["ltr","आप ऑफ़लाइन हैं","Tentaship को इंटरनेट कनेक्शन चाहिए। फिर से कनेक्ट करें और दोबारा कोशिश करें।","फिर से कोशिश करें"],"ur":["rtl","آپ آف لائن ہیں","Tentaship کو انٹرنیٹ کنکشن درکار ہے۔ دوبارہ کنیکٹ کریں اور پھر کوشش کریں۔","دوبارہ کوشش کریں"],"fil":["ltr","Offline ka","Kailangan ng Tentaship ng koneksyon. Kumonekta ulit at subukang muli.","Subukan ulit"],"bn":["ltr","আপনি অফলাইনে আছেন","Tentaship-এর জন্য ইন্টারনেট সংযোগ প্রয়োজন। আবার সংযোগ করে চেষ্টা করুন।","আবার চেষ্টা করুন"],"sw":["ltr","Hujaunganishwa kwenye intaneti","Tentaship inahitaji muunganisho wa intaneti. Unganisha tena kisha ujaribu tena.","Jaribu tena"],"lg":["ltr","Toli ku yintaneeti","Tentaship yeetaaga yintaneeti. Ddamu okwegatta ku yintaneeti ogezeeko nate.","Ddamu ogezeeko"],"tr":["ltr","Çevrimdışısınız","Tentaship için bağlantı gerekiyor. Yeniden bağlanıp tekrar deneyin.","Tekrar dene"],"de":["ltr","Du bist offline","Tentaship braucht eine Verbindung. Verbinde dich erneut und versuche es noch einmal.","Erneut versuchen"],"pt":["ltr","Você está sem conexão","O Tentaship precisa de conexão. Conecte-se novamente e tente outra vez.","Tentar novamente"],"ru":["ltr","Нет подключения к интернету","Для работы Tentaship нужно подключение. Подключитесь снова и повторите попытку.","Повторить попытку"],"id":["ltr","Anda sedang offline","Tentaship memerlukan koneksi. Sambungkan kembali lalu coba lagi.","Coba lagi"],"zh-Hans":["ltr","你已离线","Tentaship 需要网络连接。请重新连接后重试。","重试"]};
  let candidate;
  try {
    const preference = document.cookie.split(';').map((part) => part.trim()).find((part) => part.startsWith("ff_locale="));
    candidate = preference?.slice("ff_locale=".length);
  } catch {
    // Storage may be blocked. Leave a usable English shell.
  }
  const locale = Object.prototype.hasOwnProperty.call(messages, candidate) ? candidate : 'en';
  const [direction, heading, description, retry] = messages[locale];
  document.documentElement.lang = locale;
  document.documentElement.dir = direction;
  document.title = heading + ' · Tentaship';
  for (const [name, text] of [['heading', heading], ['message', description], ['retry', retry]]) {
    const node = document.querySelector('[data-offline-' + name + ']');
    if (node) node.textContent = text;
  }
})();
</script>
<!-- END GENERATED OFFLINE LANGUAGE -->
</body></html>`;

self.addEventListener('fetch', (event) => {
  if (event.request.mode !== 'navigate') return;

  event.respondWith(
    fetch(event.request).catch(async () => {
      // Scoped to this worker's own cache rather than caches.match()'s
      // all-caches search, so a stale shell left by an older CACHE_NAME can
      // never be what gets served here.
      let cached;
      try {
        const cache = await caches.open(CACHE_NAME);
        cached = await cache.match(OFFLINE_URL);
      } catch {
        // CacheStorage can fail entirely under storage restrictions. The
        // inline shell still works and reads only the existing locale choice.
      }

      // The `??` is the whole point of this handler's shape. A cache miss
      // resolves undefined, and respondWith(undefined) is a TypeError, which
      // the browser surfaces as a raw network-error page -- turning one
      // dropped connection into what reads like a dead site. On mobile,
      // where connections drop constantly, that is the difference this
      // worker exists to make.
      return (
        cached ??
        new Response(LAST_RESORT_HTML, {
          // 503, not 200: the page is genuinely not being served, and a
          // navigation that lies about that can be cached or bookmarked as
          // though it were the real content.
          status: 503,
          statusText: 'Offline',
          headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
        })
      );
    }),
  );
});
