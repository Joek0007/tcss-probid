// TCSS ProBid service worker — makes the app LOAD with no signal (field techs with no bars).
// Strategy:
//   • App shell (index.html, manifest, icons) is precached on install.
//   • index.html / navigations are NETWORK-FIRST so the in-app auto-updater still sees new builds
//     online, and fall back to the cached shell when offline.
//   • Everything else same-origin (js/*.js, css) + the CDN libraries are CACHE-FIRST and
//     runtime-cached on first successful fetch, so after one online visit the whole app works offline.
//   • Supabase API/auth requests (*.supabase.co) are NEVER intercepted or cached — they must stay
//     live; offline they fail and the app's own offline queues take over.
// Bump SHELL_VERSION on each deploy that changes the shell; old shell caches are pruned on activate.
// r52: SHELL_VERSION bumped + HTML now fetched no-store (true network-first, never a stale HTTP/CDN copy)
// + on activate the new worker reloads open tabs, so a deploy self-updates in ONE reload instead of the
// old worker serving stale files through repeated hard-refreshes.
var SHELL_VERSION = 'r345';
var SHELL_CACHE   = 'tcss-shell-' + SHELL_VERSION;
var RUNTIME_CACHE = 'tcss-runtime';           // stable across versions (versioned js URLs self-prune by use)
var SHELL_ASSETS  = ['./', './index.html', './manifest.json', './icon-192.png', './icon-512.png'];
// r345 (Dawn 2026-12-04: airplane mode → "?" badge, nothing can be tapped). The app's libraries come from two CDNs via
// plain <script> tags = no-cors = OPAQUE responses, which the runtime cache below refused (res.type must be basic/cors).
// So supabase-js was NEVER cached: offline, window.supabase was undefined → initSupabase() failed → no profile, no
// permissions. Measured on staging r344: supabase.min.js / Sortable / gridstack "NOT CACHED" (pdf.js, fetched as cors,
// was). Fix: library CDNs are fetched by the worker in CORS mode (both send Access-Control-Allow-Origin), cached, and
// the boot libraries are precached on install. Any OTHER cross-origin GET (APIs such as Mailgun) is never cached.
var LIB_HOSTS = ['cdn.jsdelivr.net', 'cdnjs.cloudflare.com'];
var BOOT_LIBS = [
  'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/dist/umd/supabase.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/Sortable/1.15.6/Sortable.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/gridstack.js/11.3.0/gridstack-all.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/gridstack.js/11.3.0/gridstack.min.css'
];
function _libRequest(url){ return new Request(url, { mode:'cors', credentials:'omit' }); }
function _precacheLibs(cache){
  return Promise.all(BOOT_LIBS.map(function(u){
    return fetch(_libRequest(u)).then(function(res){ if (res && res.ok) return cache.put(u, res); })
      .catch(function(err){ console.warn('[sw] precache lib skip', u, err && err.message); });
  }));
}

// r85: also precache the app's OWN versioned JS during install, by reading the fresh index.html and
// pulling every same-origin `js/*.js?v=…` it references. Why: on a deploy the new ?v= URLs aren't cached
// yet, so the one-reload update had to download ~1.5MB of JS on a blank page (the long white screen Joe
// saw). Precaching here means the reload serves the whole app from cache — fast. Best-effort + fully
// guarded: ANY failure is swallowed so it can never abort the install or brick the worker.
function _precacheAppJS(cache){
  return fetch(new Request('./index.html', { cache:'no-store' })).then(function(res){
    if (!res || res.status !== 200) return;
    return res.text().then(function(html){
      var re = /<script[^>]+src=["']([^"']+)["']/gi, m, seen = {}, list = [];
      while ((m = re.exec(html))) {
        var u = m[1];
        if (/^(\.\/)?js\//.test(u) && !seen[u]) { seen[u] = 1; list.push(u); }   // same-origin app JS only; skip CDN
      }
      return Promise.all(list.map(function(u){
        return cache.add(new Request(u, { cache:'no-store' })).catch(function(err){ console.warn('[sw] precache js skip', u, err && err.message); });
      }));
    });
  }).catch(function(err){ console.warn('[sw] precache index failed', err && err.message); });
}

self.addEventListener('install', function(e){
  e.waitUntil(
    caches.open(SHELL_CACHE).then(function(cache){
      // Don't let one missing asset abort the whole precache.
      return Promise.all(SHELL_ASSETS.map(function(u){
        return cache.add(u).catch(function(err){ console.warn('[sw] precache skip', u, err && err.message); });
      })).then(function(){ return _precacheAppJS(cache); });   // r85: + the app's versioned JS
    })
    .then(function(){ return caches.open(RUNTIME_CACHE).then(_precacheLibs); })   // r345 libs.then(function(){ return self.skipWaiting(); })
     .catch(function(err){ console.warn('[sw] install precache error', err && err.message); return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function(e){
  e.waitUntil(
    caches.keys().then(function(keys){
      return Promise.all(keys.map(function(k){
        // Keep the current shell cache and the stable runtime cache; drop old shell versions.
        if (k === SHELL_CACHE || k === RUNTIME_CACHE) return null;
        if (k.indexOf('tcss-shell-') === 0) return caches.delete(k);
        return null;
      }));
    }).then(function(){
      // r345: purge cross-origin entries that are not library files (e.g. a cached Mailgun API reply)
      return caches.open(RUNTIME_CACHE).then(function(c){ return c.keys().then(function(reqs){
        return Promise.all(reqs.map(function(r){
          try { var u = new URL(r.url); if (u.origin !== self.location.origin && LIB_HOSTS.indexOf(u.hostname) < 0) return c.delete(r); } catch(_e){}
          return null;
        }));
      }); });
    }).then(function(){ return self.clients.claim(); })
    // r207: DO NOT auto-navigate/reload open tabs here. This worker claims control (so the fresh shell
    // is served on the next navigation) but must NOT yank the page out from under the user. The in-app
    // "Update available — tap to refresh" bar (_auCheck in index.html) is the single, user-controlled
    // reload path; it keeps the current route and lets the user choose when. The old auto-navigate was a
    // SECOND, uncoordinated reloader that fired on its own timing — it caused a surprise refresh that
    // interrupted PIN entry (and could interrupt any in-progress work) right after a deploy.
  );
});

self.addEventListener('fetch', function(e){
  var req = e.request;
  if (req.method !== 'GET') return;                 // never touch writes (Supabase POST/PATCH/DELETE)
  var url;
  try { url = new URL(req.url); } catch(_e){ return; }

  // Supabase REST/auth/realtime/storage — always go to network, never cache (live data + auth).
  if (url.hostname.indexOf('.supabase.co') >= 0 || url.hostname.indexOf('.supabase.in') >= 0) return;

  var isHTML = req.mode === 'navigate' ||
               (req.headers.get('accept') || '').indexOf('text/html') >= 0;

  if (isHTML) {
    // NETWORK-FIRST (r52: no-store so it bypasses the HTTP/CDN cache entirely — a hard-refresh otherwise
    // could still be handed a stale index.html here, which is what pinned the app to an old build).
    // Online always gets the freshest index.html; offline → cached shell.
    // r343 (Dawn 2026-12-04): on ONE BAR of signal the request neither succeeds nor fails — it hangs — so the phone
    // showed a white screen indefinitely (airplane mode worked only because it fails instantly). Give the network
    // NAV_TIMEOUT_MS; if a cached shell exists, serve it then, and let the network finish in the background to
    // refresh the cache for next time. No cached shell yet → keep waiting for the network (nothing else to show).
    var NAV_TIMEOUT_MS = 4000;
    var net = fetch(new Request(req.url, { cache:'no-store' })).then(function(res){
      if (res && res.status === 200) {
        var copy = res.clone();
        caches.open(SHELL_CACHE).then(function(c){ c.put('./index.html', copy); });
      }
      return res;
    });
    function cachedShell(){
      return caches.match(req).then(function(m){
        return m || caches.match('./index.html').then(function(i){ return i || caches.match('./'); });
      });
    }
    e.respondWith(new Promise(function(resolve){
      var settled = false;
      function done(r){ if (!settled && r){ settled = true; resolve(r); } }
      var timer = setTimeout(function(){
        cachedShell().then(function(c){ if (c) done(c); });   // slow network → cached shell now
      }, NAV_TIMEOUT_MS);
      net.then(function(res){ clearTimeout(timer); done(res); },
               function(){ clearTimeout(timer); cachedShell().then(function(c){ done(c || Response.error()); }); });
    }));
    if (e.waitUntil) e.waitUntil(net.catch(function(){}));   // keep the worker alive so the background refresh lands
    return;
  }

  // r345: cross-origin — ONLY the library CDNs are cached (fetched in CORS mode so the response can be stored).
  // Every other cross-origin GET (Mailgun and other APIs) goes straight to the network, never cached.
  if (url.origin !== self.location.origin) {
    if (LIB_HOSTS.indexOf(url.hostname) < 0) return;
    e.respondWith(
      caches.match(req.url).then(function(hit){
        if (hit) return hit;
        return fetch(_libRequest(req.url)).then(function(res){
          if (res && res.ok) { var copy = res.clone(); caches.open(RUNTIME_CACHE).then(function(c){ c.put(req.url, copy); }); }
          return res;
        }).catch(function(){ return fetch(req); });   // CORS refused/unavailable → let the browser fetch it as it asked
      })
    );
    return;
  }

  // CACHE-FIRST for js/css/icons (same-origin); runtime-cache on first fetch.
  e.respondWith(
    caches.match(req).then(function(hit){
      if (hit) return hit;
      return fetch(req).then(function(res){
        if (res && res.status === 200 && (res.type === 'basic' || res.type === 'cors')) {
          var copy = res.clone();
          caches.open(RUNTIME_CACHE).then(function(c){ c.put(req, copy); });
        }
        return res;
      }).catch(function(){ return hit; });   // offline + uncached → undefined (lets the request fail normally)
    })
  );
});
