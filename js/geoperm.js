// r596 (Joe 12/19): "Every time I punched it asked if it was okay to track — that'll never fly."
// Measured: ProBid has no question of its own — it is the phone's. Safari's location setting for websites is "Ask" out of
// the box, and with "Ask" EVERY location request can show the question. ProBid asked on: opening the Time Clock, every
// punch, every 2 min 5–10 AM (morning office check) and every 3–4 min while driving / on site (auto-detect arrivals).
// This file:
//   1) knows whether the phone will ask (Permissions API: 'granted' = quiet, 'prompt' = will ask, 'denied' = blocked);
//   2) geoMayAskQuietly(): background checks run only when the phone won't show a question (or when the browser can't
//      tell us — then nothing changes from before). Only a punch the person tapped asks;
//   3) after a punch, if the phone is still on "Ask" (or blocked), shows a short "set Location to Allow once" guide —
//      at most once a day per device, "Don't show again" to stop it. Tapping the GPS badge opens it any time.
// The app can't change the phone's setting itself; only the person can. Nothing here touches what a punch records.
var _geoPerm = { state: 'unknown' };   // 'granted' | 'prompt' | 'denied' | 'unknown' (browser can't say)

function geoPermRefresh(){
  try {
    if (navigator.permissions && navigator.permissions.query) {
      return navigator.permissions.query({ name: 'geolocation' }).then(function(st){
        _geoPerm.state = st.state || 'unknown';
        try { st.onchange = function(){ _geoPerm.state = st.state || 'unknown'; }; } catch(e){}
        geoPermBadge();
        return _geoPerm.state;
      }).catch(function(){ return _geoPerm.state; });
    }
  } catch(e){}
  return Promise.resolve(_geoPerm.state);
}

// Background (nobody tapped anything) location checks only when the phone won't pop a question.
function geoMayAskQuietly(){ return _geoPerm.state === 'granted' || _geoPerm.state === 'unknown'; }

function _geoHelpKey(k){ return (typeof _envKey === 'function') ? _envKey(k) : k; }

// Called after each punch's location request (ok = a reading came back).
function geoPermAfterPunch(ok){
  geoPermRefresh().then(function(state){
    if (ok && state !== 'prompt' && state !== 'denied') return;   // already Allow (or the browser can't say and it worked)
    try {
      if (localStorage.getItem(_geoHelpKey('pb_geo_help_off')) === '1') return;
      var today = new Date().toISOString().slice(0,10);
      if (localStorage.getItem(_geoHelpKey('pb_geo_help_day')) === today) return;
      localStorage.setItem(_geoHelpKey('pb_geo_help_day'), today);
    } catch(e){}
    geoPermShowHelp(state === 'denied' || !ok);
  });
}

function _geoDevice(){
  var ua = navigator.userAgent || '';
  var touchMac = /Macintosh/.test(ua) && (navigator.maxTouchPoints || 0) > 1;   // an iPad (and iPhone in desktop mode) says "Macintosh"
  if (/iPhone|iPad|iPod/.test(ua) || touchMac) return 'apple-mobile';
  if (/Android/.test(ua)) return 'android';
  if (/Macintosh/.test(ua) && /Safari/.test(ua) && !/Chrome|Chromium|Edg\//.test(ua)) return 'mac-safari';
  return 'other';
}

function geoPermShowHelp(blocked){
  var old = document.getElementById('geo-help-modal'); if (old) old.remove();
  var dev = _geoDevice(), site = location.host;
  var steps;
  if (dev === 'apple-mobile') {
    steps = '<li><b>ProBid on your home screen:</b> open the iPhone/iPad <b>Settings</b> app → <b>Safari</b> (on newer phones: <b>Apps → Safari</b>) → <b>Location</b> → <b>Allow</b>.</li>'+
            '<li><b>ProBid in Safari:</b> tap <b>aA</b> in the address bar → <b>Website Settings</b> → <b>Location</b> → <b>Allow</b>.</li>'+
            '<li>Also check <b>Settings → Privacy &amp; Security → Location Services</b> is on, and <b>Safari Websites</b> there is set to <b>While Using the App</b>.</li>';
  } else if (dev === 'android') {
    steps = '<li>In Chrome, tap the icon to the left of the web address → <b>Permissions</b> (or <b>Site settings</b>) → <b>Location</b> → <b>Allow</b>.</li>'+
            '<li>Also check the phone\'s <b>Settings → Location</b> is on.</li>';
  } else if (dev === 'mac-safari') {
    steps = '<li>Safari menu → <b>Settings</b> → <b>Websites</b> → <b>Location</b> → set <b>'+site+'</b> to <b>Allow</b>.</li>';
  } else {
    steps = '<li>Click the icon to the left of the web address → <b>Location</b> → <b>Allow</b> for <b>'+site+'</b>.</li>';
  }
  var why = blocked
    ? 'Location is off for ProBid, so your punches go in without one and the office may have to check them.'
    : 'Your phone is set to <b>Ask</b>, so it asks every time ProBid checks where you are. Set it to <b>Allow</b> once and the question stops.';
  var html =
    '<div class="modal-overlay open" id="geo-help-modal" style="display:flex;z-index:9000">'+
      '<div class="modal-box" style="max-width:520px">'+
        '<div class="modal-head"><h3 style="margin:0">📍 '+(blocked?'Turn on location for ProBid':'Stop the location question')+'</h3>'+
          '<button class="modal-close" onclick="geoPermCloseHelp()">✕</button></div>'+
        '<div style="padding:16px 18px;font-size:14px;line-height:1.5">'+
          '<p style="margin:0 0 10px">'+why+'</p>'+
          '<ol style="margin:0 0 12px 18px;padding:0">'+steps+'</ol>'+
          '<p style="margin:0;color:#546e7a;font-size:13px">ProBid only checks your location while you\'re on the clock — never after you clock out.</p>'+
        '</div>'+
        '<div style="display:flex;gap:8px;justify-content:flex-end;align-items:center;padding:0 18px 16px">'+
          '<button class="unsaved-discard-link" style="margin-right:auto" onclick="geoPermHelpOff()">Don\'t show this again</button>'+
          '<button class="btn btn-primary" onclick="geoPermCloseHelp()">Got it</button>'+
        '</div>'+
      '</div>'+
    '</div>';
  document.body.insertAdjacentHTML('beforeend', html);
}
// r597: the Time Clock badge says what the phone will do when ProBid hasn't read a location yet (it used to sit on
// "GPS..." forever once the page stopped asking on its own). A real reading still replaces it ("📍 GPS ±12m").
function geoPermBadge(){
  var b = document.getElementById('gps-badge'); if (!b) return;
  if (/GPS ±/.test(b.textContent)) return;
  if (_geoPerm.state === 'denied') { b.className='gps-badge failed'; b.textContent='❌ Location blocked — tap for help'; }
  else if (_geoPerm.state === 'prompt') { b.className='gps-badge acquiring'; b.textContent='📍 Location asks each time — tap'; }
}
function geoPermOpenFromBadge(){ geoPermShowHelp(_geoPerm.state === 'denied' || /failed/.test((document.getElementById('gps-badge')||{}).className||'')); }
function geoPermCloseHelp(){ var m = document.getElementById('geo-help-modal'); if (m) m.remove(); }
function geoPermHelpOff(){ try { localStorage.setItem(_geoHelpKey('pb_geo_help_off'), '1'); } catch(e){} geoPermCloseHelp(); }

try { geoPermRefresh(); } catch(e){}
