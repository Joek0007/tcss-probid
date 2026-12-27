// =============================================
// TIME CLOCK, TRAVEL PHASES & GEOFENCING
// =============================================

var _clockState = {
  status: 'out',        // out | at_homebase | office | traveling | onsite | break | lunch | returning
  returnTo: 'base',     // #2: when status==='returning', where the tech is headed — 'base' (end day) or 'office' (keep working)
  sessionId: null,
  dayStart: null,
  homebaseStart: null,
  travelOutStart: null, travelOutMins: 0,
  onsiteStart: null,    onsiteMins: 0,
  onsiteBreakBase: 0,   // break+lunch mins already banked when THIS on-site leg began
  breakStart: null,     breakMins: 0,
  lunchStart: null,     lunchMins: 0,
  travelBackStart: null,travelBackMins: 0,
  jobId: null, jobName: null,
  gpsLat: null, gpsLng: null, gpsAccuracy: null,
  timerInterval: null,
  todayEvents: [],
  outOfTown: false, hotelAddr: '',
  lunchCount: 0  // number of lunch periods taken today
};

var _eodReminderShown = false;
var GEO_RADIUS_FT = 500;   // GPS step 1/5: the ONE default distance — geoCfg() falls back to it; live distance = geoCfg().radiusFt / the job's own radius

function geoDistanceFt(lat1,lng1,lat2,lng2) {
  var R=20902231;
  var dLat=(lat2-lat1)*Math.PI/180;
  var dLng=(lng2-lng1)*Math.PI/180;
  var a=Math.sin(dLat/2)*Math.sin(dLat/2)+Math.cos(lat1*Math.PI/180)*Math.cos(lat2*Math.PI/180)*Math.sin(dLng/2)*Math.sin(dLng/2);
  return Math.round(R*2*Math.atan2(Math.sqrt(a),Math.sqrt(1-a)));
}

// r596: a punch reuses a reading ProBid itself took in the last 60 s (Start Day → Work at the Office a few seconds apart
// used to ask the phone twice — on Safari's "Ask" setting that is two questions). Only getGPS fills this; it is never
// filled by the background checks.
var _geoLastFix = null;   // { lat, lng, acc, t }
var GEO_REUSE_MS = 60000;
function getGPS(callback) {
  var badge=document.getElementById('gps-badge');
  if (_geoLastFix && (Date.now() - _geoLastFix.t) < GEO_REUSE_MS) {
    var f=_geoLastFix; _clockState.gpsLat=f.lat;_clockState.gpsLng=f.lng;_clockState.gpsAccuracy=f.acc;
    if(badge){badge.className='gps-badge locked';badge.textContent='📍 GPS ±'+f.acc+'m';}
    callback(f.lat,f.lng,f.acc); return;
  }
  if (badge){badge.className='gps-badge acquiring';badge.textContent='📍 Getting GPS...';}
  if (!navigator.geolocation){if(badge){badge.className='gps-badge failed';badge.textContent='❌ GPS unavailable';}callback(null,null,null);return;}
  navigator.geolocation.getCurrentPosition(
    function(pos){
      var lat=pos.coords.latitude,lng=pos.coords.longitude,acc=Math.round(pos.coords.accuracy);
      _clockState.gpsLat=lat;_clockState.gpsLng=lng;_clockState.gpsAccuracy=acc;
      _geoLastFix={lat:lat,lng:lng,acc:acc,t:Date.now()};
      if(badge){badge.className='gps-badge locked';badge.textContent='📍 GPS ±'+acc+'m';}
      callback(lat,lng,acc);
      if (typeof geoPermAfterPunch==='function') geoPermAfterPunch(true);    // r596: still on "Ask"? show the once-a-day guide
    },
    function(){if(badge){badge.className='gps-badge failed';badge.textContent='❌ GPS denied';}callback(null,null,null);
      if (typeof geoPermAfterPunch==='function') geoPermAfterPunch(false);},
    {enableHighAccuracy:true,timeout:10000,maximumAge:30000}
  );
}

// GPS step 1 (MAP-gps-honest-clock): the job's location lives on the SERVER (the work order's own point, else its saved
// job site's point) — never a device-only anchor made from someone's first arrival. Company settings decide the check:
// geoCfg().mode 'off' | 'flag' | 'block' (older 'geofenceEnforce' true = block), default distance geoRadiusFt (500).
function geoCfg(){
  var s = (typeof DB!=='undefined' && DB.settings) || {};
  var mode = (s.geoMode==='off'||s.geoMode==='flag'||s.geoMode==='block') ? s.geoMode : (s.geofenceEnforce ? 'block' : 'flag');
  var r = parseInt(s.geoRadiusFt,10); if (!(r>=50 && r<=5000)) r = GEO_RADIUS_FT;   // GPS step 5: one default (was its own 500)
  // GPS step 3: what to do when the phone gives no location (allow + flag, or refuse in Block mode) and how rough a reading
  // may be before it counts as "weak" (metres; the server judges with the same number)
  var w = parseInt(s.geoWeakM,10); if (!(w>=20 && w<=2000)) w = 150;
  return { mode: mode, radiusFt: r, noLocation: (s.geoNoLocation==='refuse' ? 'refuse' : 'allow'), weakM: w };
}
// GPS step 4 — where a person's paid time starts: 'base' (home base / the office: Start Day, travel, on site — as
// before) or 'site' (job site only: "Clock in at <job>" on arrival, "Clock out" on leaving; paid = time on site).
// Company default: Settings → Field Operations (DB.settings.clockStartDefault). Per person: Team → Edit, kept with the
// other per-person time rules (DB.settings.payroll.clockStart = { "<name>": 'base'|'site' }, like noClock / leaveStart).
function clockStartFor(name){
  var s=(typeof DB!=='undefined' && DB && DB.settings) || {}, per=(s.payroll && s.payroll.clockStart) || {}, nl=String(name||'').trim().toLowerCase(), v=null;
  Object.keys(per).forEach(function(k){ if (String(k).trim().toLowerCase()===nl) v=per[k]; });
  if (v==='site' || v==='base') return v;
  return s.clockStartDefault==='site' ? 'site' : 'base';
}
function _clockSiteOnly(){ return !!(typeof _currentUser!=='undefined' && _currentUser && clockStartFor(_currentUser.full_name)==='site'); }
function _geoNum(v){ var n = (v===null||v===undefined||v==='') ? NaN : Number(v); return isFinite(n) ? n : null; }
// jobSiteAnchor(jobOrWo) → { lat, lng, radiusFt, required:'required'|'optional'|'off', source:'wo'|'site'|'legacy' } or null
function jobSiteAnchor(j){
  if (!j) return null;
  var cfg = geoCfg();
  function pack(lat, lng, rad, gf, src){
    var r = parseInt(rad,10); if (!(r>=50 && r<=5000)) r = cfg.radiusFt;
    return { lat:lat, lng:lng, radiusFt:r, required:(gf==='off'||gf==='optional')?gf:'required', source:src };
  }
  // r571 (Joe 12/19): a work order linked to a saved site with a pin uses the SITE's pin + range (set once on the account);
  // the work order's own point is only used when there is no such site (same order as the server's fn_time_event_geo)
  var site = (j.siteId && typeof siteById==='function') ? siteById(j.siteId) : null;
  var la, ln;
  if (site){ la=_geoNum(site.lat); ln=_geoNum(site.lng); if (la!=null && ln!=null) return pack(la, ln, site.radiusFt, site.geofence, 'site'); }
  la = _geoNum(j.siteLat); ln = _geoNum(j.siteLng);
  if (la!=null && ln!=null) return pack(la, ln, j.siteRadiusFt, j.siteGeofence, 'wo');
  // last fallback: an old anchor made on THIS device from a first arrival (pre GPS step 1) — flagged as legacy
  if (j.gpsAnchor && _geoNum(j.gpsAnchor.lat)!=null && _geoNum(j.gpsAnchor.lng)!=null) return pack(Number(j.gpsAnchor.lat), Number(j.gpsAnchor.lng), null, 'optional', 'legacy');
  return null;
}
function geoRadiusFt(jobId){
  var job = jobId ? (typeof _findJobOrWO==="function"?_findJobOrWO(jobId):(DB.jobs||[]).find(function(j){return j.id==jobId;})) : null;
  var a = jobSiteAnchor(job); return a ? a.radiusFt : geoCfg().radiusFt;
}
function checkGeofence(lat,lng,jobId) {
  var cfg = geoCfg();
  if (cfg.mode==='off') return {ok:true,distanceFt:null,reason:'off'};
  if (!lat||!lng) return {ok:true,distanceFt:null,reason:'no_gps'};
  var job=typeof _findJobOrWO==="function"?_findJobOrWO(jobId):(DB.jobs||[]).find(function(j){return j.id==jobId;});
  var a = jobSiteAnchor(job);
  if (!a) return {ok:true,distanceFt:null,reason:'no_anchor'};
  if (a.required==='off') return {ok:true,distanceFt:null,reason:'off',anchor:a.source};
  var dist=geoDistanceFt(lat,lng,a.lat,a.lng);
  var inRange = dist<=a.radiusFt;
  return {ok:inRange,distanceFt:dist,radiusFt:a.radiusFt,anchor:a.source,optional:a.required==='optional',
          reason:inRange?'in_range':'out_of_range'};
}
// a block applies only in 'block' mode and only for a required (not optional) location
function geoBlocks(geo){ return !!(geo && geo.reason==='out_of_range' && geoCfg().mode==='block' && !geo.optional); }

// GPS step 1: retired — the first arrival's spot is no longer kept as the job's location (it made whoever clocked in first,
// wherever they were, define "the job site"). Kept as a no-op so older callers don't break.
function setJobAnchor(jobId,lat,lng) { return; }

function showGeoAlert(msg){var el=document.getElementById('geo-alert');if(el){el.innerHTML=msg;el.style.display='block';}}
function clearGeoAlert(){var el=document.getElementById('geo-alert');if(el){el.innerHTML='';el.style.display='none';}}

// GPS step 4 — the hotel base belongs to the PERSON, on their own phone. Before step 4 it was DB.settings.currentHotel —
// the COMPANY settings: sent to the server (owner / back office only may write them, so a tech's save was refused) and
// downloaded by everyone, so one person's hotel became every device's hotel. Now: localStorage, keyed by the signed-in
// person, holding { addr, lat, lng, src:'pin'|'address', acc, at }. The point is taken by "I'm at the hotel — use my
// location" (±100 m or better, same as a job site) or looked up from the address (server function 'geocode').
// While out of town, Start Day / Arrived back are measured against this point (not the office), and each such punch
// carries the point to the server (time_events.base_kind 'hotel' + base_lat/base_lng/base_addr) so the server's
// judgement uses it too — the office sees it was measured against the person's own hotel point.
function _hotelKey(){ return 'probid_hotel_'+String((typeof _currentUser!=='undefined' && _currentUser && (_currentUser.id||_currentUser.full_name))||'me'); }
function hotelGet(){ try { var h=JSON.parse(localStorage.getItem(_hotelKey())||'null'); return (h && h.addr) ? h : null; } catch(e){ return null; } }
function hotelSet(h){ try { if (h && h.addr) localStorage.setItem(_hotelKey(), JSON.stringify(h)); else localStorage.removeItem(_hotelKey()); } catch(e){} }
// the hotel point in use: out of town + a saved hotel with a point; else null
function hotelPoint(){
  if (!_clockState.outOfTown) return null;
  var h=hotelGet(); if (!h) return null;
  var la=_geoNum(h.lat), ln=_geoNum(h.lng);
  return (la!=null && ln!=null) ? { lat:la, lng:ln, addr:h.addr, src:h.src||'' } : null;
}
// the base a start / end-of-day punch is measured against: while out of town the hotel (its point, or lat null when it
// has none yet — then nothing is checked, never the office); otherwise the office (null when the office has no point)
function clockBasePoint(){
  if (_clockState.outOfTown){
    var hp=hotelPoint(), h=hotelGet();
    return hp ? { lat:hp.lat, lng:hp.lng, kind:'hotel', label:'your hotel', addr:hp.addr }
              : { lat:null, lng:null, kind:'hotel', label:'your hotel', addr:(h&&h.addr)||'' };
  }
  var s=DB.settings||{}, la=_geoNum(s.officeGpsLat), ln=_geoNum(s.officeGpsLng);
  return (la!=null && ln!=null) ? { lat:la, lng:ln, kind:'office', label:'the office' } : null;
}
// what a day_start / day_end punch tells the server it is measured against (null = the office, as before)
function _clockEventBase(){
  if (typeof clockStartFor==='function' && _currentUser && clockStartFor(_currentUser.full_name)==='site') return { kind:'site_only' };
  var b=clockBasePoint(); return (b && b.kind==='hotel') ? b : null;
}
// "street, city, ST 12345" → {street, city, state, zip} for the geocode function (null when it can't be split)
function _hotelAddrParts(addr){
  var p=String(addr||'').split(',').map(function(x){ return x.trim(); }).filter(Boolean);
  if (p.length<2) return null;
  var last=p[p.length-1], m=last.match(/^([A-Za-z]{2})\s*(\d{5})?(?:-\d{4})?$/), zipOnly=last.match(/^(\d{5})(?:-\d{4})?$/);
  if (m) return { street:p[0], city:(p.length>2?p[p.length-2]:''), state:m[1].toUpperCase(), zip:m[2]||'' };
  if (zipOnly) return { street:p[0], city:(p.length>2?p[p.length-2]:''), state:'', zip:zipOnly[1] };
  var m2=last.match(/^(.*\S)\s+([A-Za-z]{2})\s*(\d{5})?$/);   // "City ST 12345" in one part
  if (m2) return { street:p[0], city:m2[1], state:m2[2].toUpperCase(), zip:m2[3]||'' };
  return null;
}
function _hotelRenderStatus(){
  var el=document.getElementById('hotel-point-status'); if (!el) return;
  var h=hotelGet();
  if (!h){ el.innerHTML=''; return; }
  el.innerHTML = (_geoNum(h.lat)!=null && _geoNum(h.lng)!=null)
    ? '<span style="color:#2e7d32">📍 Hotel point set ('+(h.src==='pin'?'your location'+(h.acc?' ±'+h.acc+' m':''):'from the address')+') — Start Day and Arrived back are checked against it.</span>'
    : '<span style="color:#e65100">No map point for the hotel yet — tap <b>I\'m at the hotel</b> when you are there, or type the full address (street, city, state).</span>';
}
function toggleOutOfTown(){
  var cb=document.getElementById('clock-out-of-town');
  var wrap=document.getElementById('hotel-addr-wrap');
  _clockState.outOfTown=cb?cb.checked:false;
  if(wrap) wrap.style.display=_clockState.outOfTown?'block':'none';
  // Persist hotel setting across days — saved (on this phone, for this person) until explicitly cleared
  if (!_clockState.outOfTown) { hotelSet(null); _clockState.hotelAddr = ''; }
  _hotelRenderStatus();
}

async function saveHotelAddress() {
  var inp = document.getElementById('clock-hotel-addr');
  var addr = inp ? inp.value.trim() : '';
  if (!addr) return;
  var old = hotelGet();
  if (old && old.addr === addr) { _hotelRenderStatus(); return; }   // nothing changed (the box's blur after a save)
  _clockState.hotelAddr = addr;
  hotelSet({ addr:addr, lat:null, lng:null, src:'', at:new Date().toISOString() });   // a new address drops the old point
  _hotelRenderStatus();
  var parts=_hotelAddrParts(addr);
  if (parts && typeof geocodeAddress==='function'){
    try {
      var d=await geocodeAddress(parts);
      var cur=hotelGet();
      if (cur && cur.addr===addr){ hotelSet({ addr:addr, lat:Math.round(d.lat*1e6)/1e6, lng:Math.round(d.lng*1e6)/1e6, src:'address', at:new Date().toISOString() }); }
      _hotelRenderStatus();
      showToast('Hotel base saved — located from the address','success',3500);
      return;
    } catch(e){ /* falls through: no point yet */ }
  }
  showToast('Hotel base saved. Tap "I\'m at the hotel" when you get there so the clock can check it.', 'info', 5000);
}
// "I'm at the hotel — use my location": the point is where the phone is now, if the reading is good enough (±100 m)
function hotelUseMyLocation(){
  var inp=document.getElementById('clock-hotel-addr');
  var addr=(inp && inp.value.trim()) || (hotelGet()||{}).addr || '';
  if (!addr){ showToast('Type the hotel name or address first','warning'); return; }
  getGPS(function(lat,lng,acc){
    if (!lat || !lng){ showToast('Location is off on this phone — allow it, or type the full address','error'); return; }
    var a=Math.round(acc||0);
    if (a > 100){ showToast('Location too rough (±'+a+' m) — step outside or try again, or type the full address','warning',6000); return; }
    _clockState.hotelAddr=addr;
    hotelSet({ addr:addr, lat:Math.round(lat*1e6)/1e6, lng:Math.round(lng*1e6)/1e6, src:'pin', acc:a, at:new Date().toISOString() });
    _hotelRenderStatus();
    showToast('Hotel point set (±'+a+' m)','success');
  });
}

function clearHotelBase() {
  var cb = document.getElementById('clock-out-of-town');
  var wrap = document.getElementById('hotel-addr-wrap');
  var inp = document.getElementById('clock-hotel-addr');
  if (cb) cb.checked = false;
  if (wrap) wrap.style.display = 'none';
  if (inp) inp.value = '';
  _clockState.outOfTown = false;
  _clockState.hotelAddr = '';
  hotelSet(null);
  _hotelRenderStatus();
  showToast('Hotel base cleared — using office as home base', 'info');
}

// ── r17 OFFLINE CLOCK QUEUE ─────────────────────────────────────────────────────
// Field techs often clock in with no signal. Every clock write (session create/update and
// time_events) is submitted through ONE FIFO queue: online it drains immediately; offline it
// persists to localStorage and drains automatically on reconnect. Session ids are generated
// client-side so a shift is fully tracked with or without signal, and replay uses upsert so a
// retried op can never duplicate. This is why doStartTravel no longer needs the DB to hand back
// an id, and why logTimeEvent no longer silently bails when offline.
var _CLOCK_QUEUE_KEY = 'probid_clockQueue';
function _clockNewId(){
  return (typeof makeUUID==='function') ? makeUUID()
    : 'ce-'+Date.now()+'-'+Math.random().toString(36).slice(2,10);
}
function _clockQueueGet(){ try { return JSON.parse(localStorage.getItem(_CLOCK_QUEUE_KEY)||'[]'); } catch(e){ return []; } }
function _clockQueueSet(a){ try { localStorage.setItem(_CLOCK_QUEUE_KEY, JSON.stringify(a)); } catch(e){} }
function _clockPending(){ return _clockQueueGet().length; }
function _clockOnline(){ return !!_sb && (typeof navigator==='undefined' || navigator.onLine !== false); }
// r513: the phone can say "online" with no real signal — a send that fails or times out marks the connection down
// (the pill then says Offline); the next send that works clears it.
function _netIsDown(){ return window._netDown === true; }
// r513: when the signal is too weak to send, SAY so in plain words and tell the person what to do (Joe 12/17: Dawn
// spent three mornings retrying, closing the app and trying airplane mode). Shown while punches are waiting and sends
// are failing, or while the app started from what's saved on the phone; hidden by itself once things go through.
function _weakSignalUpdate(){
  try {
    if (typeof document === 'undefined' || !document.body) return;
    var pending = _clockPending();
    var show = (_netIsDown() && pending > 0) || window.__pbSessionFromDevice === true;
    var el = document.getElementById('weak-signal-bar');
    if (!show){ if (el) el.remove(); return; }
    var msg = pending > 0
      ? '📶 <b>Weak signal.</b> Your ' + (pending === 1 ? 'clock punch is' : pending + ' clock punches are') + ' saved on this phone and will send by itself when the signal comes back. No need to tap again, close the app or use airplane mode.'
      : '📶 <b>Weak signal.</b> ProBid is working from what\u2019s saved on this phone. You can still clock in and out — it sends by itself when the signal comes back.';
    if (!el){
      el = document.createElement('div'); el.id = 'weak-signal-bar';
      el.style.cssText = 'position:fixed;right:8px;top:62px;width:min(520px, calc(100% - 16px));box-sizing:border-box;z-index:100040;background:#fff8e1;color:#5d4037;border:1px solid #ffb300;border-radius:10px;padding:10px 12px;font-size:13px;line-height:1.35;box-shadow:0 2px 8px rgba(0,0,0,.15)';
      document.body.appendChild(el);
    }
    if (el.innerHTML !== msg) el.innerHTML = msg;
  } catch(e){}
}
async function _clockApplyOp(op){
  try {
    var q;
    if (op.kind==='session_upsert')      q = _sb.from('clock_sessions').upsert(op.row);
    else if (op.kind==='session_update') q = _sb.from('clock_sessions').update(op.patch).eq('id', op.id);
    else if (op.kind==='time_event')     q = _sb.from('time_events').upsert(op.row);
    else return true; // unknown op — drop it
    var res = (typeof _pbTimed === 'function')
      ? await _pbTimed(q, 12000, function(){ return { error: { message: 'timed out (weak signal)' }, _timeout: true }; })
      : await q;
    // r513: a write held back by the version gate is NOT sent — keep it (before, {error:null} read as success and the punch was lost)
    if (res && /suppressed/.test(String(res.statusText || ''))){ console.warn('[Clock] held back by the version gate — kept:', op.kind); return false; }
    if (res && res.error){
      if (res._timeout || /fetch|network|timed out|Load failed/i.test(String(res.error.message || ''))) window._netDown = true;
      console.warn('[Clock] sync op failed:', op.kind, res.error.message); return false;
    }
    window._netDown = false;
    return true;
  } catch(e){ window._netDown = true; console.warn('[Clock] sync op threw:', op.kind, e && e.message); return false; }
}
var _clockFlushing = false;
async function _clockFlush(){
  if (_clockFlushing || !_clockOnline()) return;
  _clockFlushing = true;
  try {
    // r513: read the queue fresh every time and remove only the op that was sent — a punch tapped while this
    // loop was waiting on the network was overwritten by the old copy of the list before (found live 12/17).
    for (;;){
      var q = _clockQueueGet(); if (!q.length) break;
      var op = q[0], key = JSON.stringify(op);
      var ok = await _clockApplyOp(op);
      if (!ok) break;            // keep this op + the rest, in order, for the next attempt
      var q2 = _clockQueueGet(), i = q2.findIndex(function(x){ return JSON.stringify(x) === key; });
      if (i >= 0){ q2.splice(i, 1); _clockQueueSet(q2); }
    }
  } finally {
    // r516: nothing left waiting = nothing failing to send → the pill must not stay on Offline (live 12/17: queue
    // emptied but the pill still said Offline; cause not pinned — this makes that state impossible).
    try { if (_clockQueueGet().length === 0) window._netDown = false; } catch(e){}
    _clockFlushing = false; _updateConnPill();
  }
}
// r513: the punch is saved on the phone (queue) before this returns; sending happens in the background, so a weak
// signal never freezes the clock screen (live 12/17: the screen waited, the tech tapped again → two travel sessions).
function _clockSubmit(op){ var q=_clockQueueGet(); q.push(op); _clockQueueSet(q); _updateConnPill(); _clockFlush(); return Promise.resolve(true); }
// r513: a second press of a clock button within 2 s is ignored (a weak signal makes people tap again).
// A double tap = the same button again within 2 s while nothing has changed (same clock state, same job).
function _clockTapOk(btn){
  var st = (typeof _clockState !== 'undefined' && _clockState) ? _clockState : {};
  var key = btn + '|' + (st.status || '') + '|' + (st.jobId || '') + '|' + (st.sessionId || '');
  var n = Date.now(), L = window._lastClockTap;
  if (L && L.key === key && n - L.t < 2000) return false;
  window._lastClockTap = { key: key, t: n }; return true;
}

// r19: global connection indicator (topbar pill), on every page / both devices. Shows Online /
// Offline, and — the part that matters for a field tech — "Offline · N to sync" / "Syncing… N"
// when clock punches are queued, then a brief "Synced ✓". Driven by navigator.onLine + queue depth.
function _updateConnPill(){
  var el = (typeof document!=='undefined') && document.getElementById('conn-pill');
  if (!el) return;
  var online = ((typeof navigator==='undefined') || navigator.onLine !== false) && !_netIsDown();
  var pending = ((typeof _clockPending==='function') ? _clockPending() : 0) +
                ((typeof wtPendingCount==='function') ? wtPendingCount() : 0);   // r671: Work Tracking's queue counts too
  _syncOfflineBar(online, pending);
  if (!online){
    el.textContent = '● Offline' + (pending>0 ? ' · '+pending+' to sync' : '');
    el.style.background = '#d81b60';   // pinkish-red so offline is unmistakable
    el.style.color      = '#ffffff';   // high-contrast lettering
  } else if (pending>0){
    el.textContent = '● Syncing… '+pending;
    el.style.background = '#fff8e1'; el.style.color = '#f57f17';
  } else if (el._wasPending){            // just finished draining → brief confirmation
    el.textContent = '● Synced ✓'; el.style.background='#e8f5e9'; el.style.color='#2e7d32';
    setTimeout(function(){ try {
      if (((typeof _clockPending==='function')?_clockPending():0)===0 && (typeof navigator==='undefined'||navigator.onLine!==false)){
        var e2=document.getElementById('conn-pill'); if(e2){ e2.textContent='● Online'; e2.style.background='#e8f5e9'; e2.style.color='#2e7d32'; }
      }
    } catch(e){} }, 2500);
  } else {
    el.textContent = '● Online'; el.style.background='#e8f5e9'; el.style.color='#2e7d32';
  }
  el._wasPending = pending>0;
  _weakSignalUpdate();
}

// r20: keep the Time Clock page honest across devices — re-pull and reconcile the clock from the
// cloud when this tab regains focus / reconnects, so a second device (or the office watching their
// own clock) reflects the latest status without a hard refresh. Guarded inside restoreClockSession.
// r598 (Joe 12/20): a phone left with ProBid open, whose day was ended on ANOTHER device (laptop, 9:10 PM), woke up hours
// later still showing "clocked in" — the page came back from memory, and this check ran only on a window 'focus' event
// (an iPhone home-screen app doesn't send one when it wakes) and only while the Time Clock page was showing. Pressing
// End Day there would have re-ended the day at the wake time and overwritten the real day record. Now the clock is
// checked against the server whenever the app comes back (focus, visibilitychange → visible, pageshow, back online),
// on ANY page, at most once every 15 s. restoreClockSession({resync:true}) still never runs offline or while this
// device has punches waiting to send, so it can't undo a punch made here.
var _clockResyncAt = 0;
function _refreshClockView(){
  try {
    if (typeof document!=='undefined' && document.visibilityState==='hidden') return;
    if (typeof _currentUser==='undefined' || !_currentUser) return;
    var t = Date.now(); if (t - _clockResyncAt < 15000) return; _clockResyncAt = t;
    if (typeof restoreClockSession==='function') restoreClockSession({resync:true});
  } catch(e){}
}

// r671 (Story 10): offline must be obvious without hunting for a word — see index.html "OFFLINE — r671".
function _syncOfflineBar(online, pending){
  try {
    if (typeof document === 'undefined' || !document.body) return;
    var b = document.getElementById('offline-header-bar');
    document.body.classList.toggle('is-offline', !online);
    if (!b) return;
    if (!online){
      b.className = 'offline-header-bar off';
      b.textContent = '📴 Offline — your work is saved on this phone and sends when you’re back' + (pending>0 ? ' · ' + pending + ' waiting' : '');
      b._wasOff = true; clearTimeout(b._t);
    } else if (b._wasOff || (b.classList.contains('back'))){
      b._wasOff = false;
      b.className = 'offline-header-bar back';
      b.textContent = pending>0 ? '● Sending ' + pending + ' waiting…' : '✓ Back online — everything is sent';   // r689: true in a dead spot too (online, nothing gets through)
      clearTimeout(b._t);
      if (pending === 0) b._t = setTimeout(function(){ if (!document.body.classList.contains('is-offline')) b.className = 'offline-header-bar'; }, 3500);
    } else {
      b.className = 'offline-header-bar';
    }
  } catch(e){}
}

if (typeof window !== 'undefined'){
  // Coming back online: update the pill, drain the clock queue, refresh the office live views + this clock.
  window.addEventListener('online',  function(){ _updateConnPill(); _clockFlush(); if(typeof _refreshLiveViews==='function') _refreshLiveViews(); _refreshClockView(); });
  window.addEventListener('offline', function(){ _updateConnPill(); });
  // Clicking back to the tab refreshes the live dashboard AND this device's clock immediately.
  window.addEventListener('focus',   function(){ if(typeof _refreshLiveViews==='function') _refreshLiveViews(); _refreshClockView(); });
  // r598: an iPhone home-screen app (and a backgrounded tab) wakes with these, not 'focus'
  try { document.addEventListener('visibilitychange', function(){ if (document.visibilityState==='visible') _refreshClockView(); }); } catch(e){}
  window.addEventListener('pageshow', function(){ _refreshClockView(); });
  if (typeof document!=='undefined') document.addEventListener('visibilitychange', function(){ if(!document.hidden){ if(typeof _refreshLiveViews==='function') _refreshLiveViews(); _refreshClockView(); } });
  setInterval(function(){ try { _updateConnPill(); } catch(e){} }, 3000); // keep the "N to sync" count honest as the queue drains
  setInterval(function(){ try { _refreshClockView(); } catch(e){} }, 20000); // light cross-device clock resync while the page is open
  setTimeout(function(){ try { _updateConnPill(); _clockFlush(); } catch(e){} }, 3500);
  // r513: on a weak signal the phone never fires "online" — keep trying queued punches every 30 s
  setInterval(function(){ try {
    if (_clockPending() > 0) _clockFlush();
    else {
      if (typeof _wdRetryFlush==='function') _wdRetryFlush();   // r548: day records that failed without signal
      // r548: nothing of ours waiting to send — "Offline" no longer describes anything (the queue can be sent by another
      // window of the same app on this computer, which left this window on Offline forever: the r516 "cause not pinned")
      if (window._netDown === true && !Object.keys((typeof _wdRetrySet==='function') ? _wdRetrySet() : {}).length){ window._netDown = false; _updateConnPill(); }
    }
    if (typeof _geoReqAlertFollow==='function') _geoReqAlertFollow();   // r548
  } catch(e){} }, 30000);
}

// Record a clock event. Offline → it queues and syncs later (never silently dropped).
function logTimeEvent(type,lat,lng,acc,note,atIso,base,job){   // r502: atIso = the moment it happened (a forgotten clock-out's given time); r605: job {id,name} overrides the clock's job
  // GPS step 4: a start / end-of-day punch says what it is measured against — the person's hotel point while out of town
  // (base_kind 'hotel' + the point), or 'site_only' for someone whose pay starts at the job site (judged against the job).
  if (base === undefined && (type==='day_start' || type==='day_end')) base = _clockEventBase();
  var row = {
    id: _clockNewId(),
    session_id:_clockState.sessionId,
    user_id:_currentUser?_currentUser.id:null,
    user_name:_currentUser?_currentUser.full_name:'Unknown',
    job_id:(job&&job.id)||_clockState.jobId, job_name:(job&&job.name)||_clockState.jobName,
    event_type:type, lat:lat, lng:lng, accuracy:acc,
    timestamp:atIso||new Date().toISOString(), note:note||''
  };
  if (base && base.kind==='hotel' && base.lat!=null && base.lng!=null){ row.base_kind='hotel'; row.base_lat=base.lat; row.base_lng=base.lng; row.base_addr=String(base.addr||'').slice(0,200); }
  else if (base && base.kind==='hotel'){ row.base_kind='hotel'; row.base_addr=String(base.addr||'').slice(0,200); }   // out of town, hotel not pinned → the server records "no point", not "away from the office"
  else if (base && base.kind==='site_only'){ row.base_kind='site_only'; }
  return _clockSubmit({ kind:'time_event', row: row });
}

// PHASE 0 — START OF DAY (GPS required, must be at office/hotel)
// r547 (Story 8): starting a day inside a pay period that is already processed (sealed) saved nothing — the database
// refuses those day records and time lines (rule 100 sealed-day guard) while the screen said "Day complete". Say so first
// (rule 159: check what the database will refuse before writing). Someone with "Unlock Processed Payroll" may go on.
async function _clockSealedTodayStop(){
  try{
    if (!_currentUser || typeof _dayLockState!=='function') return false;
    var st=_dayLockState(_currentUser.full_name, (typeof getTodayISO==='function') ? getTodayISO() : _localDateStr(new Date()));
    if (!st || !st.sealed) return false;
    if (typeof hasPermission==='function' && hasPermission('payroll.unlock')) return false;
    await showConfirm('Today is inside a pay period the office already processed, so time clocked today can\'t be saved.\n\nAsk the office to reopen the pay period, or tell them your hours with "Forgot to clock?".', { title:'Pay period already processed', okLabel:'OK', cancelLabel:'Close' });
    return true;
  }catch(e){ return false; }
}
async function doStartDay(afterJob, startAt) {   // r440: afterJob {id,name} = "Start my day & go to this job" from a work order
  if (!_clockTapOk('doStartDay')) return;   // r514: same button pressed again within 2 s
  if (await _clockSealedTodayStop()) return;   // r547
  if (afterJob && (typeof afterJob !== 'object' || !afterJob.id)) afterJob = null;   // an onclick event is not a job
  // r504: startAt = the time the person says they really started (they forgot to clock in) — today, earlier than now
  if (!(startAt instanceof Date) || isNaN(startAt) || startAt > new Date() || _localDateStr(startAt) !== _localDateStr(new Date())) startAt = null;
  // r412 (Dawn): someone already has this person on the clock (crew clock) — starting their own day too would count twice.
  var _ts = (typeof _findOpenTeamShift==='function' && _currentUser) ? _findOpenTeamShift(_currentUser.full_name) : null;
  if (_ts && !(await showConfirm((_ts.addedBy||'A teammate')+' already has you on the clock since '+_tcFmt12(_ts.startTime)+'. Starting your own day too would count the same time twice.\n\nStart your own day anyway?', { title:'You\'re already on the clock', okLabel:'Start my own day anyway', cancelLabel:'Cancel' }))) return;
  getGPS(async function(lat, lng, acc) {
    var _gate = null;
    if (!lat || !lng) {
      // r604 (Joe 12/20): Start Day follows the same location rule as every other punch. It used to refuse outright
      // ("GPS required…") even in Flag mode with "no location = allow", so a tech with location off couldn't start his day at
      // all (working off the clock) while every other punch went through flagged. Now: Flag mode → it goes through and the
      // server flags it "no location" for the office; Block mode → follows Settings (allow + flag, or stop with Ask the office).
      var _nbp = clockBasePoint();
      _gate = _geoGate('start', null, null, null, null, (_nbp && _nbp.kind==='hotel') ? 'hotel' : 'office');
      if (!_gate.go) return;
      _gate = await _geoGateClaimed(_gate);
      if (!_gate.go) return;
      showGeoAlert('⚠️ Your location is off — your day started, and the office will see it had no location.');
    }
    else {
    // Check if at the base (soft mode — warn but allow; hard mode — block). GPS step 4: out of town the base is the
    // person's hotel point (none yet → not checked here; the server records "no point"), not the office.
    var _bp = clockBasePoint(), officeAnchor = (_bp && _bp.lat!=null) ? _bp : null;
    if (officeAnchor) {
      var dist = geoDistanceFt(lat, lng, officeAnchor.lat, officeAnchor.lng);
      var _gc = geoCfg(), enforce = _gc.mode==='block';
      if (_gc.mode!=='off' && dist > _gc.radiusFt) {
        if (enforce) {   // GPS step 3: blocked → "Ask the office" (or an approval the office already gave)
          _gate = _geoGate('start', { reason:'office_out', distanceFt:dist, radiusFt:_gc.radiusFt, base:officeAnchor.kind }, lat, lng, acc, officeAnchor.kind==='hotel'?'hotel':'office');
          if (!_gate.go) return;
          _gate = await _geoGateClaimed(_gate);   // GPS step 4: an approval is used once, on any device
          if (!_gate.go) return;
        }
        else { showGeoAlert('⚠️ You appear to be '+dist+' ft from '+officeAnchor.label+'. Proceeding — flagged for review.'); }
      } else { clearGeoAlert(); }
    }
    }   // r604: end of "has a location"
    var now = (_gate && _gate.at) || startAt || new Date();
    _clockState.status = 'at_homebase';
    _clockState.dayStart = now;
    _clockState.homebaseStart = now;
    _clockState.gpsLat = lat; _clockState.gpsLng = lng; _clockState.gpsAccuracy = acc;
    _clockState.todayEvents.push({type:'day_start', time:now, lat:lat, lng:lng, label:'Started Day at Base'});
    await logTimeEvent('day_start', lat, lng, acc, startAt ? ('Forgot to clock in — start time given by '+((_currentUser&&_currentUser.full_name)||'')) : ((_gate && _gate.note) || ''), now.toISOString());
    _ensureClockDayEntry();   // r43: open the day's itemized timesheet line now (base/office)
    updateClockUI(); startClockTimer();
    showToast('Day started — select a job and start travel when ready', 'success');
    scheduleEodReminder();
    if (afterJob && typeof _beginTravel === 'function') _beginTravel(afterJob.id, afterJob.name);   // r440
    try { if (typeof _woClockRender === 'function') _woClockRender(); } catch(_e){}
  });
}

// r412 (Dawn: "I hit start day at base by mistake and had to go all the way through the process to stop the time"):
// for the first few minutes after Start Day — while still at base, before Work at the Office / Travel opened a shift —
// the day can be undone. Nothing is paid at that point (no day record exists yet). The undo records a closing punch
// ("Started by mistake — undone") so any later rebuild of the day reads "out", closes the day's open timesheet line at
// zero minutes, and resets the clock. After the window (or once a shift is open) End Day is the way out, as before.
var UNDO_START_MS = 5 * 60 * 1000;
function _undoStartLeftMs(){
  if (_clockState.status !== 'at_homebase' || _clockState.sessionId || !_clockState.dayStart) return 0;
  var t0 = (_clockState.dayStart instanceof Date) ? _clockState.dayStart.getTime() : new Date(_clockState.dayStart).getTime();
  return Math.max(0, UNDO_START_MS - (Date.now() - t0));
}
function _tcFmt12(hhmm){
  var p = String(hhmm||'').split(':'); var h = parseInt(p[0],10), m = parseInt(p[1],10)||0;
  if (isNaN(h)) return hhmm || '?';
  return ((h % 12) || 12) + ':' + String(m).padStart(2,'0') + (h < 12 ? ' AM' : ' PM');
}
async function undoStartDay(){
  if (_undoStartLeftMs() <= 0) { showToast('Too late to undo — use End Day instead','warning'); updateClockUI(); return; }
  if (!(await showConfirm('Undo the Start Day you just pressed? Nothing is recorded for it.', { title:'Started by mistake', okLabel:'Undo Start Day', cancelLabel:'Keep my day going' }))) return;
  if (_undoStartLeftMs() <= 0) { showToast('Too late to undo — use End Day instead','warning'); updateClockUI(); return; }
  await logTimeEvent('day_end', _clockState.gpsLat||null, _clockState.gpsLng||null, _clockState.gpsAccuracy||null, 'Started by mistake — undone');
  // close the day's open timesheet line (opened at Start Day) at zero minutes
  var _myId = _currentUser ? _currentUser.id : '';
  var _line = (DB.timeEntries||[]).find(function(e){ return e && !e.deleted && !e.endTime && _isClockEntry(e) && e.date===getTodayISO() && (e.userId===_myId || e.techName===(_currentUser&&_currentUser.full_name)); });
  if (_line) {
    _line.endTime = _line.startTime || _tcNowHHMM(); _line.clockOut = new Date().toISOString(); _line.totalMins = 0; _line.totalHours = 0;
    _line.notes = 'Started by mistake — undone';
    (_line.auditTrail = _line.auditTrail || []).push({ action:'start-day-undone', by:(_currentUser&&_currentUser.full_name)||'', at:new Date().toISOString() });
    if (typeof _pushTimeEntryToSupabase==='function') _pushTimeEntryToSupabase(_line);
  }
  clearInterval(_clockState.timerInterval); clearTimeout(window._undoStartTimer);
  _clockState.status='out'; if (typeof onClockStateChange==='function') onClockStateChange('out');
  _clockState.sessionId=null; _clockState.dayStart=null; _clockState.homebaseStart=null;
  _clockState.travelOutStart=null; _clockState.onsiteStart=null; _clockState.travelBackStart=null;
  _clockState.todayEvents = (_clockState.todayEvents||[]).filter(function(e){ return e.type!=='day_start' || e.label!=='Started Day at Base' || !e.time || (Date.now() - new Date(e.time).getTime()) > UNDO_START_MS; });
  _eodReminderShown=false; if (typeof hideEodReminder==='function') hideEodReminder(); clearInterval(window._eodInterval);
  saveDB(); updateClockUI();
  showToast('Start Day undone — nothing was recorded','success');
}

// r502 — paid time already on this person's timesheet that day that overlaps start–end (lunch and zero-length lines don't count).
// Same rule as the database's trg_time_entry_no_overlap. Returns the overlapping line or null.
function _teOverlap(techName, date, start, end, exceptId){
  var nl=String(techName||'').trim().toLowerCase(), e2=end||'24:00';
  return (DB.timeEntries||[]).find(function(t){
    if (!t || t.deleted || t.id===exceptId || String(t.techName||'').trim().toLowerCase()!==nl || t.date!==date) return false;
    if (t.isPaid===false || String(t.entryType||'').toLowerCase()==='lunch' || !t.startTime) return false;
    if (t.endTime && !(t.startTime < t.endTime)) return false;
    return t.startTime < e2 && start < (t.endTime||'24:00');
  }) || null;
}

// r502 — "What time did you leave?" A clock left running past the day it started (or past 14 hours) is never closed at the
// moment the person happens to open the app again (that paid the whole night). The app asks for the real time, ends the day
// there (punch note "Forgot to clock out — time given by …"), and the day shows on the office's Exceptions tab until approved.
var _forgotBusy=false, _forgotSnoozeUntil=0;
function _forgotOpenDay(){
  if (!_clockState || _clockState.status==='out' || !_clockState.dayStart || !_currentUser) return null;
  var ds=(_clockState.dayStart instanceof Date)?_clockState.dayStart:new Date(_clockState.dayStart);
  if (isNaN(ds)) return null;
  var now=new Date();
  if (_localDateStr(ds) < _localDateStr(now) || (now-ds) > 14*3600e3) return ds;
  return null;
}
function _forgotLastPunch(){
  var t=0; (_clockState.todayEvents||[]).forEach(function(e){ var x=e&&e.time?new Date(e.time).getTime():0; if (x>t) t=x; });
  var ds=_clockState.dayStart?new Date(_clockState.dayStart).getTime():0;
  return Math.max(t, ds||0);
}
async function _forgotClockOutCheck(){
  if (_forgotBusy || Date.now() < _forgotSnoozeUntil || typeof document==='undefined') return;
  var ds=_forgotOpenDay(); if (!ds) return;
  _forgotBusy=true;
  try {
    var endAt = await _forgotAskTime(ds, _forgotLastPunch());
    if (endAt === 'still'){ _forgotSnoozeUntil = Date.now()+2*3600e3; return; }
    if (!endAt) { _forgotSnoozeUntil = Date.now()+10*60e3; return; }
    var who=(_currentUser&&_currentUser.full_name)||'';
    await _doArriveBackActual({ endAt:endAt, forgot:{ endAt:endAt.toISOString(), givenAt:new Date().toISOString(), by:who, startedAt:ds.toISOString() } });
  } finally { _forgotBusy=false; }
}
function _forgotAskTime(ds, lastPunchMs){
  return new Promise(function(resolve){
    var old=document.getElementById('forgot-out-modal'); if (old) old.remove();
    var ov=document.createElement('div'); ov.id='forgot-out-modal'; ov.className='modal-overlay open';
    ov.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:100200;display:flex;align-items:center;justify-content:center;padding:16px';
    var startTxt=ds.toLocaleString(undefined,{weekday:'short',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
    var dmin=_localDateStr(ds), dmax=_localDateStr(new Date());
    var lp=new Date(lastPunchMs||ds.getTime());
    ov.innerHTML='<div class="modal-box" style="background:#fff;border-radius:12px;max-width:420px;width:100%;padding:18px 18px 14px;box-shadow:0 8px 30px rgba(0,0,0,.3)">'+
      '<div style="font-size:18px;font-weight:700;margin-bottom:6px">🕘 You\'re still clocked in</div>'+
      '<div style="font-size:14px;color:#37474f;line-height:1.45;margin-bottom:12px">Your clock has been running since <b>'+escHtml(startTxt)+'</b>. What time did you stop working? Only the time you give is paid — the office will check it.</div>'+
      '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:6px"><input type="date" id="fo-date" min="'+dmin+'" max="'+dmax+'" value="'+dmin+'" style="flex:1;min-width:140px;padding:8px;border:1px solid #b0bec5;border-radius:8px;font-size:15px">'+
      '<input type="time" id="fo-time" style="flex:1;min-width:110px;padding:8px;border:1px solid #b0bec5;border-radius:8px;font-size:15px"></div>'+
      '<div id="fo-err" style="color:#c62828;font-size:13px;min-height:18px;margin-bottom:6px"></div>'+
      '<div style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap"><button type="button" class="btn btn-outline" id="fo-still">I\'m still working</button><button type="button" class="btn btn-primary" id="fo-save">End my day at that time</button></div></div>';
    document.body.appendChild(ov);
    function done(v){ try{ ov.remove(); }catch(e){} resolve(v); }
    ov.querySelector('#fo-still').onclick=function(){ done('still'); };
    ov.querySelector('#fo-save').onclick=function(){
      var d=ov.querySelector('#fo-date').value, t=ov.querySelector('#fo-time').value, err=ov.querySelector('#fo-err');
      if (!d || !t){ err.textContent='Pick the day and the time you stopped.'; return; }
      var p=d.split('-'), q=t.split(':'); var at=new Date(+p[0],+p[1]-1,+p[2],+q[0],+q[1],0,0);
      if (isNaN(at)) { err.textContent='That time isn\'t valid.'; return; }
      if (at.getTime() <= lp.getTime()){ err.textContent='It has to be after your last punch ('+lp.toLocaleString(undefined,{weekday:'short',hour:'numeric',minute:'2-digit'})+').'; return; }
      if (at.getTime() > Date.now()){ err.textContent='That time hasn\'t happened yet.'; return; }
      done(at);
    };
  });
}
if (typeof document!=='undefined' && document.addEventListener){
  document.addEventListener('visibilitychange', function(){ if (document.visibilityState==='visible') setTimeout(function(){ try{ _forgotClockOutCheck(); }catch(e){} }, 1500); });
  setTimeout(function(){ try{ _forgotClockOutCheck(); }catch(e){} }, 9000);
}
window._forgotClockOutCheck=_forgotClockOutCheck;

// PHASE 1 — START TRAVEL (from homebase or from the office, to a work order)
// #2: shared travel core so travel can begin from the start-of-day base OR mid-day from the office.
// A FIRST travel of the day opens the clock_session; a mid-day travel (session already open — e.g.
// office→WO) UPDATES that same session instead of orphaning it with a new id.
async function _beginTravel(jobId, jobName, undoable){   // r603: undoable = from Drive to this job (5-minute Undo)
  try{ clearGeoAlert(); }catch(e){}   // r547: an earlier "you're N ft away" message no longer applies once they head off
  getGPS(async function(lat,lng,acc){
    var now=new Date();
    var firstTravel = !_clockState.sessionId;
    if (firstTravel){
      // r17: session id is generated on-device so the shift is tracked with or without signal.
      var sessionId=_clockNewId();
      var session={id:sessionId,user_id:_currentUser?_currentUser.id:null,user_name:_currentUser?_currentUser.full_name:'Unknown',
        job_id:jobId,job_name:jobName,status:'traveling',clock_in_at:(_clockState.dayStart||now).toISOString(),
        clock_in_lat:lat,clock_in_lng:lng,date:dateStr(now)};
      await _clockSubmit({kind:'session_upsert', row:session});   // online: writes now; offline: queues + syncs on reconnect
      _clockState.sessionId=sessionId;
    } else {
      // mid-day office→WO: keep the open session truthful (same as doNextJob's session_update).
      await _clockSubmit({kind:'session_update', id:_clockState.sessionId, patch:{job_id:jobId,job_name:jobName,status:'traveling'}});
    }
    _clockState.status='traveling';onClockStateChange('traveling');
    _clockState.dayStart=_clockState.dayStart||now;_clockState.travelOutStart=now;_clockState.onsiteStart=null;
    _clockState.jobId=jobId;_clockState.jobName=jobName;
    _clockState.todayEvents.push({type:'travel_start',time:now,lat:lat,lng:lng,label:'Started Travel',jobId:jobId,jobName:jobName});
    _ensureClockDayEntry();   // r43/#2: open or re-point the day's itemized timesheet line to this destination
    await logTimeEvent('travel_start',lat,lng,acc);
    if (undoable) _clockArmUndo('travel','Driving to '+(function(n){ n=String(n||'the job'); return n.length>40 ? n.slice(0,38)+'…' : n; })(jobName));   // r603: only Drive to this job (it took the snapshot)
    updateClockUI();startClockTimer();
    if(_netIsDown() && _clockPending()>0){
      showToast('Travel started — saved on this device. No signal right now, so it will sync to the office automatically when you’re back online.','info',6000);
    } else {
      showToast('Travel started — drive safe!','success');
    }
    scheduleEodReminder();
  });
}
async function doStartTravel(){
  if (!_clockTapOk('doStartTravel')) return;   // r514: same button pressed again within 2 s
  if (typeof hasPermission==='function' && !hasPermission('time.clock')) { showToast('You do not have permission to clock in','error'); return; }
  // #2: the office state uses its own picker id so both pickers can coexist in the DOM.
  var jobSel=(_clockState.status==='office' ? document.getElementById('clock-office-job-select') : null)
             || document.getElementById('clock-job-select');
  var jobId=jobSel?jobSel.value:'';
  var jobName=jobSel&&jobSel.selectedIndex>0?jobSel.options[jobSel.selectedIndex].text:'General';
  if(!jobId || jobId==='office'){showToast('Please select a work order first','warning');if(jobSel)jobSel.style.borderColor='#c62828';return;}
  if(jobSel)jobSel.style.borderColor='';
  _clockSnapForUndo();   // r603 (Joe 12/20): "Drive to this job" gets the same 5-minute Undo as Break / Lunch / Leave site
  _beginTravel(jobId, jobName, true);
}

// #2 — WORK AT THE OFFICE (from start-of-day base): begin an office working leg with NO travel theater.
// The day already opened an office/base line at doStartDay; this just moves the UI into a real
// "working at the office" state the tech can stay in all day or leave for a work order later.
async function doWorkAtOffice(){
  if (!_clockTapOk('doWorkAtOffice')) return;   // r514: same button pressed again within 2 s
  if (typeof hasPermission==='function' && !hasPermission('time.clock')) { showToast('You do not have permission to clock in','error'); return; }
  _clockSnapForUndo();   // r603: 5-minute Undo
  // r605 (Joe 12/20): a work order picked first = shop / prep time for that job, billed to it — the punch, the day's time
  // block and the timesheet line carry the WO; the pay category stays office. Nothing picked = plain Office / General.
  var _pid = window._clockPickedJobId || ((document.getElementById('clock-job-select')||{}).value) || '';
  var _pj = (_pid && _pid!=='office') ? (_getMyAssignedJobs().find(function(x){ return x.id===_pid; }) || null) : null;
  var _oj = _pj ? { id:_pj.id, name:_fieldJobLabel(_pj) } : null;
  var now=new Date();
  // Open (or update) the clock_session so the office LIVE board sees an office worker, exactly like a
  // field tech — office-only days were previously invisible on the board without a session row.
  if (!_clockState.sessionId){
    var sessionId=_clockNewId();
    var session={id:sessionId,user_id:_currentUser?_currentUser.id:null,user_name:_currentUser?_currentUser.full_name:'Unknown',
      job_id:_oj?_oj.id:'office',job_name:_oj?('At the office — '+_oj.name):'Office / General',status:'clocked_in',clock_in_at:(_clockState.dayStart||now).toISOString(),
      clock_in_lat:_clockState.gpsLat,clock_in_lng:_clockState.gpsLng,date:dateStr(now)};
    await _clockSubmit({kind:'session_upsert', row:session});
    _clockState.sessionId=sessionId;
  } else {
    await _clockSubmit({kind:'session_update', id:_clockState.sessionId, patch:{job_id:_oj?_oj.id:'office',job_name:_oj?('At the office — '+_oj.name):'Office / General',status:'clocked_in'}});
  }
  _clockState.status='office'; onClockStateChange('office');
  _clockState.jobId='office'; _clockState.jobName='Office / General';
  _clockState.officeJobId=_oj?_oj.id:null; _clockState.officeJobName=_oj?_oj.name:null;   // r605
  _clockState.dayStart=_clockState.dayStart||now;
  _clockState.todayEvents.push({type:'office_start',time:now,label:_oj?('At the office — '+_oj.name):'Working at the Office',jobId:_oj?_oj.id:'office',jobName:_oj?_oj.name:'Office / General',atOffice:true});
  _ensureClockDayEntry();
  await logTimeEvent('office_start',_clockState.gpsLat,_clockState.gpsLng,_clockState.gpsAccuracy,'',undefined,undefined,_oj);
  _clockArmUndo('office', _oj ? ('Working at the office — '+_clockShortJob(_oj.name,32)) : 'Working at the office');   // r603 / r605
  updateClockUI(); startClockTimer();
  showToast(_oj ? ('Working at the office on '+_clockShortJob(_oj.name,40)+' — billed to that job') : 'Working at the office — clock is running','success');
  scheduleEodReminder();
}

// #2 — RETURN TO OFFICE (from a work order): leave the site and head back to the office to keep
// working. Mirrors "Leave Site" but marks the return destination so the "Arrived" button lands the
// tech back in the office working state instead of ending the day.
async function doReturnToOffice(){
  if (!_clockTapOk('doReturnToOffice')) return;   // r514: same button pressed again within 2 s
  getGPS(async function(lat,lng,acc){
    var geo=checkGeofence(lat,lng,_clockState.jobId);
    var _gate=_geoGate('return', geo, lat, lng, acc, _clockState.jobId);   // GPS step 3: Block → "Ask the office"
    if(!_gate.go) return;
    _gate=await _geoGateClaimed(_gate);   // GPS step 4: an approval is used once, on any device
    if(!_gate.go) return;
    clearGeoAlert();
    _clockSnapForUndo(); var now=_gate.at||new Date();
    _clockState.onsiteMins+=Math.round((now-(_clockState.onsiteStart||now))/60000);
    _clockState.travelBackStart=now; _clockState.returnTo='office';
    if(_clockState.sessionId) await _clockSubmit({kind:'session_update', id:_clockState.sessionId, patch:{status:'returning'}});
    // distinct event type so a mid-return refresh restores "heading to the office" (not "end day").
    await logTimeEvent('return_office',lat,lng,acc,_gate.note||(geo.reason==='out_of_range'?'Outside geofence':null),_gate.at?_gate.at.toISOString():undefined);
    _clockState.status='returning';onClockStateChange('returning');
    _clockState.todayEvents.push({type:'return_office',time:now,lat:lat,lng:lng,label:'Left site — returning to office'});
    _clockArmUndo('leave','Heading back to the office');   // r441
    updateClockUI();startClockTimer();
    showToast('Heading back to the office','success');
  });
}

// #2 — ARRIVED AT THE OFFICE (from the returning state, returnTo==='office'): close the travel-back
// leg and resume an office working leg. The segment engine attributes the travel-back to the WO just
// left (it is that job's departure trip), and the fresh office leg starts here.
async function doArriveAtOffice(){
  if (!_clockTapOk('doArriveAtOffice')) return;   // r514: same button pressed again within 2 s
  getGPS(async function(lat,lng,acc){
    var now=new Date();
    var tb=_clockState.travelBackStart?Math.round((now-_clockState.travelBackStart)/60000):0;
    _clockState.travelBackMins+=tb; _clockState.travelBackStart=null;
    _clockState.status='office'; onClockStateChange('office'); _clockState.returnTo='base';
    _clockState.jobId='office'; _clockState.jobName='Office / General'; _clockState.onsiteStart=null;
    _clockState.todayEvents.push({type:'office_start',time:now,lat:lat,lng:lng,label:'Back at the Office',jobId:'office',jobName:'Office / General'});
    _ensureClockDayEntry();
    await logTimeEvent('office_start',lat,lng,acc);
    updateClockUI(); startClockTimer();
    showToast('Back at the office — clock still running','success');
  });
}

// PHASE 2 — ARRIVE ON SITE
async function doArriveOnSite(){
  if (!_clockTapOk('doArriveOnSite')) return;   // r514: same button pressed again within 2 s
  getGPS(async function(lat,lng,acc){
    var geo=checkGeofence(lat,lng,_clockState.jobId);
    var _gate=_geoGate('arrive', geo, lat, lng, acc, _clockState.jobId);   // GPS step 3: Block → "Ask the office"
    if(!_gate.go) return;
    _gate=await _geoGateClaimed(_gate);   // GPS step 4: an approval is used once, on any device
    if(!_gate.go) return;
    if(_gate.note){ clearGeoAlert(); }
    else if(geo.reason==='out_of_range'){
      showGeoAlert('⚠️ 📍 You are <strong>'+geo.distanceFt+' ft</strong> from the job site ('+geo.radiusFt+' ft required).<br>Proceeding — flagged for review.');
    } else {clearGeoAlert();}
    var now=_gate.at||new Date();
    // GPS step 1: the first arrival no longer sets the job's location (setJobAnchor retired)
    _clockState.travelOutMins=Math.round((now-_clockState.travelOutStart)/60000);
    _clockState.onsiteStart=now;
    // Baseline the break/lunch already taken earlier today so THIS leg's "On Site" timer only
    // discounts breaks taken during THIS leg — not the whole day's. Without this, arriving at a
    // second job after a lunch made the timer sit at 0:00:00 until the new leg exceeded that lunch.
    _clockState.onsiteBreakBase=_clockState.breakMins+_clockState.lunchMins;
    if(_clockState.sessionId) await _clockSubmit({kind:'session_update', id:_clockState.sessionId, patch:{status:'clocked_in'}});
    await logTimeEvent('clock_in',lat,lng,acc,_gate.note||(geo.reason==='out_of_range'?'Outside geofence':null),_gate.at?_gate.at.toISOString():undefined);
    _clockState.status='onsite';onClockStateChange('onsite');
    _clockState.todayEvents.push({type:'clock_in',time:now,lat:lat,lng:lng,label:'Arrived On Site',flagged:geo.reason==='out_of_range',jobId:_clockState.jobId,jobName:_clockState.jobName});
    updateClockUI();startClockTimer();showToast('Clocked in to '+_clockShortJob(_clockState.jobName,48),'success');
  });
}

// PHASE 3 — LEAVE SITE
async function doLeaveOnSite(overnight){
  overnight = (overnight===true);   // r628: "Staying overnight" — the punch carries the marker the server's overnight alert reads
  if (!_clockTapOk('doLeaveOnSite')) return;   // r514: same button pressed again within 2 s
  getGPS(async function(lat,lng,acc){
    var geo=checkGeofence(lat,lng,_clockState.jobId);
    var _gate=_geoGate('leave', geo, lat, lng, acc, _clockState.jobId);   // GPS step 3: Block → "Ask the office"
    if(!_gate.go) return;
    _gate=await _geoGateClaimed(_gate);   // GPS step 4: an approval is used once, on any device
    if(!_gate.go) return;
    clearGeoAlert();
    _clockSnapForUndo(); var now=_gate.at||new Date();
    _clockState.onsiteMins+=Math.round((now-_clockState.onsiteStart)/60000);
    _clockState.travelBackStart=now; _clockState.returnTo='base';
    if(_clockState.sessionId) await _clockSubmit({kind:'session_update', id:_clockState.sessionId, patch:{status:'returning'}});
    var _lvNote=_gate.note||(geo.reason==='out_of_range'?'Outside geofence':null);
    if (overnight) _lvNote='Staying overnight'+(_lvNote?' · '+_lvNote:'');
    await logTimeEvent('clock_out',lat,lng,acc,_lvNote,_gate.at?_gate.at.toISOString():undefined);
    _clockState.status='returning';onClockStateChange('returning');
    _clockState.todayEvents.push({type:'clock_out',time:now,lat:lat,lng:lng,label:overnight?'Left Job Site — staying overnight':'Left Job Site',flagged:geo.reason==='out_of_range'});
    _clockArmUndo('leave',overnight?'Staying overnight — heading to the hotel':'Heading back to base');   // r441
    updateClockUI();showToast(overnight?'Clocked out — heading to the hotel. Tap Arrived when you get there.':'Clocked out — traveling back','info');
  });
}

// ============================================================
// GPS step 4 — SITE-ONLY CLOCK (pay starts at the job site). No Start Day, no travel, no home base: the person taps a
// job card → "Clock in at <job>" when they get there, and "Clock out" when they leave. Each tap is checked against that
// job's site point with the company's Off / Flag / Block (+ "Ask the office"), exactly like Arrive / Leave site. Breaks
// and lunch work as usual. The day record is the normal one (paid = clock-in to clock-out minus lunch = time on site),
// so payroll reads it the same way. A second job the same day = clock in there again (its own record, like a 2nd shift).
// ============================================================
var _siteClockPick = '';
function siteClockPick(id){ _siteClockPick = id; updateClockUI(); }
async function doSiteClockIn(jobId){
  if (!_clockTapOk('doSiteClockIn')) return;
  if (typeof hasPermission==='function' && !hasPermission('time.clock')) { showToast('You do not have permission to clock in','error'); return; }
  if (_clockState.status!=='out'){ showToast('You are already on the clock','warning'); return; }
  if (await _clockSealedTodayStop()) return;   // r547
  jobId = (jobId && typeof jobId==='string') ? jobId : _siteClockPick;
  var j = _getMyAssignedJobs().find(function(x){ return x.id===jobId; });
  if (!j){ showToast('Tap one of your jobs first','warning'); return; }
  var jobName = _fieldJobLabel(j)+(j.customer?' — '+j.customer:'');
  getGPS(async function(lat,lng,acc){
    var geo=checkGeofence(lat,lng,jobId);
    var _gate=_geoGate('arrive', geo, lat, lng, acc, jobId);
    if(!_gate.go) return;
    _gate=await _geoGateClaimed(_gate);
    if(!_gate.go) return;
    if(_gate.note){ clearGeoAlert(); }
    else if(geo.reason==='out_of_range'){ showGeoAlert('⚠️ 📍 You are <strong>'+geo.distanceFt+' ft</strong> from the job site ('+geo.radiusFt+' ft required).<br>Proceeding — flagged for review.'); }
    else { clearGeoAlert(); }
    var now=_gate.at||new Date();
    var sessionId=_clockNewId();
    await _clockSubmit({kind:'session_upsert', row:{ id:sessionId, user_id:_currentUser?_currentUser.id:null, user_name:_currentUser?_currentUser.full_name:'Unknown',
      job_id:jobId, job_name:jobName, status:'clocked_in', clock_in_at:now.toISOString(), clock_in_lat:lat, clock_in_lng:lng, date:dateStr(now) }});
    _clockState.sessionId=sessionId;
    _clockState.jobId=jobId; _clockState.jobName=jobName;
    _clockState.dayStart=now; _clockState.homebaseStart=null; _clockState.travelOutStart=null; _clockState.travelOutMins=0;
    _clockState.onsiteStart=now; _clockState.onsiteBreakBase=_clockState.breakMins+_clockState.lunchMins;
    _clockState.gpsLat=lat; _clockState.gpsLng=lng; _clockState.gpsAccuracy=acc;
    _clockState.status='onsite'; onClockStateChange('onsite');
    _clockState.todayEvents.push({type:'clock_in',time:now,lat:lat,lng:lng,label:'Clocked in on site',flagged:geo.reason==='out_of_range',jobId:jobId,jobName:jobName});
    await logTimeEvent('clock_in',lat,lng,acc,_gate.note||(geo.reason==='out_of_range'?'Outside geofence':null),_gate.at?_gate.at.toISOString():undefined);
    _ensureClockDayEntry();
    _siteClockPick='';
    updateClockUI(); startClockTimer(); scheduleEodReminder();
    showToast('Clocked in at '+_clockShortJob(jobName,48),'success');
  });
}
async function doSiteClockOut(){
  if (!_clockTapOk('doSiteClockOut')) return;
  if (_clockState.status!=='onsite'){ showToast(_clockState.status==='break'||_clockState.status==='lunch' ? 'End your break or lunch first' : 'You are not clocked in on a job','warning'); return; }
  var _go = function(){
    getGPS(async function(lat,lng,acc){
      var geo=checkGeofence(lat,lng,_clockState.jobId);
      var _gate=_geoGate('leave', geo, lat, lng, acc, _clockState.jobId);
      if(!_gate.go) return;
      _gate=await _geoGateClaimed(_gate);
      if(!_gate.go) return;
      clearGeoAlert();
      // one punch ends the day: day_end, marked site_only, judged by the server against this job's site point
      _doArriveBackActual({ siteOut:{ lat:lat, lng:lng, acc:acc, at:_gate.at||null, note:_gate.note||(geo.reason==='out_of_range'?'Outside geofence':'') } });
    });
  };
  if (typeof checkFieldLogBeforeClockOut === 'function') { checkFieldLogBeforeClockOut(_go); return; }
  _go();
}

// PHASE 4 — ARRIVE BACK / END DAY
async function doArriveBack(){
  if (!_clockTapOk('doArriveBack')) return;   // r514: same button pressed again within 2 s
  // Check for incomplete field logs before ending the day
  if (typeof checkFieldLogBeforeClockOut === 'function') {
    checkFieldLogBeforeClockOut(function(){
      _doArriveBackActual();
    });
    return;
  }
  _doArriveBackActual();
}

// r44: compute a clock day's PAID minutes correctly. PAID = the whole clocked span (base/office +
// travel + on-site + paid breaks) MINUS unpaid lunch. Base/office time — before "Start Travel" — now
// counts as paid (Joe, 2026-10-30). The OLD formula (travel + onsite + break) was wrong three ways: it
// dropped base time entirely, never subtracted a lunch taken while on-site, and added break on top of an
// on-site figure that already contained it (double-count). On Lisa's test day (7:33a start-at-base →
// 3:46p out, 45m lunch) the old math gave 5h51m; this gives the correct 7h28m. Pure + unit-tested.
// Returns a consistent breakdown where office + travel + onsite === totalPaid; break/lunch are
// informational (break is already inside the paid time; lunch is excluded).
function _computeClockDayTotals(st, endTime){
  st = st || {};
  var t0 = st.homebaseStart || st.dayStart;
  if (!t0 && st.todayEvents && st.todayEvents.length) { try { t0 = new Date(st.todayEvents[0].time); } catch(e){} }
  if (!t0) t0 = endTime;
  var spanMins  = Math.max(0, Math.round((endTime - t0)/60000));
  var lunch     = st.lunchMins || 0;
  var brk       = st.breakMins || 0;
  var travel    = (st.travelOutMins||0) + (st.travelBackMins||0);
  var totalPaid = Math.max(0, spanMins - lunch);          // base + travel + onsite + break paid; lunch unpaid
  var firstMove = st.travelOutStart || st.onsiteStart || null;
  var baseMins;
  if (st.homebaseStart && firstMove)       baseMins = Math.max(0, Math.round((firstMove - st.homebaseStart)/60000));
  else if (st.homebaseStart && !firstMove) baseMins = totalPaid;   // started at base and never left → whole paid day is base/office
  else                                     baseMins = 0;           // went straight to travel (no base phase)
  if (baseMins > totalPaid) baseMins = totalPaid;
  if (travel  > totalPaid - baseMins) travel = Math.max(0, totalPaid - baseMins);
  var onsite = Math.max(0, totalPaid - baseMins - travel);        // remainder is on-site (includes any paid break)
  return { totalPaidMins: totalPaid, officeMins: baseMins, travelMins: travel, onsiteMins: onsite, breakMins: brk, lunchMins: lunch };
}

// r49 — split a clock day across LOCAL midnight(s), cap a runaway at 24h, and flag.
// Fixes two things the 435-hour Dawn record exposed: (1) a forgotten clock-out banked the whole multi-day
// span as paid, and (2) overnight work belongs partly to each calendar day. Pure + unit-tested.
//   t0, endTime : Date (span start/end); st : the clock state (for the r44 breakdown).
//   LONG_DAY_MINS : paid minutes above which a day is flagged for office review (not truncated).
// Rules: cap the span at 24h (autoStopped); split [t0, end] at each local midnight into one segment per
// calendar day; allocate the r44 breakdown proportionally by each segment's span (last segment absorbs the
// rounding remainder, so the pieces sum EXACTLY to the whole). A normal same-day shift → one segment,
// identical to before. Returns { autoStopped, crossesMidnight, segments:[{date, totalPaidMins, officeMins,
// travelMins, onsiteMins, breakMins, lunchMins, longDayFlagged}] }.
function _localDateStr(d){ return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); }
function _splitClockDay(t0, endTime, st, LONG_DAY_MINS){
  LONG_DAY_MINS = LONG_DAY_MINS || (16*60);
  var MAX = (((typeof payrollCfg==='function') ? payrollCfg().autoStopHours : 24) || 24)*60*60000;   // r322: Settings → Time & Payroll
  var autoStopped = false;
  if (endTime - t0 > MAX){ endTime = new Date(t0.getTime()+MAX); autoStopped = true; }
  var full = _computeClockDayTotals(st, endTime);          // breakdown over the (capped) span
  var totalSpanMs = Math.max(1, endTime - t0);
  // one segment per local calendar day the span touches
  var segs = [], cur = new Date(t0.getTime());
  while (cur < endTime){
    var nextMid = new Date(cur.getFullYear(), cur.getMonth(), cur.getDate()+1, 0,0,0,0); // next LOCAL midnight
    var segEnd  = (nextMid < endTime) ? nextMid : endTime;
    segs.push({ startMs:cur.getTime(), endMs:segEnd.getTime(), date:_localDateStr(cur) });
    cur = segEnd;
  }
  if (!segs.length) segs.push({ startMs:t0.getTime(), endMs:endTime.getTime(), date:_localDateStr(t0) });
  // proportional allocation; last segment takes the remainder so sums are exact
  function alloc(total){
    var out=[], acc=0;
    for (var i=0;i<segs.length;i++){
      if (i===segs.length-1){ out.push(Math.max(0, total-acc)); }
      else { var v=Math.round(total * ((segs[i].endMs-segs[i].startMs)/totalSpanMs)); out.push(v); acc+=v; }
    }
    return out;
  }
  var paid=alloc(full.totalPaidMins), off=alloc(full.officeMins), trav=alloc(full.travelMins),
      ons=alloc(full.onsiteMins), brk=alloc(full.breakMins), lun=alloc(full.lunchMins);
  segs.forEach(function(s,i){
    s.totalPaidMins=paid[i]; s.officeMins=off[i]; s.travelMins=trav[i];
    s.onsiteMins=ons[i]; s.breakMins=brk[i]; s.lunchMins=lun[i];
    s.longDayFlagged = autoStopped || s.totalPaidMins > LONG_DAY_MINS;
  });
  return { autoStopped:autoStopped, crossesMidnight:segs.length>1, segments:segs };
}

// #2 (per-destination segments) — replay the day's EVENT timeline into ORDERED segments, each
// attributed to ONE destination (office or a specific WO), so a day that bounces office↔WO↔WO is
// split for per-job labor costing. PURE + unit-tested. Derived from the SAME event timeline that
// restoreClockSession replays, so it can never drift from the punches and needs no new offline plumbing.
//
// INVARIANT (payroll): for a plain LINEAR day (base → one WO → home) the aggregate officeMins/
// travelMins/onsiteMins/breakMins/lunchMins across segments is IDENTICAL to _computeClockDayTotals;
// and sum(segments.paidMins) === span − lunch for ANY day. The clock's own workDay stays the
// authoritative payroll total — segments are an ADDITIVE breakdown. Proven red-then-green (hardening_proof).
//
// events: [{ type|event_type, time|timestamp, jobId|job_id, jobName|job_name }], any order (sorted here).
//   Types: day_start, office_start, travel_start, clock_in, job_change, clock_out, break_start,
//   break_end, lunch_start, lunch_end, day_end. `time` may be Date | ms | ISO.
// A segment: { dest:'office'|'<woId>', woLabel, startMs, endMs,
//              officeMins, travelMins, onsiteMins, breakMins, lunchMins, paidMins }.
// Legacy-matching semantics: onsite/office INCLUDE any paid break taken there (break ALSO reported
// separately, informational); lunch is unpaid and excluded from paidMins.
var _OFFICE_DEST = 'office';
// r605: a work order's label cut to fit a status line / Undo bar (the Itron WO description is ~17,700 characters)
function _clockShortJob(n, max){ n=String(n||''); max=max||40; return n.length>max ? n.slice(0,max-2)+'…' : n; }
function _buildDaySegments(events){
  function ms(x){ return x==null?null:(x instanceof Date?x.getTime():(typeof x==='number'?x:new Date(x).getTime())); }
  var evs = (events||[])
    .map(function(e){ return { type:e.type||e.event_type, t:ms(e.time!=null?e.time:e.timestamp),
                               jobId:e.jobId||e.job_id||null, jobName:e.jobName||e.job_name||null }; })
    .filter(function(e){ return e.type && e.t!=null; })
    .sort(function(a,b){ return a.t-b.t; });
  if (!evs.length) return [];
  // Forward-state set BY each event (holds until the next event).
  function applyEvent(cur, e){
    switch(e.type){
      case 'day_start':     return { dest:_OFFICE_DEST, destLabel:'Office / General', phase:'office', atOffice:true };
      // r605: office time picked against a work order is that job's time block (billed to it), still office minutes
      case 'office_start':  return (e.jobId && e.jobId!==_OFFICE_DEST)
                              ? { dest:e.jobId, destLabel:e.jobName||'', phase:'office', atOffice:true }
                              : { dest:_OFFICE_DEST, destLabel:'Office / General', phase:'office', atOffice:true };
      case 'travel_start':  return { dest:e.jobId||cur.dest, destLabel:e.jobName||cur.destLabel, phase:'travel' };
      case 'clock_in':      return { dest:e.jobId||cur.dest, destLabel:e.jobName||cur.destLabel, phase:'onsite' };
      case 'job_change':    return { dest:e.jobId||cur.dest, destLabel:e.jobName||cur.destLabel, phase:'travel' };
      case 'clock_out':
      case 'return_office': return { dest:cur.dest, destLabel:cur.destLabel, phase:'travel' };  // departing this WO
      case 'break_start':   return { dest:cur.dest, destLabel:cur.destLabel, phase:'break', atOffice:cur.atOffice };
      case 'break_end':     return { dest:cur.dest, destLabel:cur.destLabel, phase:((cur.atOffice||cur.dest===_OFFICE_DEST)?'office':'onsite'), atOffice:cur.atOffice };
      case 'lunch_start':   return { dest:cur.dest, destLabel:cur.destLabel, phase:'lunch', atOffice:cur.atOffice };
      case 'lunch_end':     return { dest:cur.dest, destLabel:cur.destLabel, phase:((cur.atOffice||cur.dest===_OFFICE_DEST)?'office':'onsite'), atOffice:cur.atOffice };
      case 'day_end':       return { dest:cur.dest, destLabel:cur.destLabel, phase:'ended' };
      default:              return cur;
    }
  }
  function blank(dest,label,startMs){
    return { dest:dest, woLabel:(dest===_OFFICE_DEST?'Office / General':(label||'')), startMs:startMs, endMs:startMs,
             _officeMs:0,_travelMs:0,_onsiteMs:0,_breakMs:0,_lunchMs:0,
             officeMins:0, travelMins:0, onsiteMins:0, breakMins:0, lunchMins:0, paidMins:0 };
  }
  function closeSeg(seg,endMs){
    seg.endMs = endMs;
    seg.officeMins = Math.round(seg._officeMs/60000);
    seg.travelMins = Math.round(seg._travelMs/60000);
    seg.onsiteMins = Math.round(seg._onsiteMs/60000);
    seg.breakMins  = Math.round(seg._breakMs/60000);
    seg.lunchMins  = Math.round(seg._lunchMs/60000);
    seg.paidMins   = seg.officeMins + seg.travelMins + seg.onsiteMins;   // break already inside onsite/office; lunch unpaid
    delete seg._officeMs; delete seg._travelMs; delete seg._onsiteMs; delete seg._breakMs; delete seg._lunchMs;
    return seg;
  }
  function accrue(seg, phase, dest, durMs, atOffice){
    if (durMs<=0) return;
    if (phase==='office')      seg._officeMs += durMs;
    else if (phase==='travel') seg._travelMs += durMs;
    else if (phase==='onsite') seg._onsiteMs += durMs;
    else if (phase==='break'){ ((atOffice||dest===_OFFICE_DEST)?seg._officeMs+=durMs:seg._onsiteMs+=durMs); seg._breakMs += durMs; }
    else if (phase==='lunch')  seg._lunchMs += durMs;
  }
  var segs=[], cur={dest:null,destLabel:null,phase:null}, seg=null;
  for (var i=0;i<evs.length;i++){
    cur = applyEvent(cur, evs[i]);
    if (cur.dest==null) continue;                 // before the first day_start
    if (!seg || seg.dest!==cur.dest){             // destination change → boundary
      if (seg) closeSeg(seg, evs[i].t), segs.push(seg);
      seg = blank(cur.dest, cur.destLabel, evs[i].t);
    } else if (cur.dest!==_OFFICE_DEST && cur.destLabel) {
      seg.woLabel = cur.destLabel;
    }
    var nextT = (i+1<evs.length) ? evs[i+1].t : evs[i].t;
    accrue(seg, cur.phase, cur.dest, Math.max(0, nextT-evs[i].t), cur.atOffice);
    seg.endMs = nextT;
  }
  if (seg){ closeSeg(seg, seg.endMs); segs.push(seg); }
  return segs;
}

// r598: has the shift this device thinks is running already been closed on the server (ended on another device)?
// Returns the Date it ended, or null (still open, unknown, offline, slow answer, or punches still waiting to send here).
async function _clockShiftEndedElsewhere(){
  try {
    if (typeof _sb==='undefined' || !_sb || !_clockState.sessionId) return null;
    if (typeof navigator!=='undefined' && navigator.onLine===false) return null;
    if (typeof _clockPending==='function' && _clockPending()>0) return null;
    var q = _sb.from('clock_sessions').select('clock_out_at').eq('id', _clockState.sessionId).maybeSingle();
    var r = await Promise.race([q, new Promise(function(res){ setTimeout(function(){ res(null); }, 3000); })]);
    if (r && !r.error && r.data && r.data.clock_out_at) return new Date(r.data.clock_out_at);
  } catch(e){}
  return null;
}
var _arriveBackBusy=false;   // r322: one end-of-day at a time (a double tap wrote the same shift twice)
async function _doArriveBackActual(opts){
  var _site = (opts && typeof opts==='object' && opts.siteOut) ? opts.siteOut : null;   // GPS step 4: a site-only clock-out — location already taken and checked
  opts = (opts && typeof opts==='object' && opts.endAt) ? opts : null;   // r502: {endAt, forgot} = a forgotten clock-out ended at the time the person gave
  if (_arriveBackBusy || _clockState.status==='out') return;
  _arriveBackBusy=true;
  // r598: second guard — before ending the day, ask the server whether this shift was already ended on another device
  // (a phone left open for hours). If it was, nothing is sent: the screen is brought up to date instead. Waits at most
  // 3 s, and only when online — a weak signal never blocks End Day (the wake check in _refreshClockView covers the rest).
  if (!opts && !_site) {
    var _endedAt = await _clockShiftEndedElsewhere();
    if (_endedAt) {
      _arriveBackBusy=false;
      try { showToast('Your day was already ended at '+_endedAt.toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'})+' on another device — nothing changed.','info',7000); } catch(e){}
      if (typeof restoreClockSession==='function') { _clockResyncAt=0; restoreClockSession({resync:true}); }
      return;
    }
  }
  var _gps = _site ? function(cb){ cb(_site.lat, _site.lng, _site.acc); } : opts ? function(cb){ cb(null,null,null); } : getGPS;   // the person isn't where they left — no location for a past moment
  _gps(async function(lat,lng,acc){
   try {
    if (_clockState.status==='out') return;
    var now = opts ? new Date(opts.endAt) : (_site && _site.at) ? new Date(_site.at) : new Date();
    var travelBackMins=_clockState.travelBackStart?Math.round((now-_clockState.travelBackStart)/60000):0;
    _clockState.travelBackMins+=travelBackMins;
    var _dt=_computeClockDayTotals(_clockState, now);
    var totalTravel=_dt.travelMins;
    var totalOnsite=_dt.onsiteMins;
    var totalPaid=_dt.totalPaidMins;
    // Lunch enforcement — spec Section 5
    var lunchFlag=false;
    if(totalPaid>360&&_clockState.lunchCount===0) lunchFlag=true;
    if(_clockState.lunchCount>0&&_clockState.lunchMins<30) lunchFlag=true;
    if(lunchFlag){
      var confirmed=await showLunchFlagModal(totalPaid);
      if(!confirmed) return;
    }
    await logTimeEvent('day_end',lat,lng,acc, opts ? ('Forgot to clock out — time given by '+((opts.forgot&&opts.forgot.by)||'')) : ((_site && _site.note) || ''), now.toISOString());
    // r18: close the cloud session so OTHER devices and the office dashboard see the day is done.
    // Without this the open session lingered at 'returning' and a second device showed "traveling"
    // after the tech had already arrived back. Goes through the offline queue so it works with no signal.
    if(_clockState.sessionId) await _clockSubmit({kind:'session_update', id:_clockState.sessionId, patch:{status:'out', clock_out_at: now.toISOString()}});
    _clockState.todayEvents.push({type:'day_end',time:now,label:'Arrived Back — Day Complete'});

    // Persist completed work day(s) to DB for history. r49: split across local midnight so overnight work
    // lands on each calendar day, and cap a forgotten clock-out at 24h (flagged) instead of banking the
    // whole multi-day span. A normal same-day shift yields exactly one workDay, as before.
    if (!DB.workDays) DB.workDays = [];
    var _t0 = _clockState.homebaseStart || _clockState.dayStart ||
              (_clockState.todayEvents && _clockState.todayEvents.length ? new Date(_clockState.todayEvents[0].time) : now);
    // r322: only THIS shift's punches — the earlier shift(s) of the same day are already saved with their own
    // record (before, every later record re-carried them, and its per-job segments double-counted job costing).
    var _shiftEv = _clockState.todayEvents, _prevEnd = -1;
    for (var _ei=0; _ei<_shiftEv.length-1; _ei++){ if (_shiftEv[_ei] && _shiftEv[_ei].type==='day_end') _prevEnd=_ei; }
    var _evInStartOrder = _shiftEv.slice(_prevEnd+1).map(function(e){ return Object.assign({},e,{time:e.time instanceof Date?e.time.toISOString():e.time}); });
    var _split = _splitClockDay(_t0, now, _clockState);
    // #2: per-DESTINATION segments (office/WO legs) derived from the SAME event timeline. On a
    // same-day shift these replace the linear office/travel/onsite split with the ACCURATE breakdown
    // (pay-neutral — totalPaidMins is unchanged) and ride along for per-job costing + the day ribbon.
    var _destSegs = _buildDaySegments(_evInStartOrder);
    var _sameDay = !_split.crossesMidnight;
    // r322: one id per clock SESSION, so two devices (or a retry) closing the same shift write ONE record
    var _baseId = _clockState.sessionId ? 'wd-s-'+String(_clockState.sessionId).replace(/[^A-Za-z0-9]/g,'') : 'wd-'+Date.now();
    var _dayEndRecs = [];   // r340: every record this clock-out writes — each is sent to the cloud right away below
    _split.segments.forEach(function(seg, i){
      var _rec = {
        id:            i===0 ? _baseId : _baseId+'-'+i,
        techName:      _currentUser ? _currentUser.full_name : 'Unknown',
        techId:        _currentUser ? _currentUser.id : null,
        date:          seg.date,
        travelMins:    seg.travelMins,
        onsiteMins:    seg.onsiteMins,
        officeMins:    seg.officeMins,       // r44: base/office time counted (and paid)
        breakMins:     seg.breakMins,        // informational — already inside the paid onsite/office time
        lunchMins:     seg.lunchMins,        // informational — unpaid, excluded from totalPaidMins
        totalPaidMins: seg.totalPaidMins,
        jobName:       _clockState.jobName||'',
        // punches go on the FIRST calendar day's record (they describe the one continuous shift)
        events:        i===0 ? _evInStartOrder : [],
        lunchFlagged:  lunchFlag && i===0,
        autoStopped:   !!_split.autoStopped,          // 24h runaway cap hit
        forgotOut:     (opts && opts.forgot) ? opts.forgot : undefined,   // r502: ended later at a time the person gave — office checks it
        longDayFlagged:!!seg.longDayFlagged           // over the review threshold → office should eyeball
      };
      if (i===0 && _destSegs.length){
        if (_sameDay){
          // accurate per-destination aggregate; reconcile the DISPLAY components to the authoritative
          // paid total (pay reads totalPaidMins only, so this moves zero pay — proven in hardening_proof #7).
          var _agg=_destSegs.reduce(function(a,s){ a.o+=s.officeMins;a.t+=s.travelMins;a.n+=s.onsiteMins;a.b+=s.breakMins; return a; },{o:0,t:0,n:0,b:0});
          var _diff=seg.totalPaidMins-(_agg.o+_agg.t+_agg.n);
          if(_diff!==0){ if(_agg.n>=_agg.o&&_agg.n>=_agg.t)_agg.n+=_diff; else if(_agg.o>=_agg.t)_agg.o+=_diff; else _agg.t+=_diff; }
          _rec.officeMins=_agg.o; _rec.travelMins=_agg.t; _rec.onsiteMins=_agg.n; _rec.breakMins=_agg.b;
        }
        _rec.segments=_destSegs;   // per-destination breakdown (office/WO) for costing + the day-ribbon board
      }
      var _ix = DB.workDays.findIndex(function(x){ return x && x.id===_rec.id; });
      if (_ix>=0) DB.workDays[_ix]=_rec; else DB.workDays.push(_rec);
      _dayEndRecs.push(_rec);
    });
    // r340: SEND THE DAY NOW (Addendum 2 rule 6). Before r340 the clock-out only saved on the device and left the
    // records to the background full save — measured 2026-12-04: a tech's overnight clock-out never reached the cloud
    // (prod: 11 closed clock sessions in 14 days with no payroll record for that person that day).
    _dayEndRecs.forEach(function(r){ try { if (typeof _pushWorkDayToCloud==='function') _pushWorkDayToCloud(r); } catch(_pe){} });
    // r49: report the CAPPED sum across segments (not the raw span) so a 24h-capped runaway doesn't toast
    // "435h", and an overnight shift's reported total matches the two day records that were written.
    // r342: report from the records actually written (the reconciled per-destination totals payroll reads), not the
    // raw split pieces — live 2026-12-04 the toast said "0m travel" while the saved record held 4 min travel.
    var _capTotal  = _dayEndRecs.reduce(function(s,x){ return s+(x.totalPaidMins||0); }, 0);
    var _capOnsite = _dayEndRecs.reduce(function(s,x){ return s+(x.onsiteMins||0);   }, 0);
    var _capTravel = _dayEndRecs.reduce(function(s,x){ return s+(x.travelMins||0);   }, 0);
    saveDB();
    showToast((opts ? 'Day ended at '+_tcFmt12(_hhmm(now))+' — the office will check it. ' : 'Day complete — ')+formatMinutes(_capTotal)+' total paid ('+formatMinutes(_capOnsite)+' on site, '+formatMinutes(_capTravel)+' travel)'+(_split.autoStopped?' · ⚠ auto-stopped at 24h — flagged for office':''),'success',6000);
    clearInterval(_clockState.timerInterval);
    _clockState.status='out';onClockStateChange('out');_clockState.sessionId=null;
    _clockState.travelOutStart=null;_clockState.onsiteStart=null;_clockState.travelBackStart=null;
    _clockState.dayStart=null;_clockState.homebaseStart=null;
    _clockState.travelOutMins=0;_clockState.onsiteMins=0;
    _clockState.travelBackMins=0;_clockState.breakMins=0;_clockState.lunchMins=0;_clockState.lunchCount=0;
    _clockState.returnTo='base';
    if (opts && _localDateStr(now) !== getTodayISO()) _clockState.todayEvents=[];   // r535: an earlier day's punches aren't "today's activity"
    _eodReminderShown=false;hideEodReminder();updateClockUI();
    _writeClockSegmentEntries(_destSegs, _capTotal, opts ? now : null);   // r43/r49/#2: close the day line, split into per-destination itemized rows when the day bounced
   } finally { _arriveBackBusy=false; }
  });
  setTimeout(function(){ _arriveBackBusy=false; }, 120000);   // safety: never leave the guard stuck if GPS never answers
}

// r43 PHASE 1 — "the clock IS the timesheet." Clocking in opens ONE itemized time_entries line for the
// day (in-progress, no end), so the tech's timesheet shows it immediately and they just open it to add
// what-they-did + materials — never re-typing the time. Clock-out closes it. The line is CLOCK-SOURCED
// (is_manual=false + clock_in set, plus an in-memory `source:'clock'` flag) and is EXCLUDED from payroll
// and summary aggregation — those keep reading the clock's authoritative workDay — so this moves ZERO
// payroll minutes. It starts unverified (is_approved=false) → office "Verify" gate (spec Decision 3).
function _isClockEntry(e){ return !!(e && (e.source==='clock' || (e.isManual===false && e.clockIn))); }
// r502: the day line belongs to the day the clock STARTED — a day closed after midnight (overnight, or a forgotten
// clock-out answered the next morning) closes its own line instead of leaving it open forever.
function _clockDayDate(){
  try { if (_clockState && _clockState.dayStart){ var d=(_clockState.dayStart instanceof Date)?_clockState.dayStart:new Date(_clockState.dayStart); if(!isNaN(d)) return _localDateStr(d); } } catch(e){}
  return getTodayISO();
}
function _clockDayEntryId(){
  var tid = (_currentUser && _currentUser.id) ? _currentUser.id : 'self';
  return 'te-clock-'+tid+'-'+_clockDayDate();
}
function _findClockDayEntry(){
  var id=_clockDayEntryId();
  return (DB.timeEntries||[]).find(function(e){ return e && e.id===id && !e.deleted; });
}
function _hhmm(d){ return String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0'); }
function _ensureClockDayEntry(){
  try {
    if (!_currentUser) return;
    var jid = _clockState.jobId || '';
    var isOffice = (!jid || jid==='office');
    var existing = _findClockDayEntry();
    // r412: a line closed by "Started by mistake — undone" is reopened by the real Start Day the same day
    if (existing && existing.endTime && existing.notes === 'Started by mistake — undone') {
      var _rn = new Date();
      existing.startTime = _hhmm(_rn); existing.endTime = ''; existing.clockOut = null; existing.clockIn = _rn.toISOString();
      existing.totalMins = 0; existing.totalHours = 0; existing.notes = '';
      (existing.auditTrail = existing.auditTrail || []).push({ action:'clock-day-open', by:(_currentUser.full_name||'self'), at:_rn.toISOString() });
      saveDB(); if (typeof _pushTimeEntryToSupabase==='function') _pushTimeEntryToSupabase(existing);
    }
    if (existing){
      // first real job of the day fills the WO on the day line if it started at base (office)
      if (!existing.woId && !isOffice){
        existing.woId=jid; existing.jobId=jid; existing.entryType='work';
        existing.woLabel=_clockState.jobName||existing.woLabel;
        saveDB(); if (typeof _pushTimeEntryToSupabase==='function') _pushTimeEntryToSupabase(existing);
        if (typeof autoPromoteWOStatus==='function') autoPromoteWOStatus(jid);   // r54: clock-in → NEW becomes In Progress
      }
      return;
    }
    var now = new Date();
    var entry = {
      id:         _clockDayEntryId(),
      techName:   _currentUser.full_name || 'Unknown',
      userId:     _currentUser.id || null,
      date:       _clockDayDate(),
      entryType:  isOffice ? 'office' : 'work',
      startTime:  _hhmm((_clockState.dayStart && _clockState.dayStart < now && _localDateStr(new Date(_clockState.dayStart))===_localDateStr(now)) ? new Date(_clockState.dayStart) : now),   // r504: a late-entered start
      endTime:    '',
      totalHours: 0, totalMins: 0,
      isPaid:     true,
      woId:       isOffice ? '' : jid,
      jobId:      isOffice ? '' : jid,
      woLabel:    _clockState.jobName || (isOffice ? 'Office / General' : ''),
      notes:      '',
      isManual:   false,              // clock-sourced marker (durable; survives cloud round-trip)
      source:     'clock',            // in-memory convenience marker
      clockIn:    now.toISOString(),
      isApproved: false,              // "needs review" until office verifies
      addedBy:    _currentUser.full_name || 'Unknown',
      addedAt:    now.toISOString(),
      auditTrail: [{ action:'clock-day-open', by:(_currentUser.full_name||'self'), at:now.toISOString() }]
    };
    if (!DB.timeEntries) DB.timeEntries = [];
    DB.timeEntries.push(entry);
    saveDB();
    if (typeof _pushTimeEntryToSupabase==='function') _pushTimeEntryToSupabase(entry);
    if (!isOffice && jid && typeof autoPromoteWOStatus==='function') autoPromoteWOStatus(jid);   // r54: clock-in → NEW becomes In Progress
    if (typeof loadTimesheets==='function') { try { loadTimesheets(); } catch(e){} }
  } catch(e){ console.warn('[clock day entry]', e && e.message); }
}
function _closeClockDayEntry(totalPaidMins, endAt){
  try {
    var entry = _findClockDayEntry();
    if (!entry) return;
    var now = endAt ? new Date(endAt) : new Date();   // r502: a forgotten clock-out closes at the time given
    entry.endTime     = _hhmm(now);
    entry.totalMins   = (totalPaidMins!=null) ? totalPaidMins : (entry.totalMins||0);
    entry.totalHours  = Math.round((entry.totalMins/60)*100)/100;
    entry.clockOut    = now.toISOString();
    entry.breakMinutes= (_clockState.breakMins||0)+(_clockState.lunchMins||0);
    if (!entry.woLabel && _clockState.jobName) entry.woLabel = _clockState.jobName;
    (entry.auditTrail=entry.auditTrail||[]).push({ action:'clock-day-close', by:(_currentUser?_currentUser.full_name:'self'), at:now.toISOString() });
    saveDB();
    if (typeof _pushTimeEntryToSupabase==='function') _pushTimeEntryToSupabase(entry);
    if (typeof loadTimesheets==='function') { try { loadTimesheets(); } catch(e){} }
  } catch(e){ console.warn('[clock day entry close]', e && e.message); }
}

// #2 — at day-end, materialize the clock-sourced itemized line(s): ONE time_entries row per
// DESTINATION segment (office or WO), each carrying its own hours + WO so office/costing sees the day
// broken out by job. Seg 0 REUSES the live open day row (closes it) for backward-compat; extra legs
// get deterministic ids. All stay clock-sourced (is_manual=false + clockIn) so they remain EXCLUDED
// from _rebuildDaySummary — zero payroll movement, exactly like the single-row model. A 0/1-segment
// (plain linear) day falls straight through to the original _closeClockDayEntry, byte-identical.
function _writeClockSegmentEntries(destSegs, capTotalMins, endAt){
  try {
    if (!_currentUser){ _closeClockDayEntry(capTotalMins, endAt); return; }
    if (!destSegs || destSegs.length<=1){ _closeClockDayEntry(capTotalMins, endAt); return; }
    if (!DB.timeEntries) DB.timeEntries = [];
    var base = _findClockDayEntry();            // seg 0 reuses this open row (if present)
    var who = _currentUser.full_name || 'Unknown';
    destSegs.forEach(function(sg, i){
      var isOffice = (sg.dest===_OFFICE_DEST);
      var sMs=sg.startMs, eMs=sg.endMs;
      var reuse = (i===0 && base);
      var row = reuse ? base : {
        id:        _clockDayEntryId()+(i===0?'':'-s'+i),
        techName:  who, userId:(_currentUser.id||null), date:_clockDayDate(),
        isPaid:true, isManual:false, source:'clock', isApproved:false,
        addedBy:who, addedAt:new Date().toISOString(),
        auditTrail:[{action:'clock-segment-open', by:who, at:new Date(sMs).toISOString()}]
      };
      row.entryType  = isOffice?'office':'work';
      row.startTime  = _hhmm(new Date(sMs));
      row.endTime    = _hhmm(new Date(eMs));
      row.totalMins  = sg.paidMins;
      row.totalHours = Math.round((sg.paidMins/60)*100)/100;
      row.woId       = isOffice?'':sg.dest;
      row.jobId      = isOffice?'':sg.dest;
      row.woLabel    = sg.woLabel || (isOffice?'Office / General':'');
      row.clockIn    = new Date(sMs).toISOString();
      row.clockOut   = new Date(eMs).toISOString();
      row.breakMinutes = sg.breakMins||0;
      (row.auditTrail=row.auditTrail||[]).push({action:'clock-segment-close', by:who, at:new Date(eMs).toISOString()});
      if (!reuse) DB.timeEntries.push(row);     // seg 0 is already in DB.timeEntries when reused
      if (typeof _pushTimeEntryToSupabase==='function') _pushTimeEntryToSupabase(row);
    });
    saveDB();
    if (typeof loadTimesheets==='function') { try { loadTimesheets(); } catch(e){} }
  } catch(e){ console.warn('[clock segment entries]', e && e.message); }
}

// NEXT JOB — Done at current site, heading to another job
async function doNextJob(pickId, pickName){   // r441: the "Where are you headed?" cards pass the job straight in
  if (!_clockTapOk('doNextJob')) return;   // r514: same button pressed again within 2 s
  var sel=document.getElementById('clock-next-job-select');
  var nextId=(typeof pickId==='string'&&pickId)?pickId:(sel?sel.value:'');
  var nextName=(typeof pickId==='string'&&pickId)?(pickName||''):(sel&&sel.selectedIndex>0?sel.options[sel.selectedIndex].text:'');
  if(!nextId){showToast('Please select your next job','warning');return;}
  getGPS(async function(lat,lng,acc){
    _clockSnapForUndo(); var now=new Date();
    _clockState.onsiteMins+=Math.round((now-(_clockState.onsiteStart||now))/60000);
    var prev=_clockState.jobName;
    _clockState.jobId=nextId;_clockState.jobName=nextName;
    _clockState.status='traveling';onClockStateChange('traveling');_clockState.travelOutStart=now;_clockState.onsiteStart=null;
    // Keep the open clock_sessions row truthful: on a job change update its job AND status, the
    // same way arrive/leave/break update status. Without this the session kept the ORIGINAL job,
    // so a refresh (restoreClockSession reads the session) snapped the tech back to the first job,
    // and the office dashboard showed the wrong job too.
    if(_clockState.sessionId) await _clockSubmit({kind:'session_update', id:_clockState.sessionId, patch:{job_id:nextId,job_name:nextName,status:'traveling'}});
    try{ clearGeoAlert(); }catch(e){}   // r547
    await logTimeEvent('job_change',lat,lng,acc,'Left '+prev+' → '+nextName);
    _clockState.todayEvents.push({type:'job_change',time:now,lat:lat,lng:lng,label:'Left '+prev+' → '+nextName,jobId:nextId,jobName:nextName});
    _clockArmUndo('leave','Heading to '+nextName);   // r441
    updateClockUI();startClockTimer();
    showToast('Heading to '+nextName,'success');
  });
}

// r425: a lunch flag is resolved by someone with "Approve Lunch Flags" — never by the person it is about (owners excepted, Joe 12/07)
function _lfIsMine(f){ return !!(f && _currentUser && (f.techName||'').toLowerCase() === (_currentUser.full_name||'').toLowerCase()); }
function _lfCanResolve(f){
  if (typeof hasPermission==='function' && !hasPermission('time.approveflag')) return false;
  return !_lfIsMine(f) || !!(_currentUser && _currentUser.role==='owner');
}
// LUNCH FLAG MODAL
function showLunchFlagModal(totalPaidMins){
  return new Promise(function(resolve){
    // r425: "who cleared it" = people whose role holds "Approve Lunch Flags" (the matrix, not job titles), never yourself
    var _lfMx=(typeof getPermMatrix==='function')?(getPermMatrix()['time.approveflag']||{}):{owner:true,manager:true};
    var _lfMe=(_currentUser&&_currentUser.full_name||'').toLowerCase();
    var adminOpts=(DB.team||[]).filter(function(m){var r=m.access||m.systemRole||m.role;return m&&m.name&&_lfMx[r]&&m.name.toLowerCase()!==_lfMe&&m.active!==false;}).map(function(m){return '<option value="'+escHtml(m.name)+'">'+escHtml(m.name)+'</option>';}).join('');
    var reason=_clockState.lunchMins>0?'Your lunch was only '+_clockState.lunchMins+' min (30 min minimum required).':'You did not record a lunch break '+(function(){ try { var _d=_clockState.dayStart?new Date(_clockState.dayStart):null; if (_d && !isNaN(_d) && _localDateStr(_d)!==getTodayISO()) return 'on '+_d.toLocaleDateString(undefined,{weekday:'short',month:'short',day:'numeric'})+'.'; } catch(e){} return 'today.'; })();
    var div=document.createElement('div');
    div.className='modal-overlay';div.id='modal-lunch-flag';div.style.display='flex';
    div.innerHTML='<div class="modal-box"><div class="modal-head"><h3>⚠ Lunch Break Required</h3></div>'+
      '<div class="modal-body">'+
        '<div style="background:#fff3e0;border:1px solid #ffcc02;border-radius:8px;padding:12px;margin-bottom:14px"><strong>'+reason+'</strong><br><span style="font-size:12px;color:#555">Policy requires a minimum 30-minute uninterrupted lunch break.</span></div>'+
        '<label>Did you get permission from the office to skip or shorten lunch?</label>'+
        '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px">'+
          '<div id="lf-yes" onclick="selectLunchFlag(\'yes\')" style="border:2px solid #e0e0e0;border-radius:8px;padding:12px;cursor:pointer;text-align:center;font-weight:700">Yes — office cleared it</div>'+
          '<div id="lf-no" onclick="selectLunchFlag(\'no\')" style="border:2px solid #1565c0;background:#e3f2fd;border-radius:8px;padding:12px;cursor:pointer;text-align:center;font-weight:700;color:#1565c0">No</div>'+
        '</div>'+
        '<div id="lf-cleared" style="display:none;margin-top:12px">'+
          '<label>Who cleared it? *</label>'+
          '<select id="lf-approver" style="width:100%;padding:8px;border:1px solid #e0e0e0;border-radius:6px"><option value="">Select name</option>'+adminOpts+'</select>'+
          '<div style="margin-top:8px"><label>Notes</label><input id="lf-note" placeholder="Emergency call, customer waiting, etc."></div>'+
        '</div>'+
        '<input type="hidden" id="lf-choice" value="no">'+
      '</div>'+
      '<div class="modal-foot">'+
        '<button class="btn btn-ghost btn-sm" onclick="document.getElementById(\'modal-lunch-flag\').remove();window._lfResolve&&window._lfResolve(false)">Cancel — Stay Clocked In</button>'+
        '<button class="btn btn-primary" onclick="submitLunchFlag()">Submit & End Day</button>'+
      '</div></div>';
    document.body.appendChild(div);
    window._lfResolve=resolve;
  });
}

function selectLunchFlag(choice){
  document.getElementById('lf-choice').value=choice;
  var y=document.getElementById('lf-yes'),n=document.getElementById('lf-no'),f=document.getElementById('lf-cleared');
  if(choice==='yes'){y.style.border='2px solid #2e7d32';y.style.background='#e8f5e9';y.style.color='#2e7d32';n.style.border='2px solid #e0e0e0';n.style.background='';n.style.color='';f.style.display='block';}
  else{n.style.border='2px solid #1565c0';n.style.background='#e3f2fd';n.style.color='#1565c0';y.style.border='2px solid #e0e0e0';y.style.background='';y.style.color='';f.style.display='none';}
}

function submitLunchFlag(){
  var choice=(document.getElementById('lf-choice')||{}).value||'no';
  var approver=((document.getElementById('lf-approver')||{}).value||'').trim();
  var note=(document.getElementById('lf-note')||{}).value||'';
  if(choice==='yes'&&!approver){showToast('Please select who cleared it','error');return;}
  if(!DB.lunchFlags) DB.lunchFlags=[];
  DB.lunchFlags.push({id:'lf-'+Date.now(),techName:_currentUser?_currentUser.full_name:'Unknown',date:((typeof _clockDayDate==='function')?_clockDayDate():getTodayISO()),lunchMins:_clockState.lunchMins,cleared:choice==='yes',approver:approver,note:note,status:'pending_review'});
  saveDB();
  var m=document.getElementById('modal-lunch-flag');if(m)m.remove();
  if(window._lfResolve){window._lfResolve(true);window._lfResolve=null;}
}

// BREAK & LUNCH
async function doBreakStart(){if(!_clockTapOk('doBreakStart'))return;_clockSnapForUndo();var now=new Date();_clockState.resumeStatus=(_clockState.status==='office'?'office':'onsite');_clockState.breakStart=now;_clockState.status='break';if(_clockState.sessionId)await _clockSubmit({kind:'session_update',id:_clockState.sessionId,patch:{status:'on_break'}});await logTimeEvent('break_start',null,null,null);_clockState.todayEvents.push({type:'break_start',time:now,label:'Break Started'});_clockArmUndo('break','Break started');updateClockUI();showToast('Break started','info');}
async function doBreakEnd(){if(!_clockTapOk('doBreakEnd'))return;var now=new Date();_clockState.breakMins+=Math.round((now-_clockState.breakStart)/60000);_clockState.breakStart=null;_clockState.status=_clockState.resumeStatus||'onsite';if(_clockState.sessionId)await _clockSubmit({kind:'session_update',id:_clockState.sessionId,patch:{status:'clocked_in',break_minutes:_clockState.breakMins}});await logTimeEvent('break_end',null,null,null);_clockState.todayEvents.push({type:'break_end',time:now,label:'Break Ended'});updateClockUI();showToast('Back on the clock','success');}
async function doLunchStart(){if(!_clockTapOk('doLunchStart'))return;_clockSnapForUndo();var now=new Date();_clockState.resumeStatus=(_clockState.status==='office'?'office':'onsite');_clockState.lunchStart=now;_clockState.status='lunch';if(_clockState.sessionId)await _clockSubmit({kind:'session_update',id:_clockState.sessionId,patch:{status:'at_lunch'}});await logTimeEvent('lunch_start',null,null,null);_clockState.todayEvents.push({type:'lunch_start',time:now,label:'Lunch Started'});_clockArmUndo('lunch','Lunch started');updateClockUI();showToast('Lunch started','info');}
async function doLunchEnd(){
  if (!_clockTapOk('doLunchEnd')) return;   // r514: same button pressed again within 2 s
  getGPS(async function(lat,lng,acc){
    var now=new Date();
    var lunchMins=Math.round((now-_clockState.lunchStart)/60000);
    _clockState.lunchMins+=lunchMins;
    _clockState.lunchCount+=1;
    _clockState.lunchStart=null;_clockState.status=_clockState.resumeStatus||'onsite';
    await logTimeEvent('lunch_end',lat,lng,acc);
    _clockState.todayEvents.push({type:'lunch_end',time:now,label:'Back from Lunch ('+lunchMins+' min)'});
    if(lunchMins<30){showToast('Lunch was only '+lunchMins+' min — 30 min required. This will be flagged.','warning',5000);}
    else{showToast('Back from lunch','success');}
    updateClockUI();
  });
}

// TIMER
function startClockTimer(){
  clearInterval(_clockState.timerInterval);
  _clockState.timerInterval=setInterval(function(){
    if(_clockState.status==='out') return;
    var now=new Date();
    var disp=document.getElementById('clock-timer-display');
    var lbl=document.getElementById('clock-timer-label');
    if(_clockState.status==='traveling'){if(disp)disp.textContent=formatMs(now-_clockState.travelOutStart);if(lbl)lbl.textContent='🚗 Travel to Site';}
    else if(_clockState.status==='onsite'){var offMs=Math.max(0,(_clockState.breakMins+_clockState.lunchMins-(_clockState.onsiteBreakBase||0)))*60000;if(_clockState.breakStart)offMs+=(now-_clockState.breakStart);if(_clockState.lunchStart)offMs+=(now-_clockState.lunchStart);if(disp)disp.textContent=formatMs(Math.max(0,now-_clockState.onsiteStart-offMs));if(lbl)lbl.textContent='🔧 On Site';}
    // #2 — office (or at base before choosing): show the paid elapsed since the day began, minus lunch.
    else if(_clockState.status==='office'||_clockState.status==='at_homebase'){var _t0=_clockState.homebaseStart||_clockState.dayStart||now;var offMs=(_clockState.lunchMins*60000)+(_clockState.lunchStart?now-_clockState.lunchStart:0);if(disp)disp.textContent=formatMs(Math.max(0,now-_t0-offMs));if(lbl)lbl.textContent=(_clockState.status==='office'?'🏢 At the Office':'🏠 At Base');}
    else if(_clockState.status==='break'){if(disp)disp.textContent=formatMs(now-_clockState.breakStart);if(lbl)lbl.textContent='⏸ On Break';}
    else if(_clockState.status==='lunch'){if(disp)disp.textContent=formatMs(now-_clockState.lunchStart);if(lbl)lbl.textContent='🍽 At Lunch';}
    else if(_clockState.status==='returning'){if(disp)disp.textContent=formatMs(now-_clockState.travelBackStart);if(lbl)lbl.textContent=(_clockState.returnTo==='office'?'🚗 Back to Office':'🚗 Return Travel');}
    var travelMs=(_clockState.travelOutMins*60000)+(_clockState.status==='traveling'?now-_clockState.travelOutStart:0)+(_clockState.travelBackMins*60000)+(_clockState.status==='returning'?now-_clockState.travelBackStart:0);
    // #2 — the "Worked" tile folds in office time (paid non-travel) so an office day visibly counts up.
    var _officeLiveMs=((_clockState.status==='office'||_clockState.status==='at_homebase')?Math.max(0,now-(_clockState.homebaseStart||_clockState.dayStart||now)-((_clockState.lunchMins*60000)+(_clockState.lunchStart?now-_clockState.lunchStart:0))):0);
    var onsiteMs=(_clockState.onsiteMins*60000)+(_clockState.status==='onsite'?Math.max(0,now-_clockState.onsiteStart-Math.max(0,(_clockState.breakMins+_clockState.lunchMins-(_clockState.onsiteBreakBase||0)))*60000):0)+_officeLiveMs;
    var breakMs=_clockState.breakMins*60000+(_clockState.breakStart?now-_clockState.breakStart:0);
    var lunchMs=_clockState.lunchMins*60000+(_clockState.lunchStart?now-_clockState.lunchStart:0);
    function setDs(id,ms){var el=document.getElementById(id);if(el)el.textContent=formatMs(ms);}
    setDs('ds-travel',travelMs);setDs('ds-worked',onsiteMs);setDs('ds-break',breakMs);setDs('ds-lunch',lunchMs);
    if(now.getSeconds()%15===0) _renderClockHours();   // keep Today/This Week live without recomputing every tick
  },1000);
}

function formatMs(ms){var s=Math.floor(Math.max(0,ms)/1000),h=Math.floor(s/3600),m=Math.floor((s%3600)/60),sec=s%60;return h+':'+String(m).padStart(2,'0')+':'+String(sec).padStart(2,'0');}
function formatMinutes(mins){var h=Math.floor(mins/60),m=mins%60;return h+'h '+m+'m';}

// UI UPDATE
// ── r441 "Chocolate" (Joe 12/08, Dawn + Lisa picked it): on site = Break · Lunch · Leave site.
// Leave site asks "Where are you headed?" (another job, or home base). Break, Lunch and every Leave-site
// choice get a 5-minute Undo. An Undo never deletes a punch (time_events are append-only): it adds a
// closing event noted "UNDO:" and puts the screen back exactly as before; the day replay
// (_reconstructClockState → _clockDropUndone) drops the undone pair so a reload reads the same.
// The Undo bar lives on this device only — after a page reload it is gone (the office corrects then).
var CLOCK_UNDO_MS = 5 * 60 * 1000;
var _clockUndo = null;          // {kind, label, at, after:{status, jobId}, snap}
var _clockUndoSnap = null;      // state captured just before the action
var _clockLeavePick = false;    // "Where are you headed?" is showing (screen only — no punch yet)
var _clockUndoBusy = false;
function _clockSnapForUndo(){
  var c=_clockState;
  _clockUndoSnap = { status:c.status, jobId:c.jobId, jobName:c.jobName, onsiteStart:c.onsiteStart, onsiteMins:c.onsiteMins,
    travelOutStart:c.travelOutStart, travelBackStart:c.travelBackStart, returnTo:c.returnTo, onsiteBreakBase:c.onsiteBreakBase,
    resumeStatus:c.resumeStatus, breakStart:c.breakStart, lunchStart:c.lunchStart, evCount:(c.todayEvents||[]).length,
    officeJobId:c.officeJobId||null, officeJobName:c.officeJobName||null, outOfTown:!!c.outOfTown };   // r605; r628: + out of town (Staying overnight turns it on)
}
function _clockArmUndo(kind, label){
  if (!_clockUndoSnap) return;
  _clockUndo = { kind:kind, label:label, at:Date.now(), after:{ status:_clockState.status, jobId:_clockState.jobId }, snap:_clockUndoSnap };
  _clockUndoSnap = null; _clockLeavePick = false;
}
function _clockUndoLeftMs(){
  var u=_clockUndo; if (!u) return 0;
  if (_clockState.status!==u.after.status || _clockState.jobId!==u.after.jobId) return 0;   // he has moved on — nothing to undo
  return Math.max(0, CLOCK_UNDO_MS - (Date.now()-u.at));
}
async function undoClockAction(){
  var u=_clockUndo;
  if (_clockUndoBusy || !u || _clockUndoLeftMs()<=0){ _clockUndo=null; updateClockUI(); return; }
  _clockUndoBusy=true;
  try {
    var c=_clockState, s=u.snap, now=new Date();
    // r603: Drive to this job / Work at the Office close with the punch of the place they came from — back at the office
    // (office_start) or still at base (day_start). The day replay drops the pair (_CLOCK_UNDO_PAIRS), as for the others.
    var endType = u.kind==='break' ? 'break_end' : (u.kind==='lunch' ? 'lunch_end'
                : (u.kind==='travel' || u.kind==='office') ? (s.status==='office' ? 'office_start' : 'day_start') : 'clock_in');
    // put the clock back first, so the closing punch carries the job he is back at
    c.status=s.status; c.jobId=s.jobId; c.jobName=s.jobName; c.onsiteStart=s.onsiteStart; c.onsiteMins=s.onsiteMins;
    c.travelOutStart=s.travelOutStart; c.travelBackStart=s.travelBackStart; c.returnTo=s.returnTo; c.onsiteBreakBase=s.onsiteBreakBase;
    c.resumeStatus=s.resumeStatus; c.breakStart=s.breakStart; c.lunchStart=s.lunchStart;
    c.officeJobId=s.officeJobId||null; c.officeJobName=s.officeJobName||null;   // r605
    if (c.outOfTown!==!!s.outOfTown) _clockSetOutOfTown(!!s.outOfTown);   // r628
    if (typeof onClockStateChange==='function') onClockStateChange(c.status);
    await logTimeEvent(endType, null, null, null, 'UNDO: '+u.label+' by mistake');
    var sessPatch = { status: (c.status==='onsite'||c.status==='office') ? 'clocked_in' : c.status };
    if (u.kind==='leave') { sessPatch.job_id=c.jobId; sessPatch.job_name=c.jobName; }
    if (u.kind==='travel' || u.kind==='office') {   // r603: back where they were — at base keeps the session's status as is
      sessPatch = { job_id: c.jobId || null, job_name: c.jobName || null };
      if (c.status==='office') sessPatch.status='clocked_in';
    }
    if (c.sessionId) await _clockSubmit({ kind:'session_update', id:c.sessionId, patch:sessPatch });
    c.todayEvents = (c.todayEvents||[]).slice(0, s.evCount);   // the undone punch drops off today's list
    _clockUndo=null;
    updateClockUI(); startClockTimer();
    showToast('Undone — back where you were','success');
  } catch(e){ console.warn('[Clock] undo', e); showToast('Could not undo — ask the office to correct it','error'); }
  finally { _clockUndoBusy=false; }
}
function _clockUndoBarHtml(){
  var left=_clockUndoLeftMs(); if (!left) return '';
  clearTimeout(window._clockUndoTimer);
  window._clockUndoTimer = setTimeout(function(){ updateClockUI(); }, Math.min(left, 15000) + 300);
  var m=Math.floor(left/60000), sec=Math.floor((left%60000)/1000);
  return '<div id="clock-undo-bar" style="grid-column:1/-1;display:flex;justify-content:space-between;align-items:center;gap:10px;background:#263238;color:#fff;border-radius:12px;padding:12px 14px;margin-top:10px">'+
    '<span style="font-weight:700;font-size:14px">'+escHtml(_clockUndo.label)+'</span>'+
    '<button type="button" onclick="undoClockAction()" style="background:none;border:none;color:#ffd54f;font-weight:800;font-size:15px;cursor:pointer;padding:6px 4px">UNDO <span style="font-weight:600;font-size:12px">('+m+':'+String(sec).padStart(2,'0')+' left)</span></button></div>';
}
// Tap cards for picking a job: today's scheduled jobs first, then the rest; a search box when there are more than 5.
function _clockJobSort(jobs){
  var today=(typeof getTodayISO==='function')?getTodayISO():new Date().toISOString().split('T')[0];
  return jobs.slice().sort(function(a,b){
    var at=(a.scheduledDate===today)?0:1, bt=(b.scheduledDate===today)?0:1;
    if (at!==bt) return at-bt;
    return String(a.scheduledDate||'9999').localeCompare(String(b.scheduledDate||'9999'));
  });
}
function _clockJobCardsHtml(jobs, onPick, selectedId, boxId){
  var today=(typeof getTodayISO==='function')?getTodayISO():new Date().toISOString().split('T')[0];
  jobs=_clockJobSort(jobs);
  var search = jobs.length>5 ? '<input type="search" placeholder="Search your jobs…" aria-label="Search your jobs" oninput="_clockFilterCards(this.value,\''+boxId+'\')" style="width:100%;box-sizing:border-box;padding:10px 12px;border:1px solid #cfd8dc;border-radius:10px;font-size:14px;margin-bottom:8px">' : '';
  // r442: only the first 5 show (today's first) so Home base / End Day stay in reach; search or "Show all" for the rest.
  var more = jobs.length>5 ? '<button type="button" id="'+boxId+'-more" class="btn btn-ghost btn-sm" onclick="_clockShowAllCards(\''+boxId+'\')" style="width:100%;margin-top:6px">Show all '+jobs.length+' jobs</button>' : '';
  return search+'<div id="'+boxId+'" style="display:flex;flex-direction:column;gap:8px">'+jobs.map(function(j, ix){
    var on = selectedId && j.id===selectedId;
    var when = j.scheduledDate===today ? 'Today' : (j.scheduledDate ? 'Scheduled '+j.scheduledDate : '');
    var hay = (_fieldJobLabel(j)+' '+(j.customer||'')+' '+(j.address||'')).toLowerCase();
    var extra = ix>=5 && !on;
    return '<button type="button" class="clock-jobcard" data-hay="'+escHtml(hay)+'"'+(extra?' data-more="1"':'')+' onclick="'+onPick+'(\''+escHtml(j.id)+'\')" '+
      'style="'+(extra?'display:none;':'')+'text-align:left;width:100%;min-height:56px;padding:10px 12px;border-radius:12px;cursor:pointer;font-family:inherit;'+
      (on?'border:2px solid #1565c0;background:#e3f2fd;':'border:2px solid #cfd8dc;background:#fff;')+'">'+
      // r601 (Joe 12/20): a long work order (e.g. a site walk with a big write-up) made one card fill the screen — the
      // title shows 2 lines and the customer/address 1 line; "more" opens the whole text without picking the job.
      '<div class="cj-title" style="font-size:14px;font-weight:800;color:#0d1b2a">'+escHtml(_fieldJobLabel(j))+'</div>'+
      '<div class="cj-sub" style="font-size:12px;color:#455a64">'+escHtml([j.customer, j.address].filter(Boolean).join(' · '))+'</div>'+
      ((_fieldJobLabel(j).length + String([j.customer, j.address].filter(Boolean).join(' · ')).length) > 90
        ? '<span class="cj-more" role="button" tabindex="0" onclick="event.stopPropagation();_clockCardMore(this)" style="font-size:12px;font-weight:700;color:#1565c0;text-decoration:underline">more</span>' : '')+
      (when?'<div style="font-size:11px;font-weight:700;color:#1565c0;margin-top:2px">'+escHtml(when)+'</div>':'')+
    '</button>';
  }).join('')+'</div>'+more;
}
function _clockCardMore(el){
  var card = el && el.closest ? el.closest('.clock-jobcard, .fj-row') : null; if (!card) return;   // r602: My Assigned Jobs rows too
  var open = card.classList.toggle('cj-open');
  el.textContent = open ? 'less' : 'more';
}
function _clockFilterCards(q, boxId){
  q=(q||'').toLowerCase().trim(); var box=document.getElementById(boxId); if(!box) return;
  var all = box.getAttribute('data-all')==='1';
  Array.prototype.forEach.call(box.querySelectorAll('.clock-jobcard'), function(b){
    var hit = q ? (b.getAttribute('data-hay')||'').indexOf(q)>=0 : (all || b.getAttribute('data-more')!=='1');
    b.style.display = hit ? '' : 'none';
  });
  var mb=document.getElementById(boxId+'-more'); if(mb) mb.style.display = (q||all) ? 'none' : '';
}
function _clockShowAllCards(boxId){ var box=document.getElementById(boxId); if(!box) return; box.setAttribute('data-all','1'); _clockFilterCards('', boxId); }
// Start-of-day / office pick: tapping a card selects it (the hidden drop-down keeps the value doStartTravel reads).
function clockPickJob(id){
  var selId = _clockState.status==='office' ? 'clock-office-job-select' : 'clock-job-select';
  var sel=document.getElementById(selId);
  if (sel){
    if (!Array.prototype.some.call(sel.options, function(o){ return o.value===id; })){
      var j=_getMyAssignedJobs().find(function(x){ return x.id===id; });
      var o=document.createElement('option'); o.value=id; o.text=j?(_fieldJobLabel(j)+(j.customer?' — '+j.customer:'')):id; sel.appendChild(o);
    }
    sel.value=id;
  }
  window._clockPickedJobId=id;
  updateClockUI();
}
// Leave site → "Where are you headed?"
function clockLeaveOpen(){ _clockLeavePick=true; updateClockUI(); }
function clockLeaveCancel(){ _clockLeavePick=false; updateClockUI(); }
function clockLeaveToJob(id){
  var j=_getMyAssignedJobs().find(function(x){ return x.id===id; });
  if (!j){ showToast('That work order is no longer on your list','warning'); return; }
  doNextJob(id, _fieldJobLabel(j)+(j.customer?' — '+j.customer:''));
}
// r628: Staying overnight — turn out-of-town on (the hotel becomes the base) and leave the site toward it. The server sees the
// "Staying overnight" punch and tells the office when no hotel / per diem expense covers tonight (fn_notif_overnight).
function _clockSetOutOfTown(on){
  var cb=document.getElementById('clock-out-of-town'); if(cb) cb.checked=!!on;
  if (typeof toggleOutOfTown==='function') toggleOutOfTown(); else _clockState.outOfTown=!!on;
}
function clockLeaveOvernight(){
  _clockSetOutOfTown(true);
  _clockLeavePick=false;
  doLeaveOnSite(true);
}
function clockLeaveHome(){
  if (_clockState.outOfTown) doLeaveOnSite();   // hotel base: the day ends when he gets there
  else doReturnToOffice();                      // the office: on arrival he picks End day or keep working
}

function updateClockUI(){
  try { if (typeof _woClockRender === 'function') _woClockRender(); } catch(_e){}   // r440: an open work order shows the same clock
  var dot=document.getElementById('clock-dot');
  var txt=document.getElementById('clock-status-text');
  var btnGrid=document.getElementById('clock-btn-grid');
  var jobWrap=document.getElementById('clock-job-wrap');
  var daySumm=document.getElementById('day-summary');
  var punchCard=document.getElementById('punch-log-card');
  var statusMap={
    out:         {cls:'out',   text:'Not Started'},
    at_homebase: {cls:'in',   text:'🏠 At Base — Office or a Work Order?'},
    office:      {cls:'in',   text:'🏢 Working at the Office'+(_clockState.officeJobId?' — '+_clockShortJob(_clockState.officeJobName,40):'')},   // r605
    traveling:   {cls:'in',   text:'🚗 Traveling to '+(_clockShortJob(_clockState.jobName,48)||'Job')},   // r628: WO-904537's job name is ~2,000 characters — the line showed all of it
    onsite:      {cls:'in',   text:'🔧 On Site — '+_clockShortJob(_clockState.jobName,48)},
    break:       {cls:'break',text:'⏸ On Break'},
    lunch:       {cls:'lunch',text:'🍽 At Lunch'},
    returning:   {cls:'in',   text:(_clockState.returnTo==='office'?'🚗 Returning to the Office':(_clockState.outOfTown?'🚗 Heading to the hotel':'🚗 Returning to Base'))}   // r629
  };
  var s=statusMap[_clockState.status]||statusMap.out;
  if(dot)dot.className='clock-status-dot '+s.cls;
  if(txt)txt.textContent=s.text;
  // Job wrap — show when out (to select job) or at_homebase (to pick a work order before traveling)
  if(jobWrap)jobWrap.style.display=((_clockState.status==='out'&&!_clockSiteOnly())||_clockState.status==='at_homebase')?'block':'none';   // GPS step 4: site-only has no base (no hotel toggle)
  // r441: the drop-down is replaced by tap cards; it stays in the page (hidden) as the value doStartTravel reads.
  var _jsel=document.getElementById('clock-job-select');
  if(_jsel){ _jsel.style.display='none'; var _jl=_jsel.previousElementSibling; if(_jl&&!_jl.id) _jl.style.display='none'; }
  if(daySumm)daySumm.style.display=_clockState.status!=='out'?'grid':'none';
  if(punchCard)punchCard.style.display=_clockState.todayEvents.length?'block':'none';
  if(_clockState.status==='out'){var el=document.getElementById('clock-timer-display');if(el)el.textContent='0:00:00';var _lb=document.getElementById('clock-timer-label');if(_lb)_lb.textContent='Start your day';}   // r413: label was left at the last state (e.g. "At Base") after End Day / Undo
  if(!btnGrid) return;

  // Build next-job options for a multi-job day (excludes the current destination).
  var otherJobs=_getMyAssignedJobs().filter(function(j){return j.id!==_clockState.jobId;});
  var nextJobOpts=otherJobs.map(function(j){return '<option value="'+escHtml(j.id)+'">'+escHtml(_fieldJobLabel(j)+(j.customer?' — '+j.customer:''))+'</option>';}).join('');
  var nextJobSel=otherJobs.length
    ? '<div style="margin-top:10px"><div style="font-size:11px;font-weight:700;color:#546e7a;margin-bottom:4px;text-transform:uppercase;letter-spacing:.5px">Next Job</div>'+
      '<select id="clock-next-job-select" style="width:100%;padding:8px;border:1px solid #e0e0e0;border-radius:8px;font-size:13px"><option value="">-- Select next job --</option>'+nextJobOpts+'</select></div>'
    : '';
  // #2 — office-state picker: every assigned WO (the office IS the current destination here).
  var allJobs=_getMyAssignedJobs();
  var officeJobOpts=allJobs.map(function(j){return '<option value="'+escHtml(j.id)+'">'+escHtml(_fieldJobLabel(j)+(j.customer?' — '+j.customer:''))+'</option>';}).join('');
  var officeJobSel='<div style="margin-top:4px"><div style="font-size:11px;font-weight:700;color:#546e7a;margin-bottom:4px;text-transform:uppercase;letter-spacing:.5px">Travel to a Work Order</div>'+
      '<select id="clock-office-job-select" style="width:100%;padding:8px;border:1px solid #e0e0e0;border-radius:8px;font-size:13px"><option value="">-- Select a work order --</option>'+officeJobOpts+'</select></div>';

  if(_clockState.status==='out'){
    // r412 (Dawn): a crew lead / the office clocked this person in ("Clock a Teammate") — say so on THEIR screen.
    var _ts = (typeof _findOpenTeamShift==='function' && _currentUser) ? _findOpenTeamShift(_currentUser.full_name) : null;
    var _tsBanner = _ts ? ('<div id="clock-team-banner" style="grid-column:1/-1;background:#e8f5e9;border:1px solid #a5d6a7;border-radius:10px;padding:12px 14px;margin-bottom:10px;font-size:14px;color:#1b5e20;line-height:1.45">'+
        '<b>● You\'re on the clock</b> since '+escHtml(_tcFmt12(_ts.startTime))+(_ts.date!==getTodayISO()?' (yesterday)':'')+' — started by '+escHtml(_ts.addedBy||'a teammate')+
        (_ts.woLabel ? '<br>On: '+escHtml(_ts.woLabel) : '')+
        '<br><span style="color:#2e7d32;font-size:12px">They clock you out when the crew is done. Don\'t start your own day as well, or the time counts twice.</span></div>') : '';
    if (_clockSiteOnly()){
      // GPS step 4: pay starts at the job site — pick the job, clock in there
      var _sj=_getMyAssignedJobs(), _sp=_siteClockPick && _sj.some(function(j){ return j.id===_siteClockPick; }) ? _siteClockPick : '';
      var _spj=_sp ? _sj.find(function(j){ return j.id===_sp; }) : null;
      btnGrid.innerHTML=_tsBanner+
        (_sj.length
          ? '<div style="grid-column:1/-1"><div style="font-size:11px;font-weight:800;color:#546e7a;margin-bottom:6px;text-transform:uppercase;letter-spacing:.5px">Your jobs — your time starts when you clock in at the site</div>'+
              _clockJobCardsHtml(_sj,'siteClockPick',_sp,'clock-site-cards')+'</div>'+
            '<button class="clock-btn clock-in" id="btn-site-clock-in" onclick="doSiteClockIn()" style="grid-column:1/-1;margin-top:8px"'+(_sp?'':' disabled')+'><span class="btn-icon">📍</span>'+(_spj?'Clock in at '+escHtml(_fieldJobLabel(_spj)):'Tap a job above')+'</button>'
          : '<div style="grid-column:1/-1;font-size:13px;color:#607d8b;padding:6px 0">No work orders are assigned to you right now — ask the office to add you to the job.</div>')+
        (typeof clockReqMyListHtml==='function' ? clockReqMyListHtml() : '');
    } else
    btnGrid.innerHTML=_tsBanner+'<button class="clock-btn clock-in" onclick="doStartDay()" style="grid-column:1/-1"><span class="btn-icon">☀️</span>Start Day at Base</button>'+
      (typeof clockReqMyListHtml==='function' ? clockReqMyListHtml() : '');   // r453: "Forgot to clock?" + my requests
  }
  else if(_clockState.status==='at_homebase'){
    // #2 — the destination choice at the start of the day: stay and work at the office, or travel to
    // a work order (pick it in the selector above). No one has to fake a trip to work at the office.
    var _hjobs=_getMyAssignedJobs(), _hsel=document.getElementById('clock-job-select'), _hpick=(_hsel&&_hsel.value)||'';
    if (_hpick==='office') _hpick='';   // r629: the hidden picker holds 'office' after Start Day — that is not a picked job (the button read "Drive to this job")
    btnGrid.innerHTML=
      (_hjobs.length
        ? '<div style="grid-column:1/-1"><div style="font-size:11px;font-weight:800;color:#546e7a;margin-bottom:6px;text-transform:uppercase;letter-spacing:.5px">Your jobs</div>'+
            _clockJobCardsHtml(_hjobs,'clockPickJob',_hpick,'clock-home-cards')+'</div>'+
          '<button class="clock-btn clock-in" onclick="doStartTravel()" style="grid-column:1/-1;margin-top:8px;background:#1565c0"'+(_hpick?'':' disabled')+'><span class="btn-icon">🚗</span>'+(_hpick?'Drive to this job':'Tap a job above')+'</button>'
        : '<div style="grid-column:1/-1;font-size:13px;color:#607d8b;padding:6px 0">No work orders are assigned to you right now.</div>')+
      '<button class="clock-btn clock-in" onclick="doWorkAtOffice()" style="grid-column:1/-1;margin-top:8px;background:#00897b"><span class="btn-icon">🏢</span>Work at the Office</button>'+
      (_undoStartLeftMs() > 0 ? '<button id="clock-undo-start" class="btn btn-outline" onclick="undoStartDay()" style="grid-column:1/-1;margin-top:10px;width:100%">↩ Started by mistake? Undo</button>' : '');   // r412 (Dawn)
    if (_undoStartLeftMs() > 0) { clearTimeout(window._undoStartTimer); window._undoStartTimer = setTimeout(function(){ if (_clockState.status==='at_homebase') updateClockUI(); }, _undoStartLeftMs() + 500); }
  }
  else if(_clockState.status==='office'){
    // #2 — working at the office: break/lunch like any clocked state, leave for a work order at any
    // time, or end the day right here (no forced round-trip to a job site).
    btnGrid.innerHTML=
      '<button class="clock-btn break-start" onclick="doBreakStart()"><span class="btn-icon">⏸</span>Break</button>'+
      '<button class="clock-btn lunch-start" onclick="doLunchStart()"><span class="btn-icon">🍽</span>Lunch</button>'+
      (officeJobOpts? '<div style="display:none">'+officeJobSel+'</div>'+
         '<div style="grid-column:1/-1;margin-top:6px"><div style="font-size:11px;font-weight:800;color:#546e7a;margin-bottom:6px;text-transform:uppercase;letter-spacing:.5px">Go to a work order</div>'+
           _clockJobCardsHtml(allJobs,'clockPickJob',window._clockPickedJobId||'','clock-office-cards')+'</div>'+
         '<button class="clock-btn" onclick="doStartTravel()" style="background:#1565c0;color:#fff;grid-column:1/-1;min-height:64px;font-size:16px"'+(window._clockPickedJobId?'':' disabled')+'><span class="btn-icon">🚗</span>'+(window._clockPickedJobId?'Drive to this job':'Tap a job above')+'</button>':'')+
      '<button class="clock-btn clock-out" onclick="doArriveBack()" style="grid-column:1/-1;margin-top:4px"><span class="btn-icon">🏁</span>End Day</button>';
    var _osel=document.getElementById('clock-office-job-select'); if(_osel&&window._clockPickedJobId) _osel.value=window._clockPickedJobId;   // r441: the card pick survives a re-draw
  }
  else if(_clockState.status==='traveling'){
    btnGrid.innerHTML='<button class="clock-btn clock-in" style="grid-column:1/-1;background:#1565c0" id="btn-arrive-site" onclick="doArriveOnSite()"><span class="btn-icon">📍</span>Arrive On Site — Clock In</button>';
  }
  else if(_clockState.status==='onsite' && _clockSiteOnly()){
    // GPS step 4: pay ends when they leave the site — one Clock out (checked against the site)
    btnGrid.innerHTML=
      '<button class="clock-btn break-start" onclick="doBreakStart()"><span class="btn-icon">⏸</span>Break</button>'+
      '<button class="clock-btn lunch-start" onclick="doLunchStart()"><span class="btn-icon">🍽</span>Lunch</button>'+
      '<button class="clock-btn clock-out" id="btn-site-clock-out" onclick="doSiteClockOut()" style="grid-column:1/-1;min-height:80px;font-size:18px"><span class="btn-icon">🏁</span>Clock out</button>';
  }
  else if(_clockState.status==='onsite' && _clockLeavePick){
    // r441 — "Where are you headed?": another job, or home base. Nothing is punched until he picks.
    var _base = _clockState.outOfTown ? 'Your hotel (out-of-town base)' : 'The office';
    btnGrid.innerHTML=
      '<div style="grid-column:1/-1;font-size:18px;font-weight:800;color:#0d1b2a">Where are you headed?</div>'+
      (otherJobs.length
        ? '<div style="grid-column:1/-1"><div style="font-size:11px;font-weight:800;color:#546e7a;margin:6px 0;text-transform:uppercase;letter-spacing:.5px">Another work order</div>'+
            _clockJobCardsHtml(otherJobs,'clockLeaveToJob','','clock-leave-cards')+'</div>'
        : '')+
      '<div style="grid-column:1/-1;font-size:11px;font-weight:800;color:#546e7a;margin-top:8px;text-transform:uppercase;letter-spacing:.5px">Home base</div>'+
      '<button class="clock-btn" onclick="clockLeaveHome()" style="grid-column:1/-1;background:#e0f2f1;color:#00564d;border:2px solid #80cbc4;min-height:64px;flex-direction:column;align-items:flex-start;text-align:left"><span style="font-size:16px;font-weight:800">🏠 Back to home base</span><span style="font-size:12px;font-weight:600">'+escHtml(_base)+'</span></button>'+
      // r628 (Dawn/Joe): the stay-over decision is made at the END of the day — the out-of-town switch only showed before Start Day
      (!_clockState.outOfTown ? '<button class="clock-btn" id="clock-leave-overnight" onclick="clockLeaveOvernight()" style="grid-column:1/-1;margin-top:8px;background:#ede7f6;color:#4527a0;border:2px solid #b39ddb;min-height:64px;flex-direction:column;align-items:flex-start;text-align:left"><span style="font-size:16px;font-weight:800">🏨 Staying overnight</span><span style="font-size:12px;font-weight:600">Going to a hotel — your day ends there, and the office is told about the stay</span></button>' : '')+
      '<button type="button" class="btn btn-ghost" onclick="clockLeaveCancel()" style="grid-column:1/-1;margin-top:6px;width:100%">Cancel — stay on site</button>';
  }
  else if(_clockState.status==='onsite'){
    // r441 — Chocolate: three big buttons. Leave site asks where he is headed.
    btnGrid.innerHTML=
      '<button class="clock-btn break-start" onclick="doBreakStart()"><span class="btn-icon">⏸</span>Break</button>'+
      '<button class="clock-btn lunch-start" onclick="doLunchStart()"><span class="btn-icon">🍽</span>Lunch</button>'+
      '<button class="clock-btn" onclick="clockLeaveOpen()" style="grid-column:1/-1;background:#1565c0;color:#fff;min-height:80px;font-size:18px"><span class="btn-icon">🚗</span>Leave site</button>';
  }
  else if(_clockState.status==='break'){
    btnGrid.innerHTML='<button class="clock-btn break-end" style="grid-column:1/-1" onclick="doBreakEnd()"><span class="btn-icon">▶️</span>End Break — Back to Work</button>';
  }
  else if(_clockState.status==='lunch'){
    btnGrid.innerHTML='<button class="clock-btn lunch-end" style="grid-column:1/-1" onclick="doLunchEnd()"><span class="btn-icon">▶️</span>Back from Lunch</button>';
  }
  else if(_clockState.status==='returning'){
    // #2 — the "arrived" action lands where the tech is headed: back at the office to keep working, or home to end the day.
    // r441 (Joe): arriving at the office he chooses — end the day, or keep working there. A hotel base ends the day.
    btnGrid.innerHTML=(_clockState.returnTo==='office')
      ? '<button class="clock-btn clock-out" onclick="doArriveBack()" style="grid-column:1/-1"><span class="btn-icon">🏁</span>Arrived — End day</button>'+
        '<button class="clock-btn clock-in" onclick="doArriveAtOffice()" style="grid-column:1/-1;margin-top:8px;background:#00897b"><span class="btn-icon">🏢</span>Arrived — keep working at the office</button>'
      : '<button class="clock-btn clock-in" onclick="doArriveBack()" style="grid-column:1/-1;background:#1565c0"><span class="btn-icon">🏁</span>Arrived Back — End Day</button>';
  }
  if(_clockState.status!=='onsite') _clockLeavePick=false;
  if(_clockState.status!=='office') window._clockPickedJobId=null;
  btnGrid.insertAdjacentHTML('beforeend', _clockUndoBarHtml());   // r441: 5-minute Undo
  // "Open Work Order — Field Log" shortcut for the job the tech is clocked into.
  var woLinkEl=document.getElementById('clock-wo-link');
  if(woLinkEl){
    var curWO=_clockCurrentWOId();
    if(curWO){
      woLinkEl.style.display='block';
      woLinkEl.innerHTML='<button class="clock-btn" style="grid-column:1/-1;width:100%;background:#ede7f6;color:#4527a0;border:2px solid #b39ddb;margin-top:12px" onclick="openWOForTech(\''+escHtml(curWO)+'\',{entry:true})"><span class="btn-icon">📋</span>Open Work Order — Field Log</button>';
    } else { woLinkEl.style.display='none'; woLinkEl.innerHTML=''; }
  }
  _renderClockHours();
  renderPunchLog();
  _renderTeamDupWarn(btnGrid);   // r413
}

function renderPunchLog(){
  var list=document.getElementById('punch-log-list');
  if(!list||!_clockState.todayEvents.length) return;
  var colors={travel_start:'#1565c0',clock_in:'#2e7d32',clock_out:'#e65100',break_start:'#e65100',break_end:'#2e7d32',lunch_start:'#6a1b9a',lunch_end:'#2e7d32',day_end:'#c62828'};
  list.innerHTML=_clockState.todayEvents.slice().reverse().map(function(ev){
    var t=ev.time instanceof Date?ev.time:new Date(ev.time);
    var timeStr=t.toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',hour12:true});
    var flagStr=ev.flagged?' <span style="color:#c62828;font-size:10px">⚠ outside the job site</span>':'';   // GPS step 3: also set from the server's judgement on a restore
    return '<div class="clock-log-item"><div class="clock-log-dot" style="background:'+(colors[ev.type]||'#90a4ae')+'"></div><span class="clock-log-time">'+timeStr+'</span><span class="clock-log-event">'+(ev.label||ev.type)+(ev.lat?' 📍':'')+flagStr+'</span></div>';
  }).join('');
}


function _getMyAssignedJobs() {
  var myName = _currentUser ? _currentUser.full_name : '';
  if (!myName) return [];
  // WOs are jobs — return assigned WOs as job objects
  if (typeof _getMyWOsAsJobs === 'function') return _getMyWOsAsJobs(myName);
  return [];
}

// ── Field tech: jump from Time Clock straight to a work order's Field Log ──────
// Reuses the departure-prompt deep link so a tech can log their day without leaving
// the clock to go hunt for the order in Work Orders.
function openWOForTech(woId, opts){
  opts = opts || {};
  if (!woId || woId === 'office') { showToast('Office / General day — no specific work order to open.','info',3500); return; }
  var wo = (DB.workOrders||[]).find(function(w){ return w.id===woId || w.jobId===woId; });
  var realId = wo ? wo.id : woId;
  goPage('workorders');
  setTimeout(function(){
    if (typeof openWorkOrder === 'function') {
      openWorkOrder(realId);
      setTimeout(function(){
        if (typeof switchWOTab === 'function') switchWOTab('fieldlog');
        // opts.entry → drop straight into the log entry form (the tech's goal is to LOG, not just land on the tab).
        if (opts.entry) setTimeout(function(){ if (typeof openFieldLogEntry === 'function') openFieldLogEntry(realId); }, 350);
      }, 500);
    }
  }, 300);
}

// "Field Logs Due Today" — WOs the tech clocked into today with no field log yet, each a one-tap
// "Log Now" straight into the entry form. Attacks the real problem (forgetting / hunting) instead of
// only shortening the path. Source: the clock's own time entries (where the field clock records the WO).
// Renders INSTANTLY (reminder-first): paint right away from what we already know, load the "already
// logged?" check in the BACKGROUND, and re-paint so a done one drops off on its own. Never blocks the
// page; offline/failed loads keep reminding (safer to over-remind than miss one).
var _fieldLogLoading = {};   // woId -> true while its field logs are loading in the background
function _workedWoIdsToday(myName, today){
  var ids = {};
  (DB.timeEntries||[]).forEach(function(e){
    if (e && e.techName===myName && e.date===today && e.woId && e.woId!=='office' && (e.source==='clock' || e.isManual===false)) ids[e.woId]=true;
  });
  var curWO = (typeof _clockCurrentWOId==='function') ? _clockCurrentWOId() : null;
  if (curWO) ids[curWO]=true;
  return Object.keys(ids);
}
function _renderFieldLogsDue(){
  try {
    var el = document.getElementById('clock-logs-due');
    if (!el) return;
    var myName = _currentUser ? _currentUser.full_name : '';
    if (!myName) { el.style.display='none'; el.innerHTML=''; return; }
    var today = (typeof getTodayISO==='function') ? getTodayISO() : new Date().toISOString().split('T')[0];
    var woIds = _workedWoIdsToday(myName, today);
    if (!woIds.length){ el.style.display='none'; el.innerHTML=''; return; }
    // Kick off background loads for any WO whose logs aren't cached yet; re-paint when each finishes.
    woIds.forEach(function(id){
      if (!_woFieldLogs[id] && typeof loadWOFieldLogs==='function' && !_fieldLogLoading[id]){
        _fieldLogLoading[id] = true;
        Promise.resolve(loadWOFieldLogs(id)).catch(function(){}).then(function(){ _fieldLogLoading[id]=false; _paintFieldLogsDue(myName, today); });
      }
    });
    _paintFieldLogsDue(myName, today);   // paint NOW, don't wait for the loads
  } catch(e){ /* non-fatal */ }
}
function _paintFieldLogsDue(myName, today){
  try {
    var el = document.getElementById('clock-logs-due');
    if (!el) return;
    var missing = _workedWoIdsToday(myName, today).filter(function(id){
      var logs = _woFieldLogs[id];          // not loaded yet (undefined) → still show (reminder-first)
      if (!logs) return true;
      return !logs.some(function(l){ return l.log_date===today && l.tech_name===myName; });
    }).filter(function(id){
      // r493: a job this device doesn't hold (an old/closed job from a time line) showed as a bare "Work Order" row whose
      // Log Now opened nothing (story test 12/13). Remind only for open work orders the person can actually open.
      var wo = (DB.workOrders||[]).find(function(w){ return w.id===id; });
      if (!wo) return false;
      try { if (typeof _getWOStatusDef==='function' && _getWOStatusDef(wo.status) && _getWOStatusDef(wo.status).open === false) return false; } catch(e){}
      return true;
    }).map(function(id){
      var wo = (DB.workOrders||[]).find(function(w){ return w.id===id; });
      return { id:id, num: wo?(wo.woNumber||'Work Order'):'Work Order', desc: wo?((typeof stripHtmlToText==='function'?stripHtmlToText(wo.description):String(wo.description||'').replace(/<[^>]*>/g,' '))||''):'' };   // r441: was raw HTML (<p>)
    });
    if (!missing.length){ el.style.display='none'; el.innerHTML=''; return; }
    el.style.display='block';
    el.innerHTML =
      '<div style="font-size:12px;font-weight:800;color:#e65100;text-transform:uppercase;letter-spacing:.6px;margin-bottom:8px">📝 Field Logs Due Today</div>'+
      missing.map(function(m){
        return '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 0;border-bottom:1px solid #ffe0b2">'+
          '<div style="min-width:0"><div style="font-size:13px;font-weight:700;color:#0d1b2a">'+escHtml(m.num)+'</div>'+
          '<div style="font-size:11px;color:#90a4ae;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">'+escHtml((m.desc||'').substring(0,42))+'</div></div>'+
          '<button onclick="openWOForTech(\''+escHtml(m.id)+'\',{entry:true})" style="padding:7px 14px;font-size:12px;font-weight:700;border:none;border-radius:8px;background:#e65100;color:#fff;cursor:pointer;white-space:nowrap;flex-shrink:0">Log Now</button>'+
        '</div>';
      }).join('');
  } catch(e){ /* non-fatal */ }
}

// The work order id for the job the tech is currently clocked into
// (null for Office/General, or when not clocked in).
function _clockCurrentWOId(){
  var jid = _clockState.jobId;
  if (!jid || jid === 'office' || _clockState.status === 'out') return null;
  var wo = (DB.workOrders||[]).find(function(w){ return w.id===jid || w.jobId===jid; });
  return wo ? wo.id : jid;
}

// Today + this-week PAID minutes for the signed-in tech — same source + math as the
// My Hours timesheet, so the clock readout and the timesheet always agree.
function _clockHoursSummary(){
  var myName = _currentUser ? _currentUser.full_name : '';
  var todayS = dateStr(new Date());
  var wk = getWeekDates();
  var wkStart = dateStr(wk.start), wkEnd = dateStr(wk.end);
  var days = (DB.workDays||[]).filter(function(d){ return d.techName===myName; });
  // Week recorded, EXCLUDING today — today is added live/recorded below so there is no double count.
  // r324: count EVERY saved shift (a day can have several), the same shift saved twice only once,
  // plus the shift running now. Before, Today showed only one record / only the live shift.
  if (typeof payrollDays==='function') { var _ids={}; payrollDays(days, myName, wkStart, wkEnd).counted.forEach(function(d){ _ids[d.id]=1; }); days = days.filter(function(d){ return _ids[d.id] || d.date<wkStart || d.date>wkEnd; }); }
  var weekRec = days.filter(function(d){ return d.date>=wkStart && d.date<=wkEnd && d.date!==todayS; })
                    .reduce(function(s,d){ return s+(d.totalPaidMins||0); }, 0);
  var todayMins = days.filter(function(d){ return d.date===todayS; }).reduce(function(s,d){ return s+(d.totalPaidMins||0); }, 0);
  // r412: a crew-clock shift someone else started for me is running now — count it live (it becomes a day record at clock-out)
  var _ts = (typeof _findOpenTeamShift==='function') ? _findOpenTeamShift(myName) : null;
  if (_ts && _ts.date===todayS && _clockState.status==='out') { var _n=new Date(); todayMins += Math.max(0, (_n.getHours()*60+_n.getMinutes()) - _tcHHMMtoMins(_ts.startTime)); }
  var runaway = null;
  if (_clockState.status !== 'out') {
    var now = new Date();
    var t0 = _clockState.homebaseStart || _clockState.dayStart || now;
    var liveMins = Math.max(0, Math.round((now - t0)/60000) - (_clockState.lunchMins||0));
    // r340: same cap payroll applies at clock-out (Settings → Forgotten clock-out cap). Before, a clock left running
    // for weeks showed "673h today / 633h overtime" here while payroll would only ever record the capped 24h.
    var capMins = (((typeof payrollCfg==='function') ? payrollCfg().autoStopHours : 24) || 24) * 60;
    if (liveMins > capMins){ runaway = { since: new Date(t0), capMins: capMins }; liveMins = capMins; }
    todayMins += liveMins;
  }
  return { todayMins: todayMins, weekMins: weekRec + todayMins, runaway: runaway };
}

// Paint the Time Clock "My Hours" strip (Today / This Week).
function _renderClockHours(){
  try {
    var t = document.getElementById('clk-today-hrs');
    var w = document.getElementById('clk-week-hrs');
    if (!t && !w) return;
    var s = _clockHoursSummary();
    if (t) t.textContent = fmtMins(s.todayMins);
    if (w) w.textContent = fmtMins(s.weekMins);
    // Overtime awareness: techs care because it's money. Over 40h → flag it; within 2h → heads-up.
    var otEl = document.getElementById('clk-ot-note');
    if (otEl) {
      var _otT = (typeof payrollCfg==='function') ? payrollCfg().otWeeklyMins : 2400;   // r324: threshold from settings
      var ot = Math.max(0, s.weekMins - _otT);
      if (s.runaway) {   // r340: a forgotten clock-out — say so plainly instead of showing huge overtime
        otEl.style.display='block'; otEl.style.color='#c62828';
        otEl.textContent='⚠️ Your clock has been running since '+s.runaway.since.toLocaleDateString('en-US',{month:'short',day:'numeric'})+' '+s.runaway.since.toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'})+'. End your day now and tell the office — it will be capped at '+(s.runaway.capMins/60)+'h and flagged for review.';
      } else if (ot > 0) { otEl.style.display='block'; otEl.style.color='#e65100'; otEl.textContent='⚠️ '+fmtMins(ot)+' overtime this week (over '+(_otT/60)+'h)'; }
      else if (s.weekMins >= _otT-120 && s.weekMins < _otT) { otEl.style.display='block'; otEl.style.color='#90a4ae'; otEl.textContent=fmtMins(_otT - s.weekMins)+' until overtime'; }
      else { otEl.style.display='none'; otEl.textContent=''; }
    }
    // r496: my leave balance on the Time Clock page — only when the office switched it on for me (Team → Edit →
    // Leave balance visibility). Techs can't open Timesheets by default, so this is where they see it.
    var lv = document.getElementById('clk-leave');
    if (lv) {
      var _me = (typeof _currentUser!=='undefined' && _currentUser) ? (_currentUser.full_name||'') : '';
      var _tp = (DB.team||[]).find(function(m){ return m.name===_me; });
      var _on = !!(_tp && (_tp.showVacation || _tp.showPTO));
      lv.style.display = _on ? '' : 'none';
      lv.innerHTML = _on ? '<div style="font-size:12px;font-weight:700;color:#546e7a;text-transform:uppercase;letter-spacing:.6px;margin:12px 0 6px">My Time Off</div>'+_leaveBalanceHTML(_me, false) : '';
    }
  } catch(e){}
}

// Dawn: the tech's Time Clock job list was "all jacked up" — _woToJob sets a job's name to the WO
// DESCRIPTION, falling back to the WO number only when the description is blank. So rows showed EITHER a
// bare "WO-1474" (no description) OR a description with no WO number — an unscannable mix. These helpers
// make every row/option read consistently: the WO number first, then the description when there is a
// real one (matches the dashboard + WO list, r56). Plain-text version for <option>s; HTML for the list.
function _fieldJobLabel(j){
  if(!j) return 'Work Order';
  var wn=j.woNumber||'';
  var desc=(j.name && j.name!==wn) ? j.name : '';
  return (wn ? (wn + (desc?' · '+desc:'')) : (desc || 'Work Order'));
}
function _fieldJobTitleHtml(j){
  var wn=escHtml((j&&j.woNumber)||'');
  var desc=(j&&j.name && j.name!==(j.woNumber||'')) ? escHtml(j.name) : '';
  return ((wn?'<span style="color:#1565c0">'+wn+'</span>':'')
    + (desc?((wn?' · ':'')+'<span style="color:#0d1b2a">'+desc+'</span>'):'')) || '<span style="color:#1565c0">Work Order</span>';
}
function renderFieldPage(){
  // r340: crew clock card for anyone allowed to clock the team (the Timesheets-page button is out of reach for lead techs)
  try { var _tcc=document.getElementById('field-team-clock-card');
    if (_tcc) _tcc.style.display = (typeof hasPermission==='function' && hasPermission('time.clockteam')) ? '' : 'none'; } catch(_e){}
  var sel=document.getElementById('clock-job-select');
  if(sel){
    sel.innerHTML='<option value="">-- Choose your job --</option>';
    var myJobs=_getMyAssignedJobs();
    // Use WO number + description as display
    myJobs.forEach(function(j){var opt=document.createElement('option');opt.value=j.id;opt.textContent=_fieldJobLabel(j)+(j.customer?' — '+j.customer:'');sel.appendChild(opt);});
    // r18: always allow clocking in with NO specific work order (office/shop/training days, or when
    // no WO is assigned yet). 'office' is a valid non-empty job id that doStartTravel accepts.
    var _og=document.createElement('option'); _og.value='office'; _og.textContent='Office / General (no specific work order)'; sel.appendChild(_og);
    if(_clockState.jobId) sel.value=_clockState.jobId;
  }

  // Restore multi-day out-of-town hotel setting
  var hotelCb = document.getElementById('clock-out-of-town');
  var hotelWrap = document.getElementById('hotel-addr-wrap');
  var hotelInput = document.getElementById('clock-hotel-addr');
  var _savedH = hotelGet(), savedHotel = _savedH && _savedH.addr;   // GPS step 4: this person's hotel, on this phone
  if (savedHotel && hotelCb) {
    hotelCb.checked = true;
    _clockState.outOfTown = true;
    _clockState.hotelAddr = savedHotel;
    if (hotelWrap) hotelWrap.style.display='block';
    if (hotelInput) hotelInput.value=savedHotel;
  }
  _hotelRenderStatus();

  var myJobsEl=document.getElementById('field-my-jobs');
  if(myJobsEl){
    var active=_getMyAssignedJobs();
    if(!active.length){myJobsEl.innerHTML='<div style="color:#90a4ae;font-size:13px">No active jobs assigned.</div>';}
    else{myJobsEl.innerHTML=active.map(function(j){
      var ha=!!jobSiteAnchor(j);   // GPS step 1
      // r602 (Joe 12/20): the same short look as the pick-a-job cards (r601) — a huge work order (the Itron site walk,
      // ~17,700 characters from Word) filled the whole list before Start Day. Title 2 lines, customer/address 1 line,
      // the location status on its own line so it's never cut off, "more" opens the rest without opening the work order.
      var _long = (_fieldJobLabel(j).length + String((j.customer||'')+(j.address?' · '+j.address:'')).length) > 90;
      return '<div class="fj-row" onclick="openWOForTech(\''+escHtml(j.id)+'\')" title="Open this work order to enter its Field Log" style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 4px;border-bottom:1px solid #f5f5f5;cursor:pointer;border-radius:8px"><div style="min-width:0;flex:1"><div class="cj-title" style="font-weight:700;font-size:13px">'+_fieldJobTitleHtml(j)+'</div><div class="cj-sub" style="font-size:11px;color:#90a4ae">'+escHtml(j.customer||'')+(j.address?' · '+escHtml(j.address):'')+'</div><div style="font-size:11px">'+(ha?'<span style="color:#2e7d32">📍 Location set</span>':'<span style="color:#90a4ae">No job location yet</span>')+'</div>'+
        (_long ? '<span class="cj-more" role="button" tabindex="0" onclick="event.stopPropagation();_clockCardMore(this)" style="font-size:12px;font-weight:700;color:#1565c0;text-decoration:underline">more</span>' : '')+'</div><div style="display:flex;align-items:center;gap:8px"><span class="status-badge '+(j.status==='In Progress'?'s-inprogress':'s-pending')+'" style="font-size:10px">'+escHtml(j.status)+'</span><span style="color:#90a4ae;font-size:18px;font-weight:700">›</span></div></div>';}).join('');}
  }

  try{ renderFieldTimeOffList(); }catch(e){}   // r500: one function, also called right after a request is sent

  // Vehicle-issue report card — show only to roles allowed to report
  var viCard = document.getElementById('field-vehicle-issue-card');
  if (viCard) viCard.style.display = ((typeof hasPermission!=='function') || hasPermission('vehicles.report_issue')) ? '' : 'none';

  // Offline banner
  checkOfflineStatus();

  if(_clockState.status!=='out'&&!_clockState.timerInterval) startClockTimer();
  updateClockUI();
  _renderFieldLogsDue();   // "Field Logs Due Today" nudge (async, best-effort)
  // r596: warm the GPS on opening the Time Clock only when the phone won't ask (on Safari's "Ask" it popped the question
  // just for opening the page). The punch itself still asks.
  if (typeof geoMayAskQuietly!=='function' || geoMayAskQuietly()) _geoWarm();
  else if (typeof geoPermBadge==='function') geoPermBadge();   // r597: say what's going on instead of a stuck "GPS..."
}
function _geoWarm(){
  var badge=document.getElementById('gps-badge');
  if (!navigator.geolocation) return;
  navigator.geolocation.getCurrentPosition(function(pos){
    var acc=Math.round(pos.coords.accuracy);
    _clockState.gpsLat=pos.coords.latitude;_clockState.gpsLng=pos.coords.longitude;_clockState.gpsAccuracy=acc;
    if(badge){badge.className='gps-badge locked';badge.textContent='📍 GPS ±'+acc+'m';}
  }, function(){ if(badge){badge.className='gps-badge failed';badge.textContent='❌ GPS denied';} },
  {enableHighAccuracy:true,timeout:10000,maximumAge:30000});
}

// GEOFENCE SETTINGS
function toggleGeofenceEnforcement(){
  var cb=document.getElementById('s-geofence-enforce');
  var lbl=document.getElementById('s-geofence-label');
  var note=document.getElementById('geofence-status-note');
  var on=cb?cb.checked:false;
  if(lbl){lbl.textContent=on?'ON':'OFF';lbl.className='toggle-value-label'+(on?' on':'');}
  if(note)note.innerHTML=on?'<span style="color:#c62828;font-weight:700">🔒 Hard mode ON</span> — techs blocked if outside 500 ft.':'Currently: <strong>Soft mode</strong> — GPS captured and flagged, techs never blocked.';
}

// GPS step 1: the note under Settings → Location check
function geoModeNote(){
  var m=(document.getElementById('s-geo-mode')||{}).value||'flag';
  var r=parseInt((document.getElementById('s-geo-radius')||{}).value,10); if(!(r>=50&&r<=5000)) r=500;
  var note=document.getElementById('geofence-status-note'); if(!note) return;
  note.innerHTML = m==='block' ? '<span style="color:#c62828;font-weight:700">🔒 Block</span> — a clock-in or clock-out more than '+r+' ft from a located job is refused.'
                 : m==='off'   ? 'Off — location is recorded with each punch but never checked.'
                 : '<strong>Flag</strong> — clock-ins more than '+r+' ft from a located job go through and are flagged for review.';
}

function _saveFieldSettingsOld(){
  // Replaced by Phase 3 version below
}

// EOD REMINDER
function scheduleEodReminder(){clearInterval(window._eodInterval);window._eodInterval=setInterval(function(){if(_clockState.status==='out'){clearInterval(window._eodInterval);return;}var now=new Date(),_eo=String(((typeof payrollCfg==='function')?payrollCfg().eodReminder:'16:45')||'16:45').split(':'),_eh=parseInt(_eo[0],10),_em=parseInt(_eo[1],10)||0;if(isNaN(_eh)){_eh=16;_em=45;}if(now.getHours()*60+now.getMinutes()>=_eh*60+_em){if(!_eodReminderShown&&_eodShouldRemind(now,_eh*60+_em)){_eodReminderShown=true;showEodReminder();}}},60000);}
// r560 (Joe 12/19, clocked in at 5:01 PM and got "end of the day — don't forget to clock out" at once): the reminder is for
// someone who has worked a day and may forget to stop — not for a late shift. Skip it when this clock started at or after
// the reminder time today, or has run less than Settings → Time & Payroll → "Remind only after" hours (default 6).
function _eodShouldRemind(now, remindMin){
  try {
    var st = (typeof _clockState !== 'undefined' && _clockState) || {};
    var s0 = st.homebaseStart || st.dayStart; if (!s0) return true;
    var sd = (s0 instanceof Date) ? s0 : new Date(s0); if (isNaN(sd)) return true;
    var sameDay = sd.getFullYear()===now.getFullYear() && sd.getMonth()===now.getMonth() && sd.getDate()===now.getDate();
    if (sameDay && (sd.getHours()*60 + sd.getMinutes()) >= remindMin) return false;      // clocked in after the reminder time
    var minH = (typeof payrollCfg==='function') ? parseFloat(payrollCfg().eodMinHours) : 6; if (isNaN(minH)) minH = 6;
    return (now - sd) >= minH * 3600000;
  } catch(e){ return true; }
}
function showEodReminder(){if(document.getElementById('eod-reminder'))return;var div=document.createElement('div');div.id='eod-reminder';div.className='eod-reminder';var btn=_clockState.status==='onsite'?'<button class="eod-clock-out-btn" onclick="doLeaveOnSite()">Leave Site</button>':_clockState.status==='returning'?'<button class="eod-clock-out-btn" onclick="doArriveBack()">End Day</button>':'<button class="eod-clock-out-btn" onclick="doArriveBack()">Clock Out</button>';div.innerHTML='<div class="eod-reminder-text">⏰ It\'s the end of the day — don\'t forget to clock out!</div>'+btn+'<button onclick="hideEodReminder()" style="background:none;border:none;color:#fff;font-size:18px;cursor:pointer;padding:0 4px">×</button>';document.body.appendChild(div);}
// r560 (Joe 12/19): after Start Day at base the clock runs on purpose (pay starts at the shop), but a person who never picks
// a job or "Work at the Office" leaves the day unassigned. After Settings → Time & Payroll → "Remind to pick a job after"
// minutes (default 30, 0 = off) still at base, a bar asks them to pick one. Once per Start Day; gone as soon as they pick.
var _basePickShownFor = null;
function _basePickCheck(){
  try {
    var st = (typeof _clockState !== 'undefined' && _clockState) || {};
    var bar = document.getElementById('base-pick-reminder');
    if (st.status !== 'at_homebase' || !st.homebaseStart) { if (bar) bar.remove(); return; }
    var mins = (typeof payrollCfg==='function') ? parseFloat(payrollCfg().basePickMins) : 30; if (isNaN(mins)) mins = 30;
    if (!(mins > 0)) return;
    var hs = (st.homebaseStart instanceof Date) ? st.homebaseStart : new Date(st.homebaseStart); if (isNaN(hs)) return;
    var key = String(hs.getTime()); if (_basePickShownFor === key || bar) return;
    var on = Math.floor((Date.now() - hs.getTime()) / 60000); if (on < mins) return;
    _basePickShownFor = key;
    var div = document.createElement('div'); div.id = 'base-pick-reminder'; div.className = 'eod-reminder';
    div.innerHTML = '<div class="eod-reminder-text">⏱ You\'ve been clocked in ' + on + ' min at base — pick a job, or tap Work at the Office.</div>'
      + '<button class="eod-clock-out-btn" onclick="document.getElementById(\'base-pick-reminder\').remove();goPage(\'field\')">Pick now</button>'
      + '<button onclick="this.parentNode.remove()" style="background:none;border:none;color:#fff;font-size:18px;cursor:pointer;padding:0 4px">×</button>';
    document.body.appendChild(div);
  } catch(e){}
}
if (typeof window !== 'undefined' && !window._basePickTimer) window._basePickTimer = setInterval(_basePickCheck, 60000);
function hideEodReminder(){var el=document.getElementById('eod-reminder');if(el)el.remove();}

// r500: the person's own time-off requests on the Time Clock page — newest first, pending included, redrawn the moment one is sent
// (before: only on a page redraw, so a sent request didn't appear and people sent it again — prod: Dawn ×3, Pretend Tech ×4).
function renderFieldTimeOffList(){
  var toffEl = document.getElementById('field-timeoff-status'); if (!toffEl) return;
  var myName = String((_currentUser && _currentUser.full_name) || '').trim().toLowerCase();
  var mine = (DB.timeOffRequests||[]).filter(function(r){ return r && !r.deleted && String(r.techName||'').trim().toLowerCase()===myName; })
    .sort(function(a,b){ return String(b.id).localeCompare(String(a.id)); }).slice(0,4);
  toffEl.innerHTML = mine.map(function(r){
    var st = r.status;
    var color = st==='approved'?'#2e7d32':st==='denied'?'#c62828':st==='cancelled'?'#546e7a':'#e65100';
    var label = st==='approved'?'✓ Approved':st==='denied'?'✗ Denied':st==='cancelled'?'Cancelled':'⏳ Pending';
    return '<div style="display:flex;justify-content:space-between;align-items:center;padding:6px 0;font-size:12px;border-bottom:1px solid #f5f5f5">'+
      '<span>'+escHtml(r.startDate)+(r.endDate&&r.endDate!==r.startDate?' — '+escHtml(r.endDate):'')+'</span>'+
      '<span style="color:'+color+';font-weight:700">'+label+'</span></div>';
  }).join('');
}
window.renderFieldTimeOffList = renderFieldTimeOffList;

// TIMESHEET TABS
function switchTsTab(tab) {
  document.querySelectorAll('.ts-section').forEach(function(s){ s.classList.remove('active'); });
  document.querySelectorAll('#page-timesheet .inv-tab').forEach(function(b){ b.classList.remove('active'); });
  var section = document.getElementById('ts-'+tab);
  if (section) section.classList.add('active');
  var map = {'my-hours':0,'pay-period':1,'time-off':2,'all-timesheets':3,'payroll':4,'flags':5};
  var tabs = document.querySelectorAll('#page-timesheet .inv-tab');
  var idx = map[tab];
  if (idx !== undefined && tabs[idx]) tabs[idx].classList.add('active');
  // Initialize date range when opening All Timesheets tab
  if (tab === 'all-timesheets') {
    var fromEl = document.getElementById('ts-date-from');
    var toEl   = document.getElementById('ts-date-to');
    if (fromEl && !fromEl.value) {
      var wk = getWeekDates();
      fromEl.value = dateStr(wk.start);
      if (toEl) toEl.value = dateStr(wk.end);
    }
  }
  loadTimesheets();
}

function fmtMins(mins) {
  if (!mins) return '0h 0m';
  var h=Math.floor(mins/60), m=Math.round(mins%60);
  return h+'h '+m+'m';
}

function getPayPeriodDates(offset) {
  // r322: from Settings → Time & Payroll (js/payroll.js); falls back to the old bi-weekly Mon 2025-01-06 anchor
  if (typeof payPeriodByOffset==='function'){ var p=payPeriodByOffset(offset||0); return { start:p.start, end:p.end }; }
  var anchor=new Date(2025,0,6), now=new Date(), t=new Date(now.getFullYear(),now.getMonth(),now.getDate());
  var n=Math.floor(Math.round((t-anchor)/86400000)/14)-(offset||0), st=new Date(anchor); st.setDate(anchor.getDate()+n*14);
  var en=new Date(st); en.setDate(st.getDate()+13); return { start:st, end:en };
}

function getWeekDates() {
  // Week always starts Monday, ends Sunday
  var now = new Date();
  var todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  var dow = todayMidnight.getDay(); // 0=Sun, 1=Mon ... 6=Sat
  var _wws = (typeof payrollCfg==='function') ? payrollCfg().workweekStart : 1;   // r322: Settings → Time & Payroll (default Monday)
  var daysFromMonday = (dow - _wws + 7) % 7;
  var weekStart = new Date(todayMidnight); weekStart.setDate(todayMidnight.getDate() - daysFromMonday);
  var weekEnd   = new Date(weekStart);     weekEnd.setDate(weekStart.getDate() + 6);
  return { start: weekStart, end: weekEnd };
}

function dateStr(d) { return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); }   // r322: LOCAL date (toISOString is UTC — flipped to tomorrow after 7 PM ET)

function formatDate(d) {
  // r322: a 'YYYY-MM-DD' string is a LOCAL calendar day. new Date('2026-11-09') is UTC midnight, which is
  // Sun Nov 8 in the US — every Timesheets date label (incl. the Today header) showed one day early.
  if (typeof d==='string' && /^\d{4}-\d{2}-\d{2}$/.test(d)) { var p=d.split('-'); d=new Date(+p[0], +p[1]-1, +p[2]); }
  return new Date(d).toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric'});
}

// r496: ONE builder for a person's own leave-balance card — Timesheets → My Hours AND the Time Clock page.
// isAdminView = the office sees both balances; anyone else sees what the office switched on for them.
function _leaveBalanceHTML(myName, isAdminView){
  var techProfile = (DB.team||[]).find(function(m){ return m.name===myName; });
  var showVac = techProfile ? !!techProfile.showVacation : false;
  var showPto = techProfile ? !!techProfile.showPTO : false;

  // Admins always see balances; techs only see if toggled on
  if (!isAdminView && !showVac && !showPto) {
    return '<div style="color:#90a4ae;font-size:13px;padding:12px 0">Leave balance visibility is managed by your back office. Contact them for your current balances.</div>';
  } else {
    var hireDate = techProfile && techProfile.hireDate ? new Date(techProfile.hireDate) : null;
    var now2 = new Date();
    var yearsWorked = hireDate ? (now2-hireDate)/(1000*60*60*24*365.25) : 0;
    // r323: tiers + PTO waiting period from Settings → Time & Payroll
    var _lc = (typeof payrollCfg==='function') ? payrollCfg() : {vacTiers:[{years:1,days:5},{years:2,days:10},{years:10,days:15}],ptoWaitDays:90};
    var vacTier = 0; (_lc.vacTiers||[]).slice().sort(function(a,b){return a.years-b.years;}).forEach(function(t){ if (yearsWorked>=t.years) vacTier=t.days; });
    var ptoEligible = hireDate && (now2-hireDate)/(1000*60*60*24) >= (_lc.ptoWaitDays||0);
    var yearStart = new Date(now2.getFullYear(), 0, 1);
    var ppElapsed = Math.floor((now2 - yearStart) / (1000*60*60*24*14));
    var vacAccrued = Math.round(vacTier * 8 / 26 * ppElapsed * 10) / 10;
    var ptoAccrued = ptoEligible ? Math.round(20 / 26 * ppElapsed * 10) / 10 : 0;

    var balances = getLeaveBalanceDisplay(myName);
    var vacAccrued = balances.vacAccrued;
    var ptoAccrued = balances.ptoAccrued;
    // r332: earned so far vs this year's bank (everything accrues; management may advance up to the bank)
    var _lm = techProfile || {name:myName}, _td = (typeof getTodayISO==='function') ? getTodayISO() : dateStr(now2);
    var _bv = (typeof leaveBalance==='function') ? leaveBalance(DB.workDays||[], _lm, 'vacation', _td) : null;
    var _bp = (typeof leaveBalance==='function') ? leaveBalance(DB.workDays||[], _lm, 'pto', _td) : null;
    if (_bv) { vacAccrued = _bv.raw; vacTier = Math.round(_bv.bank/((_lc.dayHours)||8)*10)/10; }
    if (_bp) ptoAccrued = _bp.raw;
    var _bankTxt = function(b){ return b ? 'of '+b.bank+' h this year'+(b.raw<0?' · '+(-b.raw)+' h advanced':'') : 'available after used'; };

    var html = '';
    if (isAdminView || showVac) {
      html += '<div class="leave-bal-row">'+
        '<div><strong>🏖 Vacation</strong><div style="font-size:11px;color:#90a4ae">'+vacTier+' days this year · '+Math.round(yearsWorked*10)/10+' years seniority</div></div>'+
        '<div style="text-align:right"><div class="leave-val vac">'+vacAccrued+' hrs earned</div><div style="font-size:10px;color:#90a4ae">'+_bankTxt(_bv)+'</div></div>'+
      '</div>';
    }
    if (isAdminView || showPto) {
      html += '<div class="leave-bal-row">'+
        '<div><strong>🏥 PTO</strong><div style="font-size:11px;color:#90a4ae">'+(ptoEligible?'Eligible (90+ days)':'Waiting period — eligible day 90')+'</div></div>'+
        '<div style="text-align:right"><div class="leave-val pto">'+ptoAccrued+' hrs earned</div><div style="font-size:10px;color:#90a4ae">'+_bankTxt(_bp)+'</div></div>'+
      '</div>';
    }
    if (!isAdminView && !showVac) html += '<div style="font-size:12px;color:#90a4ae;padding:6px 0">Vacation balance — contact back office.</div>';
    if (!isAdminView && !showPto) html += '<div style="font-size:12px;color:#90a4ae;padding:6px 0">PTO balance — contact back office.</div>';
    if (_bv && _bv.partTime) html += '<div style="font-size:12px;color:#90a4ae;padding:8px 0">Part-time — vacation and PTO are for full-time employees.</div>';
    else if (!hireDate) html += '<div style="font-size:12px;color:#c62828;padding:8px 0">No hire date on file — balances can\'t be calculated. The office sets it in Team (or a starting balance in Settings → Time & Payroll).</div>';
    else if (!vacTier) html += '<div style="font-size:12px;color:#90a4ae;padding:8px 0">Vacation accrual begins after your first service anniversary.</div>';
    return html || '<div style="color:#90a4ae;font-size:13px;padding:12px 0">No leave data configured yet.</div>';
  }
}

// r535: Timesheets "↻ Refresh" only redrew this device's copy — another office person's approval stayed out of Payroll until the
// 15-minute background download (Story 5: an approved clock request didn't show in Payroll). Refresh now downloads first.
async function tsRefreshFromCloud(btn){
  var _lbl = btn ? btn.textContent : '';
  try {
    if (btn){ btn.disabled = true; btn.textContent = '↻ Refreshing…'; }
    if (typeof syncAllFromCloud === 'function') await syncAllFromCloud(true, 'timesheets');   // r549: only the timesheet tables (was the whole app, ~20 s)
  } catch(e){ console.warn('[ts refresh]', e && e.message); }
  finally { if (btn){ btn.disabled = false; btn.textContent = _lbl || '↻ Refresh'; } }
  loadTimesheets();
}
async function loadTimesheets() {
  var myName = _currentUser ? _currentUser.full_name : '';
  var myRole = _currentUser ? _currentUser.role : '';
  var workDays = DB.workDays || [];
  var today = dateStr(new Date());

  // Hide admin-only timesheet tabs the current user can't use (nav-level; the tab
  // bodies also enforce independently so a forced tab still shows an access notice).
  var _tabAll = document.getElementById('ts-tab-all');
  if (_tabAll) _tabAll.style.display = (typeof hasPermission!=='function' || hasPermission('time.viewall')) ? '' : 'none';
  var _tabPay = document.getElementById('ts-tab-payroll');
  if (_tabPay) { var _payOk = (typeof _canWorkPayroll==='function') ? _canWorkPayroll() : ((typeof _canViewPay==='function') ? _canViewPay() : true); _tabPay.style.display = _payOk ? '' : 'none'; }   // r620: payroll work, not money

  // ---- MY HOURS TAB ----
  var myDays = workDays.filter(function(d){ return d.techName === myName; }).sort(function(a,b){ return b.date.localeCompare(a.date); });

  // Today
  var todayEl = document.getElementById('ts-today-content');
  var todayDateEl = document.getElementById('ts-today-date');
  if (todayDateEl) todayDateEl.textContent = formatDate(today);
  if (todayEl) {
    // If currently clocked in, show live stats
    if (_clockState.status !== 'out') {
      var now = new Date();
      var liveTravelMins = _clockState.travelOutMins + _clockState.travelBackMins +
        (_clockState.status==='traveling'||_clockState.status==='returning' ? Math.round((now-(_clockState.travelOutStart||_clockState.travelBackStart||now))/60000) : 0);
      var liveOnsiteMins = _clockState.onsiteMins +
        (_clockState.status==='onsite' ? Math.round((now-(_clockState.onsiteStart||now))/60000) : 0);
      // r44: live "Total Paid" uses the same rule as the finished day — the whole clocked span so far
      // (base/office + travel + on-site + breaks) minus unpaid lunch — so the running number matches what
      // gets recorded at clock-out (the old travel+onsite+break estimate dropped base time and mis-handled
      // break/lunch). On Site / Travel below stay running estimates.
      var _liveT0 = _clockState.homebaseStart || _clockState.dayStart || now;
      var livePaidMins = Math.max(0, Math.round((now - _liveT0)/60000) - (_clockState.lunchMins||0));
      var _earlier = myDays.filter(function(d){ return d.date === today; });
      if (typeof payrollDays==='function') _earlier = payrollDays(_earlier, myName, today, today).counted;
      var _earlierMins = _earlier.reduce(function(s,d){ return s+(d.totalPaidMins||0); },0);
      todayEl.innerHTML =
        '<div style="background:#e8f5e9;border-radius:8px;padding:10px;margin-bottom:10px;font-size:12px;color:#2e7d32;font-weight:700">🔴 Currently clocked in — '+(_clockState.jobName||'')+
          (_earlierMins>0 ? '<span style="font-weight:400;color:#546e7a"> · earlier shift(s) today: '+fmtMins(_earlierMins)+'</span>' : '')+'</div>'+
        '<div class="ts-stat-grid">'+
          '<div class="ts-stat"><div class="ts-stat-val">'+fmtMins(livePaidMins)+'</div><div class="ts-stat-lbl">Total Paid</div></div>'+
          '<div class="ts-stat"><div class="ts-stat-val">'+fmtMins(liveOnsiteMins)+'</div><div class="ts-stat-lbl">On Site</div></div>'+
          '<div class="ts-stat"><div class="ts-stat-val">'+fmtMins(liveTravelMins)+'</div><div class="ts-stat-lbl">Travel</div></div>'+
          '<div class="ts-stat"><div class="ts-stat-val">'+fmtMins(_clockState.lunchMins)+'</div><div class="ts-stat-lbl">Lunch</div></div>'+
        '</div>';
    } else {
      // r325: every shift today (a day can have several), the same shift saved twice once
      var todayDays = myDays.filter(function(d){ return d.date === today; });
      if (typeof payrollDays==='function') todayDays = payrollDays(todayDays, myName, today, today).counted;
      todayDays = todayDays.filter(function(d){ return (d.totalPaidMins||0)>0 || (d.events||[]).length; });
      if (todayDays.length) {
        var _tdTot = todayDays.reduce(function(s,d){ return s+(d.totalPaidMins||0); },0);
        todayEl.innerHTML = (todayDays.length>1 ? '<div style="font-size:12px;font-weight:700;color:#1565c0;margin-bottom:8px">'+todayDays.length+' shifts today · '+fmtMins(_tdTot)+' total paid</div>' : '')+
          todayDays.map(function(d,i){ return (todayDays.length>1 ? '<div style="font-size:11px;font-weight:700;color:#546e7a;margin:4px 0 4px">Shift '+(i+1)+(typeof _tsShiftSpan==='function'&&_tsShiftSpan(d)?' · '+_tsShiftSpan(d):'')+'</div>' : '')+renderDaySummaryCard(d); }).join('<div style="height:8px"></div>');
      } else {
        todayEl.innerHTML = '<div style="color:#90a4ae;font-size:13px;padding:8px 0">No hours recorded today yet.</div>';
      }
    }
  }

  // This week
  var week = getWeekDates();
  var weekDays = myDays.filter(function(d){ return d.date >= dateStr(week.start) && d.date <= dateStr(week.end); });
  // r322: the same shift saved twice counts once (see js/payroll.js payrollDays)
  if (typeof payrollDays==='function') { var _wkIds={}; payrollDays(weekDays, myName, dateStr(week.start), dateStr(week.end)).counted.forEach(function(d){ _wkIds[d.id]=1; }); weekDays = weekDays.filter(function(d){ return _wkIds[d.id]; }); }
  var weekTotalPaid = weekDays.reduce(function(s,d){ return s + (d.totalPaidMins||0); }, 0);
  var weekOnsite    = weekDays.reduce(function(s,d){ return s + (d.onsiteMins||0); }, 0);
  var weekTravel    = weekDays.reduce(function(s,d){ return s + (d.travelMins||0); }, 0);
  var weekEl = document.getElementById('ts-this-week-content');
  if (weekEl) {
    var otMins = (typeof weeklyOvertimeMins==='function') ? weeklyOvertimeMins(weekDays) : Math.max(0, weekTotalPaid - 2400); // r322: worked hours over the weekly threshold (paid leave excluded)
    weekEl.innerHTML =
      '<div style="font-size:11px;color:#90a4ae;margin-bottom:8px">'+formatDate(dateStr(week.start))+' — '+formatDate(dateStr(week.end))+'</div>'+
      '<div class="ts-stat-grid">'+
        '<div class="ts-stat"><div class="ts-stat-val">'+fmtMins(weekTotalPaid)+'</div><div class="ts-stat-lbl">Total Paid</div></div>'+
        '<div class="ts-stat"><div class="ts-stat-val">'+fmtMins(weekOnsite)+'</div><div class="ts-stat-lbl">On Site</div></div>'+
        '<div class="ts-stat"><div class="ts-stat-val">'+fmtMins(weekTravel)+'</div><div class="ts-stat-lbl">Travel</div></div>'+
        '<div class="ts-stat" style="'+(otMins>0?'background:#fff3e0':'')+'"><div class="ts-stat-val" style="'+(otMins>0?'color:#e65100':'')+'">'+fmtMins(otMins)+'</div><div class="ts-stat-lbl">Overtime</div></div>'+
      '</div>'+
      (weekDays.length ? weekDays.map(function(d){ return renderDayRow(d); }).join('') : '<div style="color:#90a4ae;font-size:13px">No days recorded this week.</div>');
  }

  // Recent days
  var recentEl = document.getElementById('ts-recent-days');
  if (recentEl) {
    var recent = myDays.slice(0, 14);
    recentEl.innerHTML = recent.length
      ? recent.map(function(d){ return renderDayRow(d); }).join('')
      : '<div style="color:#90a4ae;font-size:13px">No recent history.</div>';
  }

  // ---- PAY PERIOD TAB ----
  var pp = getPayPeriodDates();
  var ppDatesEl = document.getElementById('ts-pay-period-dates');
  if (ppDatesEl) ppDatesEl.textContent = formatDate(dateStr(pp.start))+' — '+formatDate(dateStr(pp.end));

  var ppDays = myDays.filter(function(d){ return d.date >= dateStr(pp.start) && d.date <= dateStr(pp.end); });
  if (typeof payrollDays==='function') { var _ppIds={}; payrollDays(ppDays, myName, dateStr(pp.start), dateStr(pp.end)).counted.forEach(function(d){ _ppIds[d.id]=1; }); ppDays = ppDays.filter(function(d){ return _ppIds[d.id]; }); }
  var ppTotalPaid  = ppDays.reduce(function(s,d){ return s + (d.totalPaidMins||0); }, 0);
  var ppOnsite     = ppDays.reduce(function(s,d){ return s + (d.onsiteMins||0); }, 0);
  var ppTravel     = ppDays.reduce(function(s,d){ return s + (d.travelMins||0); }, 0);
  // r322: overtime is per WORKWEEK (FLSA — never averaged over the two-week period)
  var ppOtMins     = (typeof weeklyOvertimeMins==='function') ? weeklyOvertimeMins(ppDays) : Math.max(0, ppTotalPaid - 4800);
  var ppRegMins    = Math.max(0, ppTotalPaid - ppOtMins);

  var ppEl = document.getElementById('ts-pay-period-content');
  if (ppEl) {
    ppEl.innerHTML =
      '<div class="ts-stat-grid" style="grid-template-columns:repeat(3,1fr)">'+
        '<div class="ts-stat"><div class="ts-stat-val">'+fmtMins(ppTotalPaid)+'</div><div class="ts-stat-lbl">Total Paid Hours</div></div>'+
        '<div class="ts-stat"><div class="ts-stat-val" style="color:#2e7d32">'+fmtMins(ppRegMins)+'</div><div class="ts-stat-lbl">Regular</div></div>'+
        '<div class="ts-stat" style="'+(ppOtMins>0?'background:#fff3e0':'')+'"><div class="ts-stat-val" style="'+(ppOtMins>0?'color:#e65100':'')+'">'+fmtMins(ppOtMins)+'</div><div class="ts-stat-lbl">Overtime (1.5×)</div></div>'+
      '</div>'+
      '<div style="display:flex;gap:20px;font-size:12px;color:#546e7a;margin-bottom:14px">'+
        '<span>🔧 On Site: <strong>'+fmtMins(ppOnsite)+'</strong></span>'+
        '<span>🚗 Travel: <strong>'+fmtMins(ppTravel)+'</strong></span>'+
        '<span>📅 Days worked: <strong>'+ppDays.length+'</strong></span>'+
      '</div>'+
      '<div style="font-weight:700;font-size:12px;color:#546e7a;text-transform:uppercase;letter-spacing:.5px;margin-bottom:8px">Day Breakdown</div>'+
      (ppDays.length ? ppDays.map(function(d){ return renderDayRow(d); }).join('') : '<div style="color:#90a4ae;font-size:13px">No days recorded in this pay period.</div>');
  }

  // Leave balances
  var balEl = document.getElementById('ts-leave-balances');
  if (balEl) balEl.innerHTML = _leaveBalanceHTML(myName, myRole==='owner'||myRole==='manager'||myRole==='back_office');   // r496

  // ---- TIME OFF TAB ----
  renderTimeOffTab();

  // ---- PAYROLL TAB ----
  renderPayrollTab();

  // ---- LIVE ACTIVITY ----
  renderLiveActivity();

  // ---- ALL TIMESHEETS TAB (admin) ----
  var allEl = document.getElementById('ts-all-content');
  var liveEl = document.getElementById('live-activity');
  if (allEl) {
    var isAdmin = (typeof hasPermission==='function') ? hasPermission('time.viewall') : (myRole==='owner'||myRole==='manager'||myRole==='back_office');
    if (!isAdmin) {
      allEl.innerHTML='<div style="color:#90a4ae;padding:20px;text-align:center">You do not have permission to view all timesheets.</div>';
    } else if (typeof renderAllTimesheetsTab==='function') {
      // r328: the r48+ All Timesheets view owns this panel. The old single-date table below used to repaint it
      // after every save ("No timesheet data for <today>"), throwing away the office's date/person filter.
      try { renderAllTimesheetsTab(); } catch(e){ console.warn('[all timesheets]', e && e.message); }
    } else {
      var filterDate = (document.getElementById('ts-date-filter')||{}).value || today;
      var filterTech = (document.getElementById('ts-tech-filter')||{}).value || '';
      var techSel = document.getElementById('ts-tech-filter');
      if (techSel && techSel.options.length <= 1) {
        var techNames = [...new Set(workDays.map(function(d){ return d.techName; }))].sort();
        techNames.forEach(function(n){ var o=document.createElement('option'); o.value=n; o.textContent=n; techSel.appendChild(o); });
      }
      var filtered = workDays.filter(function(d){
        return d.date === filterDate && (!filterTech || d.techName === filterTech);
      });
      allEl.innerHTML = filtered.length
        ? '<table><thead><tr><th>Tech</th><th>Job</th><th>Total</th><th>On Site</th><th>Travel</th><th>Lunch</th><th>Status</th><th>Action</th></tr></thead><tbody>'+
          filtered.map(function(d){
            var ot = d.totalPaidMins > 480 ? '<span class="ts-ot-chip">OT</span>' : '';
            var flag = d.lunchFlagged ? '<span class="ts-flag-chip">⚠ Lunch</span>' : '';
            var corrected = d.corrected ? '<span style="background:#e3f2fd;color:#1565c0;border-radius:4px;padding:1px 5px;font-size:9px;font-weight:700">✏ Corrected</span>' : '';
            var holiday = isHoliday(d.date);
            var holidayBadge = holiday ? '<span style="background:#e8f5e9;color:#2e7d32;border-radius:4px;padding:1px 5px;font-size:9px;font-weight:700">🎉 '+escHtml(holiday.name)+'</span>' : '';
            return '<tr>'+
              '<td style="font-weight:700">'+escHtml(d.techName||'')+'</td>'+
              '<td style="font-size:12px">'+escHtml(d.jobName||'—')+'</td>'+
              '<td style="font-weight:700;color:#1565c0">'+fmtMins(d.totalPaidMins)+'</td>'+
              '<td style="font-size:12px">'+fmtMins(d.onsiteMins)+'</td>'+
              '<td style="font-size:12px">'+fmtMins(d.travelMins)+'</td>'+
              '<td style="font-size:12px">'+fmtMins(d.lunchMins)+'</td>'+
              '<td>'+ot+' '+flag+' '+corrected+' '+holidayBadge+'</td>'+
              '<td><button class="btn btn-outline btn-sm" onclick="openTimeCorrectionModal(\''+d.id+'\')">✏ Correct</button></td>'+
            '</tr>';
          }).join('')+'</tbody></table>'
        : '<div style="color:#90a4ae;padding:20px;text-align:center">No timesheet data for '+filterDate+(filterTech?' — '+filterTech:'')+'.</div>';
    }
  }
  // r336: removed — this overwrote the Currently Clocked In panel that renderLiveActivity() had just drawn above,
  // so on every Timesheets load it showed a placeholder (hiding team clock-ins and phone sessions) until a later refetch.

  // ---- FLAGS TAB ----
  try { if (typeof renderClockExceptions==='function') renderClockExceptions(); } catch(e){}   // r453: clock exceptions above the lunch flags
  var flagsBody = document.getElementById('timesheet-body');
  if (flagsBody) {
    var flags=(DB.lunchFlags||[]).filter(function(f){return f.status==='pending_review';});
    flagsBody.innerHTML = flags.length
      ? flags.map(function(f){
          return '<tr>'+
            '<td style="font-weight:700">'+escHtml(f.techName||'')+'</td>'+
            '<td>'+escHtml((function(d){ try { if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d||''))) return d||''; return calDate(d).toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric'}); } catch(e){ return d||''; } })(f.date))+'</td>'+   // r493: 'Tue, Dec 8' like the clock exceptions above (was 2026-12-08)
            '<td><span class="ts-flag-chip">⚠ Lunch: '+f.lunchMins+' min</span></td>'+
            '<td style="font-size:12px">'+(f.cleared?'Cleared by <strong>'+escHtml(f.approver)+'</strong>':'<span style="color:#c62828">Not cleared</span>')+'</td>'+
            '<td style="font-size:12px">'+escHtml(f.note||'—')+'</td>'+
            '<td>'+(_lfCanResolve(f)
              ? '<button class="btn btn-success btn-sm" onclick="resolveLunchFlag(\''+f.id+'\',\'approve\')">✓ Approve</button> '+
                '<button class="btn btn-outline btn-sm" onclick="resolveLunchFlag(\''+f.id+'\',\'deduct\')">−30 min</button>'
              : '<span style="font-size:11px;color:#90a4ae">'+(_lfIsMine(f)?'Your own flag — someone else resolves it':'Needs "Approve Lunch Flags"')+'</span>')+
            '</td>'+
          '</tr>';
        }).join('')
      : '<tr><td colspan="6" style="padding:20px;text-align:center;color:#90a4ae">No flags pending review.</td></tr>';
  }
}


// ============================================================
// PHASE 1 — BACK OFFICE MANUAL TIME ENTRY
// ============================================================

// ---- OPEN / POPULATE ENTRY MODAL ----

// ============================================================
// TEAM CLOCK (simple) — a lead/office clocks a teammate IN or OUT.
// Creates/closes an OPEN time_entries row for that teammate (no GPS/timers — that's the
// planned "full GPS shift on behalf" follow-up). An OPEN shift = a time entry with no end
// time for that tech, today. Who did it is stamped in added_by (persists through sync, so
// clock-out still works after a cloud round-trip). Gated by time.clockteam.
// ============================================================
function _tcNowHHMM(){ var d=new Date(); return String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0'); }
function _tcHHMMtoMins(t){ var p=String(t||'').split(':'); return (parseInt(p[0],10)||0)*60+(parseInt(p[1],10)||0); }
// r335: yesterday's date (local) — an open team shift that started before midnight is still open after it.
function _tcYesterdayISO(){ var d=new Date(); d.setDate(d.getDate()-1); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); }
function _isOpenTeamEntry(e){
  if (!e || e.deleted || e.endTime) return false;
  // Pre-sync the local teamClock flag is set; it is not a DB column, so after a sync an open manual entry whose
  // added_by is someone other than the tech is a team clock-in (self-clock never uses an open time_entries row).
  return e.teamClock===true || (e.isManual && e.addedBy && e.addedBy!==e.techName);
}
// r335: every open team shift today or yesterday (for the Currently Clocked In panel).
function _openTeamShifts(){
  var today=getTodayISO(), yest=_tcYesterdayISO();
  return (DB.timeEntries||[]).filter(function(e){ return (e && (e.date===today||e.date===yest)) && _isOpenTeamEntry(e); });
}
function _findOpenTeamShift(techName){
  var today = getTodayISO(), yest = _tcYesterdayISO();
  var mine = (DB.timeEntries||[]).filter(function(e){ return e && e.techName===techName && (e.date===today || e.date===yest) && _isOpenTeamEntry(e); });
  // r335: today first, then a shift still open from before midnight (was today-only → an overnight shift could not be clocked out).
  return mine.find(function(e){ return e.date===today; }) || mine.find(function(e){ return e.date===yest; });
}
// r413 (found verifying r412 on staging: Test Tech's own clock was running AND a crew-clock shift was open — nothing warned):
// while this person's OWN clock runs and someone also has them on the crew clock, say so on their screen — one must stop.
function _renderTeamDupWarn(btnGrid){
  try {
    var old = document.getElementById('clock-team-dup-warn'); if (old) old.remove();
    if (!btnGrid || _clockState.status === 'out' || typeof _findOpenTeamShift !== 'function' || !_currentUser) return;
    var ts = _findOpenTeamShift(_currentUser.full_name); if (!ts) return;
    var d = document.createElement('div'); d.id = 'clock-team-dup-warn';
    d.style.cssText = 'background:#fff3e0;border:1px solid #ffb74d;border-radius:10px;padding:12px 14px;margin:0 0 10px;font-size:14px;color:#e65100;line-height:1.45';
    d.innerHTML = '<b>⚠ You\'re on two clocks.</b> '+escHtml(ts.addedBy||'A teammate')+' also has you on the crew clock since '+escHtml(_tcFmt12(ts.startTime))+(ts.woLabel?' ('+escHtml(ts.woLabel)+')':'')+
      '. The same time would count twice — end your own day, or ask them to clock you out.';
    btnGrid.parentNode.insertBefore(d, btnGrid);
  } catch(e){}
}
// r413: is this person already clocked in on their OWN phone? (an open clock session started in the last 24 hours)
async function _tcOwnClockOpen(name){
  try {
    if (typeof _sb === 'undefined' || !_sb) return null;
    var since = new Date(Date.now() - 24*3600000).toISOString();
    var lid = _tcLoginIdFor(name);
    var q = _sb.from('clock_sessions').select('id,clock_in_at,job_name,user_name,user_id').is('clock_out_at', null).gte('clock_in_at', since);
    q = lid ? q.or('user_id.eq.'+lid+',user_name.eq.'+JSON.stringify(String(name))) : q.eq('user_name', name);
    var r = await q.order('clock_in_at', { ascending:false }).limit(1);
    if (r && !r.error && r.data && r.data[0]) return r.data[0];
    // r414 (found live 2026-12-06): a tech who pressed Start Day but is still AT BASE has no clock session yet (it opens
    // on travel) — yet that base time is on their timesheet. Read their punches: if the newest one in the last 24 h is
    // not a day_end, their own day is running.
    var eq = _sb.from('time_events').select('event_type,timestamp,job_name').gte('timestamp', since);
    eq = lid ? eq.or('user_id.eq.'+lid+',user_name.eq.'+JSON.stringify(String(name))) : eq.eq('user_name', name);
    var er = await eq.order('timestamp', { ascending:false }).limit(50);
    var evs = (er && !er.error && er.data) || [];
    if (!evs.length || evs[0].event_type === 'day_end') return null;
    var startAt = evs[0].timestamp;
    for (var i = 0; i < evs.length && evs[i].event_type !== 'day_end'; i++) { if (evs[i].event_type === 'day_start') startAt = evs[i].timestamp; }
    return { id: null, clock_in_at: startAt, job_name: evs[0].job_name || (evs[0].event_type === 'day_start' ? 'at base' : '') };
  } catch(e){ return null; }
}
// r412: the work orders a teammate can be clocked onto — their own assigned open WOs first, then Office / Shop, then every
// other open work order (the crew lead may be on a job the person isn't assigned to yet).
function _tcFillJobs(tech){
  var sel = document.getElementById('tc-team-job'); if (!sel) return;
  if (!tech){ sel.innerHTML = '<option value="">— Pick the teammate first —</option>'; return; }
  var mine = (typeof _getMyWOsAsJobs === 'function') ? _getMyWOsAsJobs(tech) : [];
  var mineIds = {}; mine.forEach(function(j){ mineIds[String(j.id)] = 1; });
  var others = (DB.workOrders||[]).filter(function(w){
    if (!w || w.deleted || mineIds[String(w.id)]) return false;
    if (typeof _getWOStatusDef === 'function' && !_getWOStatusDef(w.status).open) return false;
    return true;
  }).sort(function(a,b){ return String(b.woNumber||'').localeCompare(String(a.woNumber||''), undefined, {numeric:true}); });
  function lbl(w){ var d = w.description ? ((typeof htmlToPlain==='function') ? htmlToPlain(w.description) : w.description) : ''; return (w.woNumber||'WO') + (d ? ' · ' + d.slice(0,50) : '') + (w.customerName ? ' — ' + w.customerName : ''); }
  var h = '<option value="">— Select the work order —</option>';
  if (mine.length) h += '<optgroup label="Assigned to '+escHtml(tech)+'">' + mine.map(function(j){ return '<option value="'+escHtml(j.id)+'">'+escHtml((typeof _fieldJobLabel==='function') ? _fieldJobLabel(j) : (j.name||j.id))+(j.customer?' — '+escHtml(j.customer):'')+'</option>'; }).join('') + '</optgroup>';
  h += '<option value="office">Office / Shop</option>';
  if (others.length) h += '<optgroup label="Other open work orders">' + others.map(function(w){ return '<option value="'+escHtml(w.id)+'">'+escHtml(lbl(w))+'</option>'; }).join('') + '</optgroup>';
  sel.innerHTML = h; sel.style.borderColor = '';
}
// r412 (rule 90): the teammate's LOGIN id, matched by name through the people list; null when they have no login.
var _tcPeople = null;
function _tcLoginIdFor(name){
  var n = String(name||'').trim().toLowerCase();
  var p = (_tcPeople || (typeof _CO_PEOPLE !== 'undefined' ? _CO_PEOPLE : null) || []).find(function(x){ return String(x.full_name||'').trim().toLowerCase() === n; });
  return p ? p.id : null;
}
function openTeamClock(){
  if (typeof hasPermission==='function' && !hasPermission('time.clockteam')) { showToast('You do not have permission to clock the team','error'); return; }
  var existing = document.getElementById('modal-team-clock'); if (existing) existing.remove();
  var team = (DB.team||[]).filter(function(m){ return m.active!==false; })
    .sort(function(a,b){ return (a.name||'').localeCompare(b.name||''); });
  var opts = '<option value="">— Select teammate —</option>' +
    team.map(function(m){ return '<option value="'+escHtml(m.name)+'">'+escHtml(m.name)+'</option>'; }).join('');
  var html = '<div class="modal-overlay open" id="modal-team-clock" onclick="if(event.target===this)this.remove()">'+
    '<div class="modal-box sm" style="max-width:420px">'+
      '<div class="modal-head"><h3>⏱ Clock a Teammate</h3>'+
        '<button class="btn-icon" onclick="document.getElementById(\'modal-team-clock\').remove()">✕</button></div>'+
      '<div class="modal-body">'+
        '<label style="font-size:12px;font-weight:700;color:#546e7a;display:block;margin-bottom:4px">TEAMMATE</label>'+
        '<select id="tc-team-tech" onchange="_renderTeamClockState()" style="width:100%;padding:9px;border:1px solid #e0e7ef;border-radius:6px;font-size:14px;box-sizing:border-box">'+opts+'</select>'+
        '<label style="font-size:12px;font-weight:700;color:#546e7a;display:block;margin:12px 0 4px">WORK ORDER</label>'+   // r412 (Dawn: no option to tag a job)
        '<select id="tc-team-job" style="width:100%;padding:9px;border:1px solid #e0e7ef;border-radius:6px;font-size:14px;box-sizing:border-box"><option value="">— Pick the teammate first —</option></select>'+
        '<div id="tc-team-state" style="margin:14px 0;font-size:13px;color:#546e7a;min-height:20px"></div>'+
        '<div id="tc-team-actions"></div>'+
        '<div style="font-size:11px;color:#90a4ae;margin-top:14px">Records to the timesheet under the teammate’s name, stamped with your name. No GPS — for quick crew clock-in/out.</div>'+
      '</div>'+
    '</div></div>';
  var wrap = document.createElement('div'); wrap.innerHTML = html;
  document.body.appendChild(wrap.firstChild);
  if (typeof coLoadPeople === 'function') coLoadPeople().then(function(p){ _tcPeople = p || []; }, function(){});   // r412: login ids for the stamp
}
function _renderTeamClockState(){
  var tech = (document.getElementById('tc-team-tech')||{}).value||'';
  var stateEl = document.getElementById('tc-team-state');
  var actEl = document.getElementById('tc-team-actions');
  if (!stateEl || !actEl) return;
  if (!tech){ stateEl.textContent=''; actEl.innerHTML=''; _tcFillJobs(''); return; }
  _tcFillJobs(tech);
  var open = _findOpenTeamShift(tech);
  if (open){
    var _when = open.date===getTodayISO() ? ' today' : ' on '+(typeof formatDate==='function'?formatDate(open.date):open.date)+' (past midnight — the hours are split at midnight)';
    stateEl.innerHTML = '<span style="color:#2e7d32;font-weight:700">● On the clock</span> since '+escHtml(open.startTime||'?')+escHtml(_when)+' (started by '+escHtml(open.addedBy||'?')+').';
    actEl.innerHTML = '<button class="btn btn-danger" style="width:100%" onclick="teamClockOut()">Clock '+escHtml(tech)+' Out Now</button>';
  } else {
    stateEl.innerHTML = '<span style="color:#90a4ae;font-weight:700">○ Not on the clock</span> today.';
    actEl.innerHTML = '<button class="btn btn-success" style="width:100%" onclick="teamClockIn()">Clock '+escHtml(tech)+' In Now</button>';
  }
}
async function teamClockIn(){   // r413: async — checks the teammate's own clock first
  if (typeof hasPermission==='function' && !hasPermission('time.clockteam')) { showToast('You do not have permission to clock the team','error'); return; }
  var tech = (document.getElementById('tc-team-tech')||{}).value||'';
  if (!tech){ showToast('Select a teammate','error'); return; }
  if (_findOpenTeamShift(tech)){ showToast(tech+' is already clocked in','warning'); return; }
  // r335: no writing into a locked or processed (sealed) day.
  if (typeof _dayEditBlockMsg==='function'){ var _blkI=_dayEditBlockMsg(tech, getTodayISO()); if(_blkI){ showToast(_blkI,'error'); return; } }
  var _jobSel = document.getElementById('tc-team-job');
  var _job = _jobSel ? _jobSel.value : '';
  if (!_job){ showToast('Pick the work order (or Office / Shop) for '+tech,'warning'); if(_jobSel) _jobSel.style.borderColor='#c62828'; return; }
  var _isOffice = (_job === 'office');
  var _wo = _isOffice ? null : (DB.workOrders||[]).find(function(w){ return String(w.id)===String(_job); });
  var _woLbl = _isOffice ? 'Office / Shop' : (_wo ? ((_wo.woNumber||'') + (_wo.description ? ' · '+(typeof htmlToPlain==='function'?htmlToPlain(_wo.description):_wo.description).slice(0,60) : '')) : '');
  // r413: already clocked in on their own phone? Clocking them in too would count the same time twice.
  var _own = await _tcOwnClockOpen(tech);
  if (_own) {
    var _ownAt = new Date(_own.clock_in_at); var _ownHHMM = String(_ownAt.getHours()).padStart(2,'0')+':'+String(_ownAt.getMinutes()).padStart(2,'0');
    // r502: refused, not asked — the same time can't be counted twice (the database refuses it too). They End Day on their phone first.
    await showConfirm(tech+' is already clocked in on their own phone since '+_tcFmt12(_ownHHMM)+(_own.job_name?' ('+_own.job_name+')':'')+'. The same time can\'t be counted twice — ask them to End Day on their phone first.', { title:'Already on the clock', okLabel:'OK', cancelLabel:'Close' });
    return;
  }
  if (_findOpenTeamShift(tech)){ showToast(tech+' is already clocked in','warning'); return; }   // checked again after the wait
  var adder = _currentUser ? _currentUser.full_name : 'Unknown';
  var now = new Date().toISOString();
  var entry = {
    id:         'te-'+Date.now()+'-'+Math.random().toString(36).slice(2,5),
    techName:   tech,
    userId:     _tcLoginIdFor(tech),   // r412 (rule 90): the TEAMMATE's login (null if none) — never the clicker's
    date:       getTodayISO(),
    entryType:  _isOffice ? 'office' : 'work',
    startTime:  _tcNowHHMM(),
    endTime:    '',
    totalHours: 0,
    totalMins:  0,
    isPaid:     true,
    woId:       _isOffice ? '' : String(_job),
    jobId:      _isOffice ? 'office' : String(_job),
    woLabel:    _woLbl,
    notes:      'Team clock-in by '+adder,
    isManual:   true,
    teamClock:  true,
    addedBy:    adder,
    addedAt:    now,
    auditTrail: [{ action:'team-clock-in', by:adder, at:now }]
  };
  if (!DB.timeEntries) DB.timeEntries = [];
  DB.timeEntries.push(entry);
  saveDB();
  if (typeof _pushTimeEntryToSupabase==='function') _pushTimeEntryToSupabase(entry);
  showToast(tech+' clocked in'+(_woLbl ? ' — '+_woLbl : ''),'success');
  _renderTeamClockState();
  if (typeof loadTimesheets==='function') loadTimesheets();
}
function teamClockOut(){
  if (typeof hasPermission==='function' && !hasPermission('time.clockteam')) { showToast('You do not have permission to clock the team','error'); return; }
  var tech = (document.getElementById('tc-team-tech')||{}).value||'';
  if (!tech){ showToast('Select a teammate','error'); return; }
  var open = _findOpenTeamShift(tech);
  if (!open){ showToast(tech+' is not clocked in','warning'); return; }
  var today = getTodayISO();
  var overnight = open.date !== today;   // r335: started before midnight → split at midnight
  // r335: no writing into a locked or processed (sealed) day — check every date this clock-out writes.
  if (typeof _dayEditBlockMsg==='function'){
    var _dates = overnight ? [open.date, today] : [open.date];
    for (var _i=0; _i<_dates.length; _i++){ var _blkO=_dayEditBlockMsg(tech, _dates[_i]); if(_blkO){ showToast(_blkO,'error'); return; } }
  }
  var adder = _currentUser ? _currentUser.full_name : 'Unknown';
  var now = new Date().toISOString();
  var endHHMM = _tcNowHHMM();
  var r = _teamClockSplit(open.startTime, endHHMM, overnight);
  open.endTime    = r.firstEnd;
  open.totalMins  = r.firstMins;
  open.totalHours = Math.round((r.firstMins/60)*100)/100;
  open.teamClock  = false; // shift closed
  open.lastEditedBy = adder;
  open.lastEditedAt = now;
  if (!open.auditTrail) open.auditTrail = [];
  open.auditTrail.push({ action:'team-clock-out', by:adder, at:now });
  var second = null;
  if (overnight){
    open.auditTrail.push({ action:'split-at-midnight', by:adder, at:now });
    second = {
      id: open.id+'-2', techName: tech, date: today, entryType: open.entryType||'work',
      startTime: '00:00', endTime: endHHMM, totalMins: r.secondMins, totalHours: Math.round((r.secondMins/60)*100)/100,
      isPaid: true, woId: open.woId||'', jobId: open.jobId||'', woLabel: open.woLabel||'',
      notes: (open.notes||'Team clock-in')+' (continued after midnight)',
      isManual: true, teamClock: false, addedBy: open.addedBy||adder, addedAt: now,
      auditTrail: [{ action:'split-at-midnight', from: open.id, by:adder, at:now }, { action:'team-clock-out', by:adder, at:now }]
    };
    if (!DB.timeEntries.some(function(e){ return e.id===second.id; })) DB.timeEntries.push(second);
  }
  saveDB();
  if (typeof _pushTimeEntryToSupabase==='function'){ _pushTimeEntryToSupabase(open); if (second) _pushTimeEntryToSupabase(second); }
  // r335: the hours must reach payroll — rebuild each day's manual-entry record (wd-<Name>-<date>, pushed now).
  // Before r335 this was missing: the entry showed on All Timesheets but the Payroll tab paid 0.
  if (typeof _rebuildDaySummary==='function'){ _rebuildDaySummary(tech, open.date); if (second) _rebuildDaySummary(tech, today); }
  var totH = Math.round(((r.firstMins+r.secondMins)/60)*100)/100;
  showToast(tech+' clocked out — '+totH+' hrs'+(overnight?' (split at midnight)':''),'success');
  _renderTeamClockState();
  if (typeof loadTimesheets==='function') loadTimesheets();
}
// r335: minutes for a team shift. Same day: end − start (never negative). Past midnight: first part runs to
// midnight (shown ending 23:59, counted to 24:00), second part 00:00 → end on the new date.
function _teamClockSplit(startHHMM, endHHMM, overnight){
  var s=_tcHHMMtoMins(startHHMM), e=_tcHHMMtoMins(endHHMM);
  if (!overnight){ var m=e-s; if (m<0) m=0; return { firstEnd:endHHMM, firstMins:m, secondMins:0 }; }
  return { firstEnd:'23:59', firstMins:Math.max(0,1440-s), secondMins:Math.max(0,e) };
}

function openAddTimeEntry(prefillTech, prefillDate, prefillWoId) {
  // Recording/adjusting time for the team is governed by the time.clockteam permission
  // (default: owner/manager/back_office/lead_tech — owner can adjust per role in Settings).
  // Replaces the old hardcoded office-only check, which excluded lead techs.
  window._crApproving = null;   // r453: set again by clockReqApprove after this window opens
  if (typeof hasPermission==='function' && !hasPermission('time.clockteam')) { showToast('You do not have permission to record time for the team','error'); return; }
  // r48: can't add time onto a locked / payroll-sealed day.
  if (prefillTech && prefillDate && typeof _dayEditBlockMsg==='function'){ var _blkA=_dayEditBlockMsg(prefillTech, prefillDate); if(_blkA){ showToast(_blkA,'error'); return; } }

  // Clear form
  document.getElementById('te-edit-id').value = '';
  document.getElementById('te-modal-title').textContent = '+ Add Time Entry';
  document.getElementById('te-notes').value = '';
  document.getElementById('te-start').value = '';
  document.getElementById('te-end').value = '';
  document.getElementById('te-gps-reason').value = '';
  document.getElementById('te-duration-preview').textContent = '';
  var delBtn = document.getElementById('te-delete-btn');
  if (delBtn) delBtn.style.display = 'none';

  // Pre-fill tech dropdown
  var techSel = document.getElementById('te-tech');
  techSel.innerHTML = '<option value="">— Select Tech —</option>' +
    (DB.team||[]).filter(function(m){ return m.active!==false; })
      .sort(function(a,b){ return (a.name||'').localeCompare(b.name||''); })
      .map(function(m){ return '<option value="'+escHtml(m.name)+'"'+(m.name===prefillTech?' selected':'')+'>'+escHtml(m.name)+'</option>'; }).join('');

  // Date
  var dateEl = document.getElementById('te-date');
  dateEl.value = prefillDate || getTodayISO();

  // Entry type default
  document.getElementById('te-type').value = prefillWoId ? 'work' : 'work';
  window._teForcedWO = prefillWoId || null;
  onTeTypeChange();

  // Pre-select WO if provided (inject the option even if its status excludes it from the open-WO list)
  if (prefillWoId) {
    setTimeout(function(){
      var woSel = document.getElementById('te-wo');
      if (woSel) {
        if (!Array.prototype.some.call(woSel.options, function(o){ return o.value===prefillWoId; })) {
          var w=(DB.workOrders||[]).find(function(x){ return x.id===prefillWoId; });
          var opt=document.createElement('option'); opt.value=prefillWoId;
          opt.textContent = w ? ((w.woNumber||'WO')+' — '+(w.customerName||'')) : 'This Work Order';
          woSel.insertBefore(opt, woSel.options[1]||null);
        }
        woSel.value = prefillWoId;
      }
    }, 80);
  }

  openModal('modal-time-entry');
}

function openEditTimeEntry(entryId) {
  // Editing an existing entry is a time CORRECTION → time.correct (distinct from adding
  // team time, which is time.clockteam). A lead may clock the crew in/out but not
  // retroactively correct records unless the owner grants time.correct.
  window._crApproving = null;   // r453
  if (typeof hasPermission==='function' && !hasPermission('time.correct')) { showToast('You do not have permission to correct time entries','error'); return; }
  // Delete follows the same correction permission (not a separate hardcoded role list),
  // so an owner can grant/revoke it per role like every other toggle.
  var canDelete = (typeof hasPermission==='function') ? hasPermission('time.correct')
    : (_currentUser && (_currentUser.role==='owner'||_currentUser.role==='back_office'||_currentUser.role==='manager'));
  var entry = (DB.timeEntries||[]).find(function(e){ return e.id===entryId; });
  if (!entry) { showToast('Entry not found','error'); return; }
  // r48: can't edit an entry on a locked / payroll-sealed day.
  if (typeof _dayEditBlockMsg==='function'){ var _blkE=_dayEditBlockMsg(entry.techName, entry.date); if(_blkE){ showToast(_blkE,'error'); return; } }

  document.getElementById('te-modal-title').textContent = 'Edit Time Entry';
  document.getElementById('te-edit-id').value = entryId;
  document.getElementById('te-notes').value = entry.notes||'';
  document.getElementById('te-gps-reason').value = entry.gpsReason||'';

  var techSel = document.getElementById('te-tech');
  techSel.innerHTML = '<option value="">— Select Tech —</option>' +
    (DB.team||[]).filter(function(m){ return m.active!==false; })
      .sort(function(a,b){ return (a.name||'').localeCompare(b.name||''); })
      .map(function(m){ return '<option value="'+escHtml(m.name)+'"'+(m.name===entry.techName?' selected':'')+'>'+escHtml(m.name)+'</option>'; }).join('');

  document.getElementById('te-date').value = entry.date||getTodayISO();
  document.getElementById('te-type').value = entry.entryType||'work';
  document.getElementById('te-start').value = entry.startTime||'';
  document.getElementById('te-end').value = entry.endTime||'';

  window._teForcedWO = entry.woId || null;
  onTeTypeChange();
  // Set WO after type change populates the dropdown (inject if its status excludes it)
  setTimeout(function(){
    var woSel = document.getElementById('te-wo');
    if (woSel && entry.woId) {
      if (!Array.prototype.some.call(woSel.options, function(o){ return o.value===entry.woId; })) {
        var w=(DB.workOrders||[]).find(function(x){ return x.id===entry.woId; });
        var opt=document.createElement('option'); opt.value=entry.woId;
        opt.textContent = w ? ((w.woNumber||'WO')+' — '+(w.customerName||'')) : 'This Work Order';
        woSel.insertBefore(opt, woSel.options[1]||null);
      }
      woSel.value = entry.woId;
    }
  }, 50);

  updateTeDuration();

  var delBtn = document.getElementById('te-delete-btn');
  if (delBtn) delBtn.style.display = canDelete ? '' : 'none';

  openModal('modal-time-entry');
}

function onTeTypeChange() {
  var type   = (document.getElementById('te-type')||{}).value||'work';
  var gpsRow = document.getElementById('te-gps-row');

  // GPS reason — only for work/travel/office
  if (gpsRow) gpsRow.style.display = ['work','travel','office'].includes(type) ? '' : 'none';

  // WO dropdown — only open status WOs, assigned to this tech (or all for admin)
  var woSel = document.getElementById('te-wo');
  if (woSel) {
    var currentVal = woSel.value;
    var myName2  = (document.getElementById('te-tech')||{}).value || '';
    var isAdmin2 = (typeof hasPermission==='function') ? hasPermission('time.correct') : (_currentUser && (_currentUser.role==='owner'||_currentUser.role==='back_office'||_currentUser.role==='manager'));   // r424: matrix, not job titles

    // Get open statuses from settings or defaults. Compare case-insensitively — legacy
    // imports use "Open" (title case) while the configured id is "OPEN", so a case-sensitive
    // match silently dropped 27+ open WOs (e.g. #105798) from this dropdown. (Unknown/closed
    // statuses like "Invoiced"/"Completed" are still excluded — they aren't in this list.)
    var openStatuses = ((DB.woSettings&&DB.woSettings.statuses)||WO_STATUSES)
      .filter(function(s){ return s.open!==false; })
      .map(function(s){ return String(s.id).toLowerCase(); });

    var availableWOs = (DB.workOrders||[]).filter(function(w){
      var isOpen = openStatuses.indexOf(String(w.status||'').toLowerCase()) >= 0;
      if (!isOpen) return false;
      // If tech selected and not admin, only show WOs they're assigned to
      if (myName2 && !isAdmin2) return _isTechAssignedToWO(myName2, w);
      return true;
    }).sort(function(a,b){ return (a.woNumber||'').localeCompare(b.woNumber||''); });

    // Keep a forced WO (opened from a specific WO's Labor tab) selectable even if its status
    // (e.g. New / Invoiced) would normally exclude it from the open-WO list.
    if (window._teForcedWO && !availableWOs.some(function(w){ return w.id===window._teForcedWO; })) {
      var _fw=(DB.workOrders||[]).find(function(w){ return w.id===window._teForcedWO; });
      if (_fw) availableWOs.unshift(_fw);
    }

    woSel.innerHTML =
      '<option value="office">Office / General (no specific job)</option>' +
      availableWOs.map(function(w){
        return '<option value="'+escHtml(w.id)+'">'+escHtml(w.woNumber)+' — '+escHtml(w.customerName||'')+'</option>';
      }).join('') +
      (typeof _getActiveWOsAsJobs==="function"?_getActiveWOsAsJobs():(DB.jobs||[]))
        .filter(function(j){ return j.status!=='Closed'; })
        .map(function(j){ return '<option value="job:'+escHtml(j.id)+'">'+escHtml(j.num)+' — '+escHtml(j.name||'')+'</option>'; }).join('');
    if (currentVal) woSel.value = currentVal; else if (window._teForcedWO) woSel.value = window._teForcedWO;
  }
}

function updateTeDuration() {
  var start = (document.getElementById('te-start')||{}).value||'';
  var end   = (document.getElementById('te-end')||{}).value||'';
  var prev  = document.getElementById('te-duration-preview');
  if (!prev) return;
  if (!start || !end) { prev.textContent=''; return; }
  var startMins = parseInt(start.split(':')[0])*60 + parseInt(start.split(':')[1]);
  var endMins   = parseInt(end.split(':')[0])*60   + parseInt(end.split(':')[1]);
  var diff = endMins - startMins;
  if (diff <= 0) { prev.textContent = '⚠ End time must be after start time'; prev.style.color='#c62828'; return; }
  var h = Math.floor(diff/60), m = diff%60;
  prev.style.color = '#2e7d32';
  prev.textContent = '→ ' + (h>0?h+'h ':'') + (m>0?m+'m':'') + ' (' + (diff/60).toFixed(2) + ' hrs)';
}

// ---- SAVE MANUAL ENTRY ----

function saveManualTimeEntry() {if (typeof _staleSaveStop==='function' && _staleSaveStop()) return;   /* r561: never "saved" on an out-of-date build */ 
  // r366: no labor changes on a CLOSED work order (new target or the entry's current WO)
  if (typeof _woChildWriteBlocked==='function') {
    var _r366wo = (document.getElementById('te-wo')||{}).value||'';
    var _r366id = (document.getElementById('te-edit-id')||{}).value||'';
    var _r366old = _r366id ? (DB.timeEntries||[]).find(function(e){ return e.id===_r366id; }) : null;
    if (_woChildWriteBlocked(_r366wo, 'labor')) return;
    if (_r366old && _woChildWriteBlocked(_r366old.woId || _r366old.jobId, 'labor')) return;
  }
  var editId   = (document.getElementById('te-edit-id')||{}).value||'';
  // Adding a new entry = time.clockteam; editing an existing one = time.correct.
  var _needPerm = editId ? 'time.correct' : 'time.clockteam';
  if (typeof hasPermission==='function' && !hasPermission(_needPerm)) {
    showToast('You do not have permission to '+(editId?'correct time entries':'record time for the team'),'error'); return;
  }
  var techName = (document.getElementById('te-tech')||{}).value||'';
  var date     = (document.getElementById('te-date')||{}).value||'';
  var type     = (document.getElementById('te-type')||{}).value||'work';
  var start    = (document.getElementById('te-start')||{}).value||'';
  var end      = (document.getElementById('te-end')||{}).value||'';
  var notes    = ((document.getElementById('te-notes')||{}).value||'').trim();
  var gpsReason= (document.getElementById('te-gps-reason')||{}).value||'';
  var woVal    = (document.getElementById('te-wo')||{}).value||'office';

  if (!techName) { showToast('Select a technician','error'); return; }
  if (!date)     { showToast('Date is required','error'); return; }
  if (!start || !end) { showToast('Start and end time are required','error'); return; }
  if (!notes)    { showToast('Notes are required for manual entries','error'); return; }
  // r48: block saving onto a locked / payroll-sealed day — both the target day and (for an edit that
  // moves an entry) the entry's original day.
  if (typeof _dayEditBlockMsg==='function'){
    var _blkS=_dayEditBlockMsg(techName, date); if(_blkS){ showToast(_blkS,'error'); return; }
    if (editId){ var _o=(DB.timeEntries||[]).find(function(e){ return e.id===editId; });
      if(_o){ var _blkO=_dayEditBlockMsg(_o.techName, _o.date); if(_blkO){ showToast(_blkO,'error'); return; } } }
  }

  var startMins = parseInt(start.split(':')[0])*60 + parseInt(start.split(':')[1]);
  var endMins   = parseInt(end.split(':')[0])*60   + parseInt(end.split(':')[1]);
  if (endMins <= startMins) { showToast('End time must be after start time','error'); return; }

  var totalHours = (endMins - startMins) / 60;
  var isPaid = !['lunch'].includes(type);
  // r502: paid time can't sit on top of time already on this person's timesheet that day (the database refuses it too)
  if (isPaid && typeof _teOverlap==='function'){
    var _ov = _teOverlap(techName, date, start, end, editId);
    if (_ov){ showToast(techName+' already has time from '+_tcFmt12(_ov.startTime)+' to '+(_ov.endTime?_tcFmt12(_ov.endTime):'now')+' on that day — the same time can\'t be counted twice. Change that entry instead.','error',9000); return; }
  }

  // Resolve WO/job link
  var woId = null, jobId = null, woLabel = '';
  if (woVal && woVal !== 'office') {
    if (woVal.startsWith('job:')) {
      jobId = woVal.replace('job:','');
      var j = typeof _findJobOrWO==='function'?_findJobOrWO(jobId):(DB.jobs||[]).find(function(x){return x.id===jobId;});
      woLabel = j ? (j.num+' — '+j.name) : jobId;
    } else {
      woId = woVal;
      var w = (DB.workOrders||[]).find(function(x){return x.id===woId;});
      woLabel = w ? (w.woNumber+' — '+w.customerName) : woId;
    }
  } else {
    woLabel = 'Office / General';
  }

  var adder = _currentUser ? _currentUser.full_name : 'Unknown';
  var now = new Date().toISOString();

  if (!DB.timeEntries) DB.timeEntries = [];

  if (editId) {
    // Update existing
    var idx = DB.timeEntries.findIndex(function(e){ return e.id===editId; });
    if (idx>=0) {
      var orig = DB.timeEntries[idx];
      var wasClock = _isClockEntry(orig);   // r43: preserve the clock-source marker through an office edit
      if (!orig.auditTrail) orig.auditTrail = [];
      orig.auditTrail.push({
        action: 'edited',
        by: adder,
        at: now,
        prev: { techName:orig.techName, date:orig.date, type:orig.entryType, start:orig.startTime, end:orig.endTime, hours:orig.totalHours, notes:orig.notes }
      });
      orig.techName    = techName;
      orig.date        = date;
      orig.entryType   = type;
      orig.startTime   = start;
      orig.endTime     = end;
      orig.totalHours  = Math.round(totalHours*100)/100;
      orig.totalMins   = endMins - startMins;
      orig.isPaid      = isPaid;
      orig.woId        = woId;
      orig.jobId       = jobId;
      orig.woLabel     = woLabel;
      orig.notes       = notes;
      orig.gpsReason   = gpsReason||null;
      // r43: keep a clock-sourced line clock-sourced (is_manual=false + source) so it stays OUT of
      // payroll/summary aggregation even after an office edit and a cloud round-trip (source is not a
      // DB column, so the durable signal is is_manual=false + clock_in). A genuinely manual entry → true.
      orig.isManual    = wasClock ? false : true;
      if (wasClock) orig.source = 'clock';
      orig.lastEditedBy = adder;
      orig.lastEditedAt = now;
    }
  } else {
    var entry = {
      id:          'te-'+Date.now()+'-'+Math.random().toString(36).slice(2,5),
      techName:    techName,
      date:        date,
      entryType:   type,
      startTime:   start,
      endTime:     end,
      totalHours:  Math.round(totalHours*100)/100,
      totalMins:   endMins - startMins,
      isPaid:      isPaid,
      woId:        woId,
      jobId:       jobId,
      woLabel:     woLabel,
      notes:       notes,
      gpsReason:   gpsReason||null,
      isManual:    true,
      addedBy:     adder,
      addedAt:     now,
      auditTrail:  [{ action:'created', by:adder, at:now }]
    };
    DB.timeEntries.push(entry);
  }

  saveDB();
  closeModal('modal-time-entry');
  showToast(editId ? 'Entry updated ✓' : 'Time entry added ✓', 'success');
  if (!editId && window._crApproving && typeof _crMarkApproved==='function') _crMarkApproved(DB.timeEntries[DB.timeEntries.length-1].id);   // r453: approving a forgot-to-clock request
  loadTimesheets();

  // Audit
  if (typeof auditTimeEntry === 'function') {
    var action = editId ? 'edited' : 'added';
    auditTimeEntry(action, editId || DB.timeEntries[DB.timeEntries.length-1].id,
      techName, date + ' ' + type + (woVal&&woVal!=='office'?' on '+woVal:''));
  }

  // Auto-promote NEW → OPEN on first time entry
  if (woId && typeof autoPromoteWOStatus === 'function') autoPromoteWOStatus(woId);

  // Push to Supabase in background — don't await, don't block UI
  var savedEntry = DB.timeEntries.find(function(e){
    return e.id === (editId || DB.timeEntries[DB.timeEntries.length-1].id);
  });
  if (savedEntry) _pushTimeEntryToSupabase(savedEntry);

  // If we're on a WO, refresh its labor tab too
  if (woId && typeof switchWOTab === 'function' && typeof _woCurrentId !== 'undefined' && _woCurrentId === woId) {
    switchWOTab('labor');
    if (typeof renderAssignedTechs==='function') renderAssignedTechs(woId);   // r343: Team hours follow the Labor tab
  }

  // Refresh the tech's day summary
  _rebuildDaySummary(techName, date);
}

async function deleteTimeEntry() {
  var editId = (document.getElementById('te-edit-id')||{}).value||'';
  if (!editId) return;
  var canDelete = (typeof hasPermission==='function') ? hasPermission('time.correct')
    : (_currentUser && (_currentUser.role==='owner'||_currentUser.role==='back_office'||_currentUser.role==='manager'));
  if (!canDelete) { showToast('Permission denied','error'); return; }
  // r48: can't delete an entry on a locked / payroll-sealed day.
  var _delEntry = (DB.timeEntries||[]).find(function(e){ return e.id===editId; });
  if (_delEntry && typeof _woChildWriteBlocked==='function' && _woChildWriteBlocked(_delEntry.woId || _delEntry.jobId, 'labor')) return;   // r366
  if (_delEntry && typeof _dayEditBlockMsg==='function'){ var _blkD=_dayEditBlockMsg(_delEntry.techName, _delEntry.date); if(_blkD){ showToast(_blkD,'error'); return; } }
  if (!(await ((typeof showConfirm==='function') ? showConfirm('Delete this time entry? This is logged in the audit trail.',{title:'Delete time entry',okLabel:'Delete',danger:true}) : Promise.resolve(confirm('Delete this time entry?'))))) return;   // r324: in-app dialog

  var adder = _currentUser ? _currentUser.full_name : 'Unknown';
  var now = new Date().toISOString();
  var entry = (DB.timeEntries||[]).find(function(e){ return e.id===editId; });
  if (entry) {
    if (!entry.auditTrail) entry.auditTrail = [];
    entry.auditTrail.push({ action:'deleted', by:adder, at:now });
    entry.deleted = true;
    entry.deletedBy = adder;
    entry.deletedAt = now;
  }
  // Tombstone so an unconfirmed cloud soft-delete (offline, or a failed write)
  // can't be un-deleted by a stale cloud row on the next pull — the pull forces
  // deleted=true for any tombstoned id until the delete is confirmed. pushAllToCloud
  // persists the flag (UPDATE, so it re-matches every retry) and clears the tombstone.
  if(!DB.deletedIds)DB.deletedIds={};
  if(!DB.deletedIds.timeEntries)DB.deletedIds.timeEntries=[];
  if(DB.deletedIds.timeEntries.indexOf(editId)<0)DB.deletedIds.timeEntries.push(editId);
  // r362: send the cloud soft-delete FIRST — on prod a busy page (local save + payroll rebuild + re-render) swallowed a
  // confirmed delete before the request left. The tombstone above still covers an offline/failed write.
  if (_sb && _currentUser) {
    _sb.from('time_entries').update({deleted:true, deleted_by:adder, deleted_at:now}).eq('id',editId).select('id').then(function(r){
      if(r&&r.error)console.warn('[Delete] time_entry:',r.error.message);
      if(typeof pushAllToCloud==='function')setTimeout(pushAllToCloud,300);
    });
  }
  saveDB();
  closeModal('modal-time-entry');
  if (entry) _rebuildDaySummary(entry.techName, entry.date); // recompute payroll day totals without the deleted entry
  loadTimesheets();
  // r343: deleted from a work order's Labor tab → redraw that tab (and its Team hours) like a save does
  var _eWo = entry && (entry.woId || entry.jobId);
  if (_eWo && typeof switchWOTab==='function' && typeof _woCurrentId!=='undefined' && _woCurrentId===_eWo) {
    switchWOTab('labor'); if (typeof renderAssignedTechs==='function') renderAssignedTechs(_eWo);
  }
  showToast('Entry deleted','info');
}

// Single source of truth for the time_entries row shape. Carries BOTH the manual
// timesheet model (tech_name/entry_date/start_time/... + deleted flag) AND the
// clock-based columns, so an entry of either kind round-trips without losing
// fields. Every column here exists after migration 2026-09-04_09. Used by the
// per-entry push below AND by pushAllToCloud's bulk push so the two can never
// disagree (they used to write different, partly-nonexistent column sets).
function _timeEntryToRow(e) {
  return {
    id:             e.id,
    // manual timesheet model
    tech_name:      e.techName || null,
    entry_date:     e.date || null,
    entry_type:     e.entryType || 'regular',
    start_time:     e.startTime || null,
    end_time:       e.endTime || null,
    total_hours:    (e.totalHours !== undefined && e.totalHours !== null) ? e.totalHours : null,
    total_mins:     (e.totalMins  !== undefined && e.totalMins  !== null) ? e.totalMins  : null,
    is_paid:        (e.isPaid !== undefined) ? !!e.isPaid : null,
    wo_id:          e.woId || null,
    job_id:         e.jobId || null,
    wo_label:       e.woLabel || null,
    notes:          e.notes || null,
    gps_reason:     e.gpsReason || null,
    is_manual:      (e.isManual !== undefined) ? !!e.isManual : true,
    added_by:       e.addedBy || (_currentUser ? _currentUser.full_name : null),
    added_at:       e.addedAt || null,
    last_edited_by: e.lastEditedBy || null,
    last_edited_at: e.lastEditedAt || null,
    audit_trail:    e.auditTrail || [],
    // soft-delete
    deleted:        !!e.deleted,
    deleted_by:     e.deletedBy || null,
    deleted_at:     e.deletedAt || null,
    // clock-based model (preserved for clock entries; null for manual)
    // r412 (rule 90): an entry made FOR someone (crew clock) carries that person's login — or null when they have none —
    // never the clicker's. Only an entry with no userId key at all (the person's own clock / timesheet) falls back to me.
    user_id:        (Object.prototype.hasOwnProperty.call(e, 'userId') ? (e.userId || null) : (_currentUser ? _currentUser.id : null)),
    team_member_id: e.teamMemberId || null,
    clock_in:       e.clockIn || null,
    clock_out:      e.clockOut || null,
    break_minutes:  e.breakMinutes || 0,
    gps_lat:        e.gpsLat || null,
    gps_lng:        e.gpsLng || null,
    is_approved:    !!e.isApproved,
    approved_by:    e.approvedBy || null
  };
}

// Payroll sync (migration _15): map a DB.workDays record → app_work_days row. The app's
// work-day objects are sparse and vary by origin (clock-out / manual aggregation / PTO
// approval); this writes the full column superset. Preserves the correction audit
// (corrections/corrected), PTO day_type/approved, and the raw clock events JSON.
function _workDayToRow(wd) {
  return {
    id:                 wd.id,
    tech_name:          wd.techName || null,
    tech_id:            wd.techId || null,
    work_date:          wd.date || null,
    total_paid_mins:    (wd.totalPaidMins != null) ? wd.totalPaidMins : null,
    onsite_mins:        (wd.onsiteMins   != null) ? wd.onsiteMins   : null,
    travel_mins:        (wd.travelMins   != null) ? wd.travelMins   : null,
    break_mins:         (wd.breakMins    != null) ? wd.breakMins    : null,
    lunch_mins:         (wd.lunchMins    != null) ? wd.lunchMins    : null,
    office_mins:        (wd.officeMins   != null) ? wd.officeMins   : null,
    pto_mins:           (wd.ptoMins      != null) ? wd.ptoMins      : null,
    vacation_mins:      (wd.vacationMins != null) ? wd.vacationMins : null,
    holiday_mins:       (wd.holidayMins  != null) ? wd.holidayMins  : null,
    job_name:           wd.jobName || null,
    job_id:             wd.jobId || null,
    day_type:           wd.dayType || null,
    approved:           (wd.approved != null) ? !!wd.approved : null,
    approved_by:        wd.approvedBy || null,
    lunch_flagged:      (wd.lunchFlagged != null) ? !!wd.lunchFlagged : null,
    auto_stopped:       (wd.autoStopped != null) ? !!wd.autoStopped : null,  // r49: 24h runaway cap hit
    has_manual_entries: (wd.hasManualEntries != null) ? !!wd.hasManualEntries : null,
    corrected:          (wd.corrected != null) ? !!wd.corrected : null,
    corrections:        wd.corrections || null,
    events:             wd.events || null,
    segments:           wd.segments || null,   // #2: per-destination (office/WO) hour breakdown for costing + day-ribbon
    // r46: field-tech work note — tech writes it on My Hours, office/manager can modify from All
    // Timesheets; once office modifies, note_locked=true locks the tech out. note_audit keeps every change.
    work_note:          (wd.workNote != null) ? wd.workNote : null,
    note_locked:        (wd.noteLocked != null) ? !!wd.noteLocked : null,
    note_audit:         wd.noteAudit || null,
    // r48: day lock for payroll integrity — soft lock (office, reversible) hardening to sealed once the
    // pay period is marked processed; payroll_unlocked records a deliberate reopen of a processed day.
    day_locked:         (wd.dayLocked != null) ? !!wd.dayLocked : null,
    payroll_unlocked:   (wd.payrollUnlocked != null) ? !!wd.payrollUnlocked : null,
    lock_audit:         wd.lockAudit || null,
    created_by:         wd.techId || (_currentUser ? _currentUser.id : null),
    updated_at:         new Date().toISOString(),
    ...(wd.forgotOut ? { forgot_out: wd.forgotOut } : {})   // r502: omit-on-absent
  };
}

// r46: immediate single-row work-day push so a saved work note lands in the cloud right away
// (the office sees a tech's note, the tech sees an office edit) without waiting for the next sweep.
// The r36 write-gate chokepoint still suppresses this on a stale build, so no extra guard needed here.
// #2 — schema-safe workDay upsert. `segments` is a new column; if a device/DB hasn't had the ALTER
// yet (e.g. the build deployed a beat before the column was added), PostgREST rejects the whole row
// with "could not find the 'segments' column" (PGRST204). Payroll must NEVER be blocked by that, so
// on exactly that error we drop `segments` and retry once — the pay-critical columns still land, and
// the breakdown simply syncs later once the column exists. Every other error is surfaced as before.
function _wdRowSchemaErr(err){
  var m = (err && (err.message||err.msg||'')) + ' ' + (err && (err.code||''));
  return /segments/i.test(m) && /(column|schema cache|PGRST204|does not exist|find)/i.test(m);
}
async function _wdUpsertSafe(row){
  var r = await _sb.from('app_work_days').upsert(row, {onConflict:'id'});
  if (r && r.error && _wdRowSchemaErr(r.error) && row && ('segments' in row)){
    var row2 = Object.assign({}, row); delete row2.segments;
    console.warn('[WorkDay push] segments column missing — retrying without it (payroll preserved)');
    r = await _sb.from('app_work_days').upsert(row2, {onConflict:'id'});
  }
  return r;
}
async function _pushWorkDayToCloud(wd) {
  if (!_sb || !wd || !wd.id) return;
  if (typeof _lwBegin==='function') _lwBegin('app_work_days', wd.id);   // r536: a download already on its way must not put the old copy back
  try {
    var row = (typeof _workDayToRow === 'function') ? _workDayToRow(wd) : null;
    if (!row) return;
    var r = await _wdUpsertSafe(row);
    if (r && r.error) {
      console.warn('[WorkDay push]', r.error.message);
      // r548 (Story 7): a day record that couldn't be sent for lack of signal used to wait until the app was opened
      // again (only the start-up flush re-sent it) — the punches arrived but payroll's day did not. Keep it for the
      // 30-second retry. A refusal by the database (permission / sealed day) is not retried here.
      if (/fetch|network|timed out|Load failed/i.test(String(r.error.message||''))) { _wdRetrySet()[wd.id]=1; window._netDown = true; }
    } else { delete _wdRetrySet()[wd.id]; }
  } catch(e) { console.warn('[WorkDay push]', e.message||e); _wdRetrySet()[wd.id]=1; }
  finally { if (typeof _lwEnd==='function') _lwEnd('app_work_days', wd.id); }
}
function _wdRetrySet(){ if (!window._wdRetry) window._wdRetry = {}; return window._wdRetry; }
// r548: re-send day records that failed for lack of signal (this device's own copies, newest data)
async function _wdRetryFlush(){
  var ids = Object.keys(_wdRetrySet()); if (!ids.length || !_sb || window._wdRetrying) return;
  window._wdRetrying = true;
  try {
    for (var i=0;i<ids.length;i++){
      var wd = (DB.workDays||[]).find(function(d){ return d && d.id===ids[i]; });
      if (!wd){ delete _wdRetrySet()[ids[i]]; continue; }
      await _pushWorkDayToCloud(wd);
      if (_wdRetrySet()[ids[i]]) break;   // still no signal — try again next round
    }
  } finally { window._wdRetrying = false; }
}

// r340: send this person's own day records (last 60 days) that exist on this device but not in the cloud.
// Own records only (the device that clocked the shift is the one holding it); never overwrites a cloud row.
async function _flushUnsentWorkDays(){
  if (!_sb || typeof _currentUser==='undefined' || !_currentUser) return 0;
  var me=_currentUser.full_name||''; if (!me) return 0;
  var since=new Date(); since.setDate(since.getDate()-60);
  var sinceS=(typeof dateStr==='function') ? dateStr(since) : since.toISOString().slice(0,10);
  var mine=(DB.workDays||[]).filter(function(d){ return d && d.id && d.techName===me && d.date>=sinceS && !d.deleted; });
  if (!mine.length) return 0;
  var r=await _sb.from('app_work_days').select('id').eq('tech_name', me).gte('work_date', sinceS);
  if (r.error || !r.data) return 0;
  var have={}; r.data.forEach(function(x){ have[x.id]=1; });
  var missing=mine.filter(function(d){ return !have[d.id]; });
  for (var i=0;i<missing.length;i++){ await _pushWorkDayToCloud(missing[i]); }
  if (missing.length) console.log('[WorkDay flush] sent '+missing.length+' day record(s) that had never reached the cloud');
  return missing.length;
}

// ---- r48: DAY LOCK — payroll-integrity lock state + lock/unlock actions + the edit gate ----
// A day's pay period is "processed" once markPayrollProcessed logged it (DB.payrollLog, per tech+period).
function _isDayProcessed(techName, date){
  var log = DB.payrollLog || [];
  return log.some(function(p){ return p && p.tech===techName && date && date>=p.ppStart && date<=p.ppEnd; });
}
// Resolve the lock state for a tech/day: the workDay (if any), whether its period is processed, and
// whether it is currently LOCKED (frozen) per _dayIsLocked.
// r327: a person can have several records on one date (two shifts, a shift + time off). Every lock path
// works on ALL of them; the day reads as locked if any record is locked.
function _dayRecords(techName, date){
  return (DB.workDays||[]).filter(function(d){ return d && d.techName===techName && d.date===date; });
}
function _dayLockState(techName, date){
  var recs = _dayRecords(techName, date), wd = recs[0];
  var processed = _isDayProcessed(techName, date);
  var one = function(r){ return (typeof _dayIsLocked==='function') ? _dayIsLocked(r, processed)
             : !!(r && (r.dayLocked || r.noteLocked) || (processed && !(r&&r.payrollUnlocked))); };
  var locked = recs.length ? recs.some(one) : one(null);
  var sealed = processed && (!recs.length || recs.some(function(r){ return !r.payrollUnlocked; }));
  return { wd:wd, recs:recs, processed:processed, locked:locked, sealed:sealed };
}
// The single edit gate every timesheet-edit path calls. Returns a user-facing message if the day may NOT
// be edited, else null. Keeps "data stays secure" in one place.
function _dayEditBlockMsg(techName, date){
  var st = _dayLockState(techName, date);
  if (st.sealed)
    return 'That day is in a processed payroll period and is sealed. Someone with "Unlock Processed Payroll" must reopen it before it can be changed.';
  if (st.recs.some(function(r){ return r.dayLocked; }))
    return 'That day is locked. Unlock it on the All Timesheets screen before making changes.';
  return null;
}
// Find the workDay carrying a day's data, creating/rebuilding one if the day has entries but no summary yet
// (so a lock always has a carrier). A day with no data at all gets a minimal stub.
function _findOrCreateWorkDay(techName, date){
  var wd = (DB.workDays||[]).find(function(d){ return d.techName===techName && d.date===date; });
  if (wd) return wd;
  if (typeof _rebuildDaySummary==='function') { try { _rebuildDaySummary(techName, date); } catch(e){} }
  wd = (DB.workDays||[]).find(function(d){ return d.techName===techName && d.date===date; });
  if (!wd) {
    wd = { id:'wd-'+Date.now()+'-'+Math.random().toString(36).slice(2,7), techName:techName, date:date };
    (DB.workDays = DB.workDays||[]).push(wd);
  }
  return wd;
}
function _lockActor(){
  return {
    name: _currentUser ? _currentUser.full_name : '',
    canCorrect: (typeof hasPermission==='function') ? hasPermission('time.correct') : false,
    canUnlockProcessed: (typeof hasPermission==='function') ? hasPermission('payroll.unlock') : false
  };
}
function _afterLockChange(wd){
  if (typeof saveDB==='function') saveDB();
  (Array.isArray(wd)?wd:[wd]).forEach(function(r){ _pushWorkDayToCloud(r); });
  if (typeof loadTimesheets==='function') { try { loadTimesheets(); } catch(e){} }
  if (typeof renderAllTimesheetsTab==='function') { try { renderAllTimesheetsTab(); } catch(e){} }
}
function lockDay(techName, date){
  if (typeof _writesBlocked==='function' && _writesBlocked()){ showToast('A newer version is open elsewhere — reload first.','error'); return; }
  var recs = _dayRecords(techName, date); if (!recs.length) recs = [_findOrCreateWorkDay(techName, date)];
  var actor = _lockActor(), processed = _isDayProcessed(techName, date), res = {ok:true};
  recs.forEach(function(wd){ var r = _applyDayLock(wd, 'lock', actor, processed); if (!r.ok) res = r; });
  if (!res.ok){ showToast(res.reason==='no_perm'?'You do not have permission to lock timesheets':'Could not lock day','error'); return; }
  _afterLockChange(recs);
  showToast((processed?'Day sealed again for ':'Day locked for ')+(techName||'')+' · '+formatDate(date),'success');
}
async function unlockDay(techName, date){
  if (typeof _writesBlocked==='function' && _writesBlocked()){ showToast('A newer version is open elsewhere — reload first.','error'); return; }
  var recs = _dayRecords(techName, date);
  if (!recs.length){ showToast('Day not found','error'); return; }
  var processed = _isDayProcessed(techName, date), actor = _lockActor();
  var sealed = processed && recs.some(function(r){ return !r.payrollUnlocked; });
  // r327: reopening a day that was already processed (entered in payroll) needs a reason, kept in the audit
  var reason = '';
  if (sealed){
    if (!actor.canUnlockProcessed){ showToast('This day is in a processed payroll period. Only someone with "Unlock Processed Payroll" can reopen it.','error'); return; }
    reason = (typeof _pyAskText==='function') ? await _pyAskText('Reopen a processed day',
      techName+' · '+formatDate(date)+' was already processed for payroll. Any change after reopening must also be corrected in the payroll system. Why is it being reopened?','Reason (required)') : 'reopened';
    if (reason===null) return;
    reason = String(reason||'').trim();
    if (!reason){ showToast('A reason is required to reopen a processed day','error'); return; }
  }
  var res = {ok:true};
  recs.forEach(function(wd){
    var r = _applyDayLock(wd, 'unlock', actor, processed); if (!r.ok) { res = r; return; }
    if (reason && Array.isArray(wd.lockAudit) && wd.lockAudit.length) wd.lockAudit[wd.lockAudit.length-1].reason = reason;
  });
  if (reason && typeof auditLog==='function') auditLog('payroll_day_reopened','workday',techName+'|'+date,{tech:techName,date:date,reason:reason});
  if (!res.ok){
    var msg = res.reason==='need_payroll_unlock'
      ? 'This day is in a processed payroll period. Only someone with "Unlock Processed Payroll" can reopen it.'
      : (res.reason==='no_perm' ? 'You do not have permission to unlock timesheets' : 'Could not unlock day');
    showToast(msg,'error'); return;
  }
  _afterLockChange(recs);
  showToast((sealed?'Processed day reopened for ':processed?'Day unlocked for ':'Day unlocked for ')+(techName||'')+' · '+formatDate(date),'success');
}
// One-click "Lock all shown" — locks every tech/day currently in the All Timesheets filter range.
async function lockAllShown(){
  if (typeof hasPermission==='function' && !hasPermission('time.correct')){ showToast('You do not have permission to lock timesheets','error'); return; }
  if (typeof _writesBlocked==='function' && _writesBlocked()){ showToast('A newer version is open elsewhere — reload first.','error'); return; }
  var range = (typeof getTsDateRange==='function') ? getTsDateRange() : {};
  var from = range.from || dateStr(getWeekDates().start);
  var to   = range.to   || dateStr(getWeekDates().end);
  var filterTech = (document.getElementById('ts-tech-filter')||{}).value || '';
  // Distinct tech+date pairs from workDays and time entries in range.
  var pairs = {};
  (DB.workDays||[]).forEach(function(d){ if(d.date>=from&&d.date<=to&&(!filterTech||d.techName===filterTech)) pairs[d.techName+'|'+d.date]=1; });
  (DB.timeEntries||[]).forEach(function(e){ if(!e.deleted&&e.date>=from&&e.date<=to&&(!filterTech||e.techName===filterTech)) pairs[e.techName+'|'+e.date]=1; });
  var keys = Object.keys(pairs);
  if (!keys.length){ showToast('No days in view to lock','info'); return; }
  var _lkMsg='Lock all '+keys.length+' day(s) shown ('+formatDate(from)+(from!==to?' — '+formatDate(to):'')+(filterTech?', '+filterTech:'')+')? Techs will no longer be able to edit them. You can unlock any day again.';
  if (!(await ((typeof showConfirm==='function') ? showConfirm(_lkMsg,{title:'Lock days',okLabel:'Lock'}) : Promise.resolve(confirm(_lkMsg))))) return;   // r324: in-app dialog
  var actor = _lockActor(), n=0, last=null;
  keys.forEach(function(k){
    var i=k.indexOf('|'), t=k.slice(0,i), dt=k.slice(i+1);
    var recs=_dayRecords(t,dt); if(!recs.length) recs=[_findOrCreateWorkDay(t,dt)];   // r327: every shift that day
    var pr=_isDayProcessed(t,dt), okAll=true;
    recs.forEach(function(wd){ var r=_applyDayLock(wd,'lock',actor,pr); if(r.ok) last=wd; else okAll=false; });
    if(okAll) n++;
  });
  if (typeof saveDB==='function') saveDB();
  if (typeof pushAllToCloud==='function') setTimeout(pushAllToCloud,300);
  if (typeof loadTimesheets==='function') { try { loadTimesheets(); } catch(e){} }
  if (typeof renderAllTimesheetsTab==='function') { try { renderAllTimesheetsTab(); } catch(e){} }
  showToast('Locked '+n+' day(s)','success');
}
// Badge + Lock/Unlock button for one day in the All Timesheets Detail view.
function _dayLockControlHTML(techName, date){
  var st = _dayLockState(techName, date);
  var a  = _lockActor();
  var tj = escHtml(techName);
  if (st.locked){
    var badge = st.sealed
      ? '<span style="background:#fdeaea;color:#b71c1c;border-radius:4px;padding:2px 7px;font-size:10px;font-weight:700">🔒 Payroll sealed</span>'
      : '<span style="background:#eceff1;color:#455a64;border-radius:4px;padding:2px 7px;font-size:10px;font-weight:700">🔒 Locked</span>';
    var canUnlock = st.sealed ? a.canUnlockProcessed : a.canCorrect;
    var btn = canUnlock
      ? '<button class="btn btn-outline btn-sm" onclick="unlockDay(\''+tj+'\',\''+date+'\')">🔓 Unlock</button>'
      : (st.sealed ? '<span style="font-size:10px;color:#90a4ae">needs Unlock-Payroll perm</span>' : '');
    return '<div style="display:flex;gap:6px;align-items:center">'+badge+btn+'</div>';
  }
  return a.canCorrect
    ? '<button class="btn btn-outline btn-sm" onclick="lockDay(\''+tj+'\',\''+date+'\')">🔒 Lock</button>'
    : '';
}

// ---- r46: WORK NOTE edit modal (My Hours tech + All Timesheets office) ----
// Open the note editor for a work day. The textarea is read-only (and Save hidden) when the viewer
// isn't allowed to edit — a tech viewing a day the office already locked still sees the note.
function openWorkNoteModal(workDayId){
  var wd = (DB.workDays||[]).find(function(d){ return d.id===workDayId; });
  if (!wd) { showToast('Day not found','error'); return; }
  var myName      = _currentUser ? _currentUser.full_name : '';
  var canEditNotes= (typeof hasPermission==='function') ? hasPermission('time.editnotes') : false;
  var isOwner     = myName && wd.techName===myName;
  // r48: a locked / payroll-sealed day blocks note editing for everyone inline — unlock the day first.
  var st          = (typeof _dayLockState==='function') ? _dayLockState(wd.techName, wd.date) : {locked:!!wd.noteLocked, processed:false};
  var canEdit     = !st.locked && (canEditNotes || isOwner);

  var idEl=document.getElementById('wn-workday-id'); if(idEl) idEl.value=workDayId;
  var ta=document.getElementById('wn-text'); if(ta){ ta.value=wd.workNote||''; ta.readOnly=!canEdit; ta.style.background=canEdit?'#fff':'#f5f5f5'; }
  var titleEl=document.getElementById('wn-title'); if(titleEl) titleEl.textContent=(wd.techName||'')+' · '+formatDate(wd.date);
  var noteEl=document.getElementById('wn-lock-note');
  if (noteEl){
    if (st.locked && st.processed)         { noteEl.style.display=''; noteEl.textContent='🔒 This day is in a processed payroll period and is sealed. It must be reopened (Unlock Processed Payroll) before the note can change.'; }
    else if (st.locked && !canEditNotes)   { noteEl.style.display=''; noteEl.textContent='🔒 This day is locked. Ask the office to unlock it to change the note.'; }
    else if (st.locked)                    { noteEl.style.display=''; noteEl.textContent='🔒 This day is locked. Unlock it on All Timesheets before editing.'; }
    else { noteEl.style.display='none'; }
  }
  var saveBtn=document.getElementById('wn-save-btn'); if(saveBtn) saveBtn.style.display=canEdit?'':'none';
  openModal('modal-work-note');
}

function saveWorkNote(){
  if (typeof _writesBlocked==='function' && _writesBlocked()){
    showToast('A newer version is open on another device — reload before saving.','error'); return;
  }
  var id=(document.getElementById('wn-workday-id')||{}).value||'';
  var text=(document.getElementById('wn-text')||{}).value||'';
  var wd=(DB.workDays||[]).find(function(d){ return d.id===id; });
  if (!wd){ showToast('Day not found','error'); return; }
  // r48: a locked / payroll-sealed day can't take a note edit — unlock first.
  if (typeof _dayEditBlockMsg==='function'){ var _blkN=_dayEditBlockMsg(wd.techName, wd.date); if(_blkN){ showToast(_blkN,'error'); return; } }
  var actor={ name:(_currentUser?_currentUser.full_name:''), canEditNotes:((typeof hasPermission==='function')?hasPermission('time.editnotes'):false) };
  var res=_applyWorkNote(wd, text, actor);
  if (!res.ok){
    var msg={ locked:'This day is locked — unlock it first.',
              not_yours:'You can only edit your own work note.',
              nochange:'No change to save.', not_found:'Day not found.' }[res.reason] || 'Could not save note.';
    showToast(msg, res.reason==='nochange'?'info':'error');
    if (res.reason==='nochange') closeModal('modal-work-note');
    return;
  }
  saveDB();
  _pushWorkDayToCloud(wd);
  closeModal('modal-work-note');
  if (typeof loadTimesheets==='function') loadTimesheets();
  if (typeof renderAllTimesheetsTab==='function') { try { renderAllTimesheetsTab(); } catch(e){} }
  showToast(res.reason==='office_saved'?'Work note updated (tech is now locked out)':'Work note saved','success');
}

// Office-only: show the full change history for a day's work note.
function showWorkNoteHistory(workDayId){
  var wd=(DB.workDays||[]).find(function(d){ return d.id===workDayId; });
  if (!wd || !Array.isArray(wd.noteAudit) || !wd.noteAudit.length){ showToast('No note history','info'); return; }
  var rows=wd.noteAudit.map(function(a){
    return '<div style="padding:6px 0;border-bottom:1px solid #f0f0f0;font-size:12px">'+
      '<div style="font-weight:700;color:#546e7a">'+escHtml(a.by||'')+' · '+(a.role==='office'?'office':'tech')+' · '+_punchTimeStr(a.at)+'</div>'+
      '<div style="color:#37474f;white-space:pre-wrap;margin-top:2px">'+escHtml(a.next||'(cleared)')+'</div>'+
    '</div>';
  }).join('');
  var histEl=document.getElementById('wn-history-body'); if(histEl) histEl.innerHTML=rows;
  var titleEl=document.getElementById('wn-history-title'); if(titleEl) titleEl.textContent='Note history — '+(wd.techName||'')+' · '+formatDate(wd.date);
  openModal('modal-work-note-history');
}

async function _pushTimeEntryToSupabase(entry) {
  if (!_sb || !_currentUser || !entry) return;
  try {
    var _teRow = _timeEntryToRow(entry);
    var r = await _sb.from('time_entries').upsert(_teRow, {onConflict:'id'}).select('id');
    // r69: a time entry whose user_id is a tech who never logged in (not in auth.users) fails the FK
    // (23503) on every sync and strands the entry — payroll on other devices never sees it. tech_name
    // carries the real identity (payroll keys on it, not user_id), so retry once with user_id NULL —
    // honest (no login link) and it syncs. Only on the actual FK rejection, so valid entries (a real
    // tech's own clock, user_id in auth.users) are never touched; no cloud value clobbered (0 orphans).
    if (r && r.error && r.error.code === '23503' && /user_id/.test(r.error.message||'')) {
      _teRow.user_id = null;
      r = await _sb.from('time_entries').upsert(_teRow, {onConflict:'id'}).select('id');
      // r70: CONVERGE. r69 lands the row, but the bad id is still on the LOCAL entry, so every sweep
      // re-attempts it (time_entries push-all) — the row lands each time but logs a harmless FK error
      // forever. On a SUCCESSFUL retry, clear the bad id locally: _timeEntryToRow then resolves userId
      // via `|| _currentUser.id` (a valid user) next sweep, so the push stops erroring. tech_name still
      // carries identity. Guarded to a clean retry so a still-failing push keeps its id to retry later.
      if (!(r && r.error)) { try { if (entry.userId) { entry.userId = null; if (typeof saveDB==='function') saveDB(); } } catch(e){} }
    }
    if (r && r.error) console.warn('[TimeEntry push]', r.error.message);
  } catch(e) { console.warn('[TimeEntry push]', e.message); }
}

// ---- REBUILD DAY SUMMARY FROM ENTRIES ----
// When entries change, recalculate the workDay record for that tech/date

function _manualDayId(techName, date){ return 'wd-'+String(techName||'').replace(/\s/g,'')+'-'+date; }
function _rebuildDaySummary(techName, date) {
  if (!DB.timeEntries) return;
  var entries = DB.timeEntries.filter(function(e){
    // r43: exclude the clock-sourced day line — the clock writes its own authoritative workDay in
    // _doArriveBackActual; letting this aggregate the single clock line would clobber the travel/onsite
    // split or double-count. Keeping it out guarantees ZERO payroll movement from Phase 1.
    return e.techName===techName && e.date===date && !e.deleted && !_isClockEntry(e);
  });

  // r43: with NO non-clock entries, never touch a CLOCK-origin workDay — the clock owns its hours
  // (set directly in _doArriveBackActual). Only a workDay that was itself built from manual entries
  // gets cleared when its entries are gone. Without this, opening the clock day-line to add notes
  // (which calls this) would zero that day's payroll.
  // r328: manual entries have their OWN day record ("wd-<Name>-<date>"). Before, this wrote the manual total over
  // the FIRST record of the date — usually the clock shift or a vacation/holiday record — so adding a 1 h entry
  // to a clocked 8 h day left 1 h. Clock, leave and imported records are never touched here.
  var _mid = _manualDayId(techName, date);
  var _existing0 = (DB.workDays||[]).find(function(d){ return d.id===_mid; });
  if (entries.length === 0) {
    if (_existing0 && _existing0.hasManualEntries) {
      _existing0.onsiteMins=0; _existing0.travelMins=0; _existing0.officeMins=0; _existing0.lunchMins=0;
      _existing0.ptoMins=0; _existing0.vacationMins=0; _existing0.holidayMins=0; _existing0.totalPaidMins=0;
      _pushManualDay(_existing0);
      saveDB();
    }
    return;
  }

  var workMins   = 0, travelMins = 0, officeMins = 0;
  var lunchMins  = 0, ptoMins    = 0, vacMins    = 0, holMins = 0;
  entries.forEach(function(e) {
    var m = e.totalMins||Math.round((e.totalHours||0)*60);
    switch(e.entryType) {
      case 'work':     workMins   += m; break;
      case 'travel':   travelMins += m; break;
      case 'office':   officeMins += m; break;
      case 'lunch':    lunchMins  += m; break;
      case 'pto':      ptoMins    += m; break;
      case 'vacation': vacMins    += m; break;
      case 'holiday':  holMins    += m; break;
    }
  });

  var totalPaidMins = workMins + travelMins + officeMins + ptoMins + vacMins + holMins;

  if (!DB.workDays) DB.workDays = [];
  var existing = DB.workDays.find(function(d){ return d.id===_mid; });
  if (existing) {
    existing.onsiteMins    = workMins;
    existing.travelMins    = travelMins;
    existing.officeMins    = officeMins;
    existing.lunchMins     = lunchMins;
    existing.ptoMins       = ptoMins;
    existing.vacationMins  = vacMins;
    existing.holidayMins   = holMins;
    existing.totalPaidMins = totalPaidMins;
    existing.hasManualEntries = true;
    _pushManualDay(existing);
  } else if (entries.length > 0) {
    DB.workDays.push({
      id:             _mid,
      techName:       techName,
      date:           date,
      onsiteMins:     workMins,
      travelMins:     travelMins,
      officeMins:     officeMins,
      lunchMins:      lunchMins,
      ptoMins:        ptoMins,
      vacationMins:   vacMins,
      holidayMins:    holMins,
      totalPaidMins:  totalPaidMins,
      hasManualEntries: true
    });
    _pushManualDay(DB.workDays[DB.workDays.length-1]);
  }
  saveDB();
}
// r329: payroll records go to the cloud right away — the full background save re-sends the whole catalog first and
// can take minutes, so a closed tab could leave a manual-entry total only on this computer.
function _pushManualDay(wd){ try { if (wd && typeof _pushWorkDayToCloud==='function') _pushWorkDayToCloud(wd); } catch(e){} }

// ---- DATE RANGE HELPERS ----

function getTsDateRange() {
  var from = (document.getElementById('ts-date-from')||{}).value || '';
  var to   = (document.getElementById('ts-date-to')||{}).value   || '';
  return { from: from, to: to };
}

function applyTsPreset() {
  var preset = (document.getElementById('ts-range-preset')||{}).value || 'this_week';
  var today  = new Date(); today = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  var from, to;

  if (preset === 'today') {
    from = to = dateStr(today);
  } else if (preset === 'yesterday') {
    var y = new Date(today); y.setDate(today.getDate()-1);
    from = to = dateStr(y);
  } else if (preset === 'this_week') {
    var wk = getWeekDates();
    from = dateStr(wk.start); to = dateStr(wk.end);
  } else if (preset === 'last_week') {
    var wk = getWeekDates();
    var ls = new Date(wk.start); ls.setDate(wk.start.getDate()-7);
    var le = new Date(wk.end);   le.setDate(wk.end.getDate()-7);
    from = dateStr(ls); to = dateStr(le);
  } else if (preset === 'this_period') {
    var pp = getPayPeriodDates();
    from = dateStr(pp.start); to = dateStr(pp.end);
  } else if (preset === 'last_period') {
    var pp = getPayPeriodDates(1);
    from = dateStr(pp.start); to = dateStr(pp.end);
  } else {
    // custom — don't change inputs
    return;
  }

  var fromEl = document.getElementById('ts-date-from');
  var toEl   = document.getElementById('ts-date-to');
  if (fromEl) fromEl.value = from;
  if (toEl)   toEl.value   = to;

  renderAllTimesheetsTab();
}

function onTsRangeChange() {
  // When user edits dates manually, switch preset to Custom
  var presetEl = document.getElementById('ts-range-preset');
  if (presetEl) presetEl.value = 'custom';
  renderAllTimesheetsTab();
}

// ---- ALL TIMESHEETS TAB ----

function renderAllTimesheetsTab() {
  var allEl = document.getElementById('ts-all-content');
  if (!allEl) return;
  var myRole = _currentUser ? _currentUser.role : '';
  var isAdmin = (typeof hasPermission==='function') ? hasPermission('time.viewall') : (myRole==='owner'||myRole==='manager'||myRole==='back_office');
  if (!isAdmin) {
    allEl.innerHTML='<div style="color:#90a4ae;padding:20px;text-align:center">Admin access required.</div>';
    return;
  }

  var range     = getTsDateRange();
  var filterFrom = range.from || dateStr(getWeekDates().start);
  var filterTo   = range.to   || dateStr(getWeekDates().end);
  var filterTech = (document.getElementById('ts-tech-filter')||{}).value || '';
  var viewMode   = (document.getElementById('ts-view-mode')||{}).value || 'detail';

  // Set date inputs if empty
  var fromEl = document.getElementById('ts-date-from');
  var toEl   = document.getElementById('ts-date-to');
  if (fromEl && !fromEl.value) fromEl.value = filterFrom;
  if (toEl   && !toEl.value)   toEl.value   = filterTo;

  // Range label
  var labelEl = document.getElementById('ts-range-label');
  if (labelEl) {
    labelEl.textContent = formatDate(filterFrom) + (filterFrom !== filterTo ? '  —  ' + formatDate(filterTo) : '');
  }

  // Populate tech filter
  var techSel = document.getElementById('ts-tech-filter');
  if (techSel && techSel.options.length <= 1) {
    var techNames = (DB.team||[]).filter(function(m){return m.active!==false;}).map(function(m){return m.name;}).sort();
    techNames.forEach(function(n){
      var o = document.createElement('option'); o.value=n; o.textContent=n; techSel.appendChild(o);
    });
  }

  // Get all entries in range
  var entries = (DB.timeEntries||[]).filter(function(e){
    return !e.deleted &&
           e.date >= filterFrom && e.date <= filterTo &&
           (!filterTech || e.techName === filterTech);
  });

  // Also pull from workDays for legacy clock-in data
  var workDays = (DB.workDays||[]).filter(function(d){
    return d.date >= filterFrom && d.date <= filterTo &&
           (!filterTech || d.techName === filterTech);
  });

  if (viewMode === 'summary') {
    _renderAllEmployeesSummary(allEl, entries, workDays, filterFrom, filterTo, filterTech);
  } else {
    _renderDetailView(allEl, entries, workDays, filterFrom, filterTo, filterTech);
  }
}

// ---- SUMMARY VIEW — one row per employee ----

function _renderAllEmployeesSummary(el, entries, workDays, fromDate, toDate, filterTech) {
  // Build per-tech totals
  var techTotals = {};

  function ensureTech(name) {
    if (!techTotals[name]) {
      var member = (DB.team||[]).find(function(m){return m.name===name;});
      techTotals[name] = { name:name, rate:parseFloat((member&&member.rate)||0), workMins:0, travelMins:0, officeMins:0, lunchMins:0, ptoMins:0, vacMins:0, holMins:0, dayCount:0, days:new Set() };
    }
    return techTotals[name];
  }

  // From timeEntries
  entries.forEach(function(e) {
    if (_isClockEntry(e)) return;   // r43: clocked days are summed from the authoritative workDay below, not the clock line
    var t = ensureTech(e.techName);
    var m = e.totalMins || Math.round((e.totalHours||0)*60);
    t.days.add(e.date);
    switch(e.entryType) {
      case 'work':     t.workMins   += m; break;
      case 'travel':   t.travelMins += m; break;
      case 'office':   t.officeMins += m; break;
      case 'lunch':    t.lunchMins  += m; break;
      case 'pto':      t.ptoMins    += m; break;
      case 'vacation': t.vacMins    += m; break;
      case 'holiday':  t.holMins    += m; break;
    }
  });

  // r322: the same shift saved twice counts once; overtime per workweek (computed below)
  var _cntIds = null;
  if (typeof payrollDays==='function') { _cntIds={}; var _tn={}; workDays.forEach(function(d){ _tn[d.techName]=1; });
    Object.keys(_tn).forEach(function(n){ payrollDays(workDays, n, fromDate||'0000-01-01', toDate||'9999-12-31').counted.forEach(function(d){ _cntIds[d.id]=1; }); }); }
  // Fill in from workDays for techs with no timeEntries
  workDays.forEach(function(d) {
    if (_cntIds && !_cntIds[d.id]) return;
    // r43: a clock-sourced day line does NOT count as "has entries" here — a clocked day's numbers come
    // from its workDay (correct travel/onsite split), exactly as before Phase 1. Only a real manual entry
    // suppresses the workDay fill.
    // r328: only the manual-entry record is replaced by its entries (they're summed above); a clock shift or a
    // leave record on the same date still counts — exactly what Payroll pays.
    var hasEntries = d.id===_manualDayId(d.techName, d.date) &&
      entries.some(function(e){ return e.techName===d.techName && e.date===d.date && !_isClockEntry(e); });
    if (!hasEntries) {
      var t = ensureTech(d.techName);
      if ((d.totalPaidMins||0)>0) t.days.add(d.date);
      // r324: office time and day-record leave were dropped here (office staff showed 0 h, vacation days 0).
      // Split exactly like the payroll engine: on-site + travel as recorded, the rest of the worked time is office.
      var _wk = (typeof _wdWorked==='function') ? _wdWorked(d) : ((d.onsiteMins||0)+(d.travelMins||0));
      var _on = Math.min(_wk, d.onsiteMins||0), _tr = Math.min(_wk-_on, d.travelMins||0);
      t.workMins   += _on;
      t.travelMins += _tr;
      t.officeMins += Math.max(0, _wk-_on-_tr);
      t.lunchMins  += d.lunchMins   || 0;
      if (typeof _wdLeave==='function'){ var _lv=_wdLeave(d); t.vacMins+=_lv.vac; t.ptoMins+=_lv.pto; t.holMins+=_lv.hol; }
    }
  });
  // r324: holidays the payroll engine pays automatically count here too, so this roll-up matches the Payroll tab
  if (typeof companyHolidaysInRange==='function' && typeof holidayEligibility==='function' && fromDate && toDate) {
    var _hols = companyHolidaysInRange(fromDate, toDate);
    if (_hols.length) {
      var _names = {}; (DB.team||[]).forEach(function(m){ if(!filterTech || m.name===filterTech) _names[m.name]=1; }); Object.keys(techTotals).forEach(function(n){ _names[n]=1; });
      Object.keys(_names).forEach(function(n){ _hols.forEach(function(h){ var e=holidayEligibility(DB.workDays||[], n, h); if (e.status==='paid'){ var t=ensureTech(n); t.holMins+=e.mins; t.days.add(h.date); } }); });
    }
  }

  var techList = Object.values(techTotals).sort(function(a,b){ return a.name.localeCompare(b.name); });

  if (!techList.length) {
    el.innerHTML = '<div style="text-align:center;padding:30px;color:#90a4ae">No time data for this period.</div>';
    return;
  }

  // Totals row
  var grandWork = 0, grandTravel = 0, grandOther = 0, grandPay = 0, grandTotal = 0, grandOT = 0;

  var rows = techList.map(function(t) {
    var totalWorked = t.workMins + t.travelMins + t.officeMins;
    var _tDays      = workDays.filter(function(d){ return d.techName===t.name && (!_cntIds || _cntIds[d.id]); });
    var otMins      = (typeof weeklyOvertimeMins==='function') ? Math.min(totalWorked, weeklyOvertimeMins(_tDays)) : Math.max(0, totalWorked - 4800);   // r322: per workweek
    var regMins     = totalWorked - otMins;
    var leaveMins   = t.ptoMins + t.vacMins + t.holMins;
    var totalPay    = t.rate ? (regMins/60*t.rate + otMins/60*t.rate*1.5 + leaveMins/60*t.rate) : null;
    grandWork   += t.workMins;
    grandTravel += t.travelMins;
    grandTotal  += totalWorked;   // r324: totals row = everyone's worked time (incl. office), not just on-site + travel
    grandOT     += otMins;
    grandOther  += leaveMins;
    grandPay    += totalPay||0;
    return '<tr style="border-bottom:1px solid #f0f4f8">'+
      '<td style="padding:10px 12px;font-weight:700">'+escHtml(t.name)+'</td>'+
      '<td style="padding:10px 12px;text-align:center">'+t.days.size+'</td>'+
      '<td style="padding:10px 12px;text-align:center;font-weight:700;color:#1565c0">'+fmtMins(totalWorked)+'</td>'+
      '<td style="padding:10px 12px;text-align:center">'+fmtMins(t.workMins)+'</td>'+
      '<td style="padding:10px 12px;text-align:center;color:#e65100">'+fmtMins(t.travelMins)+'</td>'+
      '<td style="padding:10px 12px;text-align:center;color:'+(otMins>0?'#c62828':'#90a4ae')+'">'+fmtMins(otMins)+'</td>'+
      '<td style="padding:10px 12px;text-align:center;color:#2e7d32">'+fmtMins(leaveMins)+'</td>'+
      (totalPay!==null?'<td style="padding:10px 12px;text-align:right;font-weight:700;color:#2e7d32">$'+totalPay.toFixed(2)+'</td>':'<td style="padding:10px 12px;text-align:right;color:#90a4ae">—</td>')+
      '<td style="padding:10px 12px"><button class="btn btn-primary btn-sm" onclick="filterTsToTech(\''+escHtml(t.name)+'\')">Open / Edit ›</button></td>'+
    '</tr>';
  }).join('');

  el.innerHTML =
    // r47: the Summary is a view-only payroll roll-up — editing (time corrections + work notes) lives in
    // Detail. Say so plainly and make the way in obvious, so it never reads as "I can't edit this".
    '<div style="background:#eef4fb;border:1px solid #d6e4f5;border-radius:8px;padding:8px 12px;margin-bottom:10px;font-size:12px;color:#3a5a7a">'+
      'ℹ This is a view-only roll-up. To edit a person’s hours or add/change their work note, use <strong>Open / Edit</strong> on their row (or switch the view to <strong>Detail</strong>).'+
    '</div>'+
    '<div style="overflow-x:auto">'+
    '<table style="width:100%;border-collapse:collapse;font-size:13px">'+
    '<thead><tr style="background:#f0f4f8">'+
      '<th style="padding:8px 12px;text-align:left;font-size:11px;font-weight:700;color:#546e7a;text-transform:uppercase">Employee</th>'+
      '<th style="padding:8px 12px;text-align:center;font-size:11px;font-weight:700;color:#546e7a;text-transform:uppercase">Days</th>'+
      '<th style="padding:8px 12px;text-align:center;font-size:11px;font-weight:700;color:#1565c0;text-transform:uppercase">Total Worked</th>'+
      '<th style="padding:8px 12px;text-align:center;font-size:11px;font-weight:700;color:#546e7a;text-transform:uppercase">On Site</th>'+
      '<th style="padding:8px 12px;text-align:center;font-size:11px;font-weight:700;color:#e65100;text-transform:uppercase">Travel</th>'+
      '<th style="padding:8px 12px;text-align:center;font-size:11px;font-weight:700;color:#c62828;text-transform:uppercase">Overtime</th>'+
      '<th style="padding:8px 12px;text-align:center;font-size:11px;font-weight:700;color:#2e7d32;text-transform:uppercase">Leave/Hol</th>'+
      '<th style="padding:8px 12px;text-align:right;font-size:11px;font-weight:700;color:#2e7d32;text-transform:uppercase">Est. Pay</th>'+
      '<th style="padding:8px 12px;width:70px"></th>'+
    '</tr></thead>'+
    '<tbody>'+rows+'</tbody>'+
    '<tfoot><tr style="background:#1565c0;color:#fff">'+
      '<td style="padding:10px 12px;font-weight:700" colspan="2">TOTALS</td>'+
      '<td style="padding:10px 12px;text-align:center;font-weight:700">'+fmtMins(grandTotal)+'</td>'+
      '<td style="padding:10px 12px;text-align:center;font-weight:700">'+fmtMins(grandWork)+'</td>'+
      '<td style="padding:10px 12px;text-align:center;font-weight:700">'+fmtMins(grandTravel)+'</td>'+
      '<td style="padding:10px 12px;text-align:center;font-weight:700">'+fmtMins(grandOT)+'</td>'+
      '<td style="padding:10px 12px;text-align:center;font-weight:700">'+fmtMins(grandOther)+' leave</td>'+
      '<td style="padding:10px 12px;text-align:right;font-weight:700">$'+grandPay.toFixed(2)+'</td>'+
      '<td></td>'+
    '</tr></tfoot>'+
    '</table></div>';
}

function filterTsToTech(techName) {
  var techSel = document.getElementById('ts-tech-filter');
  var modeSel = document.getElementById('ts-view-mode');
  if (techSel) techSel.value = techName;
  if (modeSel) modeSel.value = 'detail';
  renderAllTimesheetsTab();
}

// ---- DETAIL VIEW — entries grouped by date then tech ----
// r327: the records one person has on one date, the same shift saved twice shown once, in start order.
function _tsDayShifts(workDays, techName, date){
  var recs = (workDays||[]).filter(function(d){ return d && d.techName===techName && d.date===date; });
  if (recs.length>1 && typeof payrollDays==='function') recs = payrollDays(recs, techName, date, date).counted;
  if (recs.length>1) recs = recs.filter(function(d){ return (d.totalPaidMins||0)>0 || (d.events||[]).length; });
  var t = function(d){ var e=(d.events||[])[0]; return e&&e.time ? String(e.time) : ''; };
  return recs.slice().sort(function(a,b){ return t(a).localeCompare(t(b)); });
}
// r328: one person's paid minutes on one date, the same way Payroll counts them: every counted record except the
// manual-entry record, plus the manual entries (or that record's stored total when the entries aren't loaded).
function _tsTechDayTotal(workDays, techEntries, techName, date){
  var mid = _manualDayId(techName, date), recs = _tsDayShifts(workDays, techName, date);
  var manual = (techEntries||[]).filter(function(e){ return !_isClockEntry(e) && e.entryType!=='lunch'; });
  var t = recs.filter(function(d){ return d.id!==mid; }).reduce(function(a,d){ return a+(d.totalPaidMins||0); },0);
  if (manual.length) t += manual.reduce(function(a,e){ return a+(e.totalMins||Math.round((e.totalHours||0)*60)); },0);
  else { var c = recs.find(function(d){ return d.id===mid; }); if (c) t += (c.totalPaidMins||0); }
  return t;
}
function _tsShiftSpan(d){
  var ev = (d && d.events) || []; if (!ev.length) return '';
  var f = function(x){ var dt=new Date(x); return isNaN(dt) ? '' : dt.toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'}); };
  var a = f(ev[0].time), b = ev.length>1 ? f(ev[ev.length-1].time) : '';
  return a + (b ? ' — '+b : '');
}

function _renderDetailView(el, entries, workDays, fromDate, toDate, filterTech) {
  var typeColors = { work:'#e3f2fd', travel:'#fff3e0', office:'#f3e5f5', lunch:'#f5f5f5', pto:'#e8f5e9', vacation:'#e8f5e9', holiday:'#e8f5e9' };
  var typeLabels = { work:'Work', travel:'Travel', office:'Office', lunch:'Lunch (unpaid)', pto:'PTO', vacation:'Vacation', holiday:'Holiday' };

  // Group entries by date
  var byDate = {};
  entries.forEach(function(e) {
    if (!byDate[e.date]) byDate[e.date] = {};
    if (!byDate[e.date][e.techName]) byDate[e.date][e.techName] = [];
    byDate[e.date][e.techName].push(e);
  });

  // Add workDay dates that have no entries
  workDays.forEach(function(d) {
    if (!byDate[d.date]) byDate[d.date] = {};
    if (!byDate[d.date][d.techName]) byDate[d.date][d.techName] = [];
  });

  var dates = Object.keys(byDate).sort();

  if (!dates.length) {
    el.innerHTML = '<div style="text-align:center;padding:30px;color:#90a4ae">No time entries for this range'+(filterTech?' — '+filterTech:'')+'.</div>';
    return;
  }

  var html = dates.map(function(date) {
    var dayLabel = new Date(date+'T12:00:00').toLocaleDateString('en-US',{weekday:'long',month:'short',day:'numeric',year:'numeric'});
    var techsOnDay = Object.keys(byDate[date]).sort();

    var techBlocks = techsOnDay.map(function(techName) {
      var techEntries = byDate[date][techName];
      // r328: a person's day = their records (clock shifts, leave, imported history) + their manual entries.
      // The manual entries live in their own record ("wd-<Name>-<date>"), so totals = all counted records,
      // which is exactly what Payroll pays. The clock's own timesheet line is shown for its notes only.
      var _recs = _tsDayShifts(workDays, techName, date);
      var _mid = _manualDayId(techName, date);
      var _shiftRecs = _recs.filter(function(d){ return d.id!==_mid; });
      var _manual = techEntries.filter(function(e){ return !_isClockEntry(e); });
      var _clockLines = techEntries.filter(function(e){ return _isClockEntry(e); });
      var totalMins = _tsTechDayTotal(workDays, techEntries, techName, date);
      var workDay = _shiftRecs[0] || _recs[0];
      // r48: lock state drives what's editable in this block.
      var _lk = (typeof _dayLockState==='function') ? _dayLockState(techName, date) : {locked:false, processed:false};
      var _lockCtl = (typeof _dayLockControlHTML==='function') ? _dayLockControlHTML(techName, date) : '';
      var _canCorr = (typeof hasPermission!=='function' || hasPermission('time.correct')) && !_lk.locked;
      // r49: flag an auto-stopped (24h cap) or unusually long day for the office to eyeball.
      var _autoStop = _recs.some(function(d){ return d.autoStopped; });
      var _isFlagged = _autoStop || _recs.some(function(d){ return (d.totalPaidMins||0) > 16*60; });
      var _flag = '';
      if (_autoStop) _flag = '<span style="background:#fdecea;color:#b71c1c;border-radius:4px;padding:1px 6px;font-size:9px;font-weight:700" title="Clock ran past 24h and was auto-stopped — review">⚠ Auto-stopped 24h</span>';
      else if (_isFlagged) _flag = '<span style="background:#fff3e0;color:#e65100;border-radius:4px;padding:1px 6px;font-size:9px;font-weight:700" title="Unusually long day — review">⚠ Long day</span>';
      // r51: a thin status-colored accent stripe down the left edge — structures the list AND encodes the
      // day's state at a glance: red = payroll-sealed, gray = locked, amber = flagged/long, blue = normal.
      var _accent = (_lk.processed && _lk.locked) ? '#c62828'
                  : _lk.locked ? '#90a4ae'
                  : _isFlagged ? '#ef6c00'
                  : '#1565c0';
      var _leaveLbl = {vacation:'Vacation', pto:'PTO', holiday:'Holiday', unpaid:'Unpaid leave'};
      var _nShift = 0;
      var _recRows = _shiftRecs.map(function(d){
        var lbl = _leaveLbl[d.dayType] || ((d.events||[]).length ? 'Shift '+(++_nShift) : 'Recorded');
        return '<div style="display:flex;align-items:center;gap:8px;padding:6px 8px;background:'+(_leaveLbl[d.dayType]?'#e8f5e9':'#e3f2fd')+';border-radius:6px;margin-bottom:3px;font-size:12px">'+
          '<span style="font-weight:700;min-width:60px">'+lbl+'</span>'+
          '<span style="min-width:110px;color:#546e7a;font-variant-numeric:tabular-nums">'+_tsShiftSpan(d)+'</span>'+
          '<span style="flex:1;color:#546e7a">'+escHtml(_leaveLbl[d.dayType] ? (d.jobName||'') : (d.jobName||''))+(d.corrected?' <span style="background:#e3f2fd;color:#1565c0;border-radius:4px;padding:0 5px;font-size:9px;font-weight:700">✏ Corrected</span>':'')+'</span>'+
          '<span style="font-weight:700;min-width:48px;text-align:right;font-variant-numeric:tabular-nums">'+fmtMins(d.totalPaidMins||0)+'</span>'+
          (_canCorr && !_leaveLbl[d.dayType] ? '<button onclick="openTimeCorrectionModal(\''+escHtml(d.id)+'\')" title="Correct these hours (reason required, original kept)" style="background:none;border:1px solid #e0e7ef;border-radius:4px;padding:1px 6px;font-size:11px;cursor:pointer;color:#546e7a">✏ Correct</button>' : '')+
        '</div>'+(typeof _punchDetailsHTML==='function' ? _punchDetailsHTML(d) : '');
      }).join('');
      var _entryRow = function(e, isClock){
        var m = e.totalMins || Math.round((e.totalHours||0)*60);
        return '<div style="display:flex;align-items:center;gap:8px;padding:6px 8px;background:'+(isClock?'#fafbfc':(typeColors[e.entryType]||'#f8f9fa'))+';border-radius:6px;margin-bottom:3px;font-size:12px'+(isClock?';color:#78909c':'')+'">'+
          '<span style="min-width:90px;font-weight:600;color:#546e7a;font-variant-numeric:tabular-nums">'+(e.startTime&&e.endTime?e.startTime+' — '+e.endTime:(e.startTime&&!e.endTime&&typeof _isOpenTeamEntry==='function'&&_isOpenTeamEntry(e)?e.startTime+' — <span style="color:#2e7d32">on the clock</span>':''))+'</span>'+
          '<span style="font-weight:700;min-width:60px">'+(isClock?'⏱ Clock line':(typeLabels[e.entryType]||e.entryType))+'</span>'+
          (e.woLabel&&e.woLabel!=='Office / General'?'<span style="color:#546e7a;flex:1">'+escHtml(e.woLabel)+'</span>':'<span style="flex:1"></span>')+
          (e.notes?'<span style="color:#90a4ae;font-style:italic;flex:2">'+escHtml(e.notes)+'</span>':'<span style="flex:2"></span>')+
          (isClock ? '<span style="min-width:48px;text-align:right;font-size:11px" title="The hours come from the clock shift above">notes</span>'
                   : '<span style="font-weight:700;min-width:48px;text-align:right;font-variant-numeric:tabular-nums">'+fmtMins(m)+'</span>')+
          (_lk.locked ? '' : '<button onclick="openEditTimeEntry(\''+e.id+'\')" style="background:none;border:1px solid #e0e7ef;border-radius:4px;padding:1px 6px;font-size:11px;cursor:pointer;color:#546e7a">✏</button>')+
        '</div>';
      };
      var _sortT = function(a,b){ return (a.startTime||'').localeCompare(b.startTime||''); };
      var _entriesHTML = _recRows +
        _manual.slice().sort(_sortT).map(function(e){ return _entryRow(e,false); }).join('') +
        _clockLines.slice().sort(_sortT).map(function(e){ return _entryRow(e,true); }).join('');
      if (!_entriesHTML) _entriesHTML = '<div style="font-size:12px;color:#90a4ae;padding:4px 0">No entries</div>';
      // r51: work note becomes a footer, set off from the hours by a hairline rule (punches now sit under each shift).
      var _footer = (typeof _workNoteHTML==='function' ? _workNoteHTML(workDay) : '');
      if (_footer) _footer = '<div style="border-top:1px solid #eef2f7;margin-top:7px;padding-top:6px">'+_footer+'</div>';

      return '<div style="background:#fff;border:1px solid #e6edf5;border-left:3px solid '+_accent+';border-radius:8px;padding:9px 11px 8px 12px;margin-bottom:5px">'+
        '<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:6px">'+
          '<span style="font-weight:700;font-size:13px;display:flex;align-items:center;gap:6px;min-width:0">'+escHtml(techName)+_flag+'</span>'+
          '<div style="display:flex;gap:8px;align-items:center;justify-content:flex-end;flex:none">'+
            '<span style="font-weight:700;color:#1565c0;min-width:58px;text-align:right;font-variant-numeric:tabular-nums">'+fmtMins(totalMins)+'</span>'+
            _lockCtl+
            (_lk.locked ? '' : '<button class="btn btn-primary btn-sm" onclick="openAddTimeEntry(\''+escHtml(techName)+'\',\''+date+'\')">+ Entry</button>')+
          '</div>'+
        '</div>'+
        _entriesHTML+
        _footer+
      '</div>';
    }).join('');

    // r49: the day-group total must match the per-tech lines — include a tech's clocked workDay hours when
    // they have no manual entries (before, this summed only entries, so a clock-only day read "0 total"
    // while the tech's line showed the real hours).
    var dayTotal = techsOnDay.reduce(function(s, tn){ return s+_tsTechDayTotal(workDays, byDate[date][tn]||[], tn, date); }, 0);   // r328

    return '<div style="margin-bottom:12px">'+
      // r51: a thin accent tick on the left makes the day bar read as a section break, not just another row.
      '<div style="display:flex;justify-content:space-between;align-items:center;background:#f0f4f8;border-left:3px solid #1565c0;padding:6px 12px 6px 10px;border-radius:0 7px 7px 0;margin-bottom:6px">'+
        '<span style="font-weight:700;color:#1565c0;font-size:13px">'+escHtml(dayLabel)+'</span>'+
        '<span style="font-size:12px;font-weight:700;color:#546e7a;font-variant-numeric:tabular-nums">'+techsOnDay.length+' employee'+(techsOnDay.length!==1?'s':'')+' · '+fmtMins(dayTotal)+' total</span>'+
      '</div>'+
      techBlocks+
    '</div>';
  }).join('');

  // r48: one-click "Lock all shown" for the office — locks every day in the current filter range.
  var lockAllBar = (typeof hasPermission!=='function' || hasPermission('time.correct'))
    ? '<div style="display:flex;justify-content:flex-end;margin-bottom:10px">'+
        '<button class="btn btn-outline btn-sm" onclick="lockAllShown()">🔒 Lock all shown</button>'+
      '</div>'
    : '';
  el.innerHTML = lockAllBar + html;
}
// ---- ADD ENTRY BUTTON on the All Timesheets tab ----
// Add "+ Add Entry for Any Tech" button at top of tab
function initAllTimesheetsTab() {
  var container = document.getElementById('ts-all-content');
  if (!container) return;
  var isAdmin = (typeof hasPermission==='function') ? hasPermission('time.correct') : (_currentUser && (_currentUser.role==='owner'||_currentUser.role==='back_office'||_currentUser.role==='manager'));
  if (!isAdmin) return;
}

// ============================================================
// SMART LOCATION MONITORING
// Detects arrivals at job sites and return to base
// Triggers field log prompts at the right moment
// Battery-conscious: polls on intervals, not continuous streaming
// ============================================================

var _locMonitor = {
  interval:       null,
  active:         false,
  lastLat:        null,
  lastLng:        null,
  arrivalShown:   false,
  departureShown: false,
  baseReturnShown:false,
  consecutiveNear:0,     // how many consecutive checks within radius (avoid false positives)
  consecutiveFar: 0,     // how many consecutive checks outside radius
};

var LOC_POLL_TRAVEL_MS  = 3 * 60 * 1000;  // check every 3 min while traveling
var LOC_POLL_ONSITE_MS  = 4 * 60 * 1000;  // check every 4 min while on site
var LOC_POLL_RETURN_MS  = 3 * 60 * 1000;  // check every 3 min while returning
var LOC_ARRIVE_CONFIRM  = 2;  // need 2 consecutive "near" readings to confirm arrival
var LOC_DEPART_CONFIRM  = 2;  // need 2 consecutive "far" readings to confirm departure
// GPS step 5: "back at base" used its own fixed 800 ft while Start Day used the company distance — now both follow the
// one setting (base = 1.6 × the company distance, the same 800 ft at the 500 ft default; wider, like departure's 1.8 ×).
var LOC_BASE_FACTOR = 1.6;
function _locBaseRadiusFt(){ return Math.round(geoCfg().radiusFt * LOC_BASE_FACTOR); }

// ── Start monitoring ──────────────────────────────────────────────────────────
function startLocationMonitoring() {
  if (!navigator.geolocation) return;
  if (!(DB.settings && DB.settings.autoDetectArrivals !== false)) return; // off by default until opted in

  stopLocationMonitoring();
  _locMonitor.active = true;
  _locMonitor.arrivalShown = false;
  _locMonitor.departureShown = false;
  _locMonitor.consecutiveNear = 0;
  _locMonitor.consecutiveFar = 0;

  var pollMs = _clockState.status === 'traveling'  ? LOC_POLL_TRAVEL_MS
             : _clockState.status === 'onsite'     ? LOC_POLL_ONSITE_MS
             : _clockState.status === 'returning'  ? LOC_POLL_RETURN_MS
             : LOC_POLL_TRAVEL_MS;

  _locMonitor.interval = setInterval(function() {
    if (_clockState.status === 'out') { stopLocationMonitoring(); return; }
    _runLocationCheck();
  }, pollMs);

  // Run immediately once
  setTimeout(_runLocationCheck, 5000);
}

function stopLocationMonitoring() {
  if (_locMonitor.interval) {
    clearInterval(_locMonitor.interval);
    _locMonitor.interval = null;
  }
  _locMonitor.active = false;
}

function _runLocationCheck() {
  if (!navigator.geolocation) return;
  if (typeof geoMayAskQuietly==='function' && !geoMayAskQuietly()) return;   // r596: no surprise question every 3–4 min on "Ask"

  navigator.geolocation.getCurrentPosition(
    function(pos) {
      var lat = pos.coords.latitude;
      var lng = pos.coords.longitude;
      var acc = pos.coords.accuracy;
      _locMonitor.lastLat = lat;
      _locMonitor.lastLng = lng;

      // Update stored GPS position
      _clockState.gpsLat = lat;
      _clockState.gpsLng = lng;
      _clockState.gpsAccuracy = acc;

      var status = _clockState.status;

      if (status === 'traveling') {
        _checkJobArrival(lat, lng);
      } else if (status === 'onsite') {
        _checkJobDeparture(lat, lng);
      } else if (status === 'returning') {
        _checkBaseReturn(lat, lng);
      }
    },
    function(err) { /* silent fail on GPS error */ },
    { enableHighAccuracy: true, timeout: 10000, maximumAge: 120000 }
  );
}

// ── Check if arriving at job site ────────────────────────────────────────────
function _checkJobArrival(lat, lng) {
  if (_locMonitor.arrivalShown) return;
  if (!_clockState.jobId) return;

  var job = typeof _findJobOrWO==='function'?_findJobOrWO(_clockState.jobId):(DB.jobs||[]).find(function(j){return j.id===_clockState.jobId;});
  if (!job) return;

  // GPS step 1: the job's stored location (no location yet → nothing to compare; the office sets it from the address)
  var _anc = jobSiteAnchor(job);
  if (!_anc || _anc.required==='off') return;

  var dist = geoDistanceFt(lat, lng, _anc.lat, _anc.lng);

  if (dist <= _anc.radiusFt) {
    _locMonitor.consecutiveNear++;
    _locMonitor.consecutiveFar = 0;
    if (_locMonitor.consecutiveNear >= LOC_ARRIVE_CONFIRM && !_locMonitor.arrivalShown) {
      _locMonitor.arrivalShown = true;
      _showArrivalPrompt(job, dist);
    }
  } else {
    _locMonitor.consecutiveNear = 0;
    _locMonitor.consecutiveFar++;
  }
}

// ── Check if departing job site ───────────────────────────────────────────────
function _checkJobDeparture(lat, lng) {
  if (_locMonitor.departureShown) return;
  if (!_clockState.jobId) return;

  var job = typeof _findJobOrWO==='function'?_findJobOrWO(_clockState.jobId):(DB.jobs||[]).find(function(j){return j.id===_clockState.jobId;});
  var _anc = jobSiteAnchor(job);   // GPS step 1: the job's stored location
  if (!_anc || _anc.required==='off') return;

  var dist = geoDistanceFt(lat, lng, _anc.lat, _anc.lng);
  var departureRadius = _anc.radiusFt * 1.8; // slightly wider — allow some movement

  if (dist > departureRadius) {
    _locMonitor.consecutiveFar++;
    _locMonitor.consecutiveNear = 0;
    if (_locMonitor.consecutiveFar >= LOC_DEPART_CONFIRM && !_locMonitor.departureShown) {
      _locMonitor.departureShown = true;
      _showDeparturePrompt(job);
    }
  } else {
    _locMonitor.consecutiveFar = 0;
    _locMonitor.consecutiveNear++;
  }
}

// ── Check if back at base ─────────────────────────────────────────────────────
function _checkBaseReturn(lat, lng) {
  if (_locMonitor.baseReturnShown) return;

  var officeAnchor = DB.settings && DB.settings.officeGpsLat
    ? { lat: DB.settings.officeGpsLat, lng: DB.settings.officeGpsLng } : null;

  // If out of town, check the hotel point instead (GPS step 4)
  var _hp = (typeof hotelPoint==='function') ? hotelPoint() : null;
  if (_hp) officeAnchor = { lat: _hp.lat, lng: _hp.lng };

  if (!officeAnchor) return;

  var dist = geoDistanceFt(lat, lng, officeAnchor.lat, officeAnchor.lng);

  if (dist <= _locBaseRadiusFt()) {
    _locMonitor.consecutiveNear++;
    if (_locMonitor.consecutiveNear >= LOC_ARRIVE_CONFIRM && !_locMonitor.baseReturnShown) {
      _locMonitor.baseReturnShown = true;
      _showBaseReturnNudge();
    }
  } else {
    _locMonitor.consecutiveNear = 0;
  }
}

// ── Arrival prompt ────────────────────────────────────────────────────────────
function _showArrivalPrompt(job, distFt) {
  // Don't show if already on site
  if (_clockState.status === 'onsite') return;

  var distStr = distFt < 100 ? 'You\'re right on site' : 'About '+Math.round(distFt)+' ft away';

  showLocNotification(
    '📍 Arrived at Job Site?',
    escHtml(job.name||'Job Site') + '<br><span style="font-size:12px;color:#546e7a">' + distStr + '</span>',
    'Yes — I\'m Here',
    'Not Yet',
    function(confirmed) {
      if (confirmed && typeof doArriveOnSite === 'function') {
        doArriveOnSite();
      }
    }
  );
}

// ── Departure prompt ──────────────────────────────────────────────────────────
function _showDeparturePrompt(job) {
  // Find the WO linked to this job
  var wo = null;
  if (_clockState.jobId) {
    wo = (DB.workOrders||[]).find(function(w){
      return w.jobId === _clockState.jobId ||
             w.id === _clockState.jobId;
    });
  }

  var woId = wo ? wo.id : null;

  showLocNotification(
    '🚗 Left the Job Site?',
    'Looks like you\'ve left <strong>' + escHtml(job.name||'the job site') + '</strong>.<br>' +
    '<span style="font-size:12px;color:#546e7a">Log your work while it\'s fresh — takes 2 minutes.</span>',
    '📝 Log Now',
    'I\'m Still Here',
    function(confirmed) {
      if (confirmed) {
        if (woId) {
          // Go directly to WO field log
          goPage('workorders');
          setTimeout(function(){
            if (typeof openWorkOrder === 'function') {
              openWorkOrder(woId);
              setTimeout(function(){
                switchWOTab('fieldlog');
                setTimeout(function(){ openFieldLogEntry(woId); }, 300);
              }, 500);
            }
          }, 300);
        } else {
          // No WO linked — just leave the site
          if (typeof doLeaveOnSite === 'function') doLeaveOnSite();
        }
      } else {
        // Tech says still there — reset departure counter
        _locMonitor.consecutiveFar = 0;
        _locMonitor.departureShown = false;
      }
    }
  );
}

// ── Return-to-base nudge ──────────────────────────────────────────────────────
function _showBaseReturnNudge() {
  // Find any open field log entries for today
  var today = getTodayISO ? getTodayISO() : getTodayISO();
  var myName = _currentUser ? _currentUser.full_name : '';

  var todayLabor = (DB.woLabor||[]).filter(function(l){
    return l.techName === myName && (l.clockIn||'').startsWith(today);
  });
  var workedWoIds = [...new Set(todayLabor.map(function(l){ return l.woId; }))];
  var missing = workedWoIds.filter(function(id){
    var logs = _woFieldLogs ? (_woFieldLogs[id]||[]) : [];
    return !logs.some(function(l){ return l.log_date===today && l.tech_name===myName; });
  });

  if (!missing.length) {
    // All logs done — just show a nice confirmation
    showToast('✅ You\'re back at base — all field logs are complete. Great work!', 'success', 5000);
    return;
  }

  showLocNotification(
    '🏠 Welcome Back to Base',
    'You\'re back! You have <strong>' + missing.length + ' work order' +
    (missing.length > 1 ? 's' : '') + '</strong> that still need field notes.<br>' +
    '<span style="font-size:12px;color:#546e7a">Log them now while the details are fresh.</span>',
    '📝 Log Now',
    'I\'ll Do It Later',
    function(confirmed) {
      if (confirmed && typeof checkFieldLogBeforeClockOut === 'function') {
        checkFieldLogBeforeClockOut(function(){});
      }
    }
  );
}

// ── Reusable location notification banner ─────────────────────────────────────
var _locNotifCallback = null;

function showLocNotification(title, body, confirmLabel, dismissLabel, callback) {
  var existing = document.getElementById('loc-notif-banner');
  if (existing) existing.remove();

  _locNotifCallback = callback;

  var el = document.createElement('div');
  el.id = 'loc-notif-banner';
  el.style.cssText =
    'position:fixed;top:0;left:0;right:0;z-index:99990;' +
    'background:#1565c0;color:#fff;padding:14px 16px;' +
    'display:flex;align-items:center;justify-content:space-between;gap:12px;' +
    'box-shadow:0 4px 20px rgba(0,0,0,.3);flex-wrap:wrap';

  el.innerHTML =
    '<div style="flex:1;min-width:0">' +
      '<div style="font-size:14px;font-weight:800;margin-bottom:2px">' + title + '</div>' +
      '<div style="font-size:13px;opacity:.9;line-height:1.4">' + body + '</div>' +
    '</div>' +
    '<div style="display:flex;gap:8px;flex-shrink:0">' +
      '<button id="loc-notif-confirm" ' +
        'style="padding:8px 16px;background:#fff;color:#1565c0;border:none;border-radius:8px;font-size:13px;font-weight:800;cursor:pointer">' +
        confirmLabel + '</button>' +
      '<button id="loc-notif-dismiss" ' +
        'style="padding:8px 12px;background:rgba(255,255,255,.2);color:#fff;border:1px solid rgba(255,255,255,.4);border-radius:8px;font-size:12px;cursor:pointer">' +
        dismissLabel + '</button>' +
    '</div>';

  document.body.appendChild(el);

  // Wire buttons
  el.querySelector('#loc-notif-confirm').addEventListener('click', function() {
    el.remove();
    if (_locNotifCallback) { var cb = _locNotifCallback; _locNotifCallback = null; cb(true); }
  });
  el.querySelector('#loc-notif-dismiss').addEventListener('click', function() {
    el.remove();
    if (_locNotifCallback) { var cb = _locNotifCallback; _locNotifCallback = null; cb(false); }
  });

  // Auto-dismiss after 45 seconds
  setTimeout(function() {
    var banner = document.getElementById('loc-notif-banner');
    if (banner) {
      banner.remove();
      if (_locNotifCallback) { _locNotifCallback = null; }
    }
  }, 45000);

  // Also try browser notification if permission granted
  _tryBrowserNotification(title, body.replace(/<[^>]+>/g, ''));
}

function _tryBrowserNotification(title, body) {
  if (!('Notification' in window)) return;
  if (Notification.permission === 'granted') {
    try {
      new Notification(title, {
        body:  body,
        icon:  '/favicon.ico',
        badge: '/favicon.ico',
        tag:   'probid-location',
        renotify: true
      });
    } catch(e) { /* silent */ }
  } else if (Notification.permission !== 'denied') {
    Notification.requestPermission();
  }
}

// ── Hook into clock state changes ────────────────────────────────────────────
// Call this whenever _clockState.status changes
function onClockStateChange(newStatus) {
  // r605: the "office time on a work order" ends when they leave the office (travel, site, end of day) — a break or lunch keeps it
  if (newStatus!=='office' && newStatus!=='break' && newStatus!=='lunch' && typeof _clockState!=='undefined'){ _clockState.officeJobId=null; _clockState.officeJobName=null; }
  switch(newStatus) {
    case 'traveling':
      _locMonitor.arrivalShown = false;
      _locMonitor.consecutiveNear = 0;
      _locMonitor.consecutiveFar = 0;
      startLocationMonitoring();
      break;
    case 'onsite':
      _locMonitor.departureShown = false;
      _locMonitor.consecutiveFar = 0;
      _locMonitor.consecutiveNear = 0;
      startLocationMonitoring();
      break;
    case 'returning':
      _locMonitor.baseReturnShown = false;
      _locMonitor.consecutiveNear = 0;
      startLocationMonitoring();
      break;
    case 'out':
      stopLocationMonitoring();
      break;
  }
  // r535: the field dashboard's Clock Status card was drawn once and kept saying "Clocked in" after the day ended
  try {
    var _pd=document.getElementById('page-dash');
    if (_pd && _pd.offsetParent!==null && typeof wtRenderTechDashboard==='function') setTimeout(function(){ try { wtRenderTechDashboard(); } catch(e){} }, 0);
  } catch(e){}
}

// ── Settings toggle ───────────────────────────────────────────────────────────
function toggleAutoDetectArrivals() {
  var cb = document.getElementById('s-auto-arrivals');
  if (!DB.settings) DB.settings = {};
  DB.settings.autoDetectArrivals = cb ? cb.checked : !DB.settings.autoDetectArrivals;
  saveDB();
  // GPS step 1: a company setting — saved for everyone like every other setting (was this device only)
  if (typeof _pushSettingsToSupabase==='function') { try { _pushSettingsToSupabase(); } catch(e){} }
  showToast(
    DB.settings.autoDetectArrivals
      ? '✅ Auto arrival detection ON — app will prompt when you arrive at job sites'
      : 'Auto arrival detection OFF',
    'info', 3000
  );
}


// ============================================================
// r453 — CLOCK SAFEGUARDS: "Forgot to clock?" requests + Timesheets → Exceptions
// Requests live in app_collections (collection clockRequests). The database decides who may do what (app_coll_ok +
// fn_collections_guard): the person files their own (always pending) and may cancel it while pending; people with
// "Edit Time Corrections" (time.correct) approve or deny. Bells come from the one engine (trg_notif_clock_request):
// new → clockoffice/created; approved / denied → clock/status to the person. Approve opens the normal manual time entry
// window filled in; saving it marks the request approved. The 8 AM reminder + morning exceptions bell = fn_clock_sweep.
// ============================================================
var CLOCKREQ_KINDS = { 'in':'Forgot to clock in', out:'Forgot to clock out', shift:'Forgot the whole day', geo:'Clock away from the job site' };   // GPS step 3: geo
function _crEsc(v){ return (typeof escHtml==='function') ? escHtml(v==null?'':String(v)) : String(v==null?'':v); }
function _crNameL(n){ return String(n||'').trim().toLowerCase(); }
function _crMine(r){ return !!(_currentUser && r && _crNameL(r.techName) === _crNameL(_currentUser.full_name)); }
function _crCanDecide(){ return typeof hasPermission==='function' && hasPermission('time.correct'); }
function _crCanSeeAll(){ return typeof hasPermission==='function' && (hasPermission('time.correct') || hasPermission('time.viewall')); }
function _crISO(d){ return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); }
function _crDaysAgo(n){ var d=new Date(); d.setDate(d.getDate()-n); return _crISO(d); }
function _crFmtDate(s){ try{ var p=String(s).split('-'); var d=new Date(+p[0],+p[1]-1,+p[2]); return d.toLocaleDateString(undefined,{weekday:'short',month:'short',day:'numeric'}); }catch(e){ return s; } }
function _crFmtT(t){ return (t && typeof _tcFmt12==='function') ? _tcFmt12(t) : (t||''); }
function _crList(){ return (DB.clockRequests||[]).filter(function(r){ return r && r.status !== 'cancelled'; }); }
function _crStatusChip(st){
  var m = { pending:['#fff8e1','#8d6e00','⏳ Waiting for the office'], approved:['#e8f5e9','#1b5e20','✓ Approved'], denied:['#ffebee','#b71c1c','✕ Denied'] }[st] || ['#eceff1','#455a64',st||''];
  return '<span style="background:'+m[0]+';color:'+m[1]+';border-radius:10px;padding:2px 8px;font-size:11px;font-weight:700;white-space:nowrap">'+m[2]+'</span>';
}
function _crTimes(r){
  var a=_crFmtT(r.start), b=_crFmtT(r.end);
  return a && b ? a+' – '+b : (a ? 'started '+a : (b ? 'stopped '+b : ''));
}

// Time Clock card: the button + my requests from the last 14 days
function clockReqMyListHtml(){
  if (!_currentUser) return '';
  var since=_crDaysAgo(14);
  var mine=_crList().filter(function(r){ return _crMine(r) && (r.date||'')>=since; })
    .sort(function(a,b){ return String(b.createdAt||'').localeCompare(String(a.createdAt||'')); }).slice(0,5);
  var can = typeof hasPermission!=='function' || hasPermission('time.clock');
  return '<div id="clockreq-mine" style="grid-column:1/-1;margin-top:10px">'+
    (can ? '<button class="btn btn-outline" onclick="clockReqOpenForm()" style="width:100%">🕘 Forgot to clock? Tell the office</button>' : '')+
    (mine.length ? '<div style="margin-top:8px;display:flex;flex-direction:column;gap:6px">'+mine.map(function(r){
      return '<div data-crid="'+_crEsc(r.id)+'" style="border:1px solid #e0e0e0;border-radius:8px;padding:8px 10px;font-size:13px;color:#37474f;display:flex;justify-content:space-between;gap:8px;align-items:center;flex-wrap:wrap">'+
        '<span><b>'+_crEsc(_crFmtDate(r.date))+'</b> · '+_crEsc(CLOCKREQ_KINDS[r.kind]||r.kind)+(_crTimes(r)?' · '+_crEsc(_crTimes(r)):'')+
        (r.status==='denied'&&r.denyReason?'<br><span style="color:#b71c1c;font-size:12px">'+_crEsc(r.denyReason)+'</span>':'')+'</span>'+
        '<span style="display:flex;gap:6px;align-items:center">'+_crStatusChip(r.status)+
        (r.status==='pending' ? '<button class="btn btn-outline btn-sm" onclick="clockReqCancel(\''+_crEsc(r.id)+'\')">Cancel</button>' : '')+
        (r.kind==='geo' && r.status==='approved' && _geoReqUsable(r) ? '<button class="btn btn-success btn-sm" onclick="geoReqRecord(\''+_crEsc(r.id)+'\')">Record it ('+_crEsc(_crFmtT(r.start))+')</button>' : '')+'</span></div>';
    }).join('')+'</div>' : '')+
  '</div>';
}

function clockReqOpenForm(prefillDate){
  if (!_currentUser){ showToast('Sign in first','error'); return; }
  if (typeof hasPermission==='function' && !hasPermission('time.clock')){ showToast('You don’t use the time clock — ask the office to record your time','error'); return; }
  var id='clockreq-modal', prev=document.getElementById(id); if (prev) prev.remove();
  var days=''; for (var i=0;i<7;i++){ var d=_crDaysAgo(i); days+='<option value="'+d+'"'+((prefillDate?d===prefillDate:i===0)?' selected':'')+'>'+(i===0?'Today — ':i===1?'Yesterday — ':'')+_crEsc(_crFmtDate(d))+'</option>'; }
  var jobs=(typeof _getMyAssignedJobs==='function') ? _getMyAssignedJobs() : [];
  var jobOpts='<option value="">— None / office —</option>'+jobs.map(function(j){ return '<option value="'+_crEsc(j.id)+'">'+_crEsc((typeof _fieldJobLabel==='function'?_fieldJobLabel(j):(j.name||j.id))+(j.customer?' — '+j.customer:''))+'</option>'; }).join('');
  var inp='width:100%;padding:9px 10px;border:1px solid #cfd8dc;border-radius:8px;font-size:15px;box-sizing:border-box';
  var lbl='display:block;font-size:12px;font-weight:700;color:#546e7a;margin:12px 0 4px;text-transform:uppercase;letter-spacing:.4px';
  document.body.insertAdjacentHTML('beforeend',
    '<div class="modal-overlay open" id="'+id+'" style="z-index:100000" data-no-backdrop-close="1"><div class="modal-box" style="max-width:460px">'+
    '<div class="modal-head"><h3>🕘 Forgot to clock?</h3><button class="btn-icon" onclick="document.getElementById(\''+id+'\').remove()" aria-label="Close">&#x2715;</button></div>'+
    '<div class="modal-body">'+
      '<div style="font-size:13px;color:#546e7a;line-height:1.45">Tell the office what was missed. They check it and add the time — you get a bell when it’s done.</div>'+
      '<label style="'+lbl+'">Day</label><select id="cr-date" style="'+inp+'">'+days+'</select>'+
      '<label style="'+lbl+'">What did you miss?</label><select id="cr-kind" style="'+inp+'" onchange="clockReqKindChange()">'+
        '<option value="in">I forgot to clock in</option><option value="out">I forgot to clock out</option><option value="shift">I forgot the whole day</option></select>'+
      '<div style="display:flex;gap:10px"><div style="flex:1"><label style="'+lbl+'" id="cr-start-l">Started at</label><input type="time" id="cr-start" style="'+inp+'"></div>'+
        '<div style="flex:1"><label style="'+lbl+'" id="cr-end-l">Stopped at <span style="text-transform:none;font-weight:400">(if done)</span></label><input type="time" id="cr-end" style="'+inp+'"></div></div>'+
      '<label style="'+lbl+'">Work order <span style="text-transform:none;font-weight:400">(optional)</span></label><select id="cr-wo" style="'+inp+'">'+jobOpts+'</select>'+
      '<label style="'+lbl+'">What happened?</label><input type="text" id="cr-reason" maxlength="200" placeholder="e.g. phone died, forgot to tap Start Day" style="'+inp+'">'+
      '<div style="display:flex;gap:10px;justify-content:flex-end;margin-top:18px"><button class="btn btn-outline" onclick="document.getElementById(\''+id+'\').remove()">Cancel</button>'+
      '<button class="btn btn-primary" id="cr-send" onclick="clockReqSubmit()">Send to the office</button></div>'+
    '</div></div></div>');
  clockReqKindChange();
}
function clockReqKindChange(){
  var k=(document.getElementById('cr-kind')||{}).value||'in', s=document.getElementById('cr-start-l'), e=document.getElementById('cr-end-l');
  if (s) s.innerHTML = 'Started at'+(k==='out'?' <span style="text-transform:none;font-weight:400">(if you know)</span>':'');
  if (e) e.innerHTML = 'Stopped at'+(k==='in'?' <span style="text-transform:none;font-weight:400">(if done)</span>':'');
}
function clockReqSubmit(){
  var g=function(i){ return ((document.getElementById(i)||{}).value||'').trim(); };
  var date=g('cr-date'), kind=g('cr-kind')||'in', start=g('cr-start'), end=g('cr-end'), woId=g('cr-wo'), reason=g('cr-reason');
  if (!date){ showToast('Pick the day','error'); return; }
  if ((kind==='in'||kind==='shift') && !start){ showToast('What time did you start?','error'); return; }
  if ((kind==='out'||kind==='shift') && !end){ showToast('What time did you stop?','error'); return; }
  if (start && end && end<=start){ showToast('The stop time is before the start time','error'); return; }
  if (!reason){ showToast('Say briefly what happened','error'); return; }
  var me=_currentUser.full_name;
  if (typeof _dayEditBlockMsg==='function'){ var blk=_dayEditBlockMsg(me, date); if (blk){ showToast(blk+' — call the office','error',7000); return; } }
  var dup=_crList().find(function(r){ return _crMine(r) && r.date===date && r.kind===kind && r.status==='pending'; });
  if (dup){ showToast('You already sent this one — it’s waiting for the office','warning'); return; }
  var wo = woId ? (DB.workOrders||[]).find(function(w){ return w.id===woId; }) : null;
  if (!DB.clockRequests) DB.clockRequests=[];
  DB.clockRequests.push({
    id:'cr-'+Date.now()+'-'+Math.random().toString(36).slice(2,6),
    techName:me, userId:_currentUser.id||'', date:date, kind:kind, kindLabel:CLOCKREQ_KINDS[kind],
    start:start, end:end, woId:woId||'', woLabel: wo ? ((wo.woNumber||'')+' — '+(wo.customerName||'')) : '',
    reason:reason, status:'pending', createdAt:new Date().toISOString()
  });
  saveDB();
  var m=document.getElementById('clockreq-modal'); if (m) m.remove();
  showToast('Sent — the office will check it ✓','success');
  try{ if (typeof updateClockUI==='function') updateClockUI(); }catch(e){}
  // r504: forgot to clock in TODAY and still not clocked in → start the clock from that time now, so the day has an end later
  // (12/10 and 12/15 requests had a start and nothing after it — the office could not approve them without guessing).
  if (kind==='in' && date===getTodayISO() && _clockState && _clockState.status==='out' && start){
    var _p=start.split(':'), _at=new Date(); _at.setHours(+_p[0], +_p[1], 0, 0);
    if (_at < new Date()){
      showConfirm('Start your clock now from '+_tcFmt12(start)+'? Then tap End Day when you finish — the office still checks the start time.', { title:'Start your day', okLabel:'Start from '+_tcFmt12(start), cancelLabel:'Not now' })
        .then(function(ok){ if (ok) doStartDay(null, _at); });
    }
  }
}
async function clockReqCancel(id){
  var r=(DB.clockRequests||[]).find(function(x){ return x.id===id; });
  if (!r || r.status!=='pending') return;
  if (!(await showConfirm('Cancel this request? The office won’t see it any more.', { title:'Cancel request', okLabel:'Cancel request', cancelLabel:'Keep it' }))) return;
  r=(DB.clockRequests||[]).find(function(x){ return x.id===id; })||r;   // r537: the current copy after the question
  r.status='cancelled'; r.cancelledAt=new Date().toISOString();
  saveDB();
  showToast('Request cancelled','success');
  try{ if (typeof updateClockUI==='function') updateClockUI(); }catch(e){}
  try{ renderClockExceptions(); }catch(e){}
}

// r504 (Joe 12/16: "I answered those" — none saved): approving used to open the Add Time Entry window with only the start
// filled in (a forgot-to-clock-in request has no end time), and nothing was approved until someone typed an end time and
// pressed Save — every approval stopped at that window. Now one step: the end time is worked out from the person's own clock
// when there is one, the window shows both times, and Approve saves the entry, waits for the server, then marks the request.
function _crClockStart(name, date){
  var nl=_crNameL(name), first=null;
  (DB.timeEntries||[]).forEach(function(e){
    if (!e || e.deleted || e.date!==date || _crNameL(e.techName)!==nl || !_isClockEntry(e) || !e.startTime) return;
    if (e.endTime && !(e.startTime < e.endTime)) return;   // a zero-length line doesn't count
    if (!first || e.startTime < first) first=e.startTime;
  });
  return first;
}
// r551: on an out-of-date build the server write is held back but looks like it worked — an office decision must not
// say "approved" when nothing was saved (rule 156). Ask for a refresh first; nothing is changed.
function _crStaleBuildStop(){
  try { if (typeof _writesBlocked==='function' && _writesBlocked()) {
    if (window.__PB_VIEW_AS) { showToast('View As is read-only — nothing is saved in this tab.','info',5000); return true; }   // r620
    showToast('ProBid was updated — refresh (tap the blue bar) before approving or denying, so your decision is saved.','warning',9000);
    return true; } } catch(e){}
  return false;
}
async function clockReqApprove(id){
  if (typeof _crStaleBuildStop==='function' && _crStaleBuildStop()) return false;   // r551
  var r=(DB.clockRequests||[]).find(function(x){ return x.id===id; });
  if (!r || r.status!=='pending'){ showToast('That request was already handled','warning'); return; }
  if (!_crCanDecide()){ showToast('Approving needs "Edit Time Corrections"','error'); return; }
  if (_crMine(r) && !(_currentUser && _currentUser.role==='owner')){ showToast('Someone else approves your own request','error'); return; }
  if (r.kind==='geo') return _geoReqApprove(r);   // GPS step 3: a blocked punch — the person records it at the asked time
  if (r.kind==='out') return _clockReqApproveWindow(r);   // a forgotten clock-out: the person answers it themselves now (r502); the office corrects in the window
  if (typeof _dayEditBlockMsg==='function'){ var b=_dayEditBlockMsg(r.techName, r.date); if (b){ showToast(b,'error',7000); return; } }
  var start=r.start||'', end=r.end||'', cs=_crClockStart(r.techName, r.date), note='';
  if (r.kind==='in' && cs){
    if (start && cs<=start){
      if (!(await showConfirm(r.techName+'’s clock that day already starts at '+_tcFmt12(cs)+' — nothing to add. Mark the request approved?', { title:'Approve request', okLabel:'Approve', cancelLabel:'Cancel' }))) return;
      return _crSetDecision(r, 'approved', '');
    }
    end=cs; note='until their clock-in at '+_tcFmt12(cs);
  }
  var got = await _crApproveDialog(r, start, end, note);
  if (!got){ showToast('Not approved — the request is still waiting','warning'); return; }
  await _crAddEntryAndApprove(r, got.start, got.end);
}
function _crApproveDialog(r, start, end, note){
  return new Promise(function(resolve){
    var old=document.getElementById('cr-approve-modal'); if (old) old.remove();
    var ov=document.createElement('div'); ov.id='cr-approve-modal'; ov.className='modal-overlay open';
    ov.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:100200;display:flex;align-items:center;justify-content:center;padding:16px';
    var inp='flex:1;min-width:110px;padding:8px;border:1px solid #b0bec5;border-radius:8px;font-size:15px';
    ov.innerHTML='<div class="modal-box" style="background:#fff;border-radius:12px;max-width:440px;width:100%;padding:18px 18px 14px;box-shadow:0 8px 30px rgba(0,0,0,.3)">'+
      '<div style="font-size:18px;font-weight:700;margin-bottom:6px">✓ Approve '+escHtml(r.techName)+'’s request</div>'+
      '<div style="font-size:14px;color:#37474f;line-height:1.45;margin-bottom:10px">'+escHtml(CLOCKREQ_KINDS[r.kind]||r.kind)+' on <b>'+escHtml(_crFmtDate(r.date))+'</b> — “'+escHtml(r.reason||'')+'”.<br>This adds the time below to their timesheet.'+(note?' <span style="color:#607d8b">(end = '+escHtml(note)+')</span>':'')+'</div>'+
      '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:6px"><label style="font-size:13px;color:#546e7a">From</label><input type="time" id="cra-start" value="'+escHtml(start)+'" style="'+inp+'"><label style="font-size:13px;color:#546e7a">to</label><input type="time" id="cra-end" value="'+escHtml(end)+'" style="'+inp+'"></div>'+
      (end?'':'<div style="font-size:13px;color:#8d6e00;margin-bottom:4px">They never clocked in that day — enter the time they stopped.</div>')+
      '<div id="cra-err" style="color:#c62828;font-size:13px;min-height:18px;margin-bottom:6px"></div>'+
      '<div style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap"><button type="button" class="btn btn-outline" id="cra-cancel">Cancel</button><button type="button" class="btn btn-success" id="cra-ok">✓ Approve</button></div></div>';
    document.body.appendChild(ov);
    function done(v){ try{ ov.remove(); }catch(e){} resolve(v); }
    ov.querySelector('#cra-cancel').onclick=function(){ done(null); };
    ov.querySelector('#cra-ok').onclick=function(){
      var a=ov.querySelector('#cra-start').value, z=ov.querySelector('#cra-end').value, err=ov.querySelector('#cra-err');
      if (!a || !z){ err.textContent='Both times are needed.'; return; }
      if (z<=a){ err.textContent='The end time is before the start time.'; return; }
      var ov2=(typeof _teOverlap==='function') ? _teOverlap(r.techName, r.date, a, z, '') : null;
      if (ov2){ err.textContent=r.techName+' already has time from '+_tcFmt12(ov2.startTime)+' to '+(ov2.endTime?_tcFmt12(ov2.endTime):'now')+' that day.'; return; }
      done({ start:a, end:z });
    };
  });
}
async function _crAddEntryAndApprove(r, start, end){
  var who=_currentUser?_currentUser.full_name:'Unknown', now=new Date().toISOString();
  var sm=parseInt(start.split(':')[0],10)*60+parseInt(start.split(':')[1],10), em=parseInt(end.split(':')[0],10)*60+parseInt(end.split(':')[1],10);
  var entry={
    id:'te-'+Date.now()+'-'+Math.random().toString(36).slice(2,5), techName:r.techName, date:r.date, entryType:'work',
    startTime:start, endTime:end, totalMins:em-sm, totalHours:Math.round((em-sm)/60*100)/100, isPaid:true,
    woId:r.woId||null, jobId:null, woLabel:r.woLabel||'Office / General',
    notes:'Forgot to clock — '+(r.reason||'')+' (request from '+r.techName+', approved by '+who+')',
    isManual:true, addedBy:who, addedAt:now, auditTrail:[{ action:'created', by:who, at:now, note:'clock request '+r.id }]
  };
  // the server first — a refusal must not leave the request looking approved
  if (typeof _sb!=='undefined' && _sb && typeof _timeEntryToRow==='function'){
    var res=await _sb.from('time_entries').upsert(_timeEntryToRow(entry), {onConflict:'id'}).select('id');
    if (res && res.error){ showToast('Not approved — '+(res.error.message||'the server refused the time'),'error',9000); return false; }
  }
  if (!DB.timeEntries) DB.timeEntries=[];
  DB.timeEntries.push(entry); entry._synced=true;
  if (typeof auditTimeEntry==='function') auditTimeEntry('added', entry.id, r.techName, r.date+' work (clock request approved)');
  if (typeof _rebuildDaySummary==='function') { try{ _rebuildDaySummary(r.techName, r.date); }catch(e){} }
  await _crSetDecision(r, 'approved', entry.id);
  try{ if (typeof loadTimesheets==='function') loadTimesheets(); }catch(e){}
  return true;
}
// One place that decides a request and sends it now (not left for the background save).
async function _crSetDecision(r, status, entryId){
  if (typeof _crStaleBuildStop==='function' && _crStaleBuildStop()) return false;   // r551
  // r537: a download can replace DB.clockRequests while a dialog is open — decide on the copy the page holds now
  var _cur=(DB.clockRequests||[]).find(function(x){ return x && r && x.id===r.id; });
  if (_cur && _cur!==r){ if (r.denyReason!==undefined) _cur.denyReason=r.denyReason; r=_cur; }
  r.status=status; r.decidedBy=_currentUser?_currentUser.full_name:''; r.decidedAt=new Date().toISOString(); if (entryId!=null) r.entryId=entryId;
  saveDB();
  var ok=true;
  if (typeof _sb!=='undefined' && _sb){
    try{
      var res=await _sb.from('app_collections').update({ data:r, updated_at:new Date().toISOString() }).eq('collection','clockRequests').eq('item_id', r.id).select('item_id');
      if (res && res.error){ ok=false; showToast('Saved here but not on the server yet — '+res.error.message,'warning',9000); }
    }catch(e){ ok=false; }
  }
  if (ok) showToast(status==='approved' ? 'Request approved — '+r.techName+' gets a bell' : 'Request '+status,'success');
  try{ renderClockExceptions(true); }catch(e){}
  try{ if (typeof attnRender==='function') attnRender(true); }catch(e){}
  return ok;
}
// The old window path, kept for a forgotten clock-OUT request (start comes from their clock; the office fixes it there)
function _clockReqApproveWindow(r){
  openAddTimeEntry(r.techName, r.date, r.woId||null);
  if (!document.getElementById('modal-time-entry') || !document.getElementById('modal-time-entry').classList.contains('open')) return;   // blocked (permission / sealed day) — toast already shown
  window._crApproving = r.id;
  var set=function(i,v){ var el=document.getElementById(i); if (el && v) el.value=v; };
  set('te-start', r.start); set('te-end', r.end);
  set('te-notes', 'Forgot to clock — '+(r.reason||'')+' (request from '+r.techName+')');
  document.getElementById('te-modal-title').textContent = '+ Add Time Entry — approving '+r.techName+'’s request';
  if (typeof updateTeDuration==='function') updateTeDuration();
}
function _crMarkApproved(entryId){
  var id=window._crApproving; window._crApproving=null;
  if (!id) return;
  var r=(DB.clockRequests||[]).find(function(x){ return x.id===id; });
  if (!r || r.status!=='pending') return;
  r.status='approved'; r.decidedBy=_currentUser?_currentUser.full_name:''; r.decidedAt=new Date().toISOString(); r.entryId=entryId||'';
  saveDB();
  showToast('Request approved — '+r.techName+' gets a bell','success');
  try{ renderClockExceptions(); }catch(e){}
}
async function clockReqDeny(id){
  if (typeof _crStaleBuildStop==='function' && _crStaleBuildStop()) return false;   // r551
  var r=(DB.clockRequests||[]).find(function(x){ return x.id===id; });
  if (!r || r.status!=='pending'){ showToast('That request was already handled','warning'); return; }
  if (!_crCanDecide()){ showToast('Denying needs "Edit Time Corrections"','error'); return; }
  var why = await showPrompt('Deny request', 'Tell '+r.techName+' why (they see this):', { placeholder:'e.g. no work that day — call me', okLabel:'Deny' });
  if (why===null) return;
  why=String(why).trim(); if (!why){ showToast('Give a short reason','error'); return; }
  r.denyReason=why;
  await _crSetDecision(r, 'denied', null);   // r504: sent now, not left for the background save
}

// ============================================================
// GPS step 3 — Block mode never dead-ends: "Ask the office".
// A punch the location check refuses (outside the job site, or no location when the company refuses that) becomes a
// clockRequests item kind 'geo' (same collection, guard, bells and Exceptions row as "Forgot to clock?"). The office
// approves or denies it there. Approved → the person's phone records the punch AT THE ASKED TIME (backdated, note
// "Approved outside geofence by <office>"), through the normal clock path — the clock state lives on the phone, so the
// office never writes someone else's punches. Each approval is used once. GPS step 4: once on ANY device — before the punch
// is recorded the phone marks the request used on the server (usedAt + usedPunchId; the database lets only the person who
// asked set them, once, on their own approved 'geo' request, and never changes them after) and refuses if it already was.
// ============================================================
var GEO_ACTIONS = { start:'start the day', arrive:'clock in on site', leave:'leave the site', 'return':'head back to the office' };
var GEO_FN = { start:'doStartDay', arrive:'doArriveOnSite', leave:'doLeaveOnSite', 'return':'doReturnToOffice' };
var GEO_APPROVAL_HOURS = 4;
function _geoUsedIds(){ try{ return JSON.parse(localStorage.getItem('probid_geoUsed')||'[]'); }catch(e){ return []; } }
function _geoMarkUsed(id){ try{ var a=_geoUsedIds(); if (a.indexOf(id)<0){ a.push(id); localStorage.setItem('probid_geoUsed', JSON.stringify(a.slice(-50))); } }catch(e){} }
function _geoReqUsable(r){
  if (!r || r.kind!=='geo' || r.status!=='approved' || !_crMine(r)) return false;
  if (_geoUsedIds().indexOf(r.id)>=0) return false;
  if (r.usedAt) return false;   // GPS step 4: used on another device (the server copy says so)
  var t = Date.parse(r.decidedAt||r.at||''); return !(t && Date.now()-t > GEO_APPROVAL_HOURS*3600e3);
}
// the approved request for this action on this job, if any (used once)
function _geoApproved(action, jobId){
  return _crList().find(function(r){ return _geoReqUsable(r) && r.action===action && String(r.woId||'')===String(jobId||''); }) || null;
}
// One gate every location-checked punch passes. Returns {go:true, at:Date|null, note:string|null} or {go:false}.
//   geo = checkGeofence(...) result (or {reason:'office_out', distanceFt, radiusFt} for Start Day)
function _geoGate(action, geo, lat, lng, acc, jobId){
  var cfg = geoCfg(), blocked=false, why='';
  if (cfg.mode==='block'){
    if (!lat || !lng){ if (cfg.noLocation==='refuse'){ blocked=true; why='no_location'; } }
    else if (geo && (geoBlocks(geo) || geo.reason==='office_out')){ blocked=true; why='outside'; }
  }
  if (!blocked) return { go:true, at:null, note:null };
  var ok = _geoApproved(action, jobId);
  if (ok){
    _geoMarkUsed(ok.id);
    var at = new Date(ok.at); if (isNaN(at) || at > new Date()) at = null;
    return { go:true, at:at, note:'Approved outside geofence by '+(ok.decidedBy||'the office'), claim:ok };
  }
  window._geoBlockCtx = { action:action, at:new Date().toISOString(), lat:lat||null, lng:lng||null, acc:acc||null,
    distanceFt:(geo&&geo.distanceFt)||null, radiusFt:(geo&&geo.radiusFt)||cfg.radiusFt, jobId:jobId||'', why:why };
  var head = why==='no_location' ? '🔒 Your location is turned off — the company needs it to '+GEO_ACTIONS[action]+'.'
                                 : '🔒 You are <strong>'+((geo&&geo.distanceFt)||'?')+' ft</strong> away ('+((geo&&geo.radiusFt)||cfg.radiusFt)+' ft allowed) — can’t '+GEO_ACTIONS[action]+' from here.';
  showGeoAlert(head+'<br>Move closer and try again, or <button class="btn btn-sm btn-primary" style="margin-top:6px" onclick="geoAskOffice()">Ask the office</button>');
  return { go:false };
}
// GPS step 4 — use an approval once across devices. The gate above found an approval (and marked it used on this phone);
// before the punch is recorded, mark it used ON THE SERVER and refuse when it already was. No signal: the punch is recorded
// (a tech with no signal must not be stuck) and the mark is sent with the next save — the server keeps the FIRST mark,
// so a second phone that also used it with no signal can't hide it (its mark is refused and logged).
async function _geoClaim(r){
  if (!r || !r.id) return { ok:false, why:'missing' };
  var punchId = 'gp-'+Date.now()+'-'+Math.random().toString(36).slice(2,8);
  var usedAt = new Date().toISOString();
  var _cur=(DB.clockRequests||[]).find(function(x){ return x && x.id===r.id; }) || r;
  _cur.usedAt=usedAt; _cur.usedPunchId=punchId; try{ saveDB(); }catch(e){}   // this phone's copy (sent with the normal save if offline)
  if (typeof _sb==='undefined' || !_sb) return { ok:true, offline:true };
  try {
    var got = await _sb.from('app_collections').select('data').eq('collection','clockRequests').eq('item_id', r.id).maybeSingle();
    if (got && got.error) throw got.error;
    var d = got && got.data && got.data.data;
    if (!d) return { ok:false, why:'missing' };
    if (d.usedAt && d.usedPunchId!==punchId) return { ok:false, why:'used', at:d.usedAt };
    if (d.status!=='approved' || d.kind!=='geo') return { ok:false, why:'changed' };
    var nd = Object.assign({}, d, { usedAt:usedAt, usedPunchId:punchId });
    var up = await _sb.from('app_collections').update({ data:nd, updated_at:new Date().toISOString() }).eq('collection','clockRequests').eq('item_id', r.id).select('data');
    if (up && up.error) throw up.error;
    var back = up && up.data && up.data[0] && up.data[0].data;
    if (!back || back.usedPunchId!==punchId) return { ok:false, why:'used', at:back&&back.usedAt };   // another phone got there first (the server kept its mark)
    Object.assign(_cur, back); try{ saveDB(); }catch(e){}
    return { ok:true };
  } catch(e){
    if (/fetch|network|timed out|Load failed|Failed to fetch/i.test(String((e&&e.message)||e||''))) return { ok:true, offline:true };
    return { ok:false, why:'error', msg:String((e&&e.message)||e||'') };
  }
}
async function _geoGateClaimed(gate){
  if (!gate || !gate.go || !gate.claim) return gate;
  var c = await _geoClaim(gate.claim);
  if (c.ok) return gate;
  var msg = c.why==='used' ? 'That approval was already used'+(c.at?' at '+new Date(c.at).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'}):'')+' (on another device) — ask the office again.'
          : c.why==='changed' ? 'The office changed that request — check "Forgot to clock?" or ask again.'
          : c.why==='missing' ? 'That approval isn\'t on the server — ask the office again.'
          : 'Couldn\'t check the approval with the server'+(c.msg?' ('+c.msg+')':'')+' — try again.';
  showGeoAlert('🔒 '+_crEsc(msg));
  showToast(msg,'warning',7000);
  return { go:false };
}
async function geoAskOffice(){
  var c = window._geoBlockCtx; if (!c || !_currentUser){ showToast('Try the clock button again first','warning'); return; }
  var why = await showPrompt('Ask the office', 'Tell the office why you need to '+GEO_ACTIONS[c.action]+' here (they see this):', { placeholder:'e.g. parking is across the street', okLabel:'Send to the office' });
  if (why===null) return;
  why=String(why).trim(); if (!why){ showToast('Say briefly why','error'); return; }
  var d=new Date(c.at), hhmm=String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0');
  var wo = c.jobId ? (DB.workOrders||[]).find(function(w){ return w.id===c.jobId; }) : null;
  if (!DB.clockRequests) DB.clockRequests=[];
  DB.clockRequests.push({
    id:'cr-'+Date.now()+'-'+Math.random().toString(36).slice(2,6), techName:_currentUser.full_name, userId:_currentUser.id||'',
    date:_crISO(d), kind:'geo', kindLabel:CLOCKREQ_KINDS.geo, action:c.action, actionLabel:GEO_ACTIONS[c.action],
    start:hhmm, end:'', at:c.at, lat:c.lat, lng:c.lng, accuracy:c.acc, distanceFt:c.distanceFt, radiusFt:c.radiusFt, geoWhy:c.why,
    woId:c.jobId||'', woLabel: wo ? ((wo.woNumber||wo.num||'')+' — '+(wo.customerName||'')) : (c.jobId==='hotel' ? 'Hotel (out of town)' : (c.jobId==='office'||c.action==='start' ? 'Office' : '')),
    reason:why, status:'pending', createdAt:new Date().toISOString()
  });
  saveDB();
  window._geoBlockCtx=null;
  showGeoAlert('📨 Sent to the office. When they approve it you get a bell — then tap the <b>same button again</b> (it records the time you asked: '+_crEsc(_tcFmt12?_tcFmt12(hhmm):hhmm)+').');
  showToast('Sent — the office will check it ✓','success');
  try{ if (typeof updateClockUI==='function') updateClockUI(); }catch(e){}
}
// the person taps "Record it" after the office approved — runs the same clock button, which finds the approval
// r548 (Story 7): the "📨 Sent to the office…" note stayed on screen after the office said no. Follow the person's newest
// "Ask the office" request: denied → say so with the reason; approved → remind them to tap the same button again.
function _geoReqAlertFollow(){
  var el=document.getElementById('geo-alert'); if (!el || el.style.display==='none' || !/^📨/.test(el.textContent||'')) return;
  var mine=(DB.clockRequests||[]).filter(function(r){ return r && r.kind==='geo' && typeof _crMine==='function' && _crMine(r); })
    .sort(function(a,b){ return String(b.createdAt||'').localeCompare(String(a.createdAt||'')); })[0];
  if (!mine) return;
  if (mine.status==='denied') showGeoAlert('❌ The office said no'+(mine.denyReason ? ': “'+_crEsc(mine.denyReason)+'”' : '')+'. Move closer and try again, or call the office.');
  else if (mine.status==='approved' && !mine.usedAt) showGeoAlert('✅ The office approved it — tap the <b>same button again</b> to record it ('+_crEsc(_tcFmt12?_tcFmt12(mine.start):mine.start)+').');
}
function geoReqRecord(id){
  var r=(DB.clockRequests||[]).find(function(x){ return x.id===id; });
  if (!_geoReqUsable(r)){ showToast('That approval was already used or has expired — ask again','warning'); return; }
  var fn = window[GEO_FN[r.action]];
  // GPS step 4: someone whose pay starts at the job site clocks in / out with the site buttons
  if (typeof clockStartFor==='function' && _currentUser && clockStartFor(_currentUser.full_name)==='site'){
    if (r.action==='arrive') return doSiteClockIn(r.woId);
    if (r.action==='leave') return doSiteClockOut();
  }
  if (typeof fn!=='function'){ showToast('Open the Time Clock and tap the button again','warning'); return; }
  if (r.action==='start') return fn(null);
  return fn();
}
async function _geoReqApprove(r){
  var where = r.geoWhy==='no_location' ? 'with location turned off' : ((r.distanceFt||'?')+' ft from '+(r.woLabel||'the job')+' ('+(r.radiusFt||'?')+' ft allowed)');
  if (!(await showConfirm(r.techName+' wants to '+(r.actionLabel||GEO_ACTIONS[r.action]||'clock')+' at '+_tcFmt12(r.start)+' on '+_crFmtDate(r.date)+', '+where+'.\n\n“'+(r.reason||'')+'”\n\nApprove? Their phone records it at '+_tcFmt12(r.start)+' when they tap the same button again (within '+GEO_APPROVAL_HOURS+' hours).', { title:'Approve clocking away from the site', okLabel:'Approve', cancelLabel:'Cancel' }))) return;
  r=(DB.clockRequests||[]).find(function(x){ return x.id===r.id; })||r;   // r537: the current copy after the question
  return _crSetDecision(r, 'approved', '');
}
function _geoMapLink(lat, lng, label){
  if (lat==null || lng==null || lat==='' || lng==='') return '';
  return ' <a href="https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(lat+','+lng)+'" target="_blank" rel="noopener" style="font-size:12px">'+(label||'map')+'</a>';
}

// GPS step 3 — the server judges every punch (trigger fn_time_event_geo writes geo_result + geo_distance_ft). The office
// reads the flagged ones (outside / weak / no location) for Exceptions (last 7 days) and Payroll (the period). Same fetch
// pattern as the "clock still running" rows (_crFetchRunning). Marked reviewed = app_collections 'geoReviews' (the office
// decides it, the database checks Edit Time Corrections); approving / locking the day also clears it, like a forgotten clock-out.
var GEO_FLAG_LABEL = { outside:'Away from the job site', weak:'Weak location reading', no_location:'No location' };
var _geoFlagsAt = 0;
async function geoFetchFlags(force){
  if (!force && Date.now()-_geoFlagsAt < 60000) return;
  if (typeof _sb==='undefined' || !_sb || !_crCanSeeAll()) return;
  _geoFlagsAt = Date.now();
  try{
    var res = await _sb.from('time_events').select('id,user_name,job_id,job_name,event_type,lat,lng,accuracy,timestamp,note,geo_result,geo_distance_ft,geo_radius_ft,geo_point')
      .in('geo_result',['outside','weak','no_location']).gte('timestamp', new Date(Date.now()-45*86400e3).toISOString())
      .order('timestamp',{ascending:false}).limit(500);
    if (res && !res.error && Array.isArray(res.data)){
      // GPS step 4 (Joe 12/18): + punches at a hotel point the person never used before (the server sets geo_new_base).
      // Asked separately so a database without the column still shows the step-3 rows.
      try{
        var _nb = await _sb.from('time_events').select('id,user_name,job_id,job_name,event_type,lat,lng,accuracy,timestamp,note,geo_result,geo_distance_ft,geo_radius_ft,geo_point,geo_new_base,base_lat,base_lng,base_addr')
          .eq('geo_new_base', true).gte('timestamp', new Date(Date.now()-45*86400e3).toISOString()).order('timestamp',{ascending:false}).limit(200);
        if (_nb && !_nb.error && Array.isArray(_nb.data)){
          var _ids={}; _nb.data.forEach(function(e){ _ids[e.id]=1; });
          res.data = _nb.data.concat(res.data.filter(function(e){ return !_ids[e.id]; }));
        }
      }catch(_e){}
      window._geoFlags = res.data;
      try{ renderClockExceptions(true); }catch(e){}
      try{ var _pe=document.getElementById('ts-payroll-content'); if (_pe && _pe.offsetParent && typeof renderPayrollTab==='function') renderPayrollTab(); }catch(e){}
      try{ if (typeof attnRender==='function') attnRender(true); }catch(e){}
    }
  }catch(e){}
}
function _geoReviewed(evId){ return (DB.geoReviews||[]).some(function(g){ return g && g.eventId===evId; }); }
function _geoDayClosed(name, date){
  var nl=_crNameL(name);
  return (DB.workDays||[]).some(function(w){ return w && w.date===date && _crNameL(w.techName)===nl && (w.approved || w.dayLocked); });
}
function geoEventDate(ev){ try{ return (typeof coDayOf==='function') ? coDayOf(ev.timestamp) : _crISO(new Date(ev.timestamp)); }catch(e){ return String(ev.timestamp||'').slice(0,10); } }
// open flagged punches (not reviewed, day not approved/locked) — for one person and a date range, or everyone
function geoOpenFlags(name, from, to){
  var nl = name ? _crNameL(name) : null;
  return (window._geoFlags||[]).filter(function(ev){
    if (!ev || !(GEO_FLAG_LABEL[ev.geo_result] || ev.geo_new_base)) return false;   // GPS step 4: + a new hotel point
    var d = geoEventDate(ev);
    if (from && d < from) return false; if (to && d > to) return false;
    if (nl && _crNameL(ev.user_name)!==nl) return false;
    if (/^Approved outside geofence by /.test(String(ev.note||''))) return false;
    if (/^UNDO: |^Started by mistake/.test(String(ev.note||''))) return false;   // r603: an Undo punch carries no location on purpose — nothing to review   // r547: the office already approved this punch through "Ask the office" — nothing left to review
    return !_geoReviewed(ev.id) && !_geoDayClosed(ev.user_name, d);
  });
}
var GEO_EVENT_LABEL = { day_start:'Start Day', office_start:'Back at the office', clock_in:'Clocked in', clock_out:'Left the site', return_office:'Left for the office', day_end:'End Day' };
// GPS step 4: the chip label (a new hotel point first — it may also be in range)
function geoFlagLabel(ev){
  if (ev && ev.geo_new_base) return 'New hotel point';
  if (ev && ev.geo_result==='outside') return ev.geo_point==='office' ? 'Away from the office' : ev.geo_point==='hotel' ? 'Away from the hotel point' : 'Away from the job site';   // r547: a Start Day flag said "job site"
  return GEO_FLAG_LABEL[ev && ev.geo_result] || (ev && ev.geo_result) || '';
}
function geoFlagText(ev){
  if (ev && ev.geo_new_base){   // Joe 12/18: the tech sets the hotel point on their phone — the office sees each new one
    var _hx = 'New hotel point — '+(ev.user_name||'')+' · '+(ev.base_addr ? ev.base_addr : 'no address given');
    if (ev.geo_result==='outside') _hx += ' · '+(GEO_EVENT_LABEL[ev.event_type]||ev.event_type)+' '+Number(ev.geo_distance_ft||0).toLocaleString()+' ft from it';
    return _hx;
  }
  var what = GEO_EVENT_LABEL[ev.event_type] || ev.event_type;
  var where = ev.geo_point==='office' ? 'the office' : ev.geo_point==='hotel' ? 'their hotel point (out of town — set on their own phone)' : (ev.job_name || 'the job');   // GPS step 4
  if (ev.geo_result==='outside') return what+' '+Number(ev.geo_distance_ft||0).toLocaleString()+' ft from '+where+(ev.geo_radius_ft?' ('+ev.geo_radius_ft+' ft allowed)':'');
  if (ev.geo_result==='weak') return what+' with a weak location reading (±'+Math.round(ev.accuracy||0)+' m) near '+where;
  return what+' with no location';
}
async function geoMarkReviewed(evId){
  if (!_crCanDecide()){ showToast('Marking reviewed needs "Edit Time Corrections"','error'); return; }
  var ev=(window._geoFlags||[]).find(function(e){ return e.id===evId; }); if (!ev) return;
  if (!DB.geoReviews) DB.geoReviews=[];
  if (_geoReviewed(evId)) return;
  DB.geoReviews.push({ id:'gr-'+evId, eventId:evId, techName:ev.user_name, date:geoEventDate(ev), result:(ev.geo_new_base?'new_hotel':ev.geo_result),
    reviewedBy:_currentUser?_currentUser.full_name:'', reviewedAt:new Date().toISOString() });
  saveDB();
  showToast('Marked reviewed','success');
  try{ renderClockExceptions(true); }catch(e){}
  try{ if (typeof attnRender==='function') attnRender(true); }catch(e){}
}

// Timesheets → ⚠ Exceptions: last 7 days. Office (Edit Time Corrections / View All Timesheets) sees everyone; a tech sees
// their own requests. Missing clock-ins use the same people rule as the server sweep, read from the timesheet lines this
// device holds: anyone with a clock line in the last 14 days, on a scheduled workday that isn't a holiday, with no line,
// no approved time off and no call-out that day.
function _crClockPeople(){
  var since=_crDaysAgo(14), set={};
  (DB.timeEntries||[]).forEach(function(e){ if (e && !e.deleted && (e.date||'')>=since && _isClockEntry(e) && e.techName) set[_crNameL(e.techName)]=e.techName; });
  var _nc=((typeof payrollCfg==='function' && payrollCfg().noClock)||[]).map(_crNameL);   // r506: owners / salaried who don't use the clock
  return Object.keys(set).map(function(k){ return set[k]; }).filter(function(n){
    if (_nc.indexOf(_crNameL(n))>=0) return false;
    var m=(DB.team||[]).find(function(t){ return _crNameL(t.name)===_crNameL(n); });
    return !m || m.active!==false;
  });
}
function _crOffThatDay(name, date){
  var nl=_crNameL(name);
  if ((DB.timeOffRequests||[]).some(function(t){ return t && !t.deleted && t.status==='approved' && _crNameL(t.techName)===nl && date>=(t.startDate||'') && date<=(t.endDate||t.startDate||''); })) return true;
  var prev=(function(){ var p=date.split('-'); var d=new Date(+p[0],+p[1]-1,+p[2]-1); return _crISO(d); })();
  return (DB.absences||[]).some(function(a){
    if (!a || _crNameL(a.techName)!==nl) return false;
    if (a.date===date) return true;
    if (a.duration==='today_tomorrow' && a.date===prev) return true;
    if ((a.duration==='unsure'||a.duration==='multiple') && a.date<=date && a.date>=_crDaysAgo(7)) return true;
    return false;
  });
}
function clockExceptionsList(){
  var out=[], cfg=(typeof payrollCfg==='function')?payrollCfg():{workdays:[1,2,3,4,5]};
  var wd=(cfg.workdays&&cfg.workdays.length)?cfg.workdays:[1,2,3,4,5];
  var all=_crCanSeeAll();
  _crList().filter(function(r){ return r.status==='pending' && (all || _crMine(r)); })
    .forEach(function(r){ out.push({ kind:'request', name:r.techName, date:r.date, req:r }); });
  if (!all) return out;
  var people=_crClockPeople();
  for (var i=1;i<=7;i++){
    var d=_crDaysAgo(i), p=d.split('-'), dow=new Date(+p[0],+p[1]-1,+p[2]).getDay();
    if (wd.indexOf(dow)<0) continue;
    if (typeof isCompanyHoliday==='function' && isCompanyHoliday(d)) continue;
    people.forEach(function(n){
      var nl=_crNameL(n);
      var has=(DB.timeEntries||[]).some(function(e){ return e && !e.deleted && e.date===d && _crNameL(e.techName)===nl; }) ||
              (DB.workDays||[]).some(function(w){ return w && w.date===d && _crNameL(w.techName)===nl && !w.timeOffRequestId && String(w.id||'').indexOf('wd-toff-')!==0; });   // r509: the link isn't stored in the cloud — the id prefix is   // r508: a time-off day record isn't worked time (approved time off is checked by _crOffThatDay; a cancelled one must bring the row back)
      if (has || _crOffThatDay(n, d)) return;
      if (_crList().some(function(r){ return r.date===d && _crNameL(r.techName)===nl && r.status==='pending'; })) return;   // already listed as a request
      out.push({ kind:'missing', name:n, date:d });
    });
  }
  var since=_crDaysAgo(7);
  (DB.workDays||[]).forEach(function(w){ if (w && w.autoStopped && (w.date||'')>=since) out.push({ kind:'autostop', name:w.techName, date:w.date, wd:w }); });
  // r502: a forgotten clock-out the person ended later at a time they gave — the office checks it (until the day is approved)
  var _foSeen={};
  (DB.workDays||[]).slice().sort(function(a,b){ return String(a.date||'').localeCompare(String(b.date||'')); }).forEach(function(w){
    if (!w || !w.forgotOut || w.approved || w.dayLocked) return;   // r535: until approved/locked — no 14-day cut-off (a 16-day-old forgotten day never showed)
    var k=_crNameL(w.techName)+'|'+(w.forgotOut.endAt||''); if (_foSeen[k]) return; _foSeen[k]=1;   // one row per forgotten day (an overnight one writes a record per calendar day)
    out.push({ kind:'forgot', name:w.techName, date:w.date, wd:w });
  });
  (window._crRunning||[]).forEach(function(s){ out.push({ kind:'running', name:s.user_name, date:String(s.clock_in_at||'').slice(0,10), at:s.clock_in_at }); });
  // GPS step 3: punches the server judged away from the site / weak / no location (last 7 days, not reviewed, day not approved)
  if (typeof geoOpenFlags==='function') geoOpenFlags(null, _crDaysAgo(7), null).forEach(function(ev){ out.push({ kind:'geo', name:ev.user_name, date:geoEventDate(ev), ev:ev }); });
  return out;
}
var _crRunningAt=0;
async function _crFetchRunning(){
  if (Date.now()-_crRunningAt < 60000 || typeof _sb==='undefined' || !_sb || !_crCanSeeAll()) return;
  _crRunningAt=Date.now();
  try{
    var res=await _sb.from('clock_sessions').select('user_name,clock_in_at').is('clock_out_at',null)
      .lt('clock_in_at', new Date(Date.now()-14*3600e3).toISOString()).gte('clock_in_at', new Date(Date.now()-7*86400e3).toISOString());
    if (res && !res.error && Array.isArray(res.data)){ window._crRunning=res.data; renderClockExceptions(true); }
  }catch(e){}
}
function renderClockExceptions(noFetch){
  var host=document.getElementById('ts-exceptions'); if (!host) return;
  var list=clockExceptionsList(), decide=_crCanDecide();
  var badge=document.getElementById('ts-exc-badge');
  if (badge) badge.innerHTML = list.length ? ' <span style="background:#c62828;color:#fff;border-radius:9px;padding:0 6px;font-size:11px">'+list.length+'</span>' : '';
  var order={request:0,forgot:1,geo:2,missing:3,running:4,autostop:5};
  list.sort(function(a,b){ return (order[a.kind]-order[b.kind]) || String(b.date).localeCompare(String(a.date)) || String(a.name).localeCompare(String(b.name)); });
  var row=function(x){
    var issue='', action='';
    if (x.kind==='request'){
      var r=x.req;
      issue='<span class="ts-flag-chip" style="background:#fff8e1;color:#8d6e00">🕘 '+_crEsc(CLOCKREQ_KINDS[r.kind]||r.kind)+'</span> '+_crEsc(_crTimes(r))+
        (r.woLabel?'<br><span style="font-size:12px;color:#607d8b">'+_crEsc(r.woLabel)+'</span>':'')+
        (r.kind==='geo'?'<br><span style="font-size:12px;color:#455a64">📍 Wants to '+_crEsc(r.actionLabel||'')+' — '+(r.geoWhy==='no_location'?'location turned off':_crEsc(String(r.distanceFt||'?'))+' ft away ('+_crEsc(String(r.radiusFt||'?'))+' ft allowed)')+'</span>'+_geoMapLink(r.lat,r.lng,'where they were'):'')+
        '<br><span style="font-size:12px;color:#455a64">“'+_crEsc(r.reason||'')+'”</span>';
      action = (decide && (!_crMine(r) || (_currentUser&&_currentUser.role==='owner')))
        ? '<button class="btn btn-success btn-sm" onclick="clockReqApprove(\''+_crEsc(r.id)+'\')">✓ Approve…</button> <button class="btn btn-outline btn-sm" onclick="clockReqDeny(\''+_crEsc(r.id)+'\')">Deny</button>'
        : (_crMine(r) ? '<button class="btn btn-outline btn-sm" onclick="clockReqCancel(\''+_crEsc(r.id)+'\')">Cancel</button>' : '<span style="font-size:11px;color:#90a4ae">Needs "Edit Time Corrections"</span>');
    } else if (x.kind==='missing'){
      issue='<span class="ts-flag-chip">⛔ No clock-in</span>';
      var _qn=_crEsc(String(x.name).replace(/'/g,"\\'"));
      action = ((typeof hasPermission!=='function'||hasPermission('time.clockteam')) ? '<button class="btn btn-outline btn-sm" onclick="openAddTimeEntry(\''+_qn+'\',\''+x.date+'\')">+ Add time</button> ' : '')+
               ((typeof hasPermission!=='function'||hasPermission('leave.approve')) ? '<button class="btn btn-outline btn-sm" onclick="crMarkOff(\''+_qn+'\',\''+x.date+'\')">Mark as off…</button>' : '');   // r506
    } else if (x.kind==='geo'){
      var _ev=x.ev;
      issue='<span class="ts-flag-chip" style="background:#e3f2fd;color:#0d47a1">'+(_ev.geo_new_base?'🏨 ':'📍 ')+_crEsc(geoFlagLabel(_ev))+'</span> '+_crEsc(geoFlagText(_ev))+
        '<br><span style="font-size:12px;color:#607d8b">'+_crEsc(new Date(_ev.timestamp).toLocaleString(undefined,{weekday:'short',hour:'numeric',minute:'2-digit'}))+'</span>'+
        (_ev.geo_new_base ? _geoMapLink(_ev.base_lat,_ev.base_lng,'the hotel point')+' ·' : '')+_geoMapLink(_ev.lat,_ev.lng,'where they were');   // GPS step 4
      action = decide ? '<button class="btn btn-outline btn-sm" onclick="geoMarkReviewed(\''+_crEsc(_ev.id)+'\')">✓ Reviewed</button> <span style="font-size:11px;color:#607d8b">Approving the day in Payroll clears it too</span>' : '';
    } else if (x.kind==='running'){
      issue='<span class="ts-flag-chip" style="background:#fff3e0;color:#e65100">⏱ Clock still running</span> since '+_crEsc(new Date(x.at).toLocaleString(undefined,{weekday:'short',hour:'numeric',minute:'2-digit'}));
      action='<span style="font-size:11px;color:#607d8b">Ask them to End Day</span>';
    } else if (x.kind==='forgot'){
      var _fo=x.wd.forgotOut||{};
      issue='<span class="ts-flag-chip" style="background:#fff8e1;color:#8d6e00">🕘 Forgot to clock out</span> — said they left at '+_crEsc(_fo.endAt?new Date(_fo.endAt).toLocaleString(undefined,{weekday:'short',hour:'numeric',minute:'2-digit'}):'?')+
        '<br><span style="font-size:12px;color:#607d8b">'+_crEsc(formatMinutes(x.wd.totalPaidMins||0))+' paid · told '+_crEsc(_fo.givenAt?new Date(_fo.givenAt).toLocaleString(undefined,{weekday:'short',hour:'numeric',minute:'2-digit'}):'')+'</span>';
      action = (typeof openTimeCorrectionModal==='function' && decide && x.wd.id) ? '<button class="btn btn-outline btn-sm" onclick="openTimeCorrectionModal(\''+_crEsc(x.wd.id)+'\')">✏ Correct</button> <span style="font-size:11px;color:#607d8b">Approving the day in Payroll clears it</span>' : '';
    } else {
      issue='<span class="ts-flag-chip" style="background:#fce4ec;color:#ad1457">⚠ Auto-stopped (clock ran too long)</span>';
      action = (typeof openTimeCorrectionModal==='function' && decide && x.wd && x.wd.id) ? '<button class="btn btn-outline btn-sm" onclick="openTimeCorrectionModal(\''+_crEsc(x.wd.id)+'\')">✏ Correct</button>' : '';
    }
    return '<tr><td style="font-weight:700">'+_crEsc(x.name||'')+'</td><td style="white-space:nowrap">'+_crEsc(_crFmtDate(x.date))+'</td><td>'+issue+'</td><td>'+action+'</td></tr>';
  };
  host.innerHTML='<div class="card-title">🕘 Clock exceptions <span style="font-weight:400;font-size:12px;color:#78909c">last 7 days</span></div>'+
    (list.length
      ? '<table style="margin-bottom:18px"><thead><tr><th>Person</th><th>Date</th><th>What</th><th>Action</th></tr></thead><tbody>'+list.map(row).join('')+'</tbody></table>'
      : '<div style="color:#90a4ae;padding:12px 0 18px">Nothing to fix — everyone’s clock looks right.</div>');
  if (!noFetch) _crFetchRunning();
  if (!noFetch && typeof geoFetchFlags==='function') geoFetchFlags();   // GPS step 3
}
// r506 — "No clock-in" with no time that should be there (Joe 12/16): sick, didn't work, not scheduled, or PTO / vacation.
// Every choice is an office-entered time-off record approved through the ONE time-off path (resolveTimeOff): balance and
// advance checks, duplicate refusal, the paid/unpaid day records payroll reads, the person's bell, and Cancel time off as undo.
var CR_OFF_REASONS = [
  { key:'pto',      type:'pto',      label:'PTO — paid from their PTO balance' },
  { key:'vacation', type:'vacation', label:'Vacation — paid from their vacation balance' },
  { key:'sick',     type:'unpaid',   label:'Sick — unpaid',                 reason:'Sick (unpaid)' },
  { key:'off',      type:'unpaid',   label:'Didn’t work — unpaid',          reason:'Did not work (unpaid)' },
  { key:'nosched',  type:'unpaid',   label:'Not scheduled that day — no pay', reason:'Not scheduled' }
];
function _crMarkOffDialog(name, date){
  return new Promise(function(resolve){
    var old=document.getElementById('cr-off-modal'); if (old) old.remove();
    var cfg=(typeof payrollCfg==='function')?payrollCfg():{dayHours:8,minLeaveHours:2};
    var ov=document.createElement('div'); ov.id='cr-off-modal'; ov.className='modal-overlay open';
    ov.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:100200;display:flex;align-items:center;justify-content:center;padding:16px';
    var inp='padding:8px;border:1px solid #b0bec5;border-radius:8px;font-size:15px';
    ov.innerHTML='<div class="modal-box" style="background:#fff;border-radius:12px;max-width:460px;width:100%;padding:18px 18px 14px;box-shadow:0 8px 30px rgba(0,0,0,.3)">'+
      '<div style="font-size:18px;font-weight:700;margin-bottom:6px">Mark '+escHtml(name)+' as off</div>'+
      '<div style="font-size:14px;color:#37474f;margin-bottom:10px">No time on <b>'+escHtml(_crFmtDate(date))+'</b>. Why?</div>'+
      CR_OFF_REASONS.map(function(o,i){ return '<label style="display:flex;gap:10px;align-items:center;justify-content:flex-start;text-align:left;font-size:15px;padding:5px 0;width:100%;cursor:pointer"><input type="radio" name="cro-why" value="'+o.key+'"'+(i===0?' checked':'')+' style="width:18px;height:18px;min-width:18px;flex:0 0 18px;margin:0"><span style="flex:1">'+escHtml(o.label)+'</span></label>'; }).join('')+
      '<div id="cro-paid" style="display:flex;gap:8px;align-items:center;margin:8px 0 2px;flex-wrap:wrap"><label style="font-size:13px;color:#546e7a">Hours</label><input type="number" id="cro-hours" min="0.25" step="0.25" value="'+(cfg.dayHours||8)+'" style="'+inp+';width:90px"><span style="font-size:12px;color:#78909c">for the whole stretch — blank = a full day each</span></div>'+
      '<div style="display:flex;gap:8px;align-items:center;margin:8px 0 2px;flex-wrap:wrap"><label style="font-size:13px;color:#546e7a">Through</label><input type="date" id="cro-end" value="'+escHtml(date)+'" min="'+escHtml(date)+'" style="'+inp+'"><span style="font-size:12px;color:#78909c">change it if they were out more than one day</span></div>'+
      '<input id="cro-note" placeholder="Note (optional)" style="'+inp+';width:100%;box-sizing:border-box;margin-top:8px">'+
      '<div id="cro-err" style="color:#c62828;font-size:13px;min-height:18px;margin:6px 0"></div>'+
      '<div style="display:flex;gap:8px;justify-content:flex-end"><button type="button" class="btn btn-outline" id="cro-cancel">Cancel</button><button type="button" class="btn btn-primary" id="cro-ok">Save</button></div></div>';
    document.body.appendChild(ov);
    function pick(){ var c=ov.querySelector('input[name="cro-why"]:checked'); return CR_OFF_REASONS.find(function(o){ return o.key===(c&&c.value); })||CR_OFF_REASONS[0]; }
    function sync(){ ov.querySelector('#cro-paid').style.display = pick().type==='unpaid' ? 'none' : 'flex'; }
    Array.prototype.forEach.call(ov.querySelectorAll('input[name="cro-why"]'), function(r){ r.onchange=sync; });
    ov.querySelector('#cro-end').onchange=function(){ if (this.value && this.value!==date) ov.querySelector('#cro-hours').value=''; };   // several days → full days each unless they type a total
    function done(v){ try{ ov.remove(); }catch(e){} resolve(v); }
    ov.querySelector('#cro-cancel').onclick=function(){ done(null); };
    ov.querySelector('#cro-ok').onclick=function(){
      var o=pick(), end=ov.querySelector('#cro-end').value||date, hv=String(ov.querySelector('#cro-hours').value||'').trim(), err=ov.querySelector('#cro-err');
      if (end<date){ err.textContent='“Through” is before '+_crFmtDate(date)+'.'; return; }
      var hours=null;
      if (o.type!=='unpaid' && hv!==''){ hours=parseFloat(hv); var mn=(cfg.minLeaveHours!=null?cfg.minLeaveHours:2);
        if (isNaN(hours) || hours<mn){ err.textContent='At least '+mn+' hours (or leave Hours blank for full days).'; return; } }
      done({ opt:o, end:end, hours:hours, note:String(ov.querySelector('#cro-note').value||'').trim() });
    };
    sync();
  });
}
async function crMarkOff(name, date){
  if (typeof hasPermission==='function' && !hasPermission('leave.approve')) { showToast('You need "Approve Time Off" to mark someone as off','error'); return; }
  var tm=(DB.team||[]).find(function(m){ return m && _crNameL(m.name)===_crNameL(name); }); if (tm) name=tm.name;
  var pick=await _crMarkOffDialog(name, date); if (!pick) return;
  var end=pick.end;
  // anything already asked for or approved on these days is handled on the Time Off tab, not doubled here
  var dup=(typeof _torOverlaps==='function') ? _torOverlaps({ id:'', techName:name, startDate:date, endDate:end }, ['pending','approved']) : [];
  if (dup.length){ showToast(name+' already has '+dup.map(function(x){ return _torSpan(x); }).join(', ')+' — approve, change or cancel it on the Time Off tab.','error',9000); return; }
  var who=_currentUser?_currentUser.full_name:'Office';
  var tor={ id:'tor-'+Date.now(), techName:name, type:pick.opt.type, startDate:date, endDate:end, hours:pick.hours,
            note:(pick.opt.reason||pick.opt.label.split(' — ')[0])+(pick.note?' — '+pick.note:'')+' (entered from Exceptions by '+who+')',
            status:'pending', submittedAt:getTodayISO(), offReason:pick.opt.reason||'' };
  if (!DB.timeOffRequests) DB.timeOffRequests=[];
  DB.timeOffRequests.push(tor);
  var res=null;
  try { res=await resolveTimeOff(tor.id, 'approved'); } catch(e){ res=null; }
  var cur=(DB.timeOffRequests||[]).find(function(x){ return x.id===tor.id; })||tor;
  function undo(why){
    DB.timeOffRequests=(DB.timeOffRequests||[]).filter(function(x){ return x.id!==tor.id; });
    (DB.workDays||[]).forEach(function(d){ if (d && (d.timeOffRequestId===tor.id || String(d.id||'').indexOf('wd-toff-'+tor.id+'-')===0) && (d.totalPaidMins||0)>0){
      if (!Array.isArray(d.corrections)) d.corrections=[];
      d.corrections.push({ correctedAt:new Date().toISOString(), correctedBy:who, reason:why, original:{ totalPaidMins:d.totalPaidMins, dayType:d.dayType } });
      d.totalPaidMins=0; d.approved=false; d.corrected=true; if (typeof _pushWorkDayToCloud==='function') _pushWorkDayToCloud(d); } });
    saveDB();
  }
  if (!res || cur.status!=='approved'){ undo('Mark as off cancelled'); renderClockExceptions(true); if (!(res&&res.blocked)) showToast('Not saved — '+name+' is still listed','info',6000); return; }
  var rr=res.push ? await res.push : null;
  if (rr && rr.error){ undo('Mark as off refused by the server: '+(rr.error.message||'')); renderClockExceptions(true);
    showToast('Not saved — '+(rr.error.message||'the server refused it'),'error',9000); return; }
  if (typeof auditLog==='function') auditLog('marked_off','time_off',tor.id,{ tech:name, from:date, to:end, why:pick.opt.key, by:who });
  renderClockExceptions(true);
  showToast(name+' — '+_crFmtDate(date)+(end!==date?' to '+_crFmtDate(end):'')+' marked '+(pick.opt.reason||pick.opt.label.split(' — ')[0])+(cur.paidHours?' · '+cur.paidHours+' h paid':''),'success',6000);
}
window.crMarkOff=crMarkOff;
// Bell taps (worktracking.js _notifModuleMap): clock → Time Clock (scroll to my requests); clockoffice → Timesheets → Exceptions
function clockReqOpenFromNotif(id){ setTimeout(function(){ var el=document.getElementById('clockreq-mine'); if (el && el.scrollIntoView) el.scrollIntoView({behavior:'smooth',block:'center'}); }, 250); }
function clockExcOpenFromNotif(id){ try{ switchTsTab('flags'); }catch(e){} }
window.clockReqOpenForm=clockReqOpenForm; window.clockReqKindChange=clockReqKindChange; window.clockReqSubmit=clockReqSubmit;
window.clockReqCancel=clockReqCancel; window.clockReqApprove=clockReqApprove; window.clockReqDeny=clockReqDeny;
window.renderClockExceptions=renderClockExceptions; window.clockReqOpenFromNotif=clockReqOpenFromNotif; window.clockExcOpenFromNotif=clockExcOpenFromNotif;
