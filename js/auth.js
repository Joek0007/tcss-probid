
// Safety stubs — functions that may not be defined in all builds
if (typeof seedDemoData === 'undefined')          window.seedDemoData          = function(){};
if (typeof seedCatalogAndTemplates === 'undefined') window.seedCatalogAndTemplates = function(){};

function init() {
  loadDB();
  seedCatalogAndTemplates();
  seedDemoData();
  saveDB();
  equipmentRows = [];
  renderEquipRows();
  updatePermitStatus();
  initPricingModeToggle();  // Wire up the segmented toggle for margin/markup
  clearQQ(true);
  initQQStage3Watchers();
  wrapQQStage3Mutations();
  // Cross-tab safety: when another tab writes the DB to localStorage, reload our
  // in-memory copy so this tab never pushes a stale snapshot — which would resurrect
  // records that the other tab just deleted. Guarded against running mid-sync/push.
  if (!window._crossTabGuard) {
    window._crossTabGuard = true;
    window.addEventListener('storage', function(e){
      if (!e || e.key !== DB_KEY) return;
      if (window._syncInProgress || _pushInProgress) return;
      // Don't clobber an unsaved edit in THIS tab: skip the reload while the user is
      // typing or has unsaved Quick Quote changes. The next pull reconciles anyway.
      var ae = document.activeElement;
      if (ae && (/^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName) || ae.isContentEditable)) return;
      if (typeof _qqDirty !== 'undefined' && _qqDirty) return;
      // r678: company settings come from the SERVER, never from a neighbouring tab. Another tab may hold a days-old copy
      // (an old build, never refreshed); adopting it made this tab push those old values as its own changes — how 12/22
      // erased most of the payroll policy, the office point and No Margin in small saves. Keep this tab's settings when
      // it has downloaded them this session (it has a baseline); records still reload from the other tab as before.
      var _keepSet = null;
      try { if (window.__settingsBaseline) _keepSet = { s: DB.settings, w: DB.woSettings, m: DB.msSettings }; } catch(err){}
      try { loadDB(); } catch(err){}
      if (_keepSet) { try { DB.settings = _keepSet.s; DB.woSettings = _keepSet.w; DB.msSettings = _keepSet.m; } catch(err){} }
      try {
        if (typeof renderDash === 'function') renderDash();
        if (typeof renderQuotes === 'function') renderQuotes();
        if (typeof renderWorkOrders === 'function') renderWorkOrders();
      } catch(err){}
    });
  }
  if (qqHasRecoverableDraft()) { try { showConfirm('Recover the last unsaved Quick Quote draft from this browser?', { title:'Recover draft', okLabel:'Recover' }).then(function(ok){ try { if (ok) restoreQQDraft(); else clearQQDraft(); } catch(e){} }); } catch(e){} }   // r370: in-app
  updateQQStage3UI();
  renderTplLibrary();
  renderDash();
  // Backup safety net: once-a-day local snapshot + refresh the Settings backup panel.
  try { if (typeof _saveDailySnapshot === 'function') _saveDailySnapshot(); } catch(e){}
  try { if (typeof updateBackupInfo === 'function') updateBackupInfo(); } catch(e){}
  loadMarginFloors();
  loadLogoOnStartup();
  initLogoUpload();
  const cb = document.getElementById('company-badge');
  if (cb) cb.textContent = (DB.settings.cname || '').substring(0,12);
  try { if (typeof coHeaderApply === 'function') coHeaderApply(); } catch(e){}   // r454

  // Check mobile mode on load and resize
  checkMobileMode();
  window.addEventListener('resize', checkMobileMode);

  // Capture a magic-link / recovery ARRIVAL synchronously, BEFORE Supabase's
  // detectSessionInUrl consumes and strips the URL hash. Without this the
  // mandatory set-password gate never fires on the invite flow: the client
  // auto-establishes the session and the app loads straight in, bypassing the
  // manual-login path the gate used to hang off of.
  try {
    var _arrHash = String(window.location.hash || '');
    var _arrSearch = String(window.location.search || '');   // PKCE invite/recovery links land as ?code=… in the query, not the hash
    window.__pbAuthArrival  = /access_token=|refresh_token=|type=recovery|type=magiclink|type=invite|type=signup/.test(_arrHash) || /[?&]code=[^&]/.test(_arrSearch);
    window.__pbAuthRecovery = /type=recovery/.test(_arrHash);
  } catch(e) { window.__pbAuthArrival = false; window.__pbAuthRecovery = false; }

  // Initialize Supabase and check session
  if (initSupabase()) {
    // file:// protocol can't handle Supabase auth redirects
    // Always show login screen and let user sign in manually
    var isLocalFile = window.location.protocol === 'file:';
    if (isLocalFile) {
      // Still try to restore session from localStorage
      _sb.auth.getSession().then(function(result) {
        if (result.data && result.data.session) {
          if (window.__pbAuthArrival && !window.__pbArrivalHandled) { window.__pbArrivalHandled = true; _handleAuthRedirect(); }
          else { loadCurrentUserProfile().then(function(){ if (typeof window._hideBootSplash==='function') window._hideBootSplash(); syncAllFromCloud(); restoreClockSession(); }); }
        } else {
          showAuthModal();
        }
      }).catch(function(){ showAuthModal(); });
    } else {
      _bootMark('session-check');
      // r513: never wait forever on the sign-in check (Dawn 12/17: weak LTE hung here — an expired token is refreshed
      // over the network first). After 6 s go on with the session stored on this device; the real check keeps running.
      _pbSessionTimed(6000).then(function(result) {
        if (window.__pbStartupRan) return; window.__pbStartupRan = true;
        _bootMark('session-' + (result.data && result.data.session ? (result.fromDevice ? 'device' : 'yes') : 'none'));
        if (result.data && result.data.session) {
          if (window.__pbAuthArrival && !window.__pbArrivalHandled) { window.__pbArrivalHandled = true; _handleAuthRedirect(); }
          else { loadCurrentUserProfile().then(function(){ if (typeof window._hideBootSplash==='function') window._hideBootSplash(); syncAllFromCloud(); restoreClockSession(); }); }
        } else {
          showAuthModal();
        }
      });
    }
    _sb.auth.onAuthStateChange(function(event, session) {
      if (event === 'SIGNED_OUT') {
        _currentUser = null;
        showAuthModal();
      }
      if (event === 'SIGNED_IN') {
        hideAuthModal();
        // Magic-link / recovery arrival: route through the redirect handler so the
        // mandatory set-password gate can fire before the app loads.
        if (window.__pbAuthArrival && !window.__pbArrivalHandled) {
          window.__pbArrivalHandled = true;
          _handleAuthRedirect();
        }
        // Guard: skip if getSession() already kicked off a sync (avoids double-push race on line items)
        else if (!_currentUser && !window._syncInProgress) {
          loadCurrentUserProfile().then(function() {
            showToast('Welcome back, ' + (_currentUser ? _currentUser.full_name.split(' ')[0] : '') + '!', 'success');
            syncAllFromCloud();
          });
        }
      }
      // Supabase fires a dedicated event for recovery links — treat it as an arrival too.
      if (event === 'PASSWORD_RECOVERY') {
        window.__pbAuthArrival = true; window.__pbAuthRecovery = true;
        if (!window.__pbArrivalHandled) { window.__pbArrivalHandled = true; hideAuthModal(); _handleAuthRedirect(); }
      }
      // TOKEN_REFRESHED — update session silently, no re-sync
      if (event === 'TOKEN_REFRESHED') {
        hideAuthModal();
      }
    });
  } else {
    showToast('Running in offline mode', 'warning', 3000);
  }
}

// =============================================
// V9: SUPABASE CLOUD LAYER
// =============================================

// ── BACKEND SELECTION (production vs. staging) ───────────────────────────────
// One codebase, two backends. PRODUCTION is the default and only switches to the
// throwaway STAGING project when the app is knowingly served as staging — so a
// normal deploy can NEVER accidentally talk to staging, and staging can never
// talk to production. "Knowingly staging" means any of:
//   • the host or path contains "staging" (e.g. a tcss-probid-staging deploy), or
//   • the URL carries ?env=staging  (sticky: remembered in localStorage), or
//   • localStorage probid_env === 'staging'.
// A ?env=prod (or probid_env='prod') forces production back. Publishable keys only
// (safe in client code) — never a service-role key or a DB connection string.
var _PROBID_BACKENDS = {
  prod:    { url:'https://jzvoksidbelxibzbizvi.supabase.co', key:'sb_publishable_4qYpNQoz_RXU29p_pkuI-A_H5-rOXDL' },
  staging: { url:'https://dkqucgditvcthjgreeqd.supabase.co', key:'sb_publishable_qNv4OK5e7SXNyTFxEWardA_apfE_5mm' }
};
// r334: the choice is remembered PER TAB (sessionStorage), never for the whole browser. Prod and staging share one
// GitHub Pages origin, so the old localStorage 'probid_env' leaked: opening staging in one tab made every other ProBid
// tab in that browser load as staging on its next reload (Joe 2026-12-03: his prod tab came back as staging after the
// update bar, showed staging's PIN lock, and he had to sign in again).
function _probidEnvResolve(q, tabStored, hostpath){
  q = String(q||'').toLowerCase(); tabStored = String(tabStored||'').toLowerCase(); hostpath = String(hostpath||'').toLowerCase();
  if (q==='staging' || q==='prod') return q;                 // explicit in the address always wins
  if (tabStored==='staging' || tabStored==='prod') return tabStored;   // this tab's earlier choice (reloads, update bar)
  if (hostpath.indexOf('staging')>=0) return 'staging';      // a separate staging deploy
  return 'prod';                                             // default: the live system
}
function _probidEnv(){
  var env = 'prod';
  try {
    var q = (new URLSearchParams(location.search||'').get('env')||'').toLowerCase();
    var tabStored = ''; try { tabStored = sessionStorage.getItem('probid_env')||''; } catch(e){}
    env = _probidEnvResolve(q, tabStored, (location.hostname||'')+(location.pathname||''));
    try { sessionStorage.setItem('probid_env', env); } catch(e){}
    try { localStorage.removeItem('probid_env'); } catch(e){}   // the old browser-wide copy is what leaked
  } catch(e){}
  return env;
}
var PROBID_ENV   = _probidEnv();
var SUPABASE_URL = _PROBID_BACKENDS[PROBID_ENV].url;
var SUPABASE_KEY = _PROBID_BACKENDS[PROBID_ENV].key;

// Make staging unmistakable: a fixed amber bar so no one ever confuses the two apps.
function _showStagingBanner(){
  try {
    if (PROBID_ENV!=='staging' || document.getElementById('probid-staging-banner')) return;
    var b = document.createElement('div');
    b.id = 'probid-staging-banner';
    b.textContent = '⚠ STAGING — test data only. Not the live system.';
    b.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:2147483647;'+
      'background:#b26a00;color:#fff;font:600 12px/1.6 system-ui,sans-serif;'+
      'text-align:center;padding:4px 8px;letter-spacing:.3px;pointer-events:none;'+
      'box-shadow:0 -1px 6px rgba(0,0,0,.25);';
    (document.body||document.documentElement).appendChild(b);
  } catch(e){}
}
if (typeof document!=='undefined') {
  if (document.readyState==='loading') document.addEventListener('DOMContentLoaded', _showStagingBanner);
  else _showStagingBanner();
}

var _sb = null;        // Supabase client
var _currentUser = null;  // logged-in profile
var _syncPending = false;

// r487: startup stuck on "?" with a blank dashboard (Joe, Edge, right after r486). supabase-js guards the saved sign-in with a
// browser lock and waits FOREVER for it; a sleeping/frozen ProBid tab holding that lock left a fresh page unable to learn who
// is signed in (reproduced on staging by holding the lock in a second tab). Same lock, but wait at most 3 s, then go ahead.
var PB_AUTH_LOCK_MAX_MS = 3000;          // first wait for a busy lock
var PB_AUTH_LOCK_STUCK_MS = 250;          // once it has timed out: the holder is stuck — later waits are brief for a minute
var _pbLockStuckAt = {};
function _pbAuthLock(name, acquireTimeout, fn){
  var nl = window.supabase && window.supabase.navigatorLock;
  if (typeof navigator === 'undefined' || !navigator.locks || typeof AbortController === 'undefined') return fn();
  if (acquireTimeout === 0 && typeof nl === 'function') return nl(name, 0, fn);   // "try once" callers handle a busy lock themselves
  var wait = (typeof acquireTimeout !== 'number' || acquireTimeout < 0 || acquireTimeout > PB_AUTH_LOCK_MAX_MS) ? PB_AUTH_LOCK_MAX_MS : acquireTimeout;
  if (_pbLockStuckAt[name] && Date.now() - _pbLockStuckAt[name] < 60000) wait = Math.min(wait, PB_AUTH_LOCK_STUCK_MS);
  var granted = false, ac = new AbortController(), timer = setTimeout(function(){ try { ac.abort(); } catch(e){} }, wait);
  // Measured on staging: supabase's own helper rejects a timed-out wait as a plain AbortError, so the wait is run here
  // and "never got the lock" is known by our own flag — an error from the sign-in work itself is passed back, never re-run.
  return navigator.locks.request(name, { mode: 'exclusive', signal: ac.signal }, function(){ granted = true; clearTimeout(timer); delete _pbLockStuckAt[name]; return fn(); })
    .catch(function(e){
      if (!granted) {
        clearTimeout(timer);
        _pbLockStuckAt[name] = Date.now();
        try { _bootMark('auth-lock-timeout'); } catch(_e){}
        console.warn('[auth] sign-in lock busy ' + wait + 'ms (another ProBid tab?) — continuing without it');
        return fn();
      }
      throw e;
    });
}
// r487: startup timeline — where a stuck start stopped, kept for the audit log on the next good start.
window.__bootLog = window.__bootLog || [];
function _bootMark(step){ try { var L = window.__bootLog; if (L.length >= 60) L.splice(10, L.length - 59); L.push({ s: step, t: Math.round(performance.now()) }); } catch(e){} }   // r488: keep the first 10 + the latest steps (a held lock logs one line per sign-in call)
// r513: a promise with a time limit — resolves to `fallback()` if it hasn't finished in ms (never rejects on timeout).
function _pbTimed(promise, ms, fallback){
  return new Promise(function(resolve){
    var done = false;
    var t = setTimeout(function(){ if (done) return; done = true; try { resolve(fallback()); } catch(e){ resolve(null); } }, ms);
    Promise.resolve(promise).then(function(v){ if (done) return; done = true; clearTimeout(t); resolve(v); },
                                  function(){ if (done) return; done = true; clearTimeout(t); try { resolve(fallback()); } catch(e){ resolve(null); } });
  });
}
// The sign-in session supabase-js keeps on this device (works with no signal).
function _pbStoredSession(){
  try {
    var ref = new URL(SUPABASE_URL).hostname.split('.')[0];
    var raw = localStorage.getItem('sb-' + ref + '-auth-token'); if (!raw) return null;
    var s = JSON.parse(raw); if (s && s.currentSession) s = s.currentSession;
    return (s && s.user && s.user.id) ? s : null;
  } catch(e){ return null; }
}
function _pbSessionTimed(ms){
  var real = _sb.auth.getSession();
  // when the real check finally answers, the app is no longer running only from the phone
  real.then(function(r){ if (r && r.data && r.data.session) window.__pbSessionFromDevice = false; }, function(){});
  return _pbTimed(real, ms, function(){
    var s = _pbStoredSession();
    try { _bootMark('session-timeout'); } catch(e){}
    if (s) window.__pbSessionFromDevice = true;
    return { data: { session: s }, fromDevice: !!s };
  });
}
function _bootWatchdog(){
  setTimeout(function(){
    try {
      if (_currentUser) return;
      var am = document.getElementById('modal-auth');
      if (am && am.style.display === 'flex') return;   // login screen showing = not stuck
      localStorage.setItem('probid_bootStuck', JSON.stringify({ at: new Date().toISOString(), build: window.APP_BUILD || '', ua: navigator.userAgent, steps: window.__bootLog }));
    } catch(e){}
  }, 15000);
}
function _bootReportStuck(){
  try {
    var raw = localStorage.getItem('probid_bootStuck'); if (!raw) return;
    localStorage.removeItem('probid_bootStuck');
    var rec = JSON.parse(raw), st = (rec.steps || []), last = st.length ? st[st.length-1].s : 'none';
    if (typeof auditLog === 'function') auditLog('boot_stuck', 'app', null, { note: 'Startup stopped after: ' + last + ' (' + (rec.build||'') + ')', new: rec });
  } catch(e){}
}

function initSupabase() {
  try {
    _bootMark('init');
    // r619: a View As tab asks the database to answer as that person (owners only, read-only — fn_view_as_pre_request).
    var _sbOpts = { auth: { lock: _pbAuthLock } };
    if (window.__PB_VIEW_AS) _sbOpts.global = { headers: { 'x-probid-view-as': window.__PB_VIEW_AS } };
    _sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, _sbOpts);
    if (window.__PB_VIEW_AS) _viewAsLockClient(_sb);
    _bootWatchdog();
    _installWriteGate(_sb);   // r36: gate the client once so every write app-wide honors the version gate
    return true;
  } catch(e) {
    console.error('Supabase init failed:', e);
    return false;
  }
}

// ---------------------------------------------------------------------------
// Paginated SELECT — fetch ALL rows past Supabase/PostgREST's 1000-row cap.
// PostgREST returns at most 1000 rows per request unless you page with .range().
// Without this, tables over 1000 rows (e.g. a large customer/contact import)
// load only their first 1000 rows and the rest silently never appear.
// `build` must return a FRESH query builder each call (so .range can be applied
// per page); the builder's own .select/.eq/.order/.is/.in are preserved.
// Returns { data, error } just like a normal select. On a mid-page error it
// returns whatever was gathered so far PLUS the error, so callers that guard on
// `error` (to avoid dropping local rows) keep working.
// ---------------------------------------------------------------------------
async function _sbSelectAll(build) {
  var PAGE = 1000, from = 0, all = [];
  for (;;) {
    var resp = await build().range(from, from + PAGE - 1);
    if (resp.error) { return { data: all, error: resp.error }; }
    var rows = resp.data || [];
    all = all.concat(rows);
    if (rows.length < PAGE) break;   // last (partial) page reached
    from += PAGE;
  }
  return { data: all, error: null };
}

// ---------------------------------------------------------------------------
// Jobs delta-sync helpers (top-5 pattern). Pull only rows changed since the last
// sync and MERGE into DB.jobs instead of re-pulling all ~9k every time. Safe because
// jobs.updated_at is DEFAULT now() on insert + BEFORE-UPDATE trigger on edit, and
// deletes are soft (is_active=false, an update that bumps updated_at) — so
// `updated_at > watermark` catches every insert/edit/delete with no misses. Merging
// (never replacing) keeps DB.jobs complete, so nothing that scans it breaks.
// ---------------------------------------------------------------------------
var _JOB_PULL_STATUS = { 'pending':'Scheduled','active':'In Progress','on_hold':'On Hold','completed':'Complete','invoiced':'Complete','closed':'Closed' };
function _mapJobRow(j){
  var custName = j.customer_name || '';
  if (!custName && j.customer_id) { var cust=(DB.customers||[]).find(function(c){ return c.id===j.customer_id; }); if (cust) custName=cust.name||''; }
  return {
    id:j.id, num:j.job_number, name:j.name, customer:custName, customerId:j.customer_id,
    contactId:j.contact_id, assignedTo:j.assigned_to, crew:j.crew||[],
    status:_JOB_PULL_STATUS[j.status]||'Scheduled',
    scheduledDate:j.scheduled_date||(j.scheduled_start?j.scheduled_start:null),
    scheduledTime:j.scheduled_time, scheduledDuration:j.scheduled_duration,
    startDate:j.actual_start||j.scheduled_start, endDate:j.actual_end||j.scheduled_end,
    address:j.address||j.site_address||(j.site_city?[j.site_address,j.site_city,j.site_state].filter(Boolean).join(', '):null),
    estLaborHours:j.est_labor_hours, actualLaborHours:j.actual_labor_hours, estTotal:j.est_total,
    notes:j.notes||j.description, dispatchNotes:j.dispatch_notes,
    quoteId:j.quote_id||j.primary_quote_id, createdAt:j.created_at
  };
}
// Merge changed rows into the existing working set: upsert active, drop soft-deleted.
function _mergeJobsDelta(existing, deltaRows){
  var byId={}; (existing||[]).forEach(function(x){ if(x&&x.id!=null) byId[x.id]=x; });
  (deltaRows||[]).forEach(function(j){
    if (j.is_active===false || j.deleted===true) { delete byId[j.id]; }
    else { byId[j.id] = _mapJobRow(j); }
  });
  return Object.keys(byId).map(function(k){ return byId[k]; });
}
// Next watermark = newest updated_at seen minus a 5s overlap (merge dedupes by id, so
// re-pulling a few rows is harmless and guards against missing same-second changes).
function _jobsNextWatermark(rows, prevWM){
  var maxU=null; (rows||[]).forEach(function(j){ if(j.updated_at && (!maxU || j.updated_at>maxU)) maxU=j.updated_at; });
  return maxU ? new Date(new Date(maxU).getTime()-5000).toISOString() : (prevWM || new Date(Date.now()-5000).toISOString());
}

// r26: last-writer-wins merge for a PULL. For a record present both locally and in the cloud, keep
// whichever has the newer updatedAt — so an edit made offline (local newer, not yet pushed) survives
// the pull instead of being overwritten by the cloud copy, while another user's change to a record you
// didn't touch (cloud newer, or you have no local edit) comes in. localOnly = records that exist only
// locally (new/unpushed) and are always kept. Timestamps compared by parsed time (not lexically) so a
// client "…Z" and a Postgres "…+00:00" for the same instant don't mis-order; ties go to cloud.
function _tsMs(v){ var t = v ? Date.parse(v) : NaN; return isNaN(t) ? 0 : t; }
// r356: acceptLocal(lr, cr) (optional) — a "newer" local copy is only kept when it plausibly belongs to THIS environment.
function _lwwMerge(cloudRows, localRows, localOnly, acceptLocal){
  var localById = {};
  (localRows||[]).forEach(function(r){ if(r && r.id!=null) localById[String(r.id)] = r; });
  var merged = (cloudRows||[]).map(function(cr){
    var lr = localById[String(cr.id)];
    if (lr && _tsMs(lr.updatedAt) > _tsMs(cr.updatedAt) && (!acceptLocal || acceptLocal(lr, cr))) return lr; // local offline edit is newer → keep it
    return cr;                                                       // cloud newer/equal, or no local edit
  });
  return merged.concat(localOnly||[]);
}

// r356 (prod/staging 2026-12-04): a staging cache held 17 PROD quotes re-keyed onto staging ids by quote number; being
// "newer", they beat staging's own rows and were re-sent forever (refused only because prod customers don't exist on
// staging — the reverse direction would have overwritten real prod quotes). Two rules:
//  • _isUuidId: only a legacy (non-UUID, pre-ensureUUID) local id may be re-keyed by quote number. Numbers are
//    server-allocated, so a UUID-keyed quote sharing a number with a DIFFERENT cloud id is foreign or stale — never adopt.
//  • _quoteLocalPlausible: a newer local copy is kept only if its customer link resolves here (empty, same as the
//    cloud row, or a customer this cache knows). Otherwise it is foreign content → the cloud row wins.
function _isUuidId(v){ return typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v); }
function _quoteLocalPlausible(lr, cr, knownCustIds){
  var c = lr && lr.customerId; if (!c) return true;
  if (cr && cr.customerId && String(c) === String(cr.customerId)) return true;
  return !!(knownCustIds && knownCustIds.has(String(c)));
}

// r38: dirty-aware merge for a PULL, for records that have NO reliable per-edit `updatedAt` (invoices:
// the in-memory object carries no timestamp that bumps on every edit site, so _lwwMerge would silently
// degrade to cloud-wins). Instead use the changed-only snapshot as the conflict signal: for a record in
// both local and cloud, if THIS device has an unsynced local edit (dirty vs the snapshot captured at its
// last sync) keep local and leave it dirty so the sweep re-pushes it; otherwise take cloud and mark it
// synced. The dirty check MUST run before marking, so an invoice this device never touched correctly
// takes another device's newer cloud copy (not clobbered by this device's stale copy).
// r420 (MAP-stale-copy-overwrites-void-revert-and-lost-edits-2026-12-07): a DOWNLOAD whose request left before this
// screen WROTE a record must never replace that record. Reproduced 2026-12-07: a sync's invoice download left with the
// invoice as draft, the user voided it while the reply was on its way, the reply arrived and the screen went back to
// draft; when the void's save finished after the merge, the screen then pushed the draft back over the void. Each
// save marks its record at its FIRST line (same tick as the change for voidInvoice) and again when it finishes;
// a pull notes when its request left and skips any record written since (or still being written). The next
// download settles it.
var _localWrite = {};   // 'table:id' -> { at: ms of the latest write start/finish, busy: saves in flight }
function _lwBegin(table, id){ if (id == null) return; var k = table + ':' + id, e = _localWrite[k] || (_localWrite[k] = { at: 0, busy: 0 }); e.at = Date.now(); e.busy++; }
function _lwEnd(table, id){ if (id == null) return; var e = _localWrite[table + ':' + id]; if (e) { e.at = Date.now(); e.busy = Math.max(0, e.busy - 1); } }
function _lwSince(table, id, since){ var e = _localWrite[table + ':' + id]; return !!e && (e.busy > 0 || (since != null && e.at >= since)); }

function _mergeKeepLocalDirty(table, cloudRows, localRows, localOnly, pulledAt){
  var snap = _officeSnap[table] || {};
  var localById = {};
  (localRows||[]).forEach(function(r){ if(r && r.id!=null) localById[String(r.id)] = r; });
  var merged = (cloudRows||[]).map(function(cr){
    var lr = localById[String(cr.id)];
    // Keep local ONLY when we have a recorded sync baseline for this id AND the local content differs
    // from it — a genuine unsynced local edit. An ABSENT baseline (fresh reload, empty snapshot) is NOT
    // treated as dirty here: we have no basis to call stale localStorage an "edit", so we take cloud —
    // the pull-side analog of the r34 ready-gate that stops an empty snapshot from clobbering. (This is
    // why we can't reuse _officeDirty, whose fail-safe default for an unknown id is "dirty → push".)
    if (lr && pulledAt != null && _lwSince(table, cr.id, pulledAt)) return lr;   // r420: written here after this download left → keep, don't mark the old copy confirmed
    if (lr) {
      var base = snap[String(cr.id)];
      var h = (table==='work_orders') ? _woHash(lr) : _recHash(lr);
      if (base !== undefined && h !== base) return lr;   // unsynced local edit → keep it (stays dirty, re-pushes)
    }
    _officeMarkSynced(table, cr);                   // took cloud → this id is now clean this session
    return cr;
  });
  return merged.concat(localOnly||[]);
}

// r32: CHANGED-ONLY push for office records (quotes/customers/contacts). WHY: the background
// `pushAllToCloud` sweep re-upserts EVERY such record held in memory ~2s after any saveDB. A tab/
// device left open holds a record as it was when last pulled; when ITS sweep runs it re-pushes that
// stale copy over an edit made elsewhere — e.g. a job name reverting "on its own" minutes after it was
// fixed (confirmed live: Q-2067 flipped back 12 min after an edit, from a long-open tab). The cure:
// a session only pushes a record whose CONTENT changed since it was last confirmed in sync with the
// cloud. We keep a per-record content hash, snapshotted ONLY when the cloud confirms the value — on a
// PULL (cloud row) and after a SUCCESSFUL push. Default when a hash is missing/different is PUSH, so a
// brand-new or genuinely-edited record (incl. an offline edit not yet pushed) is NEVER skipped — the
// only thing skipping can prevent is re-pushing an untouched record, which is exactly the clobber.
//
// Snapshot is IN-MEMORY only (not localStorage): the reverted r27 persisted it debounced and lost it
// on reload, so it matched nothing. In memory it is populated by the pulls that run every session, so
// a long-open tab correctly skips the records it only ever pulled. A fresh reload starts empty → the
// first sweep pushes everything once (the pre-r32 behavior — safe, and with r31 the local cache is
// correct so those pushes carry correct values), then settles as pulls repopulate it.
// Hash covers all content fields (every key except _-prefixed internals and updatedAt/createdAt), so
// it is path-independent: ANY real edit (including a single line-item change, since `items` is hashed)
// changes the hash regardless of which code path made it — no per-edit flag to forget.
function _recHash(rec){
  if (!rec || typeof rec !== 'object') return '';
  var keys = Object.keys(rec).filter(function(k){ return k.charAt(0) !== '_' && k !== 'updatedAt' && k !== 'createdAt'; }).sort();
  var parts = [];
  for (var i=0;i<keys.length;i++){ var v = rec[keys[i]]; parts.push(keys[i] + '=' + (v === undefined ? '' : JSON.stringify(v))); }
  return parts.join('|');
}
// r37: WO content hash for changed-only sync. _recHash can't be reused for work orders: the pull
// shape (_mapWORow) and the save shape (saveWorkOrder's object) carry DIFFERENT keys — e.g.
// descriptionIsHtml / workPerformedIsHtml are local-only and never persisted — so an all-keys hash
// would differ between a pulled WO and the same WO after a local save, making every WO look
// permanently "dirty" and re-push on every sweep (reintroducing the exact stale-copy clobber r32
// cured). Hash ONLY the fields that round-trip through the cloud (exactly what _pushWOToCloud sends),
// with falsy values collapsed to '' to mirror the push's `|| null` coercions, so a value and its
// cloud round-tripped form hash identically and only a real content change flips the hash.
var _WO_HASH_KEYS = ['woNumber','customerId','customerName','vehicleId','contactId','description','workPerformed','status','serviceType','priority','serviceRep','refNum','siteAddr','siteCity','siteState','siteZip','siteLat','siteLng','siteRadiusFt','siteGeofence','laborRate','taxRate','dateRequested','scheduledDate','scheduledTime','scheduledDuration','wtProjectId','jobId','quoteId','dateFollowup','dateOpened','dateClosed','internalNotes','invoiceId','assignedTechs','createdBy','createdByName','parentWoId','isChangeOrder','changeOrderReason','brand','ownerCo'];   // r373: + ownerCo (a company change alone must be pushed)
function _woHash(wo){
  if (!wo || typeof wo !== 'object') return '';
  var parts = [];
  for (var i=0;i<_WO_HASH_KEYS.length;i++){ var k=_WO_HASH_KEYS[i]; var v=wo[k]; parts.push(k+'='+(v ? JSON.stringify(v) : '')); }
  return parts.join('|');
}
// r347 (2026-12-04): CHANGED-ONLY push for catalog / inventory / templates / team / contracts. Measured on prod: every
// open office device re-upserted EVERY row of these tables on every pushAllToCloud (~2 s after any saveDB), one request
// each — 9k–31k requests per 15 min per device, DB slow bursts + statement timeouts (Lisa's customer list 500), and a
// long-open tab re-pushed its OLD copy over newer edits (catalog.locations = stock by location). Baseline = hash of the
// EXACT row the push would send, taken when the cloud confirms it (built from the freshly pulled object, or after a
// successful upsert). No baseline → push (new / offline-edited rows are never skipped), so the worst case is the old
// behaviour. Per-user fields that differ by sender (created_by, created_at) are not part of the comparison.
var _rowSnap = { catalog:{}, inventory:{}, templates:{}, team:{}, contracts:{}, margin_floors:{} };   // r357: + margin_floors
var _ROW_HASH_SKIP = { created_by:1, created_at:1 };
function _rowHash(row){
  if (!row || typeof row !== 'object') return '';
  return Object.keys(row).filter(function(k){ return !_ROW_HASH_SKIP[k]; }).sort()
    .map(function(k){ var v = row[k]; return k + '=' + (v === undefined ? '' : JSON.stringify(v)); }).join('|');
}
function _rowSynced(table, id, row){
  if (_rowSnap[table] && id != null) _rowSnap[table][String(id)] = _rowHash(row);
  // r612: the cloud just confirmed this content → nothing of it is waiting on this device, so it can't be "refused" any more
  // (measured 12/20: Eric's estimator device kept 14 inventory rows in the refused list after a pull matched them → banner forever)
  try { if (id != null && typeof DB !== 'undefined' && DB && DB._refused && DB._refused[table]) delete DB._refused[table][String(id)]; } catch(e){}
}
// r612: who may write the inventory mirror — the same keys as the database's app_can_move_stock() (RLS "inventory: write").
// Anyone else's device never sends it (an estimator's sends were all refused and showed "N changes you're not allowed to save").
var _INV_MIRROR_KEYS = ['page.inventory','page.scanner','po.receive','wo.parts_manage','inventory.edit','inv.adjust'];
function _canWriteInventoryMirror(){
  if (typeof hasPermission !== 'function') return true;
  try { return _INV_MIRROR_KEYS.some(function(k){ return hasPermission(k); }); } catch(e){ return true; }
}
function _rowDirty(table, id, row){
  // r434: a row the database refused is not re-sent until its content changes (same memory as _officeDirty, r433)
  if (id != null && typeof DB !== 'undefined' && DB && DB._refused && DB._refused[table] && Object.prototype.hasOwnProperty.call(DB._refused[table], String(id))
      && DB._refused[table][String(id)] === _rowHash(row)) return false;
  if (!_rowSnap[table] || id == null) return true;
  var prev = _rowSnap[table][String(id)];
  return prev === undefined || prev !== _rowHash(row);
}
// The row each loop sends — one builder per table, used by BOTH the push and the pull baseline.
function _marginFloorRow(mf){ return { job_type: mf.jobType, floor_pct: mf.floor !== undefined ? mf.floor : 35, notes: mf.notes || '' }; }   // r357
function _catalogRow(item, itemId){
  return {
    id: itemId, name: item.name || '', description: item.desc || null, category: item.cat || null, unit: item.unit || 'ea',
    ...(('mc' in item || 'cost' in item) ? { default_cost: (item.mc != null ? item.mc : (item.cost || 0)) } : {}),
    ...(('msrp' in item) ? { msrp: (item.msrp != null ? item.msrp : null) } : {}),
    price_mode: item.priceMode || 'cost', default_hours: (item.lh != null ? item.lh : (item.hours || 0)), notes: item.notes || null,
    is_active: item.active !== false, item_type: item.itemType || 'nonstock', tracked: !!item.tracked,
    part_num: item.partNum || item.part || null, barcode: item.barcode || null, manufacturer: item.manufacturer || null,
    mfr_part: item.mfrPart || null, vendor: item.vendor || null, photo_url: item.photoUrl || null, returnable: !!item.returnable,
    locations: item.locations || {}, min_qty: item.minQty || 0, reorder_qty: item.reorderQty || 0, reorder_max: item.reorderMax || 0,
    loc_pars: item.locPars || {}, bins: item.bins || {}, serialized: !!item.serialized, purchase_unit: item.purchaseUnit || null,
    conversion_factor: (item.conversionFactor != null ? item.conversionFactor : 1), kit_components: item.kitComponents || [], photos: item.photos || []
  };
}
function _templateRow(t, tId){
  return { id: tId, name: t.name || '', category: t.cat || null, description: t.desc || null, items: t.items || [],
    is_active: t.active !== false, created_by: (typeof _currentUser!=='undefined' && _currentUser) ? _currentUser.id : null };
}
function _teamRow(tm, tmId){
  return { id: tmId, full_name: tm.name || '', role: tm.role || 'field', phone: tm.phone || null, email: tm.email || null,
    ...(('title' in tm) ? { title: tm.title || null } : {}),   /* r411: per-person job title; omit when absent */
    ...(('officePhone' in tm) ? { office_phone: tm.officePhone || null } : {}),   /* r719: office phone (prints on proposals); omit when absent */
    /* r494: rate is never part of a team save — it changes only through team_set_rate (teamSaveRate) */
    /* r495: hire_date never in a team save — team_set_hire_date */ show_vacation: !!tm.showVacation, show_pto: !!tm.showPTO, is_active: tm.active !== false,
    sms_enabled: tm.smsEnabled !== false, created_by: (typeof _currentUser!=='undefined' && _currentUser) ? _currentUser.id : null };
}
function _inventoryRow(inv){
  return { id: inv.id, name: inv.name, tag: inv.tag||null, category: inv.cat||'General', part_num: inv.partNum||null, barcode: inv.barcode||null,
    returnable: !!inv.returnable, locations: inv.locations||null, qty: inv.qty||0, min_qty: inv.minQty||0, unit_cost: inv.cost||0,
    notes: inv.notes||null, created_by: (typeof _currentUser!=='undefined' && _currentUser) ? _currentUser.id : null };
}
function _contractRow(ctr){
  return {
    id:ctr.id, number:ctr.number||null, type:ctr.type||null, client:ctr.client||null,
    project:ctr.project||null, value:(ctr.value!=null?ctr.value:null), status:ctr.status||'draft',
    scope:ctr.scope||null, notes:ctr.notes||null,
    date_created:ctr.dateCreated||null, date_executed:ctr.dateExecuted||null,
    date_expires:ctr.dateExpires||null, wo_id:ctr.woId||null,
    parent_contract_id:ctr.parentContractId||null, created_at:ctr.createdAt||new Date().toISOString(),
    counterparty_name:ctr.counterpartyName||null, counterparty_address:ctr.counterpartyAddress||null,
    counterparty_email:ctr.counterpartyEmail||null, effective_date:ctr.effectiveDate||null,
    term_months:(ctr.termMonths!=null?ctr.termMonths:null), renewal_type:ctr.renewalType||null,
    renewal_notice_days:(ctr.renewalNoticeDays!=null?ctr.renewalNoticeDays:null), renewal_date:ctr.renewalDate||null,
    payment_terms:ctr.paymentTerms||null, payment_frequency:ctr.paymentFrequency||null, currency:ctr.currency||null,
    governing_law:ctr.governingLaw||null, our_signatory:ctr.ourSignatory||null, our_signatory_title:ctr.ourSignatoryTitle||null,
    their_signatory:ctr.theirSignatory||null, their_signatory_title:ctr.theirSignatoryTitle||null, signed_date:ctr.signedDate||null,
    key_terms:ctr.keyTerms||null, document_body:ctr.documentBody||null, reminders:ctr.reminders||null
  };
}

var _officeSnap = { quotes:{}, customers:{}, contacts:{}, work_orders:{}, invoices:{},
  // r75 (WS-3a): WO children join the changed-only model so a long-open/stale tab's sweep can't
  // re-push an unchanged child over a newer cross-device edit (the push-all clobber r41 flagged).
  wo_parts:{}, wo_labor:{}, wo_expenses:{}, wo_checklist:{},
  // r333: time-off requests too — the full save re-upserted EVERY request from the page's copy, so a stale browser
  // reverted an approval/denial/cancellation made elsewhere (measured: a cancellation went back to "approved").
  time_off_requests:{},
  // r76 (WS-3a-ii): payroll tables join the changed-only model too.
  time_entries:{}, app_work_days:{},
  // Managed-services contracts join the changed-only model so the server-side auto-biller's
  // date advancement (next_billing_date / last_billed_date) is NEVER clobbered by a stale tab
  // re-pushing an unedited contract. Without this the nightly cron's advance could be reverted
  // and the contract re-billed — a double-bill. (Found 2026-11-26 on the auto-billing rollout.)
  recurring_contracts:{} };   // in-memory: { table: { id: contentHash } }
// r75: per-child content hash over ONLY the round-tripping (pull-shape) keys, falsy→'' collapsed —
// same discipline as _woHash — so a cloud-pulled row and the same row after a local save hash
// IDENTICALLY (null/undefined/'' all collapse), and only a real content change flips the hash.
// Keys are the local field names the pull mapper produces (the stable post-sync shape).
var _CHILD_HASH_KEYS = {
  wo_parts:    ['woId','name','partNum','qty','unit','unitCost','status','notes','requestedBy','itemId','source','fromLocation'],
  wo_labor:    ['woId','techName','entryType','clockIn','clockOut','hours','notes'],
  wo_expenses: ['woId','category','description','amount','paymentType','date','loggedBy','receiptUrl','receiptDocId'],
  wo_checklist:['woId','item','completed','completedBy','completedAt'],
  // r76: payroll. Hash the substantive, round-tripping fields only — NOT the volatile audit blobs
  // (auditTrail / corrections / events / noteAudit / lockAudit) or edit-stamp metadata
  // (lastEditedAt/By, addedAt). A real change always flips a substantive field or a flag that IS
  // hashed (deleted, isApproved, corrected, dayLocked, …), so excluding the blobs avoids a
  // permanent-dirty trap that would churn-re-push payroll rows every sweep.
  time_entries:['techName','date','entryType','startTime','endTime','totalHours','totalMins','isPaid','woId','jobId','woLabel','notes','gpsReason','isManual','userId','teamMemberId','clockIn','clockOut','breakMinutes','gpsLat','gpsLng','isApproved','approvedBy','deleted','deletedBy','deletedAt'],
  time_off_requests:['techName','type','startDate','endDate','hours','note','status','resolvedAt','resolvedBy','denyReason','advancedHrs','advancedBy','advancedAt','deleted'],
  app_work_days:['techName','techId','date','totalPaidMins','onsiteMins','travelMins','breakMins','lunchMins','officeMins','ptoMins','vacationMins','holidayMins','jobName','jobId','dayType','approved','approvedBy','lunchFlagged','hasManualEntries','autoStopped','corrected','workNote','noteLocked','dayLocked','payrollUnlocked','segments'],
  // Hash over the round-tripping local fields the contract pull mapper produces (auth.js ~2056). A
  // cloud-pulled contract and the same contract after a local save hash IDENTICALLY, so only a REAL
  // local edit flips the hash — an unedited contract is skipped by the sweep, leaving the server's
  // auto-billing date advancement intact.
  recurring_contracts:['number','client','type','billingCycle','billingDay','status','autoRenew','deliveryMethod','clientEmail','contractStart','contractEnd','nextBillingDate','lastBilledDate','lineItems','notes','doNotBill','sortOrder','priceHistory','renewalMode','deliveryMode','paymentsTotal']
};
function _childHash(table, row){
  var keys = _CHILD_HASH_KEYS[table]; if (!keys || !row) return '';
  var parts = [];
  for (var i=0;i<keys.length;i++){ var k=keys[i]; var v=row[k]; parts.push(k+'='+(v ? JSON.stringify(v) : '')); }
  return parts.join('|');
}
// r34: the snapshot is in-memory, so on a fresh load/reload it starts EMPTY → every office record
// looks "changed" → a background sweep in that window would re-push them all from (possibly stale)
// localStorage, re-clobbering a value fixed elsewhere (the job-name-paren-comes-back bug). Gate the
// office-record push loops until the first cloud pull has rebuilt the snapshot this session, so the
// sweep can never push a quote/customer/contact before we know the cloud's current version.
var _officeSnapReady = false;
function _officeHashFor(table, rec){
  if (table==='work_orders') return _woHash(rec);
  if (_CHILD_HASH_KEYS[table]) return _childHash(table, rec);
  return _recHash(rec);
}
function _officeMarkSynced(table, rec){
  if (!rec || rec.id==null || !_officeSnap[table]) return;
  _officeSnap[table][String(rec.id)] = _officeHashFor(table, rec);
}
// r355 (2026-12-04): may a local record the cloud did NOT return in this pull be kept (and therefore pushed)?
// Before: invoices outside the working window, payroll work days, time-off requests, serials and count sessions kept
// EVERY such record — after a reload the change snapshot is empty, so "no baseline" read as "unsaved edit" and the
// stale copy was re-sent: deleted rows were re-created (159 invoices, 2026-12-04 6:13 PM) or un-deleted (soft-delete
// tables send deleted:false), and merged rows were overwritten (18). Rule, same as the r38 in-window merge:
//   never confirmed by the cloud (_synced !== true)        → keep: new / not yet sent
//   confirmed, and edited since its baseline this session   → keep: a real unsent edit
//   confirmed, no baseline this session (reload)            → drop: deleted elsewhere or out of the window (on demand)
// r372: a record can carry `_sh` = the content hash of the exact version the cloud last confirmed (set on pull and
// after a successful upsert; `_`-keys are ignored by the content hashes, so it never changes them). Unlike the
// in-memory `_officeSnap`, `_sh` survives a reload — so "edited since the cloud confirmed it" is known after a reload too.
function _markConfirmed(table, rec, h){
  if (!rec || rec.id == null) return;
  if (h === undefined) h = _officeHashFor(table, rec);
  rec._synced = true;
  rec._sh = h;
  if (_officeSnap[table]) _officeSnap[table][String(rec.id)] = h;
}
function _keepCloudMissing(table, rec){
  if (!rec || rec.id == null) return false;
  if (typeof rec._sh === 'string') return _officeHashFor(table, rec) !== rec._sh;   // r372: persisted baseline
  if (rec._synced !== true) return true;
  var snap = _officeSnap[table];
  var base = snap ? snap[String(rec.id)] : undefined;
  if (base === undefined) return false;
  return _officeHashFor(table, rec) !== base;
}

// r433 — a device keeps only what its person may SEE and sends only what they may WRITE (Joe 2026-12-08).
// Measured on staging: after Test Tech went from office back to lead tech, his browser still held 2,008 customers, 2,504
// contacts, 8,006 job expenses, 1,559 invoices and 276 managed-services contracts downloaded under the wider role. Those
// tables are no longer pulled for him, so the change snapshot never knew them and every row looked "never sent" — about
// 264,000 refused saves in 12 hours, every cycle. Same permission keys the database uses (PERM_DEFS / perm_audit_map).
var _GATED = [
  // r435: a tech keeps the customers + contacts of his own jobs (the database sends him only those) — page.workorders
  { coll: 'customers',          table: 'customers',           view: ['cust.view', 'cust.edit', 'page.workorders'],    write: 'cust.edit' },
  { coll: 'contacts',           table: 'contacts',            view: ['cust.view', 'contact.edit', 'page.workorders'], write: 'contact.edit' },
  { coll: 'quotes',             table: 'quotes',              view: ['quote.view', 'quote.create'],                  write: 'quote.create' },
  { coll: 'invoices',           table: 'invoices',            view: 'page.invoices',  write: 'invoice.edit' },
  { coll: 'recurringContracts', table: 'recurring_contracts', view: 'page.recurring', write: 'ms.edit' },
  { coll: 'contracts',          table: 'contracts',           view: 'page.contracts', write: 'contract.edit' }
];
function _gatedFor(table){ for (var i = 0; i < _GATED.length; i++) if (_GATED[i].table === table || _GATED[i].coll === table) return _GATED[i]; return null; }
function _canPushTable(table){
  var g = _gatedFor(table);
  if (!g || typeof hasPermission !== 'function') return true;
  return hasPermission(g.write);
}
// (1) Drop the downloaded copies of every table the signed-in person can no longer view. A row that was never confirmed
// by the cloud (a brand-new local record) is kept — it is someone's unsent work, never thrown away here.
function _dropUnviewable(){
  var dropped = 0;
  try {
    if (typeof hasPermission !== 'function' || typeof _currentUser === 'undefined' || !_currentUser || typeof DB === 'undefined' || !DB) return 0;
    _GATED.forEach(function(g){
      if ([].concat(g.view).some(function(k){ return hasPermission(k); })) return;
      var arr = DB[g.coll]; if (!Array.isArray(arr) || !arr.length) return;
      var keep = arr.filter(function(r){ return r && r._synced !== true && typeof r._sh !== 'string'; });
      dropped += arr.length - keep.length;
      DB[g.coll] = keep;
      if (DB._refused) delete DB._refused[g.table];
      if (_officeSnap && _officeSnap[g.table]) _officeSnap[g.table] = {};
    });
    // r701: company tools, who has them and loans — same keys as the database's app_can_see_tools()
    if (!['page.tools','tool.checkout','tool.checkout_other','tool.edit','tool.transfer','tool.inspect','page.scanner'].some(function(k){ return hasPermission(k); })) {
      ['toolCheckouts','toolLoans','tools'].forEach(function(k){
        var arr = DB[k]; if (!Array.isArray(arr) || !arr.length) return;
        dropped += arr.length; DB[k] = [];
      });
    }
    // r434: job children (expenses / labor / parts / checklist) of work orders this device no longer holds, for a person who
    // can't see every work order (assigned-only or no Work Orders page). Measured: Test Tech kept 8,006 job expenses → the
    // first cycle after r433 sent each once (17 min of refusals) before the memory stopped them.
    var _confirmed = function(r){ return r && (r._synced === true || typeof r._sh === 'string'); };
    var _seesAllWOs = hasPermission('page.workorders') && !hasPermission('wo.view_assigned_only');
    if (!_seesAllWOs) {
      var _woIds = {}; (DB.workOrders || []).forEach(function(w){ if (w && w.id != null) _woIds[String(w.id)] = 1; });
      [['woExpenses','wo_expenses'],['woLabor','wo_labor'],['woParts','wo_parts'],['woChecklist','wo_checklist']].forEach(function(p){
        var arr = DB[p[0]]; if (!Array.isArray(arr) || !arr.length) return;
        var keep = arr.filter(function(r){ return !_confirmed(r) || _woIds[String(r.woId != null ? r.woId : r.wo_id)]; });
        if (keep.length !== arr.length) { dropped += arr.length - keep.length; DB[p[0]] = keep; if (DB._refused) delete DB._refused[p[1]]; }
      });
    }
    // r434: other people's time records, for a person who can't see everyone's time. Kept: my own (by name — rule 100),
    // shifts I added (crew clock), and — with Clock Team In/Out — teammates' day records from today / yesterday (the ones a
    // crew clock-out rebuilds).
    if (!hasPermission('time.viewall') && !hasPermission('time.correct')) {
      var _me = String((_currentUser && _currentUser.full_name) || '').trim().toLowerCase();
      var _mine = function(n){ return _me && String(n || '').trim().toLowerCase() === _me; };
      var _yday = new Date(Date.now() - 86400000); var _ydayIso = _yday.getFullYear() + '-' + String(_yday.getMonth() + 1).padStart(2, '0') + '-' + String(_yday.getDate()).padStart(2, '0');
      var _crew = hasPermission('time.clockteam');
      var _td = new Date(); var _todayIso = _td.getFullYear() + '-' + String(_td.getMonth() + 1).padStart(2, '0') + '-' + String(_td.getDate()).padStart(2, '0');
      var te = DB.timeEntries;
      if (Array.isArray(te) && te.length) {
        var teK = te.filter(function(r){ return r && (_mine(r.techName) || _mine(r.addedBy)); });   // someone else's unsent shift can only be one I added
        if (teK.length !== te.length) { dropped += te.length - teK.length; DB.timeEntries = teK; if (DB._refused) delete DB._refused.time_entries; }
      }
      var wd = DB.workDays;
      if (Array.isArray(wd) && wd.length) {
        var wdK = wd.filter(function(r){ var d = String((r && r.date) || ''); return r && (_mine(r.techName) || (_crew && d >= _ydayIso && d <= _todayIso)); });   // r435: yesterday…today only (not teammates' future time off)   // day records carry no _synced flag (snapshot only)
        if (wdK.length !== wd.length) { dropped += wd.length - wdK.length; DB.workDays = wdK; if (DB._refused) delete DB._refused.app_work_days; }
      }
    }
    if (dropped) {
      console.log('[r433] removed ' + dropped + ' downloaded record(s) this person can no longer view from this device');
      try { if (typeof _scheduleLocalPersist === 'function') _scheduleLocalPersist(); } catch(e){}
    }
  } catch(e){ console.warn('[r433] dropUnviewable', e && e.message); }
  return dropped;
}
// (3) Safety net: a row the DATABASE refused (no permission) is not sent again until it changes. Without this every
// refused row was re-sent on every cycle forever.
function _isRefusal(err){
  if (!err) return false;
  var c = String(err.code || ''), m = String(err.message || err);
  return c === '42501' || /row-level security|permission denied/i.test(m);
}
function _refusedSame(table, id, h){
  var m = (typeof DB !== 'undefined' && DB && DB._refused) ? DB._refused[table] : null;
  return !!(m && Object.prototype.hasOwnProperty.call(m, String(id)) && m[String(id)] === h);
}
function _noteRefusal(table, rec, err, hashOverride){
  try {
    if (!rec || rec.id == null) return false;
    var id = String(rec.id);
    if (!err) { if (DB._refused && DB._refused[table]) delete DB._refused[table][id]; return false; }
    if (!_isRefusal(err)) return false;
    DB._refused = DB._refused || {};
    DB._refused[table] = DB._refused[table] || {};
    DB._refused[table][id] = (hashOverride != null) ? hashOverride : _officeHashFor(table, rec);
    return true;
  } catch(e){ return false; }
}
function _refusedCount(){
  var n = 0;
  try { var r = (typeof DB !== 'undefined' && DB && DB._refused) || {}; Object.keys(r).forEach(function(t){ n += Object.keys(r[t] || {}).length; }); } catch(e){}
  return n;
}

function _officeDirty(table, rec){
  if (rec && rec.id != null && typeof DB !== 'undefined' && DB && DB._refused && DB._refused[table] && Object.prototype.hasOwnProperty.call(DB._refused[table], String(rec.id))
      && _refusedSame(table, rec.id, _officeHashFor(table, rec))) return false;   // r433: refused, unchanged since → don't resend
  if (!rec || rec.id==null || !_officeSnap[table]) return true;   // no id / unknown table → push (safe)
  var prev = _officeSnap[table][String(rec.id)];
  if (prev === undefined) return true;                            // never confirmed in sync → push
  var h = _officeHashFor(table, rec);
  return h !== prev;                                              // changed since last sync → push; else skip
}

// r33 (QUOTES F1): several quote fields the form collects had NO home in the cloud, so they were
// silently dropped on any cloud-wins sync — equipment, per-diem, service contract, the discount
// TYPE/VALUE, the custom executive summary, and the sent/won dates. They now travel in a single
// `quote_extras` JSONB column. These two helpers are the ONE place that defines the bundle, used by
// BOTH push sites and the pull, so the shape can't drift — and they're unit-tested for round-trip.
function _quoteExtras(q){
  q = q || {};
  return {
    equipmentRows: q.equipmentRows || [],
    equipmentCost: q.equipmentCost || 0,
    equipDelivery: q.equipDelivery || 0, // r108: equipment delivery & pickup charge
    perDiem:       (q.perDiem != null ? q.perDiem : null),
    perDiemCost:   q.perDiemCost || 0,
    svcContract:   (q.svcContract != null ? q.svcContract : null),
    discountType:  q.discountType || 'amt',
    discountValue: (q.discountValue != null ? q.discountValue : 0),
    execSummary:   q.execSummary || '',
    sentDate:      q.sentDate || null,
    wonDate:       q.wonDate || null,
    // r186 DCC brand (Option A): which company this quote is issued under. Absent/legacy → 'TCSS'.
    brand:         (q.brand === 'DCC') ? 'DCC' : 'TCSS',
    // r64 Proposal Terms: per-quote assembled clause bundle + the systems the estimator ticked.
    proposalClauses: q.proposalClauses || null,
    selectedSystems: q.selectedSystems || [],
    // r92 Needs Action "Claim": who's handling this item ("I've got this") + when. Rides quote_extras
    // so it syncs cross-device with no schema change; as a top-level field it also flips _recHash dirty.
    claimedBy: q.claimedBy || null,
    claimedAt: q.claimedAt || null,
    // r104: proposal itemization presentation — 'combined' (default) | 'split' | 'summary' + hours toggle.
    itemStyle: (q.itemStyle === 'split' || q.itemStyle === 'summary') ? q.itemStyle : 'combined',
    showLaborHours: !!q.showLaborHours,
    equipSeparateLine: !!q.equipSeparateLine, // r109: equipment as its own Pricing Summary line
    sectionCollapse: (q.sectionCollapse && typeof q.sectionCollapse==='object') ? q.sectionCollapse : {}, // r110: per-quote collapsed-section layout
    // r168: per-line labor overrides (OT multiplier / custom $/hr / flat labor $), parallel to items by
    // index (= sort_order). Carried here because the quote_line_items write RPC can't be extended from
    // here. Merged back onto items in _applyQuoteExtras after items hydrate.
    lineLabor: (q.items || []).map(function(it){
      return { mult:(it.laborMult!=null?it.laborMult:1),
               rate:(it.laborRate!=null && it.laborRate!=='')?it.laborRate:null,
               flat:(it.flatLabor!=null?(parseFloat(it.flatLabor)||0):0) };
    }),
    // r227: deal-reg discount per vendor + per-line MSRP/vendor/priceMode. These can't ride the
    // quote_line_items RPC (fixed columns), so they sync here like lineLabor and merge back below.
    vendorDiscounts: (q.vendorDiscounts && typeof q.vendorDiscounts==='object') ? q.vendorDiscounts : {},
    lineMsrp: (q.items || []).map(function(it){
      return { vendor: it.vendor||null, msrp:(it.msrp!=null?it.msrp:null), priceMode: it.priceMode||'cost' };
    }),
    // r233: per-quote default labor class + per-line labor class (Standard / Access control). Rides
    // quote_extras like lineLabor (the quote_line_items RPC has fixed columns); merged back below.
    laborClass: (q.laborClass || 'Standard'),
    lineClass: (q.items || []).map(function(it){ return (it.laborClass || 'Standard'); }),
    // r456: which lines are comment lines. quote_line_items has no such column, so a comment line came back from the
    // cloud as a normal 1 ea item (Q-2094, 12/10). Carried here like lineMsrp / lineClass and merged back by position.
    lineComment: (q.items || []).map(function(it){ return !!it.isComment; }),
    // r644: fixed-price lines — the unit sell typed on the line (null = priced by the margin). quote_line_items has no such
    // column, so it rides here like lineClass and is merged back by position. The database reads it (app_quote_below_floor).
    lineFixed: (q.items || []).map(function(it){ var v = (it && !it.isComment && it.fixedSell != null && it.fixedSell !== '') ? parseFloat(it.fixedSell) : NaN; return isNaN(v) ? null : v; })
  };
}
function _applyQuoteExtras(target, row){
  var x = (row && row.quote_extras) || {};
  target.equipmentRows = x.equipmentRows || [];
  target.equipmentCost = (x.equipmentCost != null ? x.equipmentCost : 0);
  target.equipDelivery = (x.equipDelivery != null ? x.equipDelivery : 0); // r108
  target.perDiem       = (x.perDiem != null ? x.perDiem : null);
  target.perDiemCost   = (x.perDiemCost != null ? x.perDiemCost : 0);
  target.svcContract   = (x.svcContract != null ? x.svcContract : null);
  target.discountType  = x.discountType || 'amt';
  target.discountValue = (x.discountValue != null ? x.discountValue : 0);
  target.execSummary   = x.execSummary || '';
  target.sentDate      = x.sentDate || null;
  target.wonDate       = x.wonDate || null;
  target.brand         = (x.brand === 'DCC') ? 'DCC' : 'TCSS';   // r186 DCC brand (legacy → TCSS)
  // r64 Proposal Terms: null proposalClauses = pre-feature quote (render falls back to legacy blobs).
  target.proposalClauses = x.proposalClauses || null;
  target.selectedSystems = x.selectedSystems || [];
  // r92 Needs Action "Claim"
  target.claimedBy = x.claimedBy || null;
  target.claimedAt = x.claimedAt || null;
  // r104: itemization presentation (legacy quotes have neither → 'combined' → original rendering).
  target.itemStyle = (x.itemStyle === 'split' || x.itemStyle === 'summary') ? x.itemStyle : 'combined';
  target.showLaborHours = !!x.showLaborHours;
  target.equipSeparateLine = !!x.equipSeparateLine; // r109 (legacy → false)
  target.sectionCollapse = (x.sectionCollapse && typeof x.sectionCollapse==='object') ? x.sectionCollapse : {}; // r110 (legacy → all expanded)
  // r168: merge per-line labor overrides onto the already-hydrated items, by index (= sort_order).
  // Legacy quotes (no lineLabor) keep the defaults set in the mapper (mult 1 / no custom rate / flat 0).
  if (Array.isArray(x.lineLabor) && Array.isArray(target.items)) {
    for (var _li=0; _li<target.items.length; _li++){
      var _L = x.lineLabor[_li]; if (!_L) continue;
      target.items[_li].laborMult = (_L.mult!=null ? _L.mult : 1);
      target.items[_li].laborRate = (_L.rate!=null && _L.rate!=='') ? _L.rate : null;
      target.items[_li].flatLabor = (_L.flat!=null ? _L.flat : 0);
    }
  }
  // r227: deal-reg discount + per-line MSRP/vendor/priceMode (legacy quotes: {} / no MSRP fields).
  target.vendorDiscounts = (x.vendorDiscounts && typeof x.vendorDiscounts==='object') ? x.vendorDiscounts : {};
  if (Array.isArray(x.lineMsrp) && Array.isArray(target.items)) {
    for (var _mi=0; _mi<target.items.length; _mi++){
      var _M = x.lineMsrp[_mi]; if (!_M) continue;
      target.items[_mi].vendor    = _M.vendor || null;
      target.items[_mi].msrp      = (_M.msrp!=null ? _M.msrp : null);
      target.items[_mi].priceMode = _M.priceMode || 'cost';
    }
  }
  // r456: comment lines (legacy quotes: no lineComment → nothing changes)
  if (Array.isArray(x.lineComment) && Array.isArray(target.items)) {
    for (var _ci=0; _ci<target.items.length; _ci++){ if (x.lineComment[_ci] === true) target.items[_ci].isComment = true; else if (x.lineComment[_ci] === false) delete target.items[_ci].isComment; }
  }
  // r644: fixed-price lines (legacy quotes: no lineFixed → every line priced by the margin, unchanged)
  if (Array.isArray(x.lineFixed) && Array.isArray(target.items)) {
    for (var _fi=0; _fi<target.items.length; _fi++){ var _fv = x.lineFixed[_fi]; if (_fv != null && !isNaN(parseFloat(_fv))) target.items[_fi].fixedSell = parseFloat(_fv); else delete target.items[_fi].fixedSell; }
  }
  // r233: per-quote default labor class + per-line class (legacy quotes: 'Standard' → unchanged pricing).
  target.laborClass = x.laborClass || 'Standard';
  if (Array.isArray(x.lineClass) && Array.isArray(target.items)) {
    for (var _ci=0; _ci<target.items.length; _ci++){
      target.items[_ci].laborClass = x.lineClass[_ci] || 'Standard';
    }
  }
  return target;
}

// ============================================================
// r719 (2026-12-31): QUOTE SAVES SEND ONLY WHAT CHANGED (RM in recmerge.js). One builder for the row every quote push
// sends (was copied twice), one mapper for the server row (was inline in the pull), and _quoteMergePush, which every
// quote push now goes through: the editor, the background sweep, approvals, revisions, CRM, duplicate.
// Proven 12/31 on staging Q-2049: two people with the same quote open → the later whole-row save wiped the other's edit.
// ============================================================
var _QUOTE_STATUS_TO_DB = {
  'draft':'Draft','Draft':'Draft','sent':'Sent','Sent':'Sent','review':'Review','Review':'Review',
  'followup':'Review','approved':'Approved','Approved':'Approved','won':'Won','Won':'Won',
  'declined':'Lost','lost':'Lost','Lost':'Lost','rejected':'Rejected','Rejected':'Rejected',
  'expired':'Expired','Expired':'Expired'
};
var _QUOTE_STATUS_FROM_DB = {
  'Draft':'draft','draft':'draft','Sent':'sent','sent':'sent','Review':'followup','review':'followup','Followup':'followup',
  'Approved':'approved','approved':'approved','Won':'approved','won':'approved','Lost':'declined','lost':'declined',
  'Declined':'declined','declined':'declined','Rejected':'declined','rejected':'declined','Expired':'declined','expired':'declined'
};
function _quoteRowFor(q, qId){
  return {
    id: qId,
    quote_number: q.num || null,      customer_name: q.cn || null,
    job_id: null,
    sales_rep_name: q.rep || null,
    ...(q.salesRepId ? { sales_rep_id: q.salesRepId } : {}),   // r411 omit-on-absent
    status: _QUOTE_STATUS_TO_DB[q.status] || 'Draft',
    quote_date: q.dt || getTodayISO(),
    valid_until: q.vu || null,
    job_name: q.jn || null,
    contact_name: q.contactName || null,
    contact_id: q.contactId || null,
    contact_title: q.contactTitle || null,
    phone: q.ph || null,
    email: q.em || null,
    portal_view: q.portalView || null,   // r339
    site_id: q.siteId || null,   // r341
    ...(q.leadId ? { lead_id: q.leadId } : {}),   // r384: omit-on-absent — an old cached copy can't unlink the lead
    site_address: q.adStreet || null,
    site_city: q.adCity || null,
    site_state: q.adState || null,
    site_zip: q.adZip || null,
    customer_id: q.customerId || null,
    quote_type: q.jt || null,
    environment: q.env || null,
    pricing_mode: (q.pricingMode === 'markup' ? 'markup' : 'margin'),
    target_margin: q.targetMargin !== undefined ? q.targetMargin : 35,
    labor_rate: q.laborRate || 100,
    tax_rate: q.taxRate || 0,
    discount: q.discount || 0,
    total_material_cost: q.totalMaterialCost || 0,
    total_labor_hours: q.totalLaborHours || 0,
    labor_sell: q.laborSell || 0,
    material_sell: q.materialSell || 0,
    total_cost: q.totalCost || 0,
    sell_before_tax: q.sellBeforeTax || 0,
    tax_amount: q.taxAmt || 0,
    total_sell: q.total || 0,
    achieved_margin_pct: q.achievedMargin || 0,
    below_margin_floor: !!q.belowMarginFloor,
    margin_bypass:    !!(q.marginBypass && q.marginBypass.enabled),
    margin_bypass_by: (q.marginBypass && q.marginBypass.by) || null,
    margin_bypass_at: (q.marginBypass && q.marginBypass.at) || null,
    scope_notes: q.notes || null,
    internal_notes: (('intNotes' in q) ? q.intNotes : q.internalNotes) || null,   // r718: editor field is intNotes
    quote_terms: q.tc || null,
    priority: q.priority || 'Normal',
    lump_sum_enabled: !!(q.lumpSum && q.lumpSum.enabled),
    lump_sum_label: (q.lumpSum && q.lumpSum.label) || null,
    approval_status: (q.approval && q.approval.status) || null,
    approval_token: q.approvalToken || null,
    show_labor_banner: q.showLaborBanner !== undefined ? !!q.showLaborBanner : true,
    permit_data: q.permits ? JSON.stringify(q.permits) : null,
    proposal_sections: q.proposalSections || null,
    payment_terms: q.pt || 'Net 30',
    followup_date: q.followupDate || null,
    quote_extras: _quoteExtras(q),
    ...(q.ownerCo ? { owner_co: q.ownerCo } : {}),   // r373 omit-on-absent
    created_by: q.createdBy || _currentUser.id   // r410: the creator stays the creator
  };
}
function _quoteItemsFor(q){
  return (Array.isArray(q.items) ? q.items : []).map(function(item, idx){
    return { sort_order: idx, description: item.desc || '', category: item.cat || null, qty: item.qty || 1,
             unit: item.unit || 'ea', material_cost: item.mc || 0, labor_hours: item.lh || 0 };
  });
}
// The server row → the app's quote (the pull uses this too).
function _quoteFromCloudRow(q){
  var _q = {
    id: q.id, num: q.quote_number, cn: q.customer_name, customerId: q.customer_id || null, jn: q.job_name || null,
    ph: q.phone || null, em: q.email || null,
    portalView: q.portal_view || null,   // r339
    ownerCo: q.owner_co || null,          // r373
    siteId: q.site_id || '',   // r341
    leadId: q.lead_id || '',   // r384
    adStreet: q.site_address || null, adCity: q.site_city || null, adState: q.site_state || null, adZip: q.site_zip || null,
    contactName: q.contact_name || null, contactId: q.contact_id || null, contactTitle: q.contact_title || null,
    rep: q.sales_rep_name, salesRepId: q.sales_rep_id || null,   // r411
    ia: (typeof qaFromRow === 'function') ? qaFromRow(q) : { state: q.ia_state || '' },   // r464
    status: _QUOTE_STATUS_FROM_DB[q.status] || 'draft',
    dt: q.quote_date, vu: q.valid_until, jt: q.quote_type, env: q.environment,
    pricingMode: q.pricing_mode, targetMargin: q.target_margin, laborRate: q.labor_rate, taxRate: q.tax_rate, discount: q.discount,
    totalMaterialCost: q.total_material_cost, totalLaborHours: q.total_labor_hours, laborSell: q.labor_sell, materialSell: q.material_sell,
    totalCost: q.total_cost, sellBeforeTax: q.sell_before_tax, taxAmt: q.tax_amount, total: q.total_sell,
    achievedMargin: q.achieved_margin_pct, belowMarginFloor: q.below_margin_floor,
    marginBypass: q.margin_bypass ? { enabled:true, by:q.margin_bypass_by||null, at:q.margin_bypass_at||null } : { enabled:false, by:null, at:null },
    notes: q.scope_notes,
    createdBy: q.created_by || null,   // r410
    internalNotes: q.internal_notes,
    intNotes: q.internal_notes || '',   // r718
    tc: q.quote_terms || null, priority: q.priority,
    lumpSum: q.lump_sum_enabled ? { enabled: true, label: q.lump_sum_label, showItems: true } : null,
    approval: q.approval_status ? { status: q.approval_status } : null,
    approvalToken: q.approval_token || null,
    showLaborBanner: q.show_labor_banner !== undefined ? !!q.show_labor_banner : true,
    pt: q.payment_terms || 'Net 30',
    followupDate: q.followup_date || null,
    permits: q.permit_data ? (function(){ try{ return JSON.parse(q.permit_data); }catch(e){ return null; } })() : null,
    proposalSections: (q.proposal_sections === undefined ? null : q.proposal_sections),
    updatedAt: q.updated_at,
    updatedByName: q.updated_by_name || null,   // r719
    createdAt: q.created_at || null,   // r720: the Created Date survives a download (local calendar day, not UTC)
    createdDate: q.created_at ? (function(){ var d = new Date(q.created_at); return isNaN(d) ? null : d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0'); })() : null,
    items: (q.quote_line_items || []).slice().sort(function(a,b){ return a.sort_order - b.sort_order; }).map(function(li) {
      // r168: per-line labor rides quote_extras.lineLabor (merged in _applyQuoteExtras); these are the defaults.
      return { _id:li.id, desc:li.description, cat:li.category, qty:li.qty, unit:li.unit, mc:li.material_cost, lh:li.labor_hours,
               laborMult:(li.labor_mult!=null?li.labor_mult:1), laborRate:(li.labor_rate!=null?li.labor_rate:null), flatLabor:(li.flat_labor!=null?li.flat_labor:0), laborClass:'Standard' };
    })
  };
  _applyQuoteExtras(_q, q);   // r33
  return _q;
}
// The pricing "box": the line items and every number they produce. Decided as one, so totals always match their items.
var _Q_PRICING_KEYS = ['items','pricing_mode','target_margin','labor_rate','tax_rate','discount','total_material_cost','total_labor_hours',
  'labor_sell','material_sell','total_cost','sell_before_tax','tax_amount','total_sell','achieved_margin_pct','below_margin_floor',
  'margin_bypass','margin_bypass_by','margin_bypass_at','portal_view',
  'x.equipmentRows','x.equipmentCost','x.equipDelivery','x.perDiem','x.perDiemCost','x.svcContract','x.discountType','x.discountValue',
  'x.lineLabor','x.vendorDiscounts','x.lineMsrp','x.laborClass','x.lineClass','x.lineComment','x.lineFixed'];
var _Q_MERGE_SKIP = { id:1, job_id:1, created_by:1 };
// Boxes a person can empty in the editor on purpose (the server's wipe guard lets these through only when named).
var _Q_CLEARABLE = { job_name:1, contact_name:1, contact_title:1, phone:1, email:1, site_address:1, site_city:1, site_state:1, site_zip:1,
  scope_notes:1, internal_notes:1, quote_terms:1, lump_sum_label:1, valid_until:1 };
var _Q_LABELS = { quote_number:'Quote #', customer_name:'Customer', customer_id:'Customer', sales_rep_name:'Sales Rep', sales_rep_id:'Sales Rep',
  status:'Status', quote_date:'Quote Date', valid_until:'Valid Until', job_name:'Job Name', contact_name:'Contact', contact_id:'Contact',
  contact_title:'Contact Title', phone:'Contact Phone', email:'Contact Email', site_id:'Saved job site', lead_id:'Lead',
  site_address:'Site Address', site_city:'Site City', site_state:'Site State', site_zip:'Site Zip', quote_type:'Job Type',
  environment:'Environment', scope_notes:'Scope / Notes', internal_notes:'Internal Notes', quote_terms:'Terms', priority:'Priority',
  lump_sum_enabled:'Lump sum', lump_sum_label:'Lump sum label', approval_status:'Customer approval', approval_token:'Approval link',
  show_labor_banner:'Labor banner', permit_data:'Permits', proposal_sections:'Proposal sections', payment_terms:'Payment Terms',
  followup_date:'Follow-Up Date', owner_co:'Company', pricing:'Line items and pricing', 'x.execSummary':'Executive summary',
  'x.proposalClauses':'Proposal terms', 'x.selectedSystems':'Systems picked for terms', 'x.brand':'Issued under', 'x.itemStyle':'Item display',
  'x.showLaborHours':'Show labor hours', 'x.sentDate':'Sent date', 'x.wonDate':'Won date', 'x.claimedBy':'Claimed by' };
function _quoteFlat(q, qId){
  var r = _quoteRowFor(q, qId), f = {};
  Object.keys(r).forEach(function(k){
    if (k === 'quote_extras') { var x = r.quote_extras || {}; Object.keys(x).forEach(function(xk){ f['x.' + xk] = x[xk]; }); }
    else f[k] = r[k];
  });
  f.items = _quoteItemsFor(q);
  return f;
}
function _qMoney(n){ n = Number(n) || 0; return '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
function _qPricingSummary(flat){ var n = (flat.items || []).length; return _qMoney(flat.total_sell) + ' total, ' + n + ' line' + (n === 1 ? '' : 's'); }
// Remember the server copy as this device's starting point for later saves.
function _quoteSetBase(qObj, force){ try { if (qObj && qObj.id && typeof RM !== 'undefined') RM.setBase('quotes', qObj.id, _quoteFlat(qObj, qObj.id), force); } catch(e){} }
// Put the server's copy into the local list (after a merge the server holds the combined result).
function _quoteFoldLocal(fo){
  if (!fo || !fo.id || typeof DB === 'undefined' || !DB) return;
  DB.quotes = DB.quotes || [];
  var i = DB.quotes.findIndex(function(x){ return x && String(x.id) === String(fo.id); });
  var keep = (i >= 0 && DB.quotes[i]) ? DB.quotes[i] : {};
  var merged = Object.assign({}, fo, { _synced: true });
  if (keep.createdAt) merged.createdAt = keep.createdAt;
  if (keep.createdDate) merged.createdDate = keep.createdDate;   // r720
  if (i >= 0) DB.quotes[i] = merged; else DB.quotes.unshift(merged);
  try { if (typeof _officeMarkSynced === 'function') _officeMarkSynced('quotes', merged); } catch(e){}
}
// THE quote save. opts.interactive → a conflict opens the Keep mine / Use theirs window; otherwise a conflict sends nothing.
// Returns { ok, inserted, error, conflict:'skipped'|'cancelled', theirs:[labels], who }.
// r729 (Q-2101, 12/23 7:21 AM): a save wrote Chris's line ($55 material, 16 hrs) with EVERY total at $0 — $1,796.07 became
// $0.00. Which screen or background path did it can't be told now (no change log then; the server's request logs had
// expired), so the guard sits on the one path every quote save takes: line items that carry money or hours are never
// sent with all-zero totals. An editor save says NOT SAVED; a background save sends everything except the prices; both
// leave a line in the log saying which path tried it, so the next time names its source.
function _qItemsHaveValue(items){
  return (items || []).some(function(it){
    if (!it) return false;
    var qty = parseFloat(it.qty); if (isNaN(qty)) qty = 1; if (!(qty > 0)) return false;
    return (parseFloat(it.mc) || 0) > 0 || (parseFloat(it.lh) || 0) > 0 || (parseFloat(it.fixedSell) || 0) > 0
        || !!(it.labor && (parseFloat(it.labor.flat) || 0) > 0) || (parseFloat(it.flatLabor) || 0) > 0;
  });
}
function _qTotalsAllZero(q){
  return !((Number(q.total) || 0) > 0) && !((Number(q.sellBeforeTax) || 0) > 0) && !((Number(q.totalMaterialCost) || 0) > 0)
      && !((Number(q.laborSell) || 0) > 0) && !((Number(q.materialSell) || 0) > 0) && !((Number(q.totalLaborHours) || 0) > 0);
}
function _qZeroTotalsTrap(q, qId, opts){
  if (!q || !_qItemsHaveValue(q.items) || !_qTotalsAllZero(q)) return false;
  var path = (opts && opts.interactive) ? 'editor save' : ((opts && opts.background) ? 'background save' : 'other save');
  var where = ''; try { where = String((new Error()).stack || '').split('\n').slice(2, 6).map(function(l){ return l.trim(); }).join(' | ').slice(0, 400); } catch(_) {}
  try { if (typeof auditLog === 'function') auditLog('quote_zero_totals_blocked', 'quote', qId, { note: (q.num || 'quote') + ': lines have amounts but every total was $0 — prices not sent (' + path + ') ' + where }); } catch(_) {}
  return true;
}

async function _quoteMergePush(q, qId, opts){
  opts = opts || {};
  if (!_sb || !_currentUser || !q || !qId) return { ok:false, error:'not signed in' };
  if (typeof coStamp === 'function') coStamp('quote', q);   // r373
  var cur = await _sb.from('quotes').select('*, quote_line_items(*)').eq('id', qId).maybeSingle();
  if (cur.error) return { ok:false, error: cur.error.message };
  var mine = _quoteFlat(q, qId);
  // ICEBERG GUARD (SF-7): empty items + a priced quote = loaded without its items → never send the empty list.
  var _qHasValue = (Number(q.total)||0) > 0 || (Number(q.totalMaterialCost)||0) > 0 || (Number(q.materialSell)||0) > 0
                || (Number(q.laborSell)||0) > 0 || (Number(q.totalLaborHours)||0) > 0;
  var _itemsOk = Array.isArray(q.items) && (q.items.length > 0 || (!_qHasValue && !opts.background));
  var _zeroTrap = _qZeroTotalsTrap(q, qId, opts);   // r729
  if (_zeroTrap && (opts.interactive || !cur.data)) {
    return { ok:false, error:'prices did not calculate (the lines have amounts but every total is $0) — nothing was saved. Close the quote, open it again and save.' };
  }
  if (!cur.data) {
    // A new quote: the whole row goes in.
    var ins = await _sb.from('quotes').upsert(_quoteRowFor(q, qId));
    if (ins.error) return { ok:false, error: ins.error.message };
    if (_itemsOk && q.items.length) {
      var _r0 = await _sb.rpc('replace_quote_line_items', { p_quote_id: qId, p_items: mine.items });
      if (_r0 && _r0.error) return { ok:false, error: 'line items: ' + _r0.error.message };
    }
    var fr0 = await _sb.from('quotes').select('*, quote_line_items(*)').eq('id', qId).maybeSingle();
    if (fr0.data) { var fo0 = _quoteFromCloudRow(fr0.data); _quoteSetBase(fo0, true); _quoteFoldLocal(fo0); }
    return { ok:true, inserted:true, theirs:[] };
  }
  var server = _quoteFlat(_quoteFromCloudRow(cur.data), qId);
  var base = (typeof RM !== 'undefined') ? RM.getBase('quotes', qId) : null;
  if (!_itemsOk) { delete mine.items; }
  if (_zeroTrap) { mine = Object.assign({}, mine); if (base) base = Object.assign({}, base); _Q_PRICING_KEYS.forEach(function(k){ delete mine[k]; if (base) delete base[k]; }); }   // r729: a background save keeps the server's prices
  var d = RM.diff(base, mine, server, { groups: { pricing: _Q_PRICING_KEYS }, skip: _Q_MERGE_SKIP });
  var who = cur.data.updated_by_name || null;
  var choice = {};
  if (d.conflicts.length) {
    if (!opts.interactive) return { ok:false, conflict:'skipped', who: who };
    var rows = d.conflicts.map(function(c){
      return { key: c.key, label: _Q_LABELS[c.key] || c.key.replace(/^x\./,'').replace(/_/g,' '),
               mine: c.group ? _qPricingSummary(mine) : c.mine, theirs: c.group ? _qPricingSummary(server) : c.theirs };
    });
    choice = await RM.ask(rows, who, (q.num || 'this quote'));
    if (!choice) return { ok:false, conflict:'cancelled', who: who };
  }
  var sendKeys = d.send.slice(), theirsKeys = d.theirs.slice();
  d.conflicts.forEach(function(c){
    var ks = c.group ? c.keys.filter(function(k){ return !RM.eq(mine[k], server[k]); }) : [c.key];
    if (choice[c.key] === 'mine') ks.forEach(function(k){ sendKeys.push(k); }); else theirsKeys.push(c.group ? 'pricing' : c.key);
  });
  var row = _quoteRowFor(q, qId), payload = {}, xs = null, sendItems = false, clears = [];
  sendKeys.forEach(function(k){
    if (k === 'items') { sendItems = true; return; }
    if (k.indexOf('x.') === 0) { xs = xs || Object.assign({}, cur.data.quote_extras || {}); xs[k.slice(2)] = row.quote_extras[k.slice(2)]; return; }
    payload[k] = row[k];
    if (opts.interactive && _Q_CLEARABLE[k] && RM.norm(row[k]) === '') clears.push(k);
    if (opts.interactive && k === 'total_sell' && !(Number(row[k]) > 0)) clears.push('total_sell');   // r729: a $0 total the person saved on screen is deliberate
  });
  if (xs) payload.quote_extras = xs;
  if (clears.length) payload.clear_fields = clears;
  if (Object.keys(payload).length) {
    var up = await _sb.from('quotes').update(payload).eq('id', qId).select('id');
    if (up.error) return { ok:false, error: up.error.message };
    if (!up.data || !up.data.length) return { ok:false, error: 'your login is not allowed to change this quote' };
  }
  if (sendItems) {
    var _args = { p_quote_id: qId, p_items: mine.items };
    if (mine.items.length === 0) _args.p_allow_clear = true;   // SF-7c: a genuine clear
    var _ri = await _sb.rpc('replace_quote_line_items', _args);
    if (_ri && _ri.error) return { ok:false, error: 'line items: ' + _ri.error.message };
  }
  var fr = await _sb.from('quotes').select('*, quote_line_items(*)').eq('id', qId).maybeSingle();
  if (fr.data) { var fo = _quoteFromCloudRow(fr.data); _quoteSetBase(fo, true); _quoteFoldLocal(fo); }
  var seen = {}, labels = [];
  theirsKeys.forEach(function(k){ var g = (_Q_PRICING_KEYS.indexOf(k) >= 0) ? 'pricing' : k; var l = _Q_LABELS[g] || g.replace(/^x\./,'').replace(/_/g,' '); if (!seen[l]) { seen[l] = 1; labels.push(l); } });
  return { ok:true, sent: sendKeys, theirs: labels, who: who };
}

// ---------------------------------------------------------------------------
// PERF windows (load-on-demand): the sync keeps only a recent working set of the
// big imported-history tables in memory; older rows load on demand when a specific
// record is opened. Keeps the browser from holding (and re-compressing) tens of
// thousands of historical rows on every refresh.
// ---------------------------------------------------------------------------
var WO_EXPENSE_WINDOW_DAYS = 365;
var WO_CHILD_WINDOW_DAYS   = 365;   // r77 (WS-3b): parts/labor/checklist bounded like expenses; older load on-demand per WO
var PO_WINDOW_DAYS         = 365;
// A PO is kept in the working set unless its status means DONE. Using a CLOSED-list
// (rather than an open allow-list) is robust to the legacy CRM-import status strings
// ("Open", "All Received -- Open", "Partially Back Ordered", …) as well as the app's
// native statuses — anything not closed stays in memory regardless of age.
var PO_CLOSED_STATUSES = '("Completed","Received","Matched","Void","Cancelled","Declined","Closed")';
var _ondemandExpWOIds = {};   // wo ids whose full expense set we've already fetched
var _ondemandPOIds    = {};   // po ids fetched on demand (preserve across bounded syncs)

// Ensure ALL expenses for one work order are in DB.woExpenses (older ones may be
// outside the sync window). Safe to call repeatedly; fetches each wo once per session.
async function ensureWOExpensesLoaded(woId){
  if (!woId || !_sb) return;
  if (_ondemandExpWOIds[woId]) return;
  try {
    var r = await _sb.from('wo_expenses').select('*').eq('wo_id', woId);
    if (r && !r.error && Array.isArray(r.data)) {
      if (!DB.woExpenses) DB.woExpenses = [];
      var have = {}; DB.woExpenses.forEach(function(e){ if(e&&e.id) have[e.id]=1; });
      var delWE = (DB.deletedIds && DB.deletedIds.woExpenses) || [];
      r.data.forEach(function(e){
        if (have[e.id] || delWE.indexOf(String(e.id))>=0) return;
        DB.woExpenses.push({ id:e.id, woId:e.wo_id, category:e.category, description:e.description, amount:e.amount, paymentType:e.payment_type, date:e.expense_date, loggedBy:e.logged_by, receiptUrl:e.receipt_url, receiptDocId:e.receipt_doc_id, createdAt:e.created_at, reviewStatus:e.review_status||'pending', reviewNote:e.review_note||'', reviewedBy:e.reviewed_by||'', reviewedAt:e.reviewed_at||'', reimbursed:!!e.reimbursed, reimbursedAt:e.reimbursed_at||'' });
      });
      _ondemandExpWOIds[woId] = 1;
    }
  } catch(e) { /* leave as-is on failure */ }
}

// Ensure expenses for a set of work orders are loaded (used by the vehicle profile so
// its cost rollup is exact). One query, chunked to keep the URL sane.
async function ensureWOExpensesForIds(ids){
  if (!_sb || !ids || !ids.length) return;
  var pending = ids.filter(function(id){ return id && !_ondemandExpWOIds[id]; });
  if (!pending.length) return;
  if (!DB.woExpenses) DB.woExpenses = [];
  var delWE = (DB.deletedIds && DB.deletedIds.woExpenses) || [];
  for (var i=0; i<pending.length; i+=150) {
    var chunk = pending.slice(i, i+150);
    try {
      var r = await _sb.from('wo_expenses').select('*').in('wo_id', chunk);
      if (r && !r.error && Array.isArray(r.data)) {
        var have = {}; DB.woExpenses.forEach(function(e){ if(e&&e.id) have[e.id]=1; });
        r.data.forEach(function(e){
          if (have[e.id] || delWE.indexOf(String(e.id))>=0) return;
          DB.woExpenses.push({ id:e.id, woId:e.wo_id, category:e.category, description:e.description, amount:e.amount, paymentType:e.payment_type, date:e.expense_date, loggedBy:e.logged_by, receiptUrl:e.receipt_url, receiptDocId:e.receipt_doc_id, createdAt:e.created_at, reviewStatus:e.review_status||'pending', reviewNote:e.review_note||'', reviewedBy:e.reviewed_by||'', reviewedAt:e.reviewed_at||'', reimbursed:!!e.reimbursed, reimbursedAt:e.reimbursed_at||'' });
        });
      }
    } catch(e) { /* skip chunk on failure */ }
    chunk.forEach(function(id){ _ondemandExpWOIds[id]=1; });
  }
}

// On-demand loaders for a set of work orders' parts and labor — used by the vehicle
// profile so its Parts/Expenses/Labor cost rollup is exact even for WOs outside the
// normal sync window. Mirror ensureWOExpensesForIds exactly.
var _ondemandPartWOIds = {};
var _ondemandLaborWOIds = {};
async function ensureWOPartsForIds(ids){
  if (!_sb || !ids || !ids.length) return;
  var pending = ids.filter(function(id){ return id && !_ondemandPartWOIds[id]; });
  if (!pending.length) return;
  if (!DB.woParts) DB.woParts = [];
  var delWP = (DB.deletedIds && DB.deletedIds.woParts) || [];
  for (var i=0; i<pending.length; i+=150) {
    var chunk = pending.slice(i, i+150);
    try {
      var r = await _sb.from('wo_parts').select('*').in('wo_id', chunk);
      if (r && !r.error && Array.isArray(r.data)) {
        var have = {}; DB.woParts.forEach(function(p){ if(p&&p.id) have[p.id]=1; });
        r.data.forEach(function(p){
          if (have[p.id] || delWP.indexOf(String(p.id))>=0) return;
          var _np={ id:p.id, woId:p.wo_id, name:p.part_name, partNum:p.part_num, qty:p.quantity, unit:p.unit, unitCost:p.unit_cost, status:p.status, notes:p.notes, requestedBy:p.requested_by, itemId:p.item_id, source:p.source, fromLocation:p.from_location, createdAt:p.created_at, _synced:true };
          DB.woParts.push(_np); if (typeof _officeMarkSynced==='function') _officeMarkSynced('wo_parts', _np);  // r77: seed so windowed sweep won't re-push on-demand rows
        });
      }
    } catch(e) { /* skip chunk on failure */ }
    chunk.forEach(function(id){ _ondemandPartWOIds[id]=1; });
  }
}
async function ensureWOLaborForIds(ids){
  if (!_sb || !ids || !ids.length) return;
  var pending = ids.filter(function(id){ return id && !_ondemandLaborWOIds[id]; });
  if (!pending.length) return;
  if (!DB.woLabor) DB.woLabor = [];
  var delWL = (DB.deletedIds && DB.deletedIds.woLabor) || [];
  for (var i=0; i<pending.length; i+=150) {
    var chunk = pending.slice(i, i+150);
    try {
      var r = await _sb.from('wo_labor').select('*').in('wo_id', chunk);
      if (r && !r.error && Array.isArray(r.data)) {
        var have = {}; DB.woLabor.forEach(function(l){ if(l&&l.id) have[l.id]=1; });
        r.data.forEach(function(l){
          if (have[l.id] || delWL.indexOf(String(l.id))>=0) return;
          var _nl={ id:l.id, woId:l.wo_id, techName:l.tech_name, techId:l.tech_id, entryType:l.entry_type, clockIn:l.clock_in, clockOut:l.clock_out, hours:l.hours, rate:l.rate, notes:l.notes, createdAt:l.created_at, _synced:true };
          DB.woLabor.push(_nl); if (typeof _officeMarkSynced==='function') _officeMarkSynced('wo_labor', _nl);  // r77: seed
        });
      }
    } catch(e) { /* skip chunk on failure */ }
    chunk.forEach(function(id){ _ondemandLaborWOIds[id]=1; });
  }
}

// r77 (WS-3b): load ALL of one work order's parts/labor/checklist (older rows may be outside the
// WO_CHILD_WINDOW_DAYS sync window). Called when a WO's Parts/Labor/Checklist tab is opened. Safe to
// call repeatedly; each WO fetched once per session. Sets _synced:true AND seeds the changed-only
// snapshot (r75), so a just-loaded old row is NOT seen as dirty and re-pushed by the sweep.
var _ondemandChildWOIds = {};
async function ensureWOChildrenLoaded(woId){
  if (!woId || !_sb) return;
  if (_ondemandChildWOIds[woId]) return;
  try {
    var delWP=(DB.deletedIds&&DB.deletedIds.woParts)||[], delWL=(DB.deletedIds&&DB.deletedIds.woLabor)||[], delWCl=(DB.deletedIds&&DB.deletedIds.woChecklist)||[];
    var rp = await _sb.from('wo_parts').select('*').eq('wo_id', woId);
    if (rp && !rp.error && Array.isArray(rp.data)) {
      if (!DB.woParts) DB.woParts=[]; var haveP={}; DB.woParts.forEach(function(p){ if(p&&p.id) haveP[p.id]=1; });
      rp.data.forEach(function(p){ if(haveP[p.id]||delWP.indexOf(String(p.id))>=0) return;
        var _np={ id:p.id, woId:p.wo_id, name:p.part_name, partNum:p.part_num, qty:p.quantity, unit:p.unit, unitCost:p.unit_cost, status:p.status, notes:p.notes, requestedBy:p.requested_by, itemId:p.item_id, source:p.source, fromLocation:p.from_location, createdAt:p.created_at, _synced:true };
        DB.woParts.push(_np); if (typeof _officeMarkSynced==='function') _officeMarkSynced('wo_parts', _np); });
    }
    var rl = await _sb.from('wo_labor').select('*').eq('wo_id', woId);
    if (rl && !rl.error && Array.isArray(rl.data)) {
      if (!DB.woLabor) DB.woLabor=[]; var haveL={}; DB.woLabor.forEach(function(l){ if(l&&l.id) haveL[l.id]=1; });
      rl.data.forEach(function(l){ if(haveL[l.id]||delWL.indexOf(String(l.id))>=0) return;
        var _nl={ id:l.id, woId:l.wo_id, techName:l.tech_name, techId:l.tech_id, entryType:l.entry_type, clockIn:l.clock_in, clockOut:l.clock_out, hours:l.hours, rate:l.rate, notes:l.notes, createdAt:l.created_at, _synced:true };
        DB.woLabor.push(_nl); if (typeof _officeMarkSynced==='function') _officeMarkSynced('wo_labor', _nl); });
    }
    var rc = await _sb.from('wo_checklist').select('*').eq('wo_id', woId);
    if (rc && !rc.error && Array.isArray(rc.data)) {
      if (!DB.woChecklist) DB.woChecklist=[]; var haveC={}; DB.woChecklist.forEach(function(c){ if(c&&c.id) haveC[c.id]=1; });
      rc.data.forEach(function(c){ if(haveC[c.id]||delWCl.indexOf(String(c.id))>=0) return;
        var _nc={ id:c.id, woId:c.wo_id, item:c.item, completed:!!c.completed, completedBy:c.completed_by, completedAt:c.completed_at, createdAt:c.created_at, _synced:true };
        DB.woChecklist.push(_nc); if (typeof _officeMarkSynced==='function') _officeMarkSynced('wo_checklist', _nc); });
    }
    _ondemandChildWOIds[woId] = 1;
  } catch(e) { /* leave as-is on failure */ }
}

// Single source of truth for mapping a purchase_orders row (+ nested po_line_items) to the
// app's PO shape. Used by both the bounded sync pull and the on-demand loader so they can
// never drift apart.
function _mapPORow(p){
  return {
    id:p.id, poNumber:p.po_number, vendorId:p.vendor_id, vendorName:p.vendor_name,
    jobId:p.job_id, woId:p.wo_id, status:p.status, date:p.created_at?p.created_at.split('T')[0]:'',
    dateNeeded:p.date_needed, shipName:p.ship_to_name, shipAddr:p.ship_to_address,
    shipCity:p.ship_to_city, shipState:p.ship_to_state, shipZip:p.ship_to_zip,
    subtotal:p.subtotal, total:p.total, tax:p.tax_amount, freight:p.freight_amount, notes:p.notes,
    approvalRequired:!!p.approval_required, approved:(p.approved!==false), approvedByName:p.approved_by_name, approvedAt:p.approved_at,
    vendorInvNum:p.vendor_invoice_num, vendorInvAmt:p.vendor_invoice_amount,
    readyToPay:!!p.ready_to_pay, rfqId:p.rfq_id||null, createdBy:p.created_by, createdByName:p.created_by_name,
    createdAt:p.created_at, updatedAt:p.updated_at, brand:p.brand||null, ownerCo:p.owner_co||null,   // r373
    items:(p.po_line_items||[]).sort(function(a,b){return (a.sort_order||0)-(b.sort_order||0);}).map(function(li){
      return { id:li.id, desc:li.description, partNum:li.part_num, qtyOrdered:li.qty_ordered, qtyReceived:li.qty_received, unitCost:li.unit_cost, _woPartId:li.wo_part_id||null };
    })
  };
}

// Ensure a purchase order (with its line items) is in DB.purchaseOrders. Older/closed POs
// fall outside the bounded sync; this pulls one on demand when opened/received/printed.
async function ensurePOLoaded(poId){
  if (!poId || !_sb) return null;
  var existing = (DB.purchaseOrders||[]).find(function(p){ return p.id===poId; });
  if (existing) return existing;
  try {
    var r = await _sb.from('purchase_orders').select('*, po_line_items(*)').eq('id', poId).limit(1);
    if (r && !r.error && r.data && r.data[0]) {
      var po = _mapPORow(r.data[0]);
      po._synced = true;
      if (!DB.purchaseOrders) DB.purchaseOrders = [];
      DB.purchaseOrders.unshift(po);
      _ondemandPOIds[po.id] = 1;   // preserve across the next bounded sync
      return po;
    }
  } catch(e) { /* fall through */ }
  return null;
}

// ---------------------------------------------------------------------------
// On-demand invoice fetch (Phase-2 load-on-demand). The sync keeps only a bounded
// working set of invoices in memory; these fetch older/historical ones straight from
// the cloud when a screen needs them, so the browser never has to hold them all.
// ---------------------------------------------------------------------------
async function fetchInvoicesCloud(opts){
  opts = opts || {};
  if (!_sb) return { data: [], error: 'offline' };
  try {
    var q = _sb.from('app_invoices').select('*');
    if (opts.customerId) q = q.eq('data->>customerId', opts.customerId);
    if (opts.customerName) q = q.eq('customer_name', opts.customerName);
    if (opts.search) {
      var s = String(opts.search).replace(/[%,]/g,' ').trim();
      if (s) q = q.or('num.ilike.%'+s+'%,customer_name.ilike.%'+s+'%');
    }
    q = q.order('invoice_date',{ascending:false,nullsFirst:false}).range(opts.offset||0, (opts.offset||0)+(opts.limit||200)-1);
    var r = await q;
    if (r.error) return { data: [], error: r.error };
    var del = (DB.deletedIds && DB.deletedIds.invoices) || [];
    var rows = (r.data||[]).filter(function(x){ return del.indexOf(x.id)===-1; }).map(function(x){ var d=x.data||{}; d._synced=true; if (!d.ownerCo && x.owner_co) d.ownerCo = x.owner_co; return d; });   // r373: + company
    return { data: rows, error: null };
  } catch(e){ return { data: [], error: e.message||e }; }
}
// Per-customer invoice count rollup for the customers LIST card bubble. Invoices are
// load-on-demand (not all in memory), so we fetch one lightweight grouped count from the
// cloud (one row per customer), cache it on DB.invoiceRollup, and let renderCustomers use it.
var _invRollupLoaded = false, _invRollupBusy = false;
function _ensureInvoiceRollup(force){
  if (force) { _invRollupLoaded = false; }
  if (_invRollupLoaded || _invRollupBusy) return;
  if (typeof _sb === 'undefined' || !_sb) return;
  _invRollupBusy = true;
  // r654: read every page. A plain rpc() returns at most 1,000 rows (PostgREST max-rows); prod has 1,346 customers with
  // invoices, so everyone past row 1,000 showed "Invoices 0 / 0" on the Customers list. Ordered so pages don't overlap.
  _sbSelectAll(function(){ return _sb.rpc('customer_invoice_rollup').order('customer_id'); }).then(function(rr){
    _invRollupBusy = false;
    if (rr && !rr.error && Array.isArray(rr.data)) {
      var m = {};
      rr.data.forEach(function(x){ if(x && x.customer_id) m[x.customer_id] = { cnt:+x.cnt||0, open:+x.open_cnt||0 }; });
      DB.invoiceRollup = m; _invRollupLoaded = true;
      if (typeof renderCustomers === 'function' && document.getElementById('cust-tbl')) {
        try { renderCustomers(); } catch(e){}
      }
    }
  }).catch(function(){ _invRollupBusy = false; });
}
// Per-customer work-order count rollup for the customers LIST card bubble (work orders are
// load-on-demand). One lightweight grouped count, cached on DB.woRollup.
var _woRollupLoaded = false, _woRollupBusy = false;
function _ensureWORollup(force){
  if (force) { _woRollupLoaded = false; }
  if (_woRollupLoaded || _woRollupBusy) return;
  if (typeof _sb === 'undefined' || !_sb) return;
  _woRollupBusy = true;
  // r654: same 1,000-row cut as the invoice counts above (prod: 1,533 customers with work orders) — read every page.
  _sbSelectAll(function(){ return _sb.rpc('customer_wo_rollup').order('customer_id'); }).then(function(rr){
    _woRollupBusy = false;
    if (rr && !rr.error && Array.isArray(rr.data)) {
      var m = {};
      rr.data.forEach(function(x){ if(x && x.customer_id) m[x.customer_id] = { cnt:+x.cnt||0 }; });
      DB.woRollup = m; _woRollupLoaded = true;
      if (typeof renderCustomers === 'function' && document.getElementById('cust-tbl')) {
        try { renderCustomers(); } catch(e){}
      }
    }
  }).catch(function(){ _woRollupBusy = false; });
}
async function fetchInvoiceById(id){
  var local = (DB.invoices||[]).find(function(i){ return i.id===id; });
  if (local) return local;
  if (!_sb) return null;
  try {
    var r = await _sb.from('app_invoices').select('*').eq('id', id).limit(1);
    if (r.error || !r.data || !r.data.length) return null;
    var d = r.data[0].data || {}; d._synced=true; if (!d.ownerCo && r.data[0].owner_co) d.ownerCo = r.data[0].owner_co;   // r373
    // cache into memory so downstream reprint/print/pay lookups by id succeed
    if (d.id && !(DB.invoices||[]).some(function(i){return i.id===d.id;})) { (DB.invoices=DB.invoices||[]).push(d); }
    return d;
  } catch(e){ return null; }
}

// Map a work_orders DB row -> the in-memory WO object shape. Shared by the sync pull
// and the on-demand fetchers so all three stay identical.
function _mapWORow(w){
  return { id:w.id, woNumber:w.wo_number, customerId:w.customer_id, customerName:w.customer_name, vehicleId:w.vehicle_id||null, contactId:w.contact_id, description:w.description, workPerformed:w.work_performed, status:w.status, serviceType:w.service_type, priority:w.priority, serviceRep:w.service_rep, refNum:w.reference_num, siteId:w.site_id||'', ...(('site_lat' in w) ? { siteLat:(w.site_lat==null?null:Number(w.site_lat)), siteLng:(w.site_lng==null?null:Number(w.site_lng)), siteRadiusFt:(w.site_radius_ft==null?null:Number(w.site_radius_ft)), siteGeofence:w.site_geofence||'', siteGeoSource:w.site_geo_source||'', siteGeoAt:w.site_geo_at||null } : {}) /* GPS step 1 */, leadId:w.lead_id||'', billTo:w.bill_to||null /* r436 */, siteAddr:w.site_address, siteCity:w.site_city, siteState:w.site_state, siteZip:w.site_zip, laborRate:w.labor_rate, taxRate:w.tax_rate, dateRequested:w.date_requested, ...(('requested_by' in w) ? { requestedBy:w.requested_by||'' } : {}) /* r649 */, dateFollowup:w.date_followup, dateOpened:w.date_opened, dateClosed:w.date_closed, internalNotes:w.internal_notes, invoiceId:w.invoice_id, jobId:w.job_id, quoteId:w.quote_id, quoteRev:(w.quote_rev!=null?w.quote_rev:null), quoteRevId:w.quote_rev_id||null /* r467: set by the database */, assignedTechs:w.assigned_techs||[], assignedTechIds:w.assigned_tech_ids||[], scheduledDate:w.scheduled_date||'', scheduledTime:w.scheduled_time||'', scheduledDuration:(w.scheduled_duration!=null?w.scheduled_duration:null), wtProjectId:w.wt_project_id||null, parentWoId:w.parent_wo_id||null, isChangeOrder:w.is_change_order||false, changeOrderReason:w.change_order_reason||null, createdBy:w.created_by, createdByName:w.created_by_name, createdAt:w.created_at, updatedAt:w.updated_at, brand:w.brand||null, ownerCo:w.owner_co||null, legacyStatus:w.legacy_status||null };   // r373: + ownerCo
}

// On-demand work-order fetch (Phase-2 load-on-demand). The sync keeps only a bounded
// working set of work orders in memory; these fetch older/closed ones from the cloud when
// a screen needs them (WO-list search, customer profile) so the browser never holds all.
async function fetchWorkOrdersCloud(opts){
  opts = opts || {};
  if (!_sb) return { data: [], error: 'offline' };
  try {
    var q = _sb.from('work_orders').select('*');
    if (opts.customerId) q = q.eq('customer_id', opts.customerId);
    if (opts.vehicleId) q = q.eq('vehicle_id', opts.vehicleId);
    if (opts.search) {
      var s = String(opts.search).replace(/[%,]/g,' ').trim();
      if (s) q = q.or('wo_number.ilike.%'+s+'%,customer_name.ilike.%'+s+'%,description.ilike.%'+s+'%,site_address.ilike.%'+s+'%,site_city.ilike.%'+s+'%');
    }
    q = q.order('created_at',{ascending:false}).range(opts.offset||0, (opts.offset||0)+(opts.limit||300)-1);
    var r = await q;
    if (r.error) return { data: [], error: r.error };
    var del = (DB.deletedIds && DB.deletedIds.workOrders) || [];
    var rows = (r.data||[]).filter(function(x){ return del.indexOf(x.id)===-1; }).map(function(x){ var w=_mapWORow(x); w._synced=true; try { _officeMarkSynced('work_orders', w); } catch(e){} return w; });  // r317: seed baseline so the sweep never re-pushes an untouched on-demand WO
    return { data: rows, error: null };
  } catch(e){ return { data: [], error: e.message||e }; }
}
async function fetchWorkOrderById(id){
  var local = (DB.workOrders||[]).find(function(w){ return w.id===id; });
  if (local) return local;
  if (!_sb) return null;
  try {
    var r = await _sb.from('work_orders').select('*').eq('id', id).limit(1);
    if (r.error || !r.data || !r.data.length) return null;
    var w = _mapWORow(r.data[0]); w._synced=true; try { _officeMarkSynced('work_orders', w); } catch(e){}  // r317
    if (w.id && !(DB.workOrders||[]).some(function(x){return x.id===w.id;})) { (DB.workOrders=DB.workOrders||[]).push(w); }
    return w;
  } catch(e){ return null; }
}

// r317 — NO RESURRECTION / NO STALE CLOBBER for work orders outside the cloud working window.
// The boot pull loads only the newest 500 + open WOs. A SYNCED local WO outside that set used to be
// treated as an "offline edit" because the changed-only snapshot is empty on every fresh load and
// _officeDirty() says "unknown → push". Result: every device re-upserted its stale copies — re-INSERTING
// rows deleted on the server (staging "Test Customer" WOs came back 3×, firing "created" bells) and
// overwriting newer edits made elsewhere. Now a synced outside-window WO is checked against the cloud:
//   no cloud row          → 'gone'  (deleted elsewhere) → drop locally, never push
//   local updatedAt newer → 'push'  (a genuine offline edit; saveWorkOrder stamps updatedAt)
//   otherwise             → 'drop'  (untouched copy) → drop from memory, fetched on demand later
function _woOutsideDecision(local, cloudUpdatedAt){
  if (cloudUpdatedAt === undefined) return 'gone';
  return (_tsMs(local && local.updatedAt) > _tsMs(cloudUpdatedAt)) ? 'push' : 'drop';
}
// Returns { push:[...], keep:[...] }. keep = the cloud check could not run (offline / error): hold them
// locally but baseline the snapshot so the sweep never blind-pushes them (a real later edit still pushes).
async function _woReconcileOutsideWindow(list){
  var out = { push: [], keep: [], gone: 0 };
  if (!list || !list.length) return out;
  function _holdAll(){ list.forEach(function(w){ try { _officeMarkSynced('work_orders', w); } catch(e){} out.keep.push(w); }); return out; }
  if (typeof _sb === 'undefined' || !_sb) return _holdAll();
  var ids = list.map(function(w){ return String(w.id); });
  var cloud = {};
  try {
    for (var i = 0; i < ids.length; i += 150) {
      var r = await _sb.from('work_orders').select('id,updated_at').in('id', ids.slice(i, i + 150));
      if (r.error) throw r.error;
      (r.data || []).forEach(function(x){ cloud[String(x.id)] = x.updated_at || ''; });
    }
  } catch(e) { console.warn('[WO sync] outside-window check failed; holding without push', e && (e.message || e)); return _holdAll(); }
  list.forEach(function(w){
    var k = String(w.id);
    var d = _woOutsideDecision(w, Object.prototype.hasOwnProperty.call(cloud, k) ? cloud[k] : undefined);
    if (d === 'push') out.push.push(w);
    else if (d === 'gone') out.gone++;
  });
  if (out.gone) console.info('[WO sync] dropped', out.gone, 'local work order(s) that no longer exist in the cloud (not re-created)');
  return out;
}

// Map a time_entries DB row -> in-memory shape. Shared by the sync pull and on-demand
// fetchers. (Delete-tombstone from DB.deletedIds is applied by the caller.)
// r412: one mapper for a cloud work-day row → the local record (office full download AND a technician's own download).
function _mapWorkDayRow(w){
    return {
      id: w.id, techName: w.tech_name||null, techId: w.tech_id||null, date: w.work_date||null,
      totalPaidMins: w.total_paid_mins, onsiteMins: w.onsite_mins, travelMins: w.travel_mins,
      breakMins: w.break_mins, lunchMins: w.lunch_mins, officeMins: w.office_mins,
      ptoMins: w.pto_mins, vacationMins: w.vacation_mins, holidayMins: w.holiday_mins,
      jobName: w.job_name||'', jobId: w.job_id||null, dayType: w.day_type||null,
      approved: (w.approved!=null)?!!w.approved:undefined, approvedBy: w.approved_by||null,
      lunchFlagged: !!w.lunch_flagged, hasManualEntries: !!w.has_manual_entries,
      autoStopped: !!w.auto_stopped,  // r49: 24h runaway cap flag
      forgotOut: w.forgot_out||undefined,   // r502: ended later at a time the person gave

      corrected: !!w.corrected, corrections: w.corrections||null, events: w.events||null,
      segments: w.segments||null,   // #2: per-destination hour breakdown
      // r46: field-tech work note + its lock + audit (see _workDayToRow).
      workNote: w.work_note||'', noteLocked: !!w.note_locked, noteAudit: w.note_audit||null,
      // r48: day lock + processed-reopen + lock audit.
      dayLocked: !!w.day_locked, payrollUnlocked: !!w.payroll_unlocked, lockAudit: w.lock_audit||null,
      _synced: true   // r355: confirmed by the cloud
    };
}

// r412 (Dawn 2026-12-06, 'clock a teammate … PT has no time showing'): a technician's phone never downloaded day
// records or time entries (both sit in the office-only part of the sync), so My Hours / the timesheet showed only shifts
// that phone clocked itself — time the office or a crew lead entered for them (team clock, manual entry, corrections) was
// invisible to them. Download THIS person's own records (by name, last 60 days + any still-open entry) and merge them
// the same way the office download does: cloud copy wins, never-sent local rows are kept, other people's rows untouched.
async function _pullMyTimeRecords(delTime){
  if (typeof _sb === 'undefined' || !_sb || typeof _currentUser === 'undefined' || !_currentUser) return;
  var me = _currentUser.full_name || ''; if (!me) return;
  var since = new Date(Date.now() - 60*86400000).toISOString().slice(0,10);
  delTime = delTime || [];
  var wd = await _sb.from('app_work_days').select('*').eq('tech_name', me).gte('work_date', since);
  if (!wd.error && Array.isArray(wd.data)) {
    var cloudIds = new Set(wd.data.map(function(w){ return String(w.id); }));
    var keep = (DB.workDays||[]).filter(function(w){
      if (!w || !w.id) return false;
      if (w.techName !== me || (w.date && w.date < since)) return true;          // not in this download's range
      return !cloudIds.has(String(w.id)) && _keepCloudMissing('app_work_days', w);  // r355: an unsent local row only
    });
    var mapped = wd.data.map(_mapWorkDayRow);
    mapped.forEach(function(m){ if (m && m.id) _officeMarkSynced('app_work_days', m); });
    DB.workDays = mapped.concat(keep);
  }
  var te1 = await _sb.from('time_entries').select('*').eq('tech_name', me).gte('entry_date', since);
  var te2 = await _sb.from('time_entries').select('*').eq('tech_name', me).is('end_time', null);
  if (!te1.error && !te2.error) {
    var seen = {}, rows = [];
    (te1.data||[]).concat(te2.data||[]).forEach(function(r){ if (!seen[r.id]) { seen[r.id] = 1; rows.push(r); } });
    var tIds = new Set(rows.map(function(t){ return String(t.id); }));
    var keepT = (DB.timeEntries||[]).filter(function(t){
      if (!t || !t.id) return false;
      if (tIds.has(String(t.id))) return false;
      if (t.techName !== me) return true;                       // someone else's row on this device — untouched
      return t._synced !== true;                                // mine: keep only never-sent rows
    });
    var mappedT = rows.map(function(t){ var m = _mapTimeRow(t); m._synced = true; if (delTime.indexOf(String(t.id)) >= 0) m.deleted = true; return m; });
    mappedT.forEach(function(m){ if (m && m.id) _officeMarkSynced('time_entries', m); });
    DB.timeEntries = mappedT.concat(keepT);
  }
}

function _mapTimeRow(t){
  return {
    id: t.id,
    techName: t.tech_name || null, date: t.entry_date || null,
    entryType: t.entry_type || 'regular',
    startTime: t.start_time || null, endTime: t.end_time || null,
    totalHours: t.total_hours, totalMins: t.total_mins,
    isPaid: t.is_paid, woId: t.wo_id || null, jobId: t.job_id || null,
    woLabel: t.wo_label || null, notes: t.notes, gpsReason: t.gps_reason || null,
    isManual: !!t.is_manual, addedBy: t.added_by || null, addedAt: t.added_at || null,
    lastEditedBy: t.last_edited_by || null, lastEditedAt: t.last_edited_at || null,
    auditTrail: Array.isArray(t.audit_trail) ? t.audit_trail : (function(){ try { return JSON.parse(t.audit_trail||'[]'); } catch(e){ return []; } })(),
    deleted: (t.deleted === true),
    deletedBy: t.deleted_by || null, deletedAt: t.deleted_at || null,
    userId: t.user_id, teamMemberId: t.team_member_id,
    clockIn: t.clock_in, clockOut: t.clock_out, breakMinutes: t.break_minutes||0,
    gpsLat: t.gps_lat, gpsLng: t.gps_lng,
    isApproved: !!t.is_approved, approvedBy: t.approved_by,
    createdAt: t.created_at
  };
}
// On-demand time-entry fetch (bounded working set keeps only recent+unsettled). These pull
// older/settled entries from the cloud for reports/timesheet history.
async function fetchTimeEntriesCloud(opts){
  opts = opts || {};
  if (!_sb) return { data: [], error: 'offline' };
  try {
    var q = _sb.from('time_entries').select('*');
    if (opts.techName) q = q.eq('tech_name', opts.techName);
    if (opts.woId)     q = q.eq('wo_id', opts.woId);
    if (opts.dateFrom) q = q.gte('entry_date', opts.dateFrom);
    if (opts.dateTo)   q = q.lte('entry_date', opts.dateTo);
    q = q.order('entry_date',{ascending:false}).range(opts.offset||0, (opts.offset||0)+(opts.limit||1000)-1);
    var r = await q;
    if (r.error) return { data: [], error: r.error };
    var del = (DB.deletedIds && DB.deletedIds.timeEntries) || [];
    var rows = (r.data||[]).filter(function(x){ return del.indexOf(String(x.id))<0; }).map(function(x){ var m=_mapTimeRow(x); m._synced=true; if (typeof _officeMarkSynced==='function') _officeMarkSynced('time_entries', m); return m; });  // r76: seed so on-demand settled rows aren't re-pushed
    return { data: rows, error: null };
  } catch(e){ return { data: [], error: e.message||e }; }
}
async function fetchTimeEntryById(id){
  var local = (DB.timeEntries||[]).find(function(t){ return t.id===id; });
  if (local) return local;
  if (!_sb) return null;
  try {
    var r = await _sb.from('time_entries').select('*').eq('id', id).limit(1);
    if (r.error || !r.data || !r.data.length) return null;
    var m = _mapTimeRow(r.data[0]); m._synced=true;
    if (m.id && !(DB.timeEntries||[]).some(function(t){return t.id===m.id;})) { (DB.timeEntries=DB.timeEntries||[]).push(m); }
    return m;
  } catch(e){ return null; }
}

// ---------------------------------------------------------------------------
// Server-authoritative business-number allocation (migration _17).
// Every human-facing sequence number (Q-, J-, WO-, PO-, INV-) is allocated by
// the atomic next_number() RPC, so two devices can never mint the same number.
// `localFloor` is the highest number this device currently knows about for the
// sequence; the server never issues at or below it, so numbering only moves
// FORWARD even if this device is behind on sync. Offline / not-signed-in falls
// back to a self-healing local increment (best-effort — a rare offline number
// is reconciled the next time the server allocates above the local floor).
// Always returns a Promise<number>. Callers format the prefix/padding.
// ---------------------------------------------------------------------------
async function allocNumber(seqName, localFloor) {
  var floor = parseInt(localFloor, 10); if (!(floor >= 0)) floor = 0;
  try {
    if (_sb && _currentUser) {
      var res = await _sb.rpc('next_number', { p_seq: seqName, p_floor: floor });
      if (res && !res.error && res.data != null) {
        var n = parseInt(res.data, 10);
        if (n > 0) {
          DB._seqCache = DB._seqCache || {};
          DB._seqCache[seqName] = n;   // remember last server value for offline fallback
          return n;
        }
      }
      if (res && res.error) console.warn('[allocNumber] RPC error for', seqName, res.error.message);
    }
  } catch (e) {
    console.warn('[allocNumber] falling back to local for', seqName, e && e.message);
  }
  // Offline / not-signed-in fallback: self-healing local increment.
  DB._seqCache = DB._seqCache || {};
  var base = Math.max(DB._seqCache[seqName] || 0, floor);
  DB._seqCache[seqName] = base + 1;
  return base + 1;
}

// Max integer embedded in a business-number field across a set of rows, using
// the entity's own prefix regex — the "floor" passed to allocNumber so the
// server sequence can never dip below a number already present locally.
function _maxNum(arr, getStr, re) {
  var mx = 0;
  (arr || []).forEach(function (o) {
    try {
      var m = re.exec(String((getStr(o)) || ''));
      if (m && m[1]) { var n = parseInt(m[1], 10); if (n > mx) mx = n; }
    } catch (e) {}
  });
  return mx;
}

// ---- AUTH — Email + Password ----
async function signIn(email, password) {
  if (!_sb) return { error: { message: 'Not connected' } };
  var result = await _sb.auth.signInWithPassword({
    email: email.trim(),
    password: password
  });
  if (!result.error) {
    try { _authRememberEmail(email); } catch(_){}   // r526
    await loadCurrentUserProfile();
    hideAuthModal();
    showToast('Welcome back, ' + (_currentUser ? _currentUser.full_name.split(' ')[0] : '') + '!', 'success');
    if (localStorage.getItem(_envKey('_skipNextPull')) === '1') {
      localStorage.removeItem(_envKey('_skipNextPull'));
      showToast('Import complete ✓', 'success', 3000);
    } else {
      syncAllFromCloud();
    }
    startClockInReminder();
    setTimeout(flushOfflineQueue, 2000);
    // Check for unfinished quote draft after login
    setTimeout(_checkQQDraftOnLogin, 2500);
    setTimeout(function initPhase2() {
      // Phase 2 init — runs 500ms after login
      // Re-enforce role permissions after all syncs have settled
      if (_currentUser) applyRolePermissions(_currentUser.role);
      // Start location morning detection for field techs
      if (typeof startMorningDetection === 'function') startMorningDetection();
      // Restore clock session if tech was previously clocked in
      if (typeof restoreClockSession === 'function') restoreClockSession();
      // Render correct dashboard based on role
      if (_currentUser && _currentUser.role === 'helper_tech') {
        if (typeof wtRenderTechDashboard === 'function') wtRenderTechDashboard();
      } else if (typeof renderDash === 'function') {
        renderDash();
      }
      if (_currentUser) applyRolePermissions(_currentUser.role);
      // Run self-test to catch permission issues early
      setTimeout(function(){
        if (_currentUser) runPermissionsSelfTest(_currentUser.role);
      }, 1000);
    }, 500);
    setTimeout(initPhase3, 800);
    startSessionTimeout();
    startAutoSync();
    startNotifPoll();
    // r25: if offline edits are pending from a prior session (set by saveDB while offline), push them
    // up once we're authed + online. Covers the reload-while-offline-then-online case the 'online'
    // event can't (it never fires if the tab reopens already online).
    setTimeout(function(){ try { if (localStorage.getItem(_envKey('probid_pendingPush'))) _flushLocalChanges('load-pending'); } catch(e){} }, 5000);
  }
  return result;
}

async function signOut() {
  stopAutoSync();
  clearTimeout(_sessionTimer);
  // Fire push in background but don't wait — reload immediately
  if (_sb) {
    // r409: wait (up to 10 s) for pending changes to reach the cloud — the saved copy is now per person, so changes left
    // unsent here would be set aside when the next person signs in on this browser
    try { await Promise.race([Promise.resolve(pushAllToCloud()), new Promise(function(r){ setTimeout(r, 10000); })]); } catch(e) {}
    // r433: signing out clears this device's copy of company data — unless changes still haven't reached the cloud.
    // Then the person chooses: stay signed in, or sign out and KEEP the copy (it stays theirs; the next sign-in here sends
    // it; anyone else signing in here gets it set aside, never shown or sent — r409).
    var _unsentN = 0, _pending = false;
    try { var _u = JSON.parse(localStorage.getItem(_envKey('probid_unsent')) || 'null'); _unsentN = (_u && _u.n) || 0; } catch(e){}
    try { _pending = localStorage.getItem(_envKey('probid_pendingPush')) === '1'; } catch(e){}
    if (_unsentN || _pending) {
      var _go = (typeof showConfirm === 'function')
        ? await showConfirm((_unsentN ? _unsentN + ' change(s)' : 'Some changes') + ' on this device haven’t reached the cloud yet.\n\nIf you sign out now they stay on this device and are sent the next time you sign in here.', { title: 'Not everything is saved to the cloud', okLabel: 'Sign out anyway', cancelLabel: 'Stay signed in' })
        : true;
      if (!_go) { try { startAutoSync(); } catch(e){} return; }
    } else {
      try { _clearDeviceCopy(); } catch(e){}
    }
    try { await _sb.auth.signOut({ scope: 'local' }); } catch(e) {}
  }
  window.location.reload();
}
// r433: remove this device's saved copy of company data (the main cache + the two backup snapshots). The cloud is the
// record; the next sign-in downloads what that person may see. Called only when nothing is waiting to be sent.
function _clearDeviceCopy(){
  try { window.__probidNoPersist = true; } catch(e){}   // nothing may write the copy back before the page reloads
  try { localStorage.removeItem(DB_KEY); } catch(e){}
  try { localStorage.removeItem(_envKey('probid_unsent')); localStorage.removeItem(_envKey('probid_pendingPush')); } catch(e){}
  try {
    [BACKUP_LASTGOOD_KEY, BACKUP_DAILY_KEY].forEach(function(b){
      try { localStorage.removeItem(_bkAtKey(b)); } catch(e){}
      if (typeof idbDel === 'function') idbDel(_bkKey(b)).catch(function(){});
    });
  } catch(e){}
}

function updateUserBadge(profile) {
  if (!profile) return;
  // Update topbar badge circle
  var badge = document.getElementById('user-badge');
  if (badge) {
    var initials = (profile.full_name||'?').split(' ').map(function(w){ return w[0]||''; }).slice(0,2).join('').toUpperCase();
    badge.textContent = initials || '?';
    var roleColors = {owner:'#1565c0',manager:'#2e7d32',back_office:'#e65100',lead_tech:'#6a1b9a',helper_tech:'#546e7a'};
    badge.style.background = roleColors[profile.role] || '#546e7a';
  }
  // Update topbar name
  var nameBadge = document.getElementById('user-name-badge');
  if (nameBadge) nameBadge.textContent = (profile.full_name||'').split(' ')[0];
  try { if (typeof coHeaderApply === 'function') coHeaderApply(); } catch(e){}   // r454: header follows the person's home company
  // Update user menu
  var menuName = document.getElementById('user-menu-name');
  var menuRole = document.getElementById('user-menu-role');
  if (menuName) menuName.textContent = profile.full_name || '';
  var roleLabels = {owner:'Owner',manager:'Manager',back_office:'Back Office',lead_tech:'Lead Technician',helper_tech:'Field Technician'};
  if (menuRole) menuRole.textContent = roleLabels[profile.role] || profile.role || '';
}

async function loadCurrentUserProfile() {
  // r330b: the December year-end notice only ran on a password sign-in (signIn), never on a restored session or a
  // magic-link arrival — so most days it never showed. Every start-up path comes through here; once per page.
  if (!window._yearEndNoticeScheduled && typeof checkYearEndForfeiture==='function'){
    window._yearEndNoticeScheduled = true;
    setTimeout(function(){ try { checkYearEndForfeiture(); } catch(e){} }, 12000);
  }
  // r340: recover payroll days that were saved on this device but never reached the cloud (clock-outs before r340
  // were left to the background save). Once per page, after the first sync has had time to run.
  // r341: load the saved job sites once per page (small table; pickers also load on demand)
  if (!window._sitesLoadScheduled && typeof sitesLoad==='function'){ window._sitesLoadScheduled = true; setTimeout(function(){ try { sitesLoad(); } catch(e){} }, 6000); }
  if (!window._wdFlushScheduled && typeof _flushUnsentWorkDays==='function'){
    window._wdFlushScheduled = true;
    setTimeout(function(){ try { _flushUnsentWorkDays(); } catch(e){} }, 20000);
  }
  if (!_sb) { console.warn('[Profile] No Supabase client'); return; }
  var session = await _pbSessionTimed(6000);   // r513: never hangs on a weak signal
  if (!session || !session.data || !session.data.session) { console.warn('[Profile] No session'); return; }
  var uid = window.__PB_VIEW_AS || session.data.session.user.id;   // r619: a View As tab loads the viewed person
  var email = session.data.session.user.email;
  // r619: before showing anything, prove the DATABASE is answering as the viewed person and read-only. If the server
  // switch isn't on (database update not run yet) the data would be the owner's under the viewed person's name — stop.
  if (window.__PB_VIEW_AS) {
    var _va = null; try { _va = await _sb.rpc('view_as_whoami'); } catch(e){ _va = { error: e }; }
    var _vd = _va && _va.data;
    if (!_vd || _va.error || String(_vd.uid) !== String(window.__PB_VIEW_AS) || _vd.read_only !== true) {
      _currentUser = null;
      try { document.body.innerHTML = '<div style="font-family:Arial,sans-serif;max-width:520px;margin:80px auto;padding:24px;border:1px solid #ffcc80;background:#fff3e0;border-radius:10px;color:#8a4b00">' +
        '<h2 style="margin-top:0">View As is not available here</h2><p>The database did not switch to that person' +
        ((_va && _va.error && _va.error.message) ? ' (' + String(_va.error.message).replace(/[<>&]/g,'') + ')' : '') +
        ', so this tab would show <b>your</b> data under their name. Nothing was loaded. Only an owner can use View As, and the r619 database update must be run.</p><p>Close this tab.</p></div>'; } catch(e){}
      return;
    }
  }
  console.log('[Profile] Loading for uid:', uid, 'email:', email);
  _bootMark('profile-ask');
  // r513: 8 s limit — on a weak signal fall to the profile saved on this device (below), never a blank "?"
  var res = await _pbTimed(_sb.from('profiles').select('*').eq('id', uid).single(), 8000, function(){ return { data: null, error: { message: 'timed out (weak signal)' } }; });
  _bootMark('profile-' + (res.data ? 'got' : 'none'));
  console.log('[Profile] Result:', res);
  if (res.data && res.data.is_active === false) {
    // AZ-6 onboarding: a pending (or deactivated) account has NO access — the database
    // denies it everywhere (current_app_role() is null for inactive users). Show a clear
    // blocking screen instead of a half-working UI, and don't establish a session identity.
    //
    // BUT first: if this invitee arrived via a one-time magic link and has NEVER chosen a
    // password, let them set one NOW — before the pending wall. Otherwise the single-use
    // link is spent on the pending screen and, once an admin approves them, they have no
    // credential to return with ("log in → nothing happens"). Setting the password first
    // means that after approval they simply sign in with their email + password.
    var _sMeta = ((session.data.session.user || {}).user_metadata) || {};
    if (_sMeta.password_set !== true) {
      _showSetPasswordGate({ recovery: false, name: res.data.full_name || email });
      return; // gate saves the password, then re-runs loadCurrentUserProfile → pending screen
    }
    _currentUser = null;
    _showPendingApprovalScreen(res.data.full_name || email);
    return;
  }
  if (res.data) {
    _currentUser = res.data;
    try { if (typeof _cacheOwnerCheck === 'function') _cacheOwnerCheck(uid); } catch(e){}   // r409: this browser's saved copy is this person's
    // r383: profiles has no email column, so the signed-in person's email was never on _currentUser — every
    // email-based identity check (tool loans, the DCC-default letterhead list) silently fell back to names.
    // Carry the login email from the auth session (in memory + in the offline cache).
    if (email && !_currentUser.email && !window.__PB_VIEW_AS) _currentUser.email = String(email).trim().toLowerCase();   // r619: never the owner's email on a viewed person
    try { if (typeof coLoadRegistry === 'function') coLoadRegistry(); } catch(e){}   // r373: companies registry (cached for offline)
    // r17: cache the profile so identity + role + permissions survive going offline (field techs
    // with no signal). Restored below when the profiles network call can't be reached.
    try { localStorage.setItem('probid_profileCache', JSON.stringify({ uid: uid, profile: _currentUser, at: Date.now() })); } catch(e){}
    // Legacy role alias: office staff were seeded with role 'office', but the permission
    // matrix + role gates standardized on 'back_office'. Without this, an 'office' user
    // fails every hasPermission() check and is locked out of their own job. Normalize to
    // the canonical role so all permission checks resolve correctly.
    if (_currentUser.role === 'office') _currentUser.role = 'back_office';
    applyRolePermissions(_currentUser.role);
    updateUserBadge(_currentUser);
    _viewAsBanner();   // r619
    setTimeout(_bootReportStuck, 5000);   // r487: a previous start that got stuck → audit log, now that we can write
    // If this boot arrived with a deep-link hash (#/invoices), land on that page
    // instead of the default. No-op when there is no explicit valid hash.
    if (typeof _applyBootRoute === 'function') setTimeout(_applyBootRoute, 0);
    // Load this user's personal menu prefs (favorites / hide / collapse) from the
    // cloud, then apply them over the role menu. Safe if it fails (menu just shows
    // the role default).
    if (typeof loadUiPrefs === 'function') loadUiPrefs();
    console.log('[Profile] Loaded:', _currentUser.full_name, _currentUser.role);
    // Re-apply after page renders
    setTimeout(function(){ applyRolePermissions(_currentUser.role); }, 300);
    setTimeout(function(){ applyRolePermissions(_currentUser.role); }, 1000);
    // Load WT notifications for this user
    setTimeout(function(){ if(typeof wtLoadNotifications==='function') wtLoadNotifications(); }, 1500);
    setTimeout(function(){ if(typeof _startNotificationChecks==='function') _startNotificationChecks(); }, 4000);
    // (r175) Seed default notification rules once per tenant so a brand-new company isn't silent on
    // critical PO events. Idempotent + owner-gated; runs after settings/rules have loaded.
    setTimeout(function(){ if(typeof nrEnsureDefaults==='function') nrEnsureDefaults(); }, 7000);
    setTimeout(function(){ if(typeof _maybeShowBackOfficeWelcome==='function') _maybeShowBackOfficeWelcome(); }, 1800);
    // Live permission refresh: pick up role / access changes made by an admin in
    // another session WITHOUT requiring this user to reload (see startPermRefresh).
    if (typeof startPermRefresh === 'function') startPermRefresh();
    _startLiveTimers();   // r530: bell poll + auto-download on EVERY start, not only after typing a password
    // App-lock / session security: evaluate the lock state and offer PIN setup
    // (no-op unless the per-site Security setting is ON). See js/applock.js.
    try { if (window.AppLock && !window.__PB_VIEW_AS) setTimeout(function(){ window.AppLock.onAuthed(); }, 400); } catch (e) {}   // r619: no PIN set-up in a View As tab
  } else {
    console.warn('[Profile] No profile row found. Error:', res.error);
    if (window.__PB_VIEW_AS) {   // r619: never fall back to a made-up person in a View As tab
      _currentUser = null;
      showToast('View As could not load that person (' + ((res.error && res.error.message) || 'not found') + '). Only an owner can use View As. Close this tab.', 'error', 12000);
      return;
    }
    // r17: offline / transient network failure — restore the last-known profile from cache so the
    // tech keeps their REAL name, role and permissions with no signal (instead of a "?" identity
    // with helper-tech perms). Only trust a cache entry for THIS same user id.
    var _cachedProfile = null;
    try {
      var _pc = JSON.parse(localStorage.getItem('probid_profileCache') || 'null');
      if (_pc && _pc.uid === uid && _pc.profile) _cachedProfile = _pc.profile;
    } catch(e){}
    if (_cachedProfile) {
      _currentUser = _cachedProfile;
      try { if (typeof _cacheOwnerCheck === 'function') _cacheOwnerCheck(uid); } catch(e){}   // r409
      if (_currentUser.role === 'office') _currentUser.role = 'back_office';
      applyRolePermissions(_currentUser.role);
      updateUserBadge(_currentUser);
      if (typeof _applyBootRoute === 'function') setTimeout(_applyBootRoute, 0);
      console.log('[Profile] Restored from offline cache:', _currentUser.full_name, _currentUser.role);
      _startLiveTimers();   // r530
      setTimeout(function(){ applyRolePermissions(_currentUser.role); }, 300);
      try { if (window.AppLock) setTimeout(function(){ window.AppLock.onAuthed(); }, 400); } catch (e) {}
      return;
    }
    // No cache — safe minimal fallback with limited permissions
    _currentUser = {
      id: uid,
      full_name: email.split('@')[0],
      role: 'helper_tech',
      email: email
    };
    applyRolePermissions(_currentUser.role);
    updateUserBadge(_currentUser);
    showToast('Profile not found for ' + email + ' — contact your administrator.', 'error', 8000);
  }
}

// AZ-6: blocking screen for a pending/deactivated account (is_active=false).
function _showPendingApprovalScreen(name) {
  var ov = document.getElementById('pending-approval-overlay');
  if (!ov) { ov = document.createElement('div'); ov.id = 'pending-approval-overlay'; document.body.appendChild(ov); }
  var first = ((name||'').split(' ')[0]) || 'there';
  ov.style.cssText = 'position:fixed;inset:0;z-index:2000000;background:#0d1b2a;color:#fff;display:flex;align-items:center;justify-content:center;text-align:center;padding:24px;font-family:system-ui,Arial,sans-serif';
  ov.innerHTML =
    '<div style="max-width:460px">'+
      '<div style="font-size:48px;margin-bottom:12px">⏳</div>'+
      '<h2 style="margin:0 0 10px;font-size:22px">Account Pending Approval</h2>'+
      '<p style="font-size:15px;line-height:1.6;color:#cfd8e3">Hi '+escHtml(first)+' — your login works, but an administrator still needs to activate your account and set your access before you can use ProBid.</p>'+
      '<p style="font-size:13px;color:#90a4ae;margin-top:16px">Please contact your administrator. Once you’re approved, refresh this page.</p>'+
      '<div style="margin-top:18px">'+
        '<button onclick="location.reload()" style="background:#1565c0;color:#fff;border:none;border-radius:8px;padding:10px 20px;font-size:14px;font-weight:700;cursor:pointer">↻ Refresh</button> '+
        '<button onclick="(async function(){try{await _sb.auth.signOut({ scope: \'local\' });}catch(e){}location.reload();})()" style="background:none;border:1px solid #456;color:#cfd8e3;border-radius:8px;padding:10px 16px;font-size:14px;cursor:pointer">Sign out</button>'+
      '</div>'+
    '</div>';
}

// One-time friendly welcome for office (back_office) staff on their first login.
// Keeps the very first minute from being a blank-app stare: warm greeting, a few
// concrete things to try, and where to leave impressions. Shows once per user.
function _maybeShowBackOfficeWelcome() {
  try {
    if (!_currentUser || _currentUser.role !== 'back_office') return;
    var key = 'probid_welcome_seen_' + _currentUser.id;
    try { if (localStorage.getItem(key)) return; } catch(e) {}
    var first = ((_currentUser.full_name||'').split(' ')[0]) || 'there';
    var ov = document.getElementById('bo-welcome-overlay');
    if (!ov) { ov = document.createElement('div'); ov.id = 'bo-welcome-overlay'; document.body.appendChild(ov); }
    ov.style.cssText = 'position:fixed;inset:0;z-index:1900000;background:rgba(13,27,42,.55);display:flex;align-items:center;justify-content:center;padding:20px;font-family:system-ui,Arial,sans-serif';
    ov.innerHTML =
      '<div style="max-width:520px;background:#fff;border-radius:14px;box-shadow:0 20px 60px rgba(0,0,0,.3);overflow:hidden">'+
        '<div style="background:#1565c0;color:#fff;padding:20px 24px">'+
          '<div style="font-size:22px;font-weight:800;margin-bottom:2px">Welcome to ProBid, '+escHtml(first)+'! 👋</div>'+
          '<div style="font-size:13px;opacity:.9">You\'re one of the first to take it for a spin — thank you.</div>'+
        '</div>'+
        '<div style="padding:22px 24px;color:#37474f;font-size:14px;line-height:1.6">'+
          '<div style="font-weight:700;margin-bottom:8px">A few things worth trying first:</div>'+
          '<ul style="margin:0 0 14px;padding-left:20px">'+
            '<li>Open <strong>Work Orders</strong> and look through a real job.</li>'+
            '<li>Browse <strong>Customers</strong> &amp; <strong>Contacts</strong> — search for one you know.</li>'+
            '<li>Peek at <strong>Invoices</strong> and the <strong>Reports</strong> page.</li>'+
            '<li>Try building a <strong>Quote</strong> (a manager sends it out — you draft it).</li>'+
          '</ul>'+
          '<div style="background:#f0f4f8;border-radius:8px;padding:12px 14px;font-size:13px">'+
            '💬 <strong>Your impressions matter most.</strong> Jot down anything confusing, missing, '+
            'or clunky as you go, and pass it to Joe — that\'s exactly what this first look is for.</div>'+
        '</div>'+
        '<div style="padding:0 24px 22px;text-align:right">'+
          '<button id="bo-welcome-close" style="background:#1565c0;color:#fff;border:none;border-radius:8px;padding:11px 22px;font-size:14px;font-weight:700;cursor:pointer">Let’s go →</button>'+
        '</div>'+
      '</div>';
    var close = function(){ try { localStorage.setItem(key,'1'); } catch(e){} if (ov && ov.parentNode) ov.parentNode.removeChild(ov); };
    var btn = document.getElementById('bo-welcome-close'); if (btn) btn.onclick = close;
    ov.addEventListener('click', function(e){ if (e.target === ov) close(); });
  } catch(e) { /* never block login on the welcome */ }
}

// ── Role permission system ───────────────────────────────────────────────────
// enforceNavPermissions() is called from goPage() on every navigation.
// That is the single enforcement point. No timers, no observers, no CSS tricks.

// AZ-3: who may DELETE a top-level office record (work order, PO, contract,
// managed-service contract). Same office/management set as payments. This is the
// client layer for UX + defense in depth; migration _12 enforces it at the DB so
// it holds even if _currentUser is tampered with in the console.
function _canDeleteOfficeRecords() {
  return !!(typeof _currentUser !== 'undefined' && _currentUser &&
            ['owner','manager','back_office'].indexOf(_currentUser.role) >= 0);
}

var _activeRole = null;

function applyRolePermissions(role) {
  _activeRole = role || 'helper_tech';
  // Hide + New Quote button for field techs
  var newQuoteBtns = document.querySelectorAll('[data-action="newQuote"], #topbar-new-quote-btn');
  newQuoteBtns.forEach(function(btn){
    btn.style.display = (role === 'helper_tech') ? 'none' : '';
  });

  // Mobile nav switching
  var isTech = (_activeRole === 'helper_tech');
  document.querySelectorAll('.mob-role-default').forEach(function(el){
    el.style.display = isTech ? 'none' : '';
  });
  document.querySelectorAll('.mob-role-tech').forEach(function(el){
    el.style.display = isTech ? '' : 'none';
  });
  // Enforce immediately on login
  enforceNavPermissions();
  if (typeof renderMobileNav === 'function') setTimeout(renderMobileNav, 0);   // r388: favorites + ☰ More (after the nav is enforced)
  if (role === 'owner') setTimeout(renderPermissionsEditor, 200);
}

function enforceNavPermissions() {
  var role = _activeRole || (_currentUser ? _currentUser.role : null);
  if (!role) return;

  // Get page visibility from permissions matrix
  var perms = {};
  if (role === 'owner') {
    // Owner sees everything — skip all hiding
    document.querySelectorAll('.nav-item[data-page]').forEach(function(el){
      el.style.removeProperty('display');
    });
    document.querySelectorAll('.nav-group').forEach(function(g){
      g.style.removeProperty('display');
    });
    if (typeof initMenuChrome === 'function') initMenuChrome();
    if (typeof applyUserMenuPrefs === 'function') applyUserMenuPrefs();
    if (typeof ldApplyNav === 'function') ldApplyNav();   // r381: Leads shows only where the module is on
    return;
  }

  if (typeof getPermMatrix === 'function') {
    var matrix = getPermMatrix();
    var pageMap = {
      'qq':'page.qq','quotes':'page.quotes','jobs':'page.jobs',
      'dispatch':'page.dispatch','invoices':'page.invoices',
      'workorders':'page.workorders','purchaseorders':'page.purchaseorders','rfq':'page.rfq',
      'vendors':'page.vendors','customers':'page.customers','vehicles':'page.vehicles',
      'contacts':'page.contacts','team':'page.team','catalog':'page.catalog',
      'templates':'page.templates','reports':'page.reports','auditlog':'page.auditlog',
      'calendar':'page.calendar','inventory':'page.inventory','scanner':'page.scanner',
      'tools':'page.tools','field':'page.timeclock','timesheet':'page.timesheet',
      'worktracking':'page.worktracking','settings':'page.settings','contracts':'page.contracts','recurring':'page.recurring',
      'expenses':'page.expenses','perdiem':'page.perdiem','notifrules':'notifications.manage','notiflog':'notifications.manage',
      'leads':'page.leads',
      'myleads':'lead.submit'   // r398
    };
    Object.keys(pageMap).forEach(function(page){
      var key = pageMap[page];
      // r388: the SAME check that lets a person open the page (hasPermission = per-person Allow/Deny first, then the role
      // default). Before r388 the menu read the role default only, so a person granted a page under ⚙ Access could open it
      // but never saw it in the menu (Test Tech + Customers); a personal Deny still showed the item.
      perms[page] = (typeof hasPermission === 'function') ? hasPermission(key) : (matrix[key] ? !!matrix[key][role] : false);
    });
  } else {
    // Fallback defaults if matrix not available yet
    var techPages = ['workorders','worktracking','field','tools','calendar','dash'];
    document.querySelectorAll('.nav-item[data-page]').forEach(function(el){
      var page = el.getAttribute('data-page');
      perms[page] = techPages.indexOf(page) >= 0;
    });
  }


  // Apply visibility
  document.querySelectorAll('.nav-item[data-page]').forEach(function(el){
    var page = el.getAttribute('data-page');
    if (page === 'dash') { el.style.removeProperty('display'); return; }
    var visible = perms[page] === true;
    if (visible) {
      el.style.removeProperty('display');
    } else {
      el.style.setProperty('display','none','important');
    }
  });

  // Hide section headers when all their items are hidden
  document.querySelectorAll('.nav-group').forEach(function(group){
    var items = group.querySelectorAll('.nav-item[data-page]');
    var anyVisible = false;
    items.forEach(function(item){
      if (item.style.display !== 'none') anyVisible = true;
    });
    group.style.display = anyVisible ? '' : 'none';
  });

  // Rate column
  document.querySelectorAll('.team-rate-col').forEach(function(el){
    el.style.setProperty('display', role==='owner'?'':'none','important');
  });
  // Also set body class as CSS backup
  document.body.classList.remove('role-helper-tech','role-lead-tech','role-back-office','role-manager','role-owner');
  var cls = {'helper_tech':'role-helper-tech','lead_tech':'role-lead-tech',
    'back_office':'role-back-office','manager':'role-manager','owner':'role-owner'}[role];
  if (cls) document.body.classList.add(cls);

  // Overlay the user's personal menu prefs (favorites / hide / collapse) on top
  // of the role visibility just computed above.
  if (typeof initMenuChrome === 'function') initMenuChrome();
  if (typeof applyUserMenuPrefs === 'function') applyUserMenuPrefs();
  if (typeof ldApplyNav === 'function') ldApplyNav();   // r381: Leads shows only where the module is on
}


// ── Permission system self-test ───────────────────────────────────────────────
// Runs automatically after login in dev mode — logs results to console
function runPermissionsSelfTest(role) {
  if (!role) return;
  var results = { pass: 0, fail: 0, issues: [] };

  // Test 1: getPermMatrix is available
  if (typeof getPermMatrix !== 'function') {
    results.issues.push('FAIL: getPermMatrix not available');
    results.fail++;
  } else {
    results.pass++;
  }

  // Test 2: matrix has page.* keys
  var matrix = typeof getPermMatrix === 'function' ? getPermMatrix() : {};
  var pageKeys = Object.keys(matrix).filter(function(k){ return k.indexOf('page.') === 0; });
  if (pageKeys.length < 10) {
    results.issues.push('FAIL: Only '+pageKeys.length+' page permission keys found (expected 23)');
    results.fail++;
  } else {
    results.pass++;
  }

  // Test 3: nav items have data-page attribute
  var navItems = document.querySelectorAll('.nav-item[data-page]');
  if (navItems.length < 5) {
    results.issues.push('FAIL: Only '+navItems.length+' nav items found');
    results.fail++;
  } else {
    results.pass++;
  }

  // Test 4: body has role class
  var hasRoleClass = document.body.className.indexOf('role-') >= 0;
  if (!hasRoleClass) {
    results.issues.push('FAIL: No role class on body — permissions may not apply');
    results.fail++;
  } else {
    results.pass++;
  }

  // Test 5: for helper_tech — verify pages that should be hidden ARE hidden
  if (role === 'helper_tech') {
    var shouldBeHidden = ['qq','quotes','customers','catalog','reports','dispatch','jobs'];
    shouldBeHidden.forEach(function(page) {
      var el = document.querySelector('.nav-item[data-page="'+page+'"]');
      if (el && el.offsetParent !== null) {
        results.issues.push('WARN: nav item "'+page+'" is visible but should be hidden for helper_tech');
        results.fail++;
      } else if (el) {
        results.pass++;
      }
    });
    var shouldBeVisible = ['workorders','worktracking','field','tools','calendar'];
    shouldBeVisible.forEach(function(page) {
      var el = document.querySelector('.nav-item[data-page="'+page+'"]');
      if (el && el.offsetParent === null) {
        results.issues.push('WARN: nav item "'+page+'" is hidden but should be visible for helper_tech');
        results.fail++;
      } else if (el) {
        results.pass++;
      }
    });
  }

  // Report
  var status = results.fail === 0 ? '✅ ALL PASS' : '⚠️ '+results.fail+' ISSUE(S)';
  console.group('%c[ProBid Permissions Self-Test] '+status+' ('+results.pass+' passed)',
    results.fail === 0 ? 'color:#2e7d32;font-weight:700' : 'color:#c62828;font-weight:700');
  console.log('Role:', role);
  console.log('Page keys in matrix:', pageKeys.length);
  console.log('Nav items found:', navItems.length);
  console.log('Body classes:', document.body.className);
  if (results.issues.length) {
    results.issues.forEach(function(issue){ console.warn(issue); });
  }
  console.groupEnd();
  return results;
}

// r362 — ONE full sync at a time. Measured on prod 2026-12-04: returning to the tab started a new full pull every ~30 s
// while the previous one was still merging (≈17 full pulls in 8 min, 150–500 req/min), stacking main-thread work until
// the page froze for minutes. A call while a sync runs gets the same promise and queues at most ONE follow-up.
// finally() always clears the flags, so a crash mid-sync can't leave _syncInProgress on (saveDB skips cloud pushes then).
// r502 — a brand-new work order / invoice / PO whose number another record already had (only an offline device can do that)
// is given the next number by the database (trg_number_no_dup) instead of being refused. When the download brings the new
// number back, tell the person so a number they already wrote down or said out loud isn't silently different.
function _r502NumSnap(){
  var m={};
  try {
    (DB.workOrders||[]).forEach(function(x){ if (x && x.id && x.woNumber) m['WO|'+x.id]=x.woNumber; });
    (DB.invoices||[]).forEach(function(x){ if (x && x.id && x.num) m['INV|'+x.id]=x.num; });
    (DB.purchaseOrders||[]).forEach(function(x){ if (x && x.id && x.poNumber) m['PO|'+x.id]=x.poNumber; });
  } catch(e){}
  return m;
}
function _r502NumDiff(before){
  var now=_r502NumSnap(), msgs=[];
  Object.keys(before||{}).forEach(function(k){ if (now[k] && now[k]!==before[k]) msgs.push(before[k]+' is now '+now[k]); });
  if (msgs.length && typeof showToast==='function')
    showToast('Renumbered: '+msgs.slice(0,3).join(', ')+(msgs.length>3?' (+'+(msgs.length-3)+' more)':'')+' — another record already had that number (made while offline).','warning',12000);
  return msgs;
}

// ---- r549: the timesheet downloads, moved out of _syncAllFromCloudImpl unchanged so the
// Timesheets "↻ Refresh" can run only these (was the whole app: 80 requests one after another, ~20 s).
async function _pullOfficeTimeEntries(errors, delTime){
  // 10. Time Entries — bounded WORKING SET (load-on-demand). Pulling every time entry
  // once the ~56k legacy timelog history is loaded would overflow the browser cache and
  // slow startup. Payroll periods are computed from Work Days (#10b), not raw time entries,
  // so bounding this feed is safe: we keep every RECENT entry (last ~180 days by
  // entry_date) + every UNSETTLED entry (open shift / unpaid / unapproved, any age) +
  // non-deleted, and fetch older/settled ones on demand via fetchTimeEntriesCloud()/
  // fetchTimeEntryById(). Imported historical rows are approved+paid+dated in the past, so
  // they stay out of the set.
  try {
    var tre=null, timeRows=[];
    var _teCut = new Date(Date.now() - 180*86400000).toISOString().slice(0,10);
    var _recentTE = await _sb.from('time_entries').select('*').gte('entry_date', _teCut).order('entry_date',{ascending:false}).limit(8000);
    var _openTE   = await _sb.from('time_entries').select('*').or('end_time.is.null,is_paid.eq.false,is_approved.eq.false').limit(8000);
    if (_recentTE.error) tre=_recentTE.error; else if (_openTE.error) tre=_openTE.error;
    else { var _seenTE={}; (_recentTE.data||[]).concat(_openTE.data||[]).forEach(function(r){ if(!_seenTE[r.id]){ _seenTE[r.id]=1; timeRows.push(r); } }); }
    if (tre) { errors.push('time_entries: '+(tre.message||tre)); }
    else {
      var cloudTimeIds = new Set(timeRows.map(function(t){ return String(t.id); }));
      // keep only genuinely local-only (never pushed) entries; a synced entry outside the
      // working set lives in the cloud and is dropped from memory (fetched on demand).
      var localOnlyTime = (DB.timeEntries||[]).filter(function(t){ return t.id && !cloudTimeIds.has(String(t.id)) && t._synced !== true; });
      var _mappedTime = timeRows.map(function(t){ var m=_mapTimeRow(t); m._synced=true; if (delTime.indexOf(String(t.id))>=0) m.deleted=true; return m; });
      _mappedTime.forEach(function(m){ if(m&&m.id) _officeMarkSynced('time_entries', m); });  // r76: seed changed-only baseline
      DB.timeEntries = _mappedTime.concat(localOnlyTime);
    }
  } catch(e) { errors.push('time_entries: '+e.message); }

}
async function _pullOfficeWorkDays(errors){
  // 10b. Work Days (payroll) — migration _15. Mirror the time_entries merge: preserve
  // local-only (not-yet-pushed) rows so payroll period totals stay COMPLETE, and map
  // back the correction audit (corrections/corrected) + PTO flags so they survive the
  // round-trip. No tombstones (workDays has no delete path).
  try {
    var _wdPullAt = Date.now();   // r536: when this download's requests leave (rule 96 — a lock/correction saved meanwhile is kept)
    var { data: wdRows, error: wdpe } = await _sbSelectAll(function(){ return _sb.from('app_work_days').select('*'); });
    if (wdpe) { errors.push('app_work_days: '+wdpe.message); }
    else if (wdRows) {
      var cloudWdIds = new Set(wdRows.map(function(w){ return String(w.id); }));
      var localOnlyWd = (DB.workDays||[]).filter(function(w){ return w.id && !cloudWdIds.has(String(w.id)) && _keepCloudMissing('app_work_days', w); });   // r355
      var _wdLocalById = {}; (DB.workDays||[]).forEach(function(w){ if (w && w.id) _wdLocalById[String(w.id)] = w; });
      var _mappedWd = wdRows.map(function(row){   // r412: one shared mapper (office + a technician's own download)
        var lw = _wdLocalById[String(row.id)];
        if (lw && typeof _lwSince==='function' && _lwSince('app_work_days', row.id, _wdPullAt)) return lw;   // r536: written here after this download left
        return _mapWorkDayRow(row);
      });
      _mappedWd.forEach(function(m){ if(m&&m.id && !(typeof _lwSince==='function' && _lwSince('app_work_days', m.id, _wdPullAt))) _officeMarkSynced('app_work_days', m); });  // r76: seed changed-only baseline
      DB.workDays = _mappedWd.concat(localOnlyWd);
    }
  } catch(e) { errors.push('app_work_days: '+e.message); }

}
async function _pullCollectionKeys(errors, keys){
if (typeof _collectionsPerRow==='function' && _collectionsPerRow() && window.CollectionsDB) {
  for (var _ck=0; _ck<keys.length; _ck++){
    var _cname = keys[_ck];
    try {
      var _collCloud = (typeof CollectionsDB.loadKeepingNew==='function') ? await CollectionsDB.loadKeepingNew(_cname, DB[_cname]||[]) : await CollectionsDB.load(_cname);   // r505: keep never-sent new items
      DB[_cname] = _collCloud;
      // baseline = what the cloud confirmed (a kept new item is not in it, so it is never "retired" before it is sent)
      window.__collBaselines[_cname] = Object.keys(CollectionsDB._hashes[_cname]||{});
    }
    catch(e){ errors.push('collectionsdb load '+_cname+': '+(e&&e.message)); }
  }
}
}
async function _pullTimeOffRequests(errors){
  // time_off_requests — per-row pull (upgraded from the app_state blob so two people
  // editing different requests no longer overwrite each other). Preserves local-only
  // rows not yet pushed, and honors the client tombstone list.
  try {
    var { data: torRows } = await _sbSelectAll(function(){ return _sb.from('time_off_requests').select('*').eq('deleted', false); });
    if (torRows) {
      var _torDel2 = (DB.deletedIds && DB.deletedIds.timeOffRequests) || [];
      var cloudTor = torRows.filter(function(t){ return _torDel2.indexOf(String(t.id)) < 0; }).map(_timeOffRowToObj);
      cloudTor.forEach(function(t){ if (t) t._synced = true; });   // r355: confirmed by the cloud
      var _cloudTorIds = {}; cloudTor.forEach(function(t){ _cloudTorIds[t.id] = 1; });
      var _localOnlyTor = (DB.timeOffRequests || []).filter(function(t){ return t && t.id && !_cloudTorIds[t.id] && _keepCloudMissing('time_off_requests', t); });   // r355
      // r333: a request changed HERE and not yet confirmed in the cloud wins over the cloud copy (it is about to be
      // pushed); everything else takes the cloud version and becomes the changed-only baseline.
      var _localTorById = {}; (DB.timeOffRequests || []).forEach(function(t){ if (t && t.id) _localTorById[t.id] = t; });
      cloudTor = cloudTor.map(function(t){
        var loc = _localTorById[t.id];
        if (loc && _officeSnap.time_off_requests[String(t.id)] !== undefined && _officeDirty('time_off_requests', loc)) return loc;
        _officeMarkSynced('time_off_requests', t); return t;
      });
      DB.timeOffRequests = cloudTor.concat(_localOnlyTor);
    }
  } catch(e) { errors.push('time_off_requests: '+e.message); }
}

// r549: Timesheets "↻ Refresh" — downloads only what Timesheets / Payroll / Exceptions / Leave show, all at once
// (time entries, work days, time-off requests, the clock collections). Measured before: the whole app, 80 requests
// one after another, 19.7 s on staging. Runs inside syncAllFromCloud's lock, so it never overlaps a full download.
var _TS_COLLECTION_KEYS = ['absences','lunchFlags','timeCorrections','payrollLog','leaveForfeiture','clockRequests','geoReviews'];
async function _syncTimesheetsImpl(){
  if (!_sb || !_currentUser) return;
  var _full = (_currentUser.role !== 'helper_tech' && _currentUser.role !== 'lead_tech');
  if (!_full) return _syncAllFromCloudImpl(true);   // a technician's own download is already small and filtered
  _ensureSaveDBWrapped();
  window._syncInProgress = true;
  var errors = [];
  var delTime = (DB.deletedIds && DB.deletedIds.timeEntries) || [];
  var _keys = (typeof _COLLECTION_KEYS !== 'undefined') ? _TS_COLLECTION_KEYS.filter(function(k){ return _COLLECTION_KEYS.indexOf(k) >= 0; }) : [];
  var _collOk = (typeof _collectionsPerRow==='function' && _collectionsPerRow() && window.CollectionsDB);
  await Promise.all([
    _pullOfficeTimeEntries(errors, delTime),
    _pullOfficeWorkDays(errors),
    _collOk ? _pullCollectionKeys(errors, _keys) : Promise.resolve(),
    _pullTimeOffRequests(errors)
  ]);
  try { if (typeof _scheduleLocalPersist==='function') _scheduleLocalPersist(); } catch(e) {}
  // same rule as the full download: a Save made while this ran is sent now, not dropped
  if (window.__blobDirtyAt > window.__blobPushedAt) {
    clearTimeout(window._syncTimer);
    try { if (typeof _pushBlobsToCloud === 'function') _pushBlobsToCloud(); } catch(e){}
    window._syncTimer = setTimeout(pushAllToCloud, 1500);
  }
  if (errors.length) console.warn('[Timesheets refresh] Partial errors:', errors);
  return { scope:'timesheets', errors:errors };
}
var _syncInFlight = null, _syncAgain = false, _lastSyncDoneAt = 0;
function syncAllFromCloud(silent, scope) {
  // r549: scope 'timesheets' = only the timesheet tables (Timesheets ↻ Refresh). A full download already running covers it.
  if (_syncInFlight) {
    if (scope !== 'timesheets') { _syncAgain = true; return _syncInFlight; }
    // r550: a download already running may have left before the newest change (measured: a tech's request sent while the
    // background download ran) — wait for it, then fetch the timesheet tables fresh. Never return the older download alone.
    var _prev = _syncInFlight;
    return _prev.catch(function(){}).then(function(){ return syncAllFromCloud(silent, 'timesheets'); });
  }
  _syncInFlight = (async function(){
    var _numsBefore = (typeof _r502NumSnap==='function') ? _r502NumSnap() : null;   // r502
    try { var _res = await (scope === 'timesheets' ? _syncTimesheetsImpl() : _syncAllFromCloudImpl(silent)); try { if (_numsBefore) _r502NumDiff(_numsBefore); } catch(_e){}
          try { if (typeof woRefreshOpenAfterSync === 'function') woRefreshOpenAfterSync(); } catch(_e){}   // r528: an open WO window shows the new copy
          try { var _dp = document.getElementById('page-dash'); if (_dp && _dp.classList.contains('active') && typeof renderDash === 'function') renderDash(); } catch(_e){}   // r528
          return _res; }
    finally {
      window._syncInProgress = false;
      _lastSyncDoneAt = Date.now();
      _syncInFlight = null;
      // r408: a save happened while this sync ran → push it now (the pull skipped or cancelled its push timer)
      if (window.__pushAfterSync) {
        window.__pushAfterSync = false;
        if (typeof _currentUser !== 'undefined' && _currentUser && _currentUser.role !== 'field' && typeof _sb !== 'undefined' && _sb) {
          clearTimeout(window._blobTimer);
          window._blobTimer = setTimeout(function(){ try { if (typeof _pushBlobsToCloud === 'function') _pushBlobsToCloud(); } catch(e){} }, 1200);
          clearTimeout(window._syncTimer);
          window._syncTimer = setTimeout(pushAllToCloud, 1500);
        }
      }
      if (_syncAgain) { _syncAgain = false; setTimeout(function(){ syncAllFromCloud(true); }, 1000); }
    }
  })();
  return _syncInFlight;
}
async function _syncAllFromCloudImpl(silent) {
  // Always re-enforce role permissions when sync completes
  var _syncRole = _currentUser ? _currentUser.role : null;
  if (!_sb || !_currentUser) return;
  _ensureSaveDBWrapped();   // (build gr) so local blob changes are tracked for anti-clobber
  _dropUnviewable();   // r433: this device keeps only what its person may see (permissions can change between syncs)
  // PERF: if a local cache already exists (every hard refresh / re-login), never block the
  // screen with the sync overlay. Show the cached data instantly and refresh in the
  // background — exactly like the 15-minute auto-sync. Only a genuinely empty first load
  // (no cache yet) shows the blocking "Syncing…" spinner.
  if (!silent) {
    var _haveCache = !!(DB && (
      (DB.customers   && DB.customers.length)   ||
      (DB.workOrders  && DB.workOrders.length)  ||
      (DB.quotes      && DB.quotes.length)      ||
      (DB.timeEntries && DB.timeEntries.length) ||
      (DB.catalog     && DB.catalog.length)
    ));
    if (_haveCache) silent = true;
  }
  window._syncInProgress = true;
  // Rollback safety: snapshot the pre-sync local state so a bad pull can be undone
  // (restoreLastKnownGood()). Cheap, quota-guarded, one write per pull.
  // r362: a restore point is a full-DB pack (17.5 MB on prod) — at most one every 10 minutes, not one per pull
  try { if (typeof _saveRestorePoint === 'function' && Date.now() - (window._lastRestorePointAt||0) > 600000) { window._lastRestorePointAt = Date.now(); _saveRestorePoint('pre-sync'); } } catch(e){}
  // Background/auto syncs run silently — a small dashboard indicator, no blocking
  // overlay — so they never freeze you mid-quote. Only the initial login sync blocks.
  if (silent) { var _syncInd = document.getElementById('dash-last-updated'); if (_syncInd) _syncInd.textContent = 'Syncing…'; }
  else { showSpinner('Syncing with cloud...'); }
  var errors = [];
  // Ensure deletedIds exists and is properly structured
  if (!DB.deletedIds) DB.deletedIds = {quotes:[],team:[],customers:[],contacts:[],jobs:[]};
  var delQ   = DB.deletedIds.quotes   || [];
  var delT   = DB.deletedIds.team     || [];
  var delC   = DB.deletedIds.customers|| [];
  var delCt  = DB.deletedIds.contacts || [];
  var delJ   = DB.deletedIds.jobs     || [];
  var delCat  = DB.deletedIds.catalog   || [];
  var delTmpl = DB.deletedIds.templates || [];
  var delInv  = DB.deletedIds.inventory || [];
  var delWO   = DB.deletedIds.workOrders    || [];
  var delPO   = DB.deletedIds.purchaseOrders|| [];
  var delTime = DB.deletedIds.timeEntries   || [];
  var delCon  = DB.deletedIds.contracts     || [];
  var delRC   = DB.deletedIds.recurringContracts || [];
  var delWP   = DB.deletedIds.woParts       || [];  // SC-3b: WO parts tombstones
  var delWL   = DB.deletedIds.woLabor       || [];  // WO child-record tombstones (delete-guard hardening)
  var delWE   = DB.deletedIds.woExpenses    || [];
  var delWCl  = DB.deletedIds.woChecklist   || [];
  var delInvoices = DB.deletedIds.invoices  || [];  // RED #4: invoice tombstones

  // Status map — Supabase Title Case → app lowercase
  var pullStatusMap = {
    'Draft':'draft','draft':'draft',
    'Sent':'sent','sent':'sent',
    'Review':'followup','review':'followup','Followup':'followup',
    'Approved':'approved','approved':'approved',
    'Won':'approved','won':'approved',
    'Lost':'declined','lost':'declined',
    'Declined':'declined','declined':'declined',
    'Rejected':'declined','rejected':'declined',
    'Expired':'declined','expired':'declined'
  };

  // 1. Company settings
  try {
    var { data: settingsRow, error: se } = await _sb.from('company_settings').select('*').eq('id', 1).single();
    if (settingsRow) {
      DB.settings = DB.settings || {};
      // Restore full settings from Supabase JSON backup if available
      if (settingsRow.settings_json && typeof settingsRow.settings_json === 'object') {
        // Merge Supabase backup over local — Supabase is source of truth
        DB.settings = Object.assign({}, settingsRow.settings_json, {
          // Always keep these specific Supabase-controlled fields
          managerApproval: {
            enabled: settingsRow.ma_enabled,
            belowFloorOnly: settingsRow.ma_below_floor_only,
            pinHash: settingsRow.ma_pin_hash || '',
            pinSalt: settingsRow.ma_pin_salt || '',
          }
        });
        // sync-audit RED #5/#6: WO settings and Managed-Services settings are bundled into
        // settings_json on push (below). Restore them to their top-level DB keys, then strip
        // the nested copies so DB.settings isn't bloated. This makes custom WO statuses/types/
        // expense categories and MS types/statuses/cycles round-trip across devices.
        if (settingsRow.settings_json._woSettings) DB.woSettings = settingsRow.settings_json._woSettings;
        if (settingsRow.settings_json._msSettings) DB.msSettings = settingsRow.settings_json._msSettings;
        delete DB.settings._woSettings;
        delete DB.settings._msSettings;
        if (typeof refreshSendKeyStatus === 'function') refreshSendKeyStatus();   // r497: which sending keys are stored (never the keys)
      } else {
        // Fallback: individual field merge (old behavior)
        DB.settings.cname = settingsRow.company_name || DB.settings.cname;
        DB.settings.laborRate = settingsRow.default_labor_rate || DB.settings.laborRate;
        DB.settings.targetMargin = settingsRow.default_target_margin || DB.settings.targetMargin;
        if (!DB.settings.managerApproval) DB.settings.managerApproval = {};
        DB.settings.managerApproval.enabled = settingsRow.ma_enabled;
        DB.settings.managerApproval.belowFloorOnly = settingsRow.ma_below_floor_only;
        DB.settings.managerApproval.pinHash = settingsRow.ma_pin_hash || '';
        DB.settings.managerApproval.pinSalt = settingsRow.ma_pin_salt || '';
      }
    }
  } catch(e) { errors.push('settings: '+e.message); }
  // (ig) snapshot settings baseline so the field-level merge push can send only changed keys
  try { window.__settingsBaseline = (typeof _settingsSnapshot==='function') ? _settingsSnapshot() : null; } catch(e){ window.__settingsBaseline = null; }
  // r484: if Settings is on screen when the downloaded settings arrive (e.g. the browser was refreshed on the Settings
  // page), refill its boxes — they were filled from this device's older copy. Never while the person has unsaved changes.
  try {
    var _sp = document.getElementById('page-settings');
    if (_sp && _sp.classList.contains('active') && typeof loadSettings === 'function'
        && !(typeof settingsDirtyGroups === 'function' && settingsDirtyGroups().length)) loadSettings();
  } catch(e){}

  // r409 (step 5): customers + contacts are pulled for ANYONE allowed to view customers — decided by the one permission
  // matrix (rule 75), not by role. With the database filter (company_scope, rule 87) the pull returns only the person's own
  // customers, and the keep rule drops the rest from the screen. Before, technicians never pulled them, so their lists were
  // whatever this browser had cached (measured 2026-12-06: Test Tech saw all 2,009 customers the API no longer gave him).
  var _fullPull = (_currentUser.role !== 'helper_tech' && _currentUser.role !== 'lead_tech');
  // r435: a tech (no View Customers) also downloads customers + contacts — the database returns only the ones on work
  // orders assigned to him (Joe 2026-12-08), which the work-order cards need for the customer's phone.
  var _custPull = _fullPull || (typeof hasPermission === 'function' && (hasPermission('cust.view') || hasPermission('cust.edit') || hasPermission('page.workorders')));
  var _custAll = _fullPull || (typeof hasPermission === 'function' && (hasPermission('cust.view') || hasPermission('cust.edit')));   // sees the whole (company-scoped) list
  // r642 (Chris Jackson, lead tech + quoting): quotes / catalog / templates / margin floors follow the PERMISSIONS, not the role.
  // The database already scopes them by permission (app_quote_can_read, app_can_see_catalog; floors + templates readable by all).
  var _hp = function(k){ return (typeof hasPermission === 'function') && hasPermission(k); };
  var _quotePull = _fullPull || _hp('quote.view') || _hp('quote.create');
  var _refPull = _quotePull || _hp('page.catalog') || _hp('page.templates');
  if (_custPull) {
    if (_quotePull) { // r409: quotes stay office-only until the quotes table gets its own filter (rule 60); r642: by permission

    // 2. Quotes
    try {
      var { data: quotes, error: qe } = await _sbSelectAll(function(){ return _sb.from('quotes')
        .select('*, quote_line_items(*)')
        .is('deleted_at', null)   // never pull soft-deleted quotes — structural fix for resurrection
        .order('created_at', { ascending: false }); });
      if (qe) { errors.push('quotes: '+qe.message); }
      else if (quotes) {
        // Filter out quotes the user has deleted locally
        quotes = quotes.filter(function(q){ return delQ.indexOf(String(q.id)) < 0; });
        var cloudQuoteIds  = new Set(quotes.map(function(q){ return String(q.id); }));
        var cloudQuoteNums = new Set(quotes.map(function(q){ return String(q.quote_number||''); }).filter(Boolean));
        // Correct any local quote IDs that don't match cloud (happens when ensureUUID
        // changed a timestamp ID to UUID in memory but localStorage kept the old ID)
        var cloudNumToId = {};
        quotes.forEach(function(q){ if (q.quote_number) cloudNumToId[String(q.quote_number)] = q.id; });
        (DB.quotes||[]).forEach(function(lq){
          if (lq.num && cloudNumToId[String(lq.num)] && lq.id !== cloudNumToId[String(lq.num)] && !_isUuidId(String(lq.id))) {   // r356: legacy ids only
            lq.id = cloudNumToId[String(lq.num)];
          }
        });
        // Preserve local quotes not yet in cloud — check by ID AND by quote number
        // Preserve ONLY genuinely-new local quotes (never synced). A quote that was
        // previously pulled from the cloud (_synced) but is now absent was deleted
        // elsewhere — do NOT preserve/re-push it, or it resurrects.
        // Safety: only treat a synced-but-absent row as "deleted elsewhere" when the
        // pull is provably COMPLETE — non-empty and under Supabase's 1000-row default
        // cap. An empty or capped result must NOT drop synced rows (would lose data).
        var qCloudComplete = quotes.length > 0;  // pagination returns the full set (no 1000 cap)
        // Grace guard: never drop a quote THIS user saved in the last few minutes just because a
        // (possibly not-yet-replicated or incomplete) cloud pull didn't include it. This is the
        // "a new quote vanishes from the list until I refresh" bug — the quote is safe in the cloud,
        // so keep showing it locally during the window. It can't resurrect a deleted quote: deletes
        // are tracked separately via delQ tombstones, which still exclude the row below.
        var _qSaveGrace = window._qqRecentSaves || {};
        var _qGraceNow = Date.now();
        function _qRecentlySaved(q){ var t = _qSaveGrace[q.id] || _qSaveGrace[String(q.id)] || (q.num && _qSaveGrace['num:'+q.num]) || 0; return t && (_qGraceNow - t) < 180000; }
        var localOnlyQuotes = (DB.quotes||[]).filter(function(q){ return q.id && !cloudQuoteIds.has(String(q.id)) && !(q.num && cloudQuoteNums.has(String(q.num))) && delQ.indexOf(String(q.id)) < 0 && (!(q._synced && qCloudComplete) || _qRecentlySaved(q)); });
        var cloudQuotes = quotes.map(_quoteFromCloudRow);   // r719: one mapper (also used by the save-merge)
        // Immediately push local-only records so they land in Supabase
        if (localOnlyQuotes.length > 0) {
          console.log('[Sync] Pushing', localOnlyQuotes.length, 'local-only quote(s) to cloud');
          setTimeout(pushAllToCloud, 500);
        }
        cloudQuotes.forEach(function(cq){ cq._synced = true; _officeMarkSynced('quotes', cq); }); // mark known-in-cloud + r32 content snapshot (cloud baseline)
        var _knownCustIds = new Set((DB.customers||[]).map(function(c){ return String(c && c.id); }));
        DB.quotes = _lwwMerge(cloudQuotes, DB.quotes, localOnlyQuotes, function(lr, cr){ return _quoteLocalPlausible(lr, cr, _knownCustIds); });  // r26 LWW + r356 foreign-content guard
        // r719: the server copy is this device's starting point for its next save of each quote — unless this device holds
        // newer unsaved edits of it (those must still count as changes), or it is open in the editor (keeps the copy it opened with).
        try { if (typeof RM !== 'undefined') { var _locById = {}; (DB.quotes||[]).forEach(function(lq){ if (lq && lq.id) _locById[String(lq.id)] = lq; });
          cloudQuotes.forEach(function(cq){ var lq = _locById[String(cq.id)];
            var same = lq && RM.eq(_quoteFlat(lq, cq.id), _quoteFlat(cq, cq.id));
            if (same || !RM.getBase('quotes', cq.id)) _quoteSetBase(cq, false); }); } } catch(_rmE){ console.warn('[r719] base', _rmE); }
        // r464: the approval state belongs to the database (changed only by its functions) — always take the cloud's,
        // even when the local copy won the merge for its other fields.
        try { var _iaById = {}; cloudQuotes.forEach(function(c){ if (c && c.id) _iaById[c.id] = c.ia; });
              (DB.quotes||[]).forEach(function(lq){ if (lq && lq.id && _iaById[lq.id] !== undefined) lq.ia = _iaById[lq.id]; });
              if (typeof qaRenderBar === 'function' && document.getElementById('qa-bar')) qaRenderBar();
              if (typeof _qqRefreshStatusUI === 'function' && document.getElementById('qa-bar')) setTimeout(_qqRefreshStatusUI, 400);   // r610: an approval that arrives redraws the stage card too
              if (typeof qaRenderWaitingOnMe === 'function') qaRenderWaitingOnMe(); } catch(_){}   // r470: the Waiting-on-me card follows each download
        // Clear any stale QQ draft — cloud is now the source of truth. But NOT during a
        // silent background sync: that would wipe an in-progress quote the user is writing.
        try { if (!silent && typeof clearQQDraft === 'function') clearQQDraft(); } catch(e) {}
      }
    } catch(e) { errors.push('quotes: '+e.message); }

    } // r409: end full-office pull (part 1)
    // 3. Customers
    try {
      var { data: custs, error: ce } = await _sbSelectAll(function(){ return _sb.from('customers').select('*').eq('is_active', true).is('deleted_at', null).order('name'); });
      if (ce) { errors.push('customers: '+ce.message); }
      else if (custs) {
        custs = custs.filter(function(c){ return delC.indexOf(String(c.id)) < 0; });
        var cloudCustIds = new Set(custs.map(function(c){ return String(c.id); }));
        // Complete = fetched with no error AND non-empty. Pagination now returns the
        // FULL set, so completeness no longer depends on being under the 1000 cap.
        var cCloudComplete = custs.length > 0 || !_custAll;   // r435: for a tech an empty answer is real (no customers on his jobs)
        // r372: same keep-rule as every other synced table (rule 61) — before, a customer the cloud no longer returns
        // (deleted) was kept whenever the cached copy lacked _synced, and re-sent as active (deleted-but-active zombie).
        var localOnlyCusts = (DB.customers||[]).filter(function(c){ return c.id && !cloudCustIds.has(String(c.id)) && delC.indexOf(String(c.id)) < 0 && (!cCloudComplete || _keepCloudMissing('customers', c)); });
        var cloudCusts = custs.map(function(c) {
          return { id:c.id, name:c.name, company:c.company, email:c.email, phone:c.phone, phone2:c.phone_alt, address:c.address, street:c.street||null, city:c.city, state:c.state, zip:c.zip, defaultTerms:c.default_terms||null, taxExempt:!!c.tax_exempt, defaultTaxRate:(c.default_tax_rate!=null?c.default_tax_rate:null), hotNoteTech:c.hot_note_tech||null, hotNoteOffice:c.hot_note_office||null, officeAlertScope:c.office_alert_scope||null, invoicingContact:c.invoicing_contact||null, invoicingEmail:c.invoicing_email||null, billTo:c.bill_to||null /* r430 */, defaultContactId:c.default_contact_id||null, partsMarkupPct:(c.parts_markup_pct!=null?c.parts_markup_pct:null), moduleAlerts:c.module_alerts||null, accountNumber:(c.account_number!=null?c.account_number:null), notes:c.notes, active:c.is_active, ownerCo:c.owner_co||null, assignedTo:c.assigned_to||null, createdBy: c.created_by || null /* r410 */, createdAt:c.created_at, updatedAt:c.updated_at };   // r373: + ownerCo / assignedTo
        });
        cloudCusts.forEach(function(cc){ _markConfirmed('customers', cc); }); // r32 content snapshot + r372 persisted baseline
        DB.customers = _lwwMerge(cloudCusts, DB.customers, localOnlyCusts);  // r26: LWW (keep newer local edits)
      }
    } catch(e) { errors.push('customers: '+e.message); }

    if (_refPull) { // r409: catalog / templates / margin floors stay office-only, as before; r642: by permission
    // 4. Catalog
    try {
      var { data: cat, error: cate } = await _sbSelectAll(function(){ return _sb.from('catalog').select('*').eq('is_active', true).order('name'); });
      if (cate) { errors.push('catalog: '+cate.message); }
      else if (cat && cat.length) {
        DB.catalog = cat.filter(function(item){ return delCat.indexOf(String(item.id)) < 0; }).map(function(item) {
          // Unified item master (Step 0): catalog carries both price-book fields (mc/lh/unit)
          // AND the stock profile (tracked/locations/part#/etc.). The Inventory page reads the
          // tracked subset via _deriveInventoryFromCatalog(); there is no separate inventory table read.
          return { id:item.id, name:item.name, desc:item.description, cat:item.category, unit:item.unit, mc:item.default_cost, lh:item.default_hours, cost:item.default_cost, hours:item.default_hours, notes:item.notes, active:item.is_active,
            itemType:item.item_type||'nonstock', tracked:!!item.tracked, part:item.part_num||'', partNum:item.part_num||'', barcode:item.barcode||'', manufacturer:item.manufacturer||'', mfrPart:item.mfr_part||'', vendor:item.vendor||'', photoUrl:item.photo_url||'', returnable:!!item.returnable, locations:item.locations||{}, minQty:item.min_qty||0, reorderQty:item.reorder_qty||0, reorderMax:item.reorder_max||0, locPars:item.loc_pars||{}, bins:item.bins||{}, serialized:!!item.serialized, purchaseUnit:item.purchase_unit||'', conversionFactor:(item.conversion_factor!=null?item.conversion_factor:1), kitComponents:item.kit_components||[], photos:item.photos||[], msrp:(item.msrp!=null?item.msrp:null), priceMode:item.price_mode||'cost' };
        });
        if (typeof _deriveInventoryFromCatalog === 'function') _deriveInventoryFromCatalog();
        // r347: the cloud just confirmed these rows → baseline (catalog + its inventory mirror) for changed-only push
        (DB.catalog||[]).forEach(function(it){ if (it && it.id) _rowSynced('catalog', it.id, _catalogRow(it, it.id)); });
        (DB.inventory||[]).forEach(function(iv){ if (iv && iv.id) _rowSynced('inventory', iv.id, _inventoryRow(iv)); });
      }
    } catch(e) { errors.push('catalog: '+e.message); }

    // 5. Templates
    try {
      var { data: tmpl, error: te } = await _sbSelectAll(function(){ return _sb.from('templates').select('*').eq('is_active', true).order('name'); });
      if (te) { errors.push('templates: '+te.message); }
      else if (tmpl && tmpl.length) {
        DB.templates = tmpl.filter(function(t){ return delTmpl.indexOf(String(t.id)) < 0; }).map(function(t) {
          return { id:t.id, name:t.name, cat:t.category, desc:t.description, items:t.items||[], active:t.is_active };
        });
        DB.templates.forEach(function(t){ if (t && t.id) _rowSynced('templates', t.id, _templateRow(t, t.id)); });   // r347
      }
    } catch(e) { errors.push('templates: '+e.message); }

    // 6. Margin floors
    try {
      var { data: floors, error: fe } = await _sb.from('margin_floors').select('*');
      if (fe) { errors.push('margin_floors: '+fe.message); }
      else if (floors && floors.length) {
        // r218: AUTHORITATIVE pull. margin_floors is owner-managed and the editor pushes every change
        // (plus the r217 reconcile that deletes removed rows), so the cloud is the single source of truth.
        // REPLACE the local list with the cloud set — do NOT additively merge. The old merge only ADDED
        // cloud rows and never removed a local one, so a device that had cached since-deleted floors kept
        // showing them (and, if the owner saved from that stale device, could push them back). Guard: we
        // only reach here when cloud returned ≥1 row, so this never wipes the list to empty.
        DB.marginFloors = floors.map(function(f){ return { jobType:f.job_type, floor:parseFloat(f.floor_pct)||35, notes:f.notes||'' }; });
        _rowSnap.margin_floors = {};   // r357: the cloud set IS the baseline (replace, so a floor deleted elsewhere leaves no stale key)
        DB.marginFloors.forEach(function(m){ if (m && m.jobType) _rowSynced('margin_floors', m.jobType, _marginFloorRow(m)); });
        try { if (typeof qqRefreshStartMargin === 'function') qqRefreshStartMargin(); } catch(e){}   // r645: a new quote opened before the floors arrived started at the 35 fallback
      }
    } catch(e) { errors.push('margin_floors: '+e.message); }

    } // r409: end full-office pull (part 2)
    // 7. Contacts  (r359: a row with deleted_at is deleted whatever is_active says — 20 prod contacts had both)
    try {
      var { data: conts, error: cone } = await _sbSelectAll(function(){ return _sb.from('contacts').select('*').eq('is_active', true).is('deleted_at', null).order('name'); });
      if (cone) { errors.push('contacts: '+cone.message); }
      else if (conts) {
        conts = conts.filter(function(c){ return delCt.indexOf(String(c.id)) < 0; });
        var cloudContIds = new Set(conts.map(function(c){ return String(c.id); }));
        // Complete = non-empty (pagination returns the full set); no longer 1000-capped.
        var ctCloudComplete = conts.length > 0 || !_custAll;   // r435
        var localOnlyConts = (DB.contacts||[]).filter(function(c){ return c.id && !cloudContIds.has(String(c.id)) && delCt.indexOf(String(c.id)) < 0 && (!ctCloudComplete || _keepCloudMissing('contacts', c)); });   // r372 (rule 61)
        var cloudConts = conts.map(function(c) {
          return {
            id:          c.id,
            name:        c.name,
            company:     c.company,
            customerId:  c.customer_id,
            phone:       c.phone,
            email:       c.email,
            role:        c.title,
            title:       c.title,
            contactType: c.contact_type,
            contactPref: c.contact_pref,
            notes:       c.notes,
            ownerCo:     c.owner_co || null,   // r373
            createdAt:   c.created_at,
            updatedAt:   c.updated_at
          };
        });
        cloudConts.forEach(function(cc){ _markConfirmed('contacts', cc); }); // r32 content snapshot + r372 persisted baseline
        DB.contacts = _lwwMerge(cloudConts, DB.contacts, localOnlyConts);  // r26: LWW (keep newer local edits)
      }
    } catch(e) { errors.push('contacts: '+e.message); }

    // r490: a field device gets the staff list as NAMES ONLY (id, name, role, title) — no rate, hire date, phone or
    // other people's email. Without it DB.team was empty on tech phones: a tech could not check out a tool ("not on
    // the Team roster"), a lead tech's "Checked Out To" list was empty, and the dashboard showed Clocked In 0 / 0.
    // Their own row also carries their own email (the tools roster match). Never pushed back (team push needs settings.team).
    if (!_fullPull) {
      try {
        var _tn = await _sbSelectAll(function(){ return _sb.from('team').select('id,full_name,role,title').eq('is_active', true).is('deleted_at', null).order('full_name'); });
        if (_tn.error) { errors.push('team names: '+_tn.error.message); }
        else if (_tn.data) {
          var _myEm = String((_currentUser && _currentUser.email) || '').toLowerCase();
          DB.team = _tn.data.filter(function(m){ return delT.indexOf(String(m.id)) < 0; }).map(function(m){
            return { id:m.id, name:m.full_name||'', role:m.role||'field', title:m.title||'', email:'', phone:'', active:true, _namesOnly:true };
          });
          if (_myEm) {
            var _meRow = await _sb.from('team').select('id,email').ilike('email', _myEm).eq('is_active', true).is('deleted_at', null).limit(1);
            var _me = _meRow && _meRow.data && _meRow.data[0];
            if (_me) DB.team.forEach(function(m){ if (String(m.id) === String(_me.id)) m.email = _me.email || ''; });
          }
          // r495: my own hire date + leave-balance visibility (the database returns only my row)
          var _myH = (typeof teamHireMap === 'function') ? await teamHireMap() : {};
          DB.team.forEach(function(m){ var h = _myH[String(m.id)]; if (h) { m.hireDate = h.hire; m.showVacation = h.sv; m.showPTO = h.sp; } });
        }
      } catch(e) { errors.push('team names: '+e.message); }
      // r660 (MAP-r660): a field device gets the Work Tracking projects THE SERVER allows it — the ones the tech is
      // assigned to or whose work order they are on (app_wt_can_see). Before r660 this download sat in the office-only
      // block below, so an assigned tech's list was always empty ("No projects assigned to you").
      try {
        var _wtF = await _sbSelectAll(function(){ return _sb.from('wt_projects').select('*').in('status',['active','paused']).order('created_at', { ascending: false }); });
        if (_wtF.error) { errors.push('wt_projects: '+_wtF.error.message); }
        else if (_wtF.data) { DB.wtProjects = _wtF.data; if (typeof wtLeaveIfNotMine === 'function') wtLeaveIfNotMine(); }   // r695
      } catch(e) { errors.push('wt_projects: '+e.message); }
    }

    if (_fullPull) { // r409: everything below stays office-only, as before
    // 8. Jobs — RETIRED (r22). The jobs table was purged and is DB-insert-locked; the Work Order is
    // the unit now (see jobs-wo-integration-r13). Pulling it every sync was pure waste — it was part
    // of the old multi-second sync stall — so we no longer query it at all. DB.jobs stays an empty
    // array so any legacy `DB.jobs||[]` reader remains safe. (The _mapJobRow / _mergeJobsDelta /
    // _jobsNextWatermark helpers above are now unused but kept harmless.)
    if (!DB.jobs) DB.jobs = [];

    // 9. Team — pull from team table (Supabase is authoritative — no local merge)
    try {
      var { data: teamRows, error: te2 } = await _sbSelectAll(function(){ return _sb.from('team').select(TEAM_COLS).eq('is_active', true).is('deleted_at', null).order('full_name'); });   // r494: named columns (no rate)
      if (te2) { errors.push('team: '+te2.message); }
      else if (teamRows) {
        var _rates = (typeof teamRatesMap === 'function') ? await teamRatesMap() : {};   // r494: rates only for pay viewers
        var _hires = (typeof teamHireMap === 'function') ? await teamHireMap() : {};     // r495: hire dates only for the office (else own row)
        teamRows = teamRows.filter(function(m){ return delT.indexOf(String(m.id)) < 0; });
        DB.team = teamRows.map(function(m) {
          return {
            id:           m.id,
            name:         m.full_name || '',
            role:         m.role || 'field',
            title:        m.title || '',   // r411: per-person job title
            phone:        m.phone || '',
            ...(('office_phone' in m) ? { officePhone: m.office_phone || '' } : {}),   // r719
            email:        m.email || '',
            ...((String(m.id) in _rates) ? { rate: _rates[String(m.id)] || 65 } : {}),   // r494: no rate key without pay rights (push omits it)
            hireDate:     (_hires[String(m.id)] || {}).hire || '',   // r495
            showVacation: !!m.show_vacation,
            showPTO:      !!m.show_pto,
            active:       m.is_active !== false,
            smsEnabled:   m.sms_enabled !== false,
            invitedAt:    m.invited_at || null    // Login Status: persists a sent magic-link invite
          };
        });
        DB.team.forEach(function(m){ if (m && m.id) _rowSynced('team', m.id, _teamRow(m, m.id)); });   // r347
      }
    } catch(e) { errors.push('team: '+e.message); }

    await _pullOfficeTimeEntries(errors, delTime);   // r549: moved into a function (Timesheets Refresh uses it too)

    await _pullOfficeWorkDays(errors);   // r549: moved into a function (Timesheets Refresh uses it too)

    // 10c. Invoices — migration _16 (RED #4). All invoice shapes (WO, recurring/MSC,
    // manual) live in one heterogeneous DB.invoices array; each row stores its FULL
    // object as jsonb `data` for perfect fidelity. Merge preserves local-only (not-yet-
    // pushed) invoices and drops any that are tombstoned locally, so a pull never wipes
    // an invoice that hasn't synced and never resurrects one queued for delete.
    // LOAD-ON-DEMAND (Phase-2 history): with thousands of historical invoices in the
    // cloud, we no longer pull them ALL into memory/localStorage (that overflows the
    // browser cache and slows startup). Instead we keep a bounded WORKING SET —
    // every OPEN invoice (unpaid/partial) + the most recent ~600 by date — and fetch
    // older/paid invoices on demand (Invoices-page search + customer profile) via
    // fetchInvoicesCloud()/fetchInvoiceById(). Pulled rows are marked _synced so the
    // local-only merge keeps genuinely-unpushed invoices but drops synced ones that
    // simply fell outside the working set (they're safe in the cloud).
    try {
      var invpe=null, invRows=[];
      var _invPullAt = Date.now();   // r420: when this download's requests leave
      var _recentQ = await _sb.from('app_invoices').select('*').order('invoice_date',{ascending:false,nullsFirst:false}).limit(600);
      var _openQ   = await _sb.from('app_invoices').select('*').neq('status','paid').limit(3000);
      if (_recentQ.error) invpe=_recentQ.error; else if (_openQ.error) invpe=_openQ.error;
      else {
        var _seen={};
        (_recentQ.data||[]).concat(_openQ.data||[]).forEach(function(r){ if(!_seen[r.id]){ _seen[r.id]=1; invRows.push(r); } });
      }
      if (invpe) { errors.push('app_invoices: '+(invpe.message||invpe)); }
      else {
        var cloudInvIds = new Set(invRows.map(function(r){ return String(r.id); }));
        // keep only genuinely local-only (never pushed) invoices; a synced invoice that
        // isn't in the working set lives in the cloud and is dropped from memory.
        var cloudInvs = invRows.filter(function(r){ return delInvoices.indexOf(r.id) === -1; })
          .map(function(r){ var d=r.data||{}; d.id=d.id||r.id; d._synced=true; if (!d.ownerCo && r.owner_co) d.ownerCo = r.owner_co; return d; });   // r373: + company
        // r38 INV1/INV2: keep never-synced OR synced-but-dirty local invoices (an offline edit to an
        // invoice outside the working window); a synced, untouched invoice outside the window is still
        // dropped from memory (load-on-demand), exactly as before.
        var localOnlyInv = (DB.invoices||[]).filter(function(i){
          return i.id && !cloudInvIds.has(String(i.id)) && delInvoices.indexOf(i.id) === -1
              && _keepCloudMissing('invoices', i);   // r355 (was: _synced!==true || _officeDirty → no baseline = 're-push')
        });
        // r38 INV1: dirty-aware merge instead of cloud-wins concat — a locally-edited invoice not yet
        // pushed survives this pull instead of being silently reverted to the cloud copy. Also seeds the
        // changed-only snapshot (INV2) so the sweep below only re-pushes genuinely changed invoices.
        DB.invoices = _mergeKeepLocalDirty('invoices', cloudInvs, DB.invoices, localOnlyInv, _invPullAt);
      }
    } catch(e) { errors.push('app_invoices: '+e.message); }

    // 11. Work Tracking — sync project metadata only (items/checkoffs fetched on demand)
    try {
      var { data: wtProjRows, error: wtpe } = await _sbSelectAll(function(){ return _sb.from('wt_projects').select('*').in('status',['active','paused']).order('created_at', { ascending: false }); });
      if (wtpe) { errors.push('wt_projects: '+wtpe.message); }
      else if (wtProjRows) { DB.wtProjects = wtProjRows; if (typeof wtLeaveIfNotMine === 'function') wtLeaveIfNotMine(); }   // r695
    } catch(e) { errors.push('wt_projects: '+e.message); }
    try {
      var { data: wtTplRows, error: wtte } = await _sbSelectAll(function(){ return _sb.from('wt_templates').select('id,name,template_type,customer_id,created_at').order('created_at', { ascending: false }); });
      if (!wtte && wtTplRows) DB.wtTemplates = wtTplRows;
    } catch(e) { /* templates optional */ }

    // 12. Job Photos
    if (typeof syncJobPhotos === 'function') { try { await syncJobPhotos(); } catch(e) { errors.push('job_photos: '+e.message); } }

    // 13. Comms Log
    try {
      var { data: commsRows, error: comme } = await _sbSelectAll(function(){ return _sb.from('comms_log').select('*').order('created_at', { ascending: false }); });
      if (comme) { errors.push('comms_log: '+comme.message); }
      else if (commsRows) {
        DB.commsLog = commsRows.map(function(c){
          return { id:c.id, customerId:c.customer_id, jobId:c.job_id, loggedBy:c.logged_by, loggerName:c.logger_name, type:c.comm_type, direction:c.direction, subject:c.subject, notes:c.notes, followUpDate:c.follow_up_date, createdAt:c.created_at };
        });
      }
    } catch(e) { errors.push('comms_log: '+e.message); }

    // 14. Invoice Payments
    try {
      var _pmtFetchStart = Date.now();   // r657: a payment recorded while this download runs is not in its rows — keep it
      var { data: pmtRows, error: pmte } = await _sbSelectAll(function(){ return _sb.from('invoice_payments').select('*').order('created_at', { ascending: false }); });
      if (pmte) { errors.push('invoice_payments: '+pmte.message); }
      else if (pmtRows) {
        var _prevPmt = DB.invoicePayments || [];
        var _pmtDel = (DB.deletedIds && DB.deletedIds.invoicePayments) || [];
        var _mappedPmt = pmtRows.filter(function(p){ return _pmtDel.indexOf(String(p.id)) < 0; }).map(function(p){
          return { id:p.id, invoiceId:p.invoice_id, amount:p.amount, paymentMethod:p.payment_method, reference:p.reference, notes:p.notes, recordedBy:p.recorded_by, recorderName:p.recorder_name, paymentDate:p.payment_date, createdAt:p.created_at, _synced:true };
        });
        // r41 (money, defensive): preserve a locally-recorded payment not yet confirmed in the cloud so a
        // full-replace can't drop it. recordPayment is cloud-first today (so this is a safety net), but it
        // future-proofs any offline capture and keeps payments consistent with the other child tables.
        var _pmtHave = {}; _mappedPmt.forEach(function(p){ if(p&&p.id) _pmtHave[p.id]=1; });
        // r657 (Joe's prod counter sale INV-13030, 12/24): payments are saved cloud-first and marked _synced at once, so the
        // old "keep only unsynced" rule dropped a payment taken WHILE this download ran (its rows predate it) — the invoice
        // then showed no payment until the next download. Keep anything not in the rows that is unsynced OR was recorded
        // after this download started (2 s margin).
        var _pmtRecent = function(p){ var t = Date.parse(p && p.createdAt || ''); return !isNaN(t) && t >= _pmtFetchStart - 2000; };
        _prevPmt.forEach(function(p){ if(p&&p.id&&!_pmtHave[p.id]&&_pmtDel.indexOf(String(p.id))<0&&(p._synced!==true||_pmtRecent(p))) _mappedPmt.push(p); });
        DB.invoicePayments = _mappedPmt;
      }
    } catch(e) { errors.push('invoice_payments: '+e.message); }

    // 15. Work Orders — bounded WORKING SET (load-on-demand, like invoices). Pulling all
    // work orders into memory/localStorage overflows the cache and slows startup once the
    // legacy service-order history is loaded (~8.5k rows). Instead keep every OPEN work
    // order (status flagged open in woSettings) + the most recent ~500 by created_at, and
    // fetch older/closed ones on demand via fetchWorkOrdersCloud()/fetchWorkOrderById().
    // Imported historical service orders are dated in the past and closed, so they stay out.
    try {
      var woe = null, woRows = [];
      var _openWOIds = [];
      try {
        var _wslist = (DB.woSettings&&DB.woSettings.statuses&&DB.woSettings.statuses.length) ? DB.woSettings.statuses : (typeof WO_STATUSES!=='undefined'?WO_STATUSES:[]);
        _openWOIds = _wslist.filter(function(s){ return s && s.open; }).map(function(s){ return s.id; });
      } catch(e){}
      var _recentWO = await _sb.from('work_orders').select('*').order('created_at',{ascending:false}).limit(500);
      // r488: the server returns at most 1,000 rows per request, so `.limit(3000)` silently stopped at 1,000 open WOs
      // (staging: 4,703 open, device held ~1,000 — the dashboard and list undercounted). Page through all of them.
      var _openWO   = _openWOIds.length ? await _sbSelectAll(function(){ return _sb.from('work_orders').select('*').in('status',_openWOIds).order('id'); }) : {data:[],error:null};
      if (_recentWO.error) woe=_recentWO.error; else if (_openWO.error) woe=_openWO.error;
      else { var _seenWO={}; (_recentWO.data||[]).concat(_openWO.data||[]).forEach(function(r){ if(!_seenWO[r.id]){ _seenWO[r.id]=1; woRows.push(r); } }); }
      if (woe) { errors.push('work_orders: '+(woe.message||woe)); }
      else {
        woRows = woRows.filter(function(w){ return delWO.indexOf(String(w.id)) < 0; });
        var cloudWOIds = new Set(woRows.map(function(w){ return String(w.id); }));
        // keep only genuinely local-only (never pushed) WOs; a synced WO outside the working
        // set lives in the cloud and is dropped from memory (fetched on demand).
        var cloudWOs = woRows.map(function(w){ return _mapWORow(w); });
        cloudWOs.forEach(function(cw){ cw._synced = true; _officeMarkSynced('work_orders', cw); }); // known-in-cloud; seed the changed-only snapshot
        // r37 WO1/WO2: keep genuinely local-only WOs — never-synced (new, created offline) OR
        // synced-but-locally-edited (dirty) WOs that fell outside the cloud working window — so an
        // offline edit is never dropped. A synced, UNTOUCHED WO outside the window is still dropped
        // from memory (fetched on demand), preserving the bounded working set.
        // r317: never-synced WOs (new offline) push as before; SYNCED ones outside the window are checked
        // against the cloud first (_woReconcileOutsideWindow) — no resurrection, no stale clobber.
        var _woOutside = (DB.workOrders||[]).filter(function(w){
          return w && w.id && !cloudWOIds.has(String(w.id)) && delWO.indexOf(String(w.id)) < 0;
        });
        var _woRec = await _woReconcileOutsideWindow(_woOutside.filter(function(w){ return w._synced === true; }));
        var localOnlyWOs = _woOutside.filter(function(w){ return w._synced !== true; }).concat(_woRec.push);
        // Push any local-only WO not yet confirmed in the cloud (new, or an offline edit) so it lands.
        if (localOnlyWOs.length > 0 && typeof _pushWOToCloud === 'function') {
          localOnlyWOs.forEach(function(w){ try { _pushWOToCloud(w); } catch(e){} });
        }
        // r37 WO1: LAST-WRITER-WINS instead of cloud-wins — a WO edited locally but newer than its
        // cloud copy (an offline edit not yet pushed) now survives this pull instead of being
        // silently overwritten, exactly as quotes/customers/contacts already do (r26).
        DB.workOrders = _lwwMerge(cloudWOs, DB.workOrders, localOnlyWOs.concat(_woRec.keep));
      }
    } catch(e) { errors.push('work_orders: '+e.message); }

    // 16. WO Labor — r77 (WS-3b): bounded to a recent window (older rows load on demand per WO via
    // ensureWOChildrenLoaded). Older on-demand rows already in memory are preserved across this
    // bounded pull so they don't blank out.
    var _childCut = new Date(Date.now() - WO_CHILD_WINDOW_DAYS*86400000).toISOString();
    try {
      var { data: woLaborRows, error: wole } = await _sbSelectAll(function(){ return _sb.from('wo_labor').select('*').gte('created_at', _childCut).order('created_at', { ascending: false }); });
      if (wole) { errors.push('wo_labor: '+wole.message); }
      else if (woLaborRows) {
        // Tombstone-filter: a labor entry deleted locally but not yet confirmed-deleted
        // in the cloud must be excluded from this full-replace pull, or it resurrects on
        // every sync (payroll-adjacent — a resurrected entry could re-inflate an invoice).
        var _prevWL = DB.woLabor || [];
        var _mappedWL = woLaborRows.filter(function(l){ return delWL.indexOf(String(l.id)) < 0; }).map(function(l){
          return { id:l.id, woId:l.wo_id, techName:l.tech_name, entryType:l.entry_type, clockIn:l.clock_in, clockOut:l.clock_out, hours:l.hours, notes:l.notes, createdAt:l.created_at, _synced:true };
        });
        // r41: preserve a just-added local labor row not yet confirmed in the cloud (_synced!==true), so
        // this full-replace doesn't drop it. A row deleted elsewhere was pulled before (_synced===true)
        // and still drops; tombstoned ids excluded.
        var _wlHave = {}; _mappedWL.forEach(function(l){ if(l&&l.id) _wlHave[l.id]=1; });
        // r77: preserve (a) on-demand-loaded OLDER rows outside the window, and (b) local-unsynced rows (r41).
        _prevWL.forEach(function(l){ if(l&&l.id&&!_wlHave[l.id]&&delWL.indexOf(String(l.id))<0&&((!l.createdAt||l.createdAt<_childCut)||l._synced!==true)) _mappedWL.push(l); });
        DB.woLabor = _mappedWL;
        _mappedWL.forEach(function(l){ if(l&&l._synced===true) _officeMarkSynced('wo_labor', l); });  // r75: seed changed-only baseline
      }
    } catch(e) { errors.push('wo_labor: '+e.message); }

    // 17. WO Parts
    try {
      var { data: woPartsRows, error: wope } = await _sbSelectAll(function(){ return _sb.from('wo_parts').select('*').gte('created_at', _childCut).order('created_at', { ascending: false }); });
      if (wope) { errors.push('wo_parts: '+wope.message); }
      else if (woPartsRows) {
        // SC-3b: this pull FULL-REPLACES DB.woParts, so a part tombstoned locally but
        // not yet confirmed-deleted in the cloud must be filtered out here or it would
        // resurrect on every sync. Mirrors the WO/PO tombstone-filter pattern.
        var _prevWP = DB.woParts || [];
        var _mappedWP = woPartsRows.filter(function(p){ return delWP.indexOf(String(p.id)) < 0; }).map(function(p){
          // BUGFIX (Wave 1b): the full pull previously dropped unit_cost, so part costs vanished on a
          // full sync — billing needs it. Also carry the new item-master link + source fields.
          return { id:p.id, woId:p.wo_id, name:p.part_name, partNum:p.part_num, qty:p.quantity, unit:p.unit, unitCost:p.unit_cost, status:p.status, notes:p.notes, requestedBy:p.requested_by, itemId:p.item_id, source:p.source, fromLocation:p.from_location, createdAt:p.created_at, _synced:true };
        });
        // r41: preserve a just-added local part not yet confirmed in the cloud (_synced!==true) so the
        // full-replace doesn't drop it (a tech adds a part → sync fires before its push lands → gone).
        var _wpHave = {}; _mappedWP.forEach(function(p){ if(p&&p.id) _wpHave[p.id]=1; });
        // r77: preserve on-demand-loaded OLDER rows (outside window) + local-unsynced (r41).
        _prevWP.forEach(function(p){ if(p&&p.id&&!_wpHave[p.id]&&delWP.indexOf(String(p.id))<0&&((!p.createdAt||p.createdAt<_childCut)||p._synced!==true)) _mappedWP.push(p); });
        DB.woParts = _mappedWP;
        _mappedWP.forEach(function(p){ if(p&&p._synced===true) _officeMarkSynced('wo_parts', p); });  // r75: seed changed-only baseline
      }
    } catch(e) { errors.push('wo_parts: '+e.message); }

    // 17b. WO Checklist
    try {
      var { data: woClRows, error: wocle } = await _sbSelectAll(function(){ return _sb.from('wo_checklist').select('*').gte('created_at', _childCut).order('created_at', { ascending: true }); });
      if (wocle) { errors.push('wo_checklist: '+wocle.message); }
      else if (woClRows) {
        var _prevWCl = DB.woChecklist || [];
        var _mappedWCl = woClRows.filter(function(c){ return delWCl.indexOf(String(c.id)) < 0; }).map(function(c){
          return { id:c.id, woId:c.wo_id, item:c.item, completed:!!c.completed, completedBy:c.completed_by, completedAt:c.completed_at, createdAt:c.created_at, _synced:true };
        });
        // r41: preserve a just-added local checklist item not yet confirmed in the cloud (_synced!==true)
        // so the full-replace doesn't drop it.
        var _wclHave = {}; _mappedWCl.forEach(function(c){ if(c&&c.id) _wclHave[c.id]=1; });
        // r77: preserve on-demand-loaded OLDER rows (outside window) + local-unsynced (r41).
        _prevWCl.forEach(function(c){ if(c&&c.id&&!_wclHave[c.id]&&delWCl.indexOf(String(c.id))<0&&((!c.createdAt||c.createdAt<_childCut)||c._synced!==true)) _mappedWCl.push(c); });
        DB.woChecklist = _mappedWCl;
        _mappedWCl.forEach(function(c){ if(c&&c._synced===true) _officeMarkSynced('wo_checklist', c); });  // r75: seed changed-only baseline
      }
    } catch(e) { errors.push('wo_checklist: '+e.message); }

    // 18. WO Expenses — PERF: bounded to a recent window (not all history). Older expenses
    // load on demand when a specific work order or vehicle is opened
    // (ensureWOExpensesLoaded / the vehicle profile), and any such on-demand rows already in
    // memory are preserved across this bounded pull so they don't blank out.
    try {
      var _expCut = new Date(Date.now() - WO_EXPENSE_WINDOW_DAYS*86400000).toISOString();
      var _prevExp = DB.woExpenses || [];
      var { data: woExpRows, error: woee } = await _sbSelectAll(function(){ return _sb.from('wo_expenses').select('*').gte('created_at', _expCut).order('created_at', { ascending: false }); });
      if (woee) { errors.push('wo_expenses: '+woee.message); }
      else if (woExpRows) {
        var _mappedExp = woExpRows.filter(function(e){ return delWE.indexOf(String(e.id)) < 0; }).map(function(e){
          return { id:e.id, woId:e.wo_id, category:e.category, description:e.description, amount:e.amount, paymentType:e.payment_type, date:e.expense_date, loggedBy:e.logged_by, receiptUrl:e.receipt_url, receiptDocId:e.receipt_doc_id, createdAt:e.created_at };
        });
        var _expHave = {}; _mappedExp.forEach(function(e){ if(e&&e.id){ _expHave[e.id]=1; e._synced=true; } });
        // Preserve two kinds of local rows this bounded cloud pull didn't return, so a full-replace
        // doesn't silently drop them:
        //   (a) on-demand-loaded OLDER rows (outside the 365-day window), as before; and
        //   (b) r40: RECENT rows that are genuinely local and NOT yet confirmed in the cloud
        //       (_synced !== true) — a just-added expense whose immediate push hasn't landed (offline,
        //       failed, or a pull racing the push). Without this, adding an expense then hitting a sync
        //       made it disappear. A row deleted on another device was pulled before (so _synced===true)
        //       and is correctly NOT preserved here; tombstoned ids are excluded either way.
        _prevExp.forEach(function(e){
          if (!e || !e.id || _expHave[e.id] || delWE.indexOf(String(e.id)) >= 0) return;
          var _old = (!e.createdAt || e.createdAt < _expCut);
          var _localUnsynced = (e._synced !== true);
          // r365: an OLDER confirmed row is kept only if its WO's expenses were loaded on demand THIS session.
          // Before, every older row ever loaded stayed forever (prod: all 8,292 since 2015, ~3.6 MB, re-packed every save);
          // they reload per WO when that WO / vehicle / invoice is opened (ensureWOExpensesLoaded / ForIds).
          var _openedThisSession = !!(e.woId && _ondemandExpWOIds[e.woId]);
          if (_localUnsynced || (_old && _openedThisSession)) _mappedExp.push(e);
        });
        DB.woExpenses = _mappedExp;
        _mappedExp.forEach(function(e){ if(e&&e._synced===true) _officeMarkSynced('wo_expenses', e); });  // r75: seed changed-only baseline
      }
    } catch(e) { errors.push('wo_expenses: '+e.message); }

    // 19. Inventory — UNIFIED (Step 0): stock is now the tracked subset of the item master
    // (catalog table). We no longer read the legacy `inventory` table; DB.inventory is derived
    // from DB.catalog by _deriveInventoryFromCatalog() (called right after the catalog pull above).
    // Kept as a guarded no-op so the derive also runs even if the catalog block was skipped.
    try {
      if (typeof _deriveInventoryFromCatalog === 'function') _deriveInventoryFromCatalog();
    } catch(e) { errors.push('inventory(derive): '+e.message); }

    // 16. Vendors
    try {
      var { data: vendorRows, error: ve } = await _sbSelectAll(function(){ return _sb.from('vendors').select('*').eq('is_active', true).order('name'); });
      if (ve) { errors.push('vendors: '+ve.message); }
      else if (vendorRows) {
        DB.vendors = vendorRows.map(function(v){
          // SC-1: the vendors table column is payment_terms (see vendor save in
          // purchaseorders.js). The old read of v.default_terms hit a nonexistent
          // column, so every vendor's terms silently fell back to 'Due on Receipt'
          // regardless of what was saved. Read the real column.
          return { id:v.id, name:v.name, contact:v.contact_name, phone:v.phone, email:v.email, acctNum:v.account_num, address:v.address, city:v.city, state:v.state, zip:v.zip, defaultTerms:v.payment_terms||'Due on Receipt', taxExempt:!!v.tax_exempt, notes:v.notes, active:v.is_active!==false };
        });
      }
    } catch(e) { errors.push('vendors: '+e.message); }

    // 16b. Assets (Fleet Vehicles) — office-managed, is_active-filtered pull (mirrors vendors).
    try {
      var { data: assetRows, error: ase } = await _sbSelectAll(function(){ return _sb.from('assets').select('*').eq('is_active', true).order('number'); });
      if (ase) { errors.push('assets: '+ase.message); }
      else if (assetRows) {
        DB.vehicles = assetRows.map(function(a){
          return { id:a.id, number:a.number, name:a.name, type:a.type, make:a.make, model:a.model, year:a.year,
            color:a.color, vin:a.vin, plate:a.plate, status:a.status, assignedTech:a.assigned_tech, homeBase:a.home_base,
            odometer:a.odometer, purchaseDate:a.purchase_date, purchaseCost:a.purchase_cost,
            registrationExpires:a.registration_expires, insuranceExpires:a.insurance_expires,
            notes:a.notes, isActive:a.is_active!==false, createdBy:a.created_by, createdAt:a.created_at };
        });
      }
    } catch(e) { errors.push('assets: '+e.message); }

    // 16c. Vehicle open-issue rollup — so the office sees the Vehicles nav badge
    // without having to open the page first.
    try { if (typeof _ensureVehicleIssueRollup==='function') _ensureVehicleIssueRollup(true); } catch(e) {}

    // 20. Recurring Contracts (Managed Services)
    try {
      var { data: rcRows, error: rce } = await _sbSelectAll(function(){ return _sb.from('recurring_contracts').select('*').order('sort_order',{ascending:true}); });
      if (rce) { errors.push('recurring_contracts: '+rce.message); }
      else if (rcRows) {
        var mapped = rcRows.map(function(r){
          return {
            id:r.id, number:r.number, client:r.client, type:r.type,
            billingCycle:r.billing_cycle, billingDay:r.billing_day,
            status:r.status, autoRenew:!!r.auto_renew,
            deliveryMethod:r.delivery_method||'email', clientEmail:r.client_email||'',
            contractStart:r.contract_start||'', contractEnd:r.contract_end||'',
            nextBillingDate:r.next_billing_date||'', lastBilledDate:r.last_billed_date||'',
            lineItems:r.line_items||[], notes:r.notes||'',
            doNotBill:!!r.do_not_bill, sortOrder:r.sort_order||0,
            renewalMode:r.renewal_mode||'perpetual', deliveryMode:r.delivery_mode||'send',
            paymentsTotal:(r.payments_total!=null?r.payments_total:null), paymentsMade:r.payments_made||0,
            priceHistory:r.price_history||[], createdAt:r.created_at
          };
        });
        // Suppress tombstoned rows until their cloud delete confirms (RLS-silent-block guard).
        mapped = mapped.filter(function(r){ return delRC.indexOf(String(r.id)) < 0; });
        // Merge: Supabase is authoritative for records it has, keep local-only records
        var sbIds = mapped.map(function(r){return r.id;});
        var rcCloudComplete = rcRows.length > 0 && rcRows.length < 1000;
        var localOnly = (DB.recurringContracts||[]).filter(function(c){return !sbIds.includes(c.id) && delRC.indexOf(String(c.id)) < 0 && !(c._synced && rcCloudComplete);});
        // Record each pulled contract's content hash so the office sweep treats an UNEDITED contract as
        // clean (skips it) — the guard that stops a stale tab from reverting the server's billing dates.
        mapped.forEach(function(m){ m._synced = true; if (typeof _officeMarkSynced==='function') _officeMarkSynced('recurring_contracts', m); });
        DB.recurringContracts = mapped.concat(localOnly);
      }
    } catch(e) { errors.push('recurring_contracts: '+e.message); }

    // 20b. Equipment ledger (Phase 7) — read-only; append-only table, writes go through the
    // equipment_ledger_add RPC, so this is a straight pull (no merge/tombstone/push).
    try {
      var { data: eqRows, error: eqe } = await _sbSelectAll(function(){ return _sb.from('equipment_ledger').select('*').order('entry_date',{ascending:false}); });
      if (eqe) { errors.push('equipment_ledger: '+eqe.message); }
      else if (eqRows) {
        DB.equipmentLedger = eqRows.map(function(r){
          return { id:r.id, customerId:r.customer_id||'', client:r.client||'', contractId:r.contract_id||'',
            action:r.action||'add', itemDesc:r.item_desc||'', makeModel:r.make_model||'', identifier:r.identifier||'',
            qty:r.qty, unitCost:r.unit_cost, locationFrom:r.location_from||'', locationTo:r.location_to||'',
            condition:r.condition||'', note:r.note||'', entryDate:r.entry_date||'', actorName:r.actor_name||'', createdAt:r.created_at };
        });
      }
    } catch(e) { errors.push('equipment_ledger: '+e.message); }

    // 20c. VOIP invoices (imported DataGate invoices) — read-only pull; writes go through the import upsert.
    try {
      var { data: viRows, error: vie } = await _sbSelectAll(function(){ return _sb.from('voip_invoices').select('*').order('period',{ascending:false}); });
      if (vie) { errors.push('voip_invoices: '+vie.message); }
      else if (viRows) {
        DB.voipInvoices = viRows.map(function(r){
          return { id:r.id, period:r.period||'', invoiceNo:r.invoice_no, invoiceDate:r.invoice_date||'', customer:r.customer||'',
            contractId:r.contract_id||'', service:r.service, taxes:r.taxes, amountDue:r.amount_due, sourceFile:r.source_file||'',
            importedAt:r.imported_at, importedBy:r.imported_by||'' };
        });
      }
    } catch(e) { errors.push('voip_invoices: '+e.message); }

    // 21. Contracts
    try {
      var { data: ctrRows, error: ctre } = await _sbSelectAll(function(){ return _sb.from('contracts').select('*').order('created_at',{ascending:false}); });
      if (ctre) { errors.push('contracts: '+ctre.message); }
      else if (ctrRows) {
        // Suppress tombstoned rows until the cloud delete confirms (RLS-silent-block guard).
        var ctrMapped = ctrRows.filter(function(r){ return delCon.indexOf(String(r.id)) < 0; }).map(function(r){
          return {
            id:r.id, number:r.number, type:r.type, client:r.client,
            project:r.project||'', value:r.value||0, status:r.status||'draft',
            scope:r.scope||'', notes:r.notes||'',
            dateCreated:r.date_created||'', dateExecuted:r.date_executed||'',
            dateExpires:r.date_expires||'', woId:r.wo_id||null,
            parentContractId:r.parent_contract_id||null, createdAt:r.created_at,
            counterpartyName:r.counterparty_name||'', counterpartyAddress:r.counterparty_address||'',
            counterpartyEmail:r.counterparty_email||'', effectiveDate:r.effective_date||'',
            termMonths:(r.term_months!=null?r.term_months:null), renewalType:r.renewal_type||'',
            renewalNoticeDays:(r.renewal_notice_days!=null?r.renewal_notice_days:null), renewalDate:r.renewal_date||'',
            paymentTerms:r.payment_terms||'', paymentFrequency:r.payment_frequency||'', currency:r.currency||'USD',
            governingLaw:r.governing_law||'', ourSignatory:r.our_signatory||'', ourSignatoryTitle:r.our_signatory_title||'',
            theirSignatory:r.their_signatory||'', theirSignatoryTitle:r.their_signatory_title||'', signedDate:r.signed_date||'',
            keyTerms:r.key_terms||null, documentBody:r.document_body||'', reminders:r.reminders||null
          };
        });
        var ctrIds = ctrMapped.map(function(r){ return String(r.id); });
        var ctrComplete = ctrRows.length > 0 && ctrRows.length < 1000;
        var ctrLocalOnly = (DB.contracts||[]).filter(function(c){ return c.id && ctrIds.indexOf(String(c.id)) < 0 && delCon.indexOf(String(c.id)) < 0 && !(c._synced && ctrComplete); });
        ctrMapped.forEach(function(m){ m._synced = true; _rowSynced('contracts', m.id, _contractRow(m)); });   // r347 baseline
        DB.contracts = ctrMapped.concat(ctrLocalOnly);
      }
    } catch(e) { errors.push('contracts: '+e.message); }

    // 17. Purchase Orders — PERF: bounded to recent (last PO_WINDOW_DAYS) PLUS every still-open
    // PO of any age (so nothing actionable is ever missing). Older CLOSED POs load on demand
    // via ensurePOLoaded() when opened/received/printed. Two bounded queries, merged, instead
    // of pulling all ~1,500 POs + ~7,000 line items every sync.
    try {
      var _poCut = new Date(Date.now() - PO_WINDOW_DAYS*86400000).toISOString();
      var _poPullAt = Date.now();   // r420: when this download's requests leave
      var _poRecent = await _sbSelectAll(function(){ return _sb.from('purchase_orders').select('*, po_line_items(*)').gte('created_at', _poCut).order('created_at', { ascending: false }); });
      var _poOpen   = await _sbSelectAll(function(){ return _sb.from('purchase_orders').select('*, po_line_items(*)').not('status','in',PO_CLOSED_STATUSES).order('created_at', { ascending: false }); });
      var poe = _poRecent.error || _poOpen.error;
      if (poe) { errors.push('purchase_orders: '+poe.message); }
      var poRows = (_poRecent.data||[]).concat(_poOpen.data||[]);
      if (poRows) {
        // De-dupe (a PO can match both queries) + drop tombstoned rows.
        var _poSeen = {};
        poRows = poRows.filter(function(p){
          if (!p || _poSeen[p.id]) return false;
          if (delPO.indexOf(String(p.id)) >= 0) return false;   // tombstoned — hide until delete confirms
          _poSeen[p.id] = 1;
          return true;
        });
        var cloudPOIds = new Set(poRows.map(function(p){ return String(p.id); }));
        // Bounded pull is intentionally incomplete, so DON'T drop synced-but-unpulled POs the
        // way a full pull would. Keep local-only (offline-created) AND on-demand-loaded POs.
        var localOnlyPOs = (DB.purchaseOrders||[]).filter(function(p){
          return p.id && !cloudPOIds.has(String(p.id)) && delPO.indexOf(String(p.id)) < 0 && (!p._synced || _ondemandPOIds[p.id]);
        });
        var cloudPOs = poRows.map(_mapPORow);
        cloudPOs.forEach(function(cp){ cp._synced = true; });
        // r420: a PO this screen saved after the download left keeps the screen's copy (the next download settles it)
        var _poLocalById = {}; (DB.purchaseOrders||[]).forEach(function(p){ if (p && p.id != null) _poLocalById[String(p.id)] = p; });
        cloudPOs = cloudPOs.map(function(cp){ var lp = _poLocalById[String(cp.id)]; return (lp && _lwSince('purchase_orders', cp.id, _poPullAt)) ? lp : cp; });
        // Push any offline-created POs so they land in the cloud (never synced).
        var _reallyLocal = localOnlyPOs.filter(function(p){ return !p._synced; });
        if (_reallyLocal.length > 0 && typeof _pushPOToCloud === 'function') {
          _reallyLocal.forEach(function(p){ try { _pushPOToCloud(p); } catch(e){} });
        }
        DB.purchaseOrders = cloudPOs.concat(localOnlyPOs);
      }
    } catch(e) { errors.push('purchase_orders: '+e.message); }

    // (r150) RFQ pull — office-only, same block. One jsonb table, full pull (new/low-volume);
    // preserve local-only (offline-created) RFQs the way POs do.
    try {
      var _rfqRes = await _sbSelectAll(function(){ return _sb.from('rfqs').select('*').order('created_at', { ascending: false }); });
      if (_rfqRes.error) { errors.push('rfqs: '+_rfqRes.error.message); }
      else if (Array.isArray(_rfqRes.data) && typeof _mapRFQRow === 'function') {
        var _rfqCloudIds = new Set(_rfqRes.data.map(function(r){ return String(r.id); }));
        var _rfqLocalOnly = (DB.rfqs||[]).filter(function(r){ return r.id && !_rfqCloudIds.has(String(r.id)) && !r._synced; });
        var _rfqCloud = _rfqRes.data.map(_mapRFQRow);
        if (_rfqLocalOnly.length && typeof _pushRFQToCloud === 'function') {
          _rfqLocalOnly.forEach(function(r){ try { _pushRFQToCloud(r); } catch(e){} });
        }
        DB.rfqs = _rfqCloud.concat(_rfqLocalOnly);
      }
    } catch(e) { errors.push('rfqs: '+e.message); }

    } // r409: end full-office pull (part 3)
    // r412: a technician gets their OWN day records + time entries (the full download above is office-only)
    if (!_fullPull) { try { await _pullMyTimeRecords(delTime); } catch(e) { errors.push('my time records: '+(e.message||e)); } }
  }

  // r39 FIELD-TECH WORK ORDERS: helper_tech / lead_tech are intentionally excluded from the office
  // block above (they don't need quotes/customers/inventory/etc.) — but that block ALSO contained the
  // ONLY work_orders pull, so a field tech loaded NO work orders at all. Every assigned-WO view
  // (_getMyWOsAsJobs, the WO list's assigned-only filter, the field clock's job dropdown) reads
  // DB.workOrders, which stayed empty — so a tech never saw the WOs they were tagged on, no matter how
  // correctly they were assigned (confirmed root cause of Dawn's "techs can't see their orders"). Load
  // the WOs assigned to this tech here. We filter by the stored tech NAME (assigned_techs is text[] of
  // display names, matching _currentUser.full_name); RLS already permits the read. No server-side
  // status filter — the stored statuses have legacy casing ("NEW"/"OPEN") that a case-sensitive
  // .in(status) would miss, so we fetch all of the tech's assigned WOs (bounded) and let the
  // case-insensitive client filter decide what's open. Runs on every sync, so a newly-assigned WO shows
  // up on the tech's next sync tick (with r28's post-sync re-render) — addressing "it doesn't refresh".
  if (_currentUser && (_currentUser.role === 'helper_tech' || _currentUser.role === 'lead_tech')) {
    try {
      var _myWOName = String((_currentUser.full_name || _currentUser.name || '')).trim();
      if (_myWOName) {
        var _twoRes = await _sb.from('work_orders').select('*').contains('assigned_techs', [_myWOName])
                              .order('created_at', { ascending: false }).limit(1000);
        if (_twoRes.error) { errors.push('work_orders(tech): '+(_twoRes.error.message||_twoRes.error)); }
        else {
          var _delWOt = (DB.deletedIds && DB.deletedIds.workOrders) || [];
          var _cloudWOt = (_twoRes.data||[]).filter(function(w){ return _delWOt.indexOf(String(w.id)) < 0; })
            .map(function(w){ var o=_mapWORow(w); o._synced=true; _officeMarkSynced('work_orders', o); return o; });
          var _cloudWOtIds = {}; _cloudWOt.forEach(function(w){ _cloudWOtIds[String(w.id)] = 1; });
          // keep genuinely-local WOs (never-synced, or an unsynced local edit) not in this result set
          // r317: same outside-window rule as the office pull (no resurrection / stale clobber).
          var _woOutT = (DB.workOrders||[]).filter(function(w){
            return w && w.id && !_cloudWOtIds[String(w.id)] && _delWOt.indexOf(String(w.id)) < 0;
          });
          var _woRecT = await _woReconcileOutsideWindow(_woOutT.filter(function(w){ return w._synced === true; }));
          var _localOnlyWOt = _woOutT.filter(function(w){ return w._synced !== true; }).concat(_woRecT.push, _woRecT.keep);
          // LWW so a tech's own unsynced edit isn't clobbered (same rule as the office WO pull).
          DB.workOrders = _lwwMerge(_cloudWOt, DB.workOrders, _localOnlyWOt);
        }
      }
    } catch(e) { errors.push('work_orders(tech): '+(e&&e.message||e)); }
  }

  // Secondary collections (tools, checkouts, inventory locations/transfers) live in the
  // app_state blob store. Only overwrite local when the cloud actually returned an array.
  // ANTI-CLOBBER (build gr): if local blob data has unpushed changes (e.g. a tool just
  // checked out / transferred / returned, or a kit's Required flag edited), flush those
  // blobs to the cloud FIRST so the read below reflects them instead of wiping them.
  try { if (_blobHasUnpushedChanges()) { await _pushBlobsToCloud(); } } catch(e) {}
  try {
    var { data: stateRows } = await _sbSelectAll(function(){ return _sb.from('app_state').select('key,data'); });
    if (stateRows && stateRows.length) {
      stateRows.forEach(function(row){ if (row && row.key && Array.isArray(row.data)) { if (row.key==='tools' && typeof _toolsPerRow==='function' && _toolsPerRow()) return; if (row.key==='toolCheckouts' && typeof _checkoutsPerRow==='function' && _checkoutsPerRow()) return; if (row.key==='invLocations' && typeof _invLocPerRow==='function' && _invLocPerRow()) return; if (typeof _isCollKey==='function' && _isCollKey(row.key)) return; DB[row.key] = row.data; } });
    }
    // (fix hf, 2026-11-11) PER-ROW collections load INDEPENDENTLY of the blob store.
    // These were previously nested inside the `stateRows.length` guard above, so if app_state ever
    // returned ZERO rows — exactly what the per-row cutover trends toward as blobs are dropped —
    // tools / checkouts / inventory / collections silently never loaded (a latent "all tools
    // vanished" failure). Each block keeps its own perRow()+window.*DB guard and try/catch, so
    // running them unconditionally is strictly safer: when app_state DOES have rows (today's live
    // state) the execution is identical to before — this only ADDS the empty-blob case. Order
    // matters: tools BEFORE checkouts, because custody maps tool_id back through DB.tools above.
    if (typeof _toolsPerRow==='function' && _toolsPerRow() && window.ToolsDB) { try { DB.tools = await ToolsDB.load(); } catch(e){ errors.push('toolsdb load: '+(e&&e.message)); } }
    if (typeof _checkoutsPerRow==='function' && _checkoutsPerRow() && window.CheckoutsDB) { try { DB.toolCheckouts = await CheckoutsDB.load(); } catch(e){ errors.push('checkoutsdb load: '+(e&&e.message)); } }
    if (typeof _invLocPerRow==='function' && _invLocPerRow() && window.InvLocationsDB) { try { var _il = await InvLocationsDB.load(); if (_il && _il.length) DB.invLocations = _il; } catch(e){ errors.push('invlocdb load: '+(e&&e.message)); } }
    await _pullCollectionKeys(errors, _COLLECTION_KEYS);   // r549: moved into a function (Timesheets Refresh uses it too)
  } catch(e) { errors.push('app_state: '+e.message); }

  await _pullTimeOffRequests(errors);   // r549: moved into a function (Timesheets Refresh uses it too)

  // item_serials — per-row pull (Wave 3c). Serialized-unit registry with warranty + WO/customer link.
  // Same merge/tombstone shape as time_off_requests so two people editing different units don't clobber.
  try {
    var { data: serRows } = await _sbSelectAll(function(){ return _sb.from('item_serials').select('*').eq('deleted', false); });
    if (serRows) {
      var _serDel = (DB.deletedIds && DB.deletedIds.itemSerials) || [];
      var cloudSer = serRows.filter(function(s){ return _serDel.indexOf(String(s.id)) < 0; }).map(_serialRowToObj);
      cloudSer.forEach(function(x){ if (x) x._synced = true; });   // r355
      var _cloudSerIds = {}; cloudSer.forEach(function(s){ _cloudSerIds[s.id] = 1; });
      var _localOnlySer = (DB.itemSerials || []).filter(function(s){ return s && s.id && !_cloudSerIds[s.id] && _keepCloudMissing('item_serials', s); });   // r355
      DB.itemSerials = cloudSer.concat(_localOnlySer);
    }
  } catch(e) { errors.push('item_serials: '+e.message); }

  // count_sessions — per-row pull (Wave 3d). Guided cycle-count sessions.
  try {
    var { data: csRows } = await _sbSelectAll(function(){ return _sb.from('count_sessions').select('*').eq('deleted', false); });
    if (csRows) {
      var _csDel = (DB.deletedIds && DB.deletedIds.countSessions) || [];
      var cloudCs = csRows.filter(function(c){ return _csDel.indexOf(String(c.id)) < 0; }).map(_countRowToObj);
      cloudCs.forEach(function(x){ if (x) x._synced = true; });   // r355
      var _cloudCsIds = {}; cloudCs.forEach(function(c){ _cloudCsIds[c.id] = 1; });
      var _localOnlyCs = (DB.countSessions || []).filter(function(c){ return c && c.id && !_cloudCsIds[c.id] && _keepCloudMissing('count_sessions', c); });   // r355
      DB.countSessions = cloudCs.concat(_localOnlyCs);
    }
  } catch(e) { errors.push('count_sessions: '+e.message); }

  // r721: the Audit Log screen and each record's History window read the log from the server when opened —
  // the sync no longer downloads 500 audit lines on every pass.


  // Save to localStorage only — do NOT call saveDB() here as it would schedule a push
  // We just pulled from Supabase so there's nothing to push back
  window._syncInProgress = false;
  // Notify-recipient hygiene (build gq): drop any former employee lingering on the
  // proposal-response notify list or the vehicle/absence/urgent-WO alert lists,
  // then push the corrected settings so the cloud copy can't resurrect them on
  // the next device. Non-fatal if it fails.
  try {
    await refreshRemovedTeamContacts();
    if (pruneNotifyRecipients()) { try { await _pushSettingsToCloud(); } catch(e) {} }
  } catch(e) {}
  // Persist the freshly-pulled data off the main thread (no push — data came FROM cloud).
  try { if (typeof _scheduleLocalPersist==='function') _scheduleLocalPersist(); } catch(e) {}   // r363: one coalesced, off-thread persist
  // (fix 2026-10-06) A Save made DURING this sync was NOT pushed: saveDB() skips the
  // cloud push while _syncInProgress is true (core.js). Previously this line
  // unconditionally cancelled the push timer, stranding those edits unpushed until the
  // next save — so an in-progress edit could be overwritten by the next cold-sync pull
  // and appear "lost". Now: if local data changed since the last successful push, flush
  // it to the cloud instead of cancelling.
  clearTimeout(window._syncTimer);
  if (window.__blobDirtyAt > window.__blobPushedAt) {
    // Land the small blob collections (tools/checkouts/photos) immediately via the fast
    // targeted push — pushAllToCloud is too heavy to rely on for these — then schedule the
    // full push for any per-row changes made during the sync.
    try { if (typeof _pushBlobsToCloud === 'function') _pushBlobsToCloud(); } catch(e){}
    window._syncTimer = setTimeout(pushAllToCloud, 1500);
  }
  // Re-apply permissions after sync then render correct dashboard for role
  if (_currentUser) applyRolePermissions(_currentUser.role);
  if (_currentUser && _currentUser.role === 'helper_tech') {
    if (typeof wtRenderTechDashboard === 'function') wtRenderTechDashboard();
    else if (typeof renderDash === 'function') renderDash();
  } else {
    if (typeof renderDash === 'function') renderDash();
  }
  // Redraw the list the user is actually looking at (contacts/quotes/customers/…), not just the
  // dashboard — otherwise freshly-pulled rows sit in memory but the on-screen list stays stale
  // until a full app reload. Guarded so it never fires while a modal/editor is open. (fix: new
  // contact not appearing after sync until close+reopen.)
  _officeSnapReady = true;   // r34: a pull has rebuilt the changed-only snapshot from the cloud — the office sweep may now run safely
  try { if (typeof _afterFirstPull === 'function') _afterFirstPull(); } catch(_afp){}   // r348: send anything not in the cloud yet
  if (typeof _rerenderActivePage === 'function') _rerenderActivePage();
  hideSpinner();
  if (errors.length) {
    console.warn('[Sync] Partial errors:', errors);
    if (!silent) showToast('Synced with warnings — check console', 'warning', 3000);
  } else if (!silent) {
    showToast('Synced ✓', 'success', 2000);
  }
  // Quiet, non-blocking confirmation for every sync (incl. background).
  var _syncDone = document.getElementById('dash-last-updated');
  if (_syncDone) _syncDone.textContent = 'Synced ' + new Date().toLocaleTimeString('en-US', { hour:'numeric', minute:'2-digit', hour12:true });
}

var _pushInProgress = false;

// ============================================================
// Inline per-record cloud push (write-through on save).
// Mirrors the exact row mappings used by pushAllToCloud so a
// newly created/edited record reaches Supabase immediately —
// the same pattern work orders, purchase orders, vendors and
// team already use. pushAllToCloud remains the periodic
// full-database reconciler / safety net.
// IMPORTANT: if a mapping below changes, change it in
// pushAllToCloud too (search the table name) so the two agree.
// ============================================================

// r35 VERSION GATE: a browser running an out-of-date build must NOT write to shared cloud data — old
// code can clobber what newer code fixed (this is the structural guarantee behind the job-name revert
// staying fixed across everyone's computers, not just ones that refreshed). The auto-updater sets
// window._appWritesBlocked=true when a strictly-newer build is deployed; every push path checks this
// first and bails. Edits are still saved LOCALLY (saveDB), so nothing is lost — they sync up once the
// stale tab reloads onto the current build.
// r561 (audit 12/19, staging): on an out-of-date build a work-order Save said "Work Order WO-996849 saved ✓" while the version
// gate held the write back; after the refresh the change was GONE (not in the cloud, not on the device). Every editor's
// Save now stops first and says so — nothing is changed. Clock punches and a person's own clock requests / lunch answers /
// absences still save (rules 186 + r513). Same message as the clock-request decisions (_crStaleBuildStop).
function _staleSaveStop(){
  if (!_writesBlocked()) return false;
  if (window.__PB_VIEW_AS) { try { showToast('View As is read-only — nothing is saved in this tab.', 'info', 5000); } catch(e){} return true; }   // r620 (stopped before any change — no reload needed)
  try { showToast('ProBid was updated — tap the blue bar to refresh, then save again. Nothing was saved.', 'error', 7000); } catch(e){}
  return true;
}
// r619: a View As tab never writes.
function _writesBlocked(){
  try { return (typeof window !== 'undefined' && (window._appWritesBlocked === true || !!window.__PB_VIEW_AS)); } catch(e){ return false; }
}
// r619: a View As tab says once (at most every 15 s) that nothing it does is saved.
function _viewAsWriteNote(){
  try { if (!window.__PB_VIEW_AS) return false;
    if (!window.__vaWarnAt || Date.now() - window.__vaWarnAt > 15000) { window.__vaWarnAt = Date.now();
      setTimeout(function(){ try { showToast('View As is read-only — nothing is saved in this tab.', 'info', 5000); } catch(_t){} }, 300); }
    _viewAsReloadSoon();
    return true; } catch(e){ return false; }
}
// r621: a screen may already have changed its own copy before its save was blocked (seen: Payroll showed "✓ Processed by
// Test Office" while nothing was saved). A View As tab keeps nothing on the device, so reloading it shows exactly what is
// saved — done once, 2.5 s after the first blocked write, with a note saying why.
function _viewAsReloadSoon(){
  try { if (!window.__PB_VIEW_AS || window.__vaReloading) return; window.__vaReloading = true;
    setTimeout(function(){ try { showToast('Nothing was saved — reloading to show what is really saved.', 'info', 3000); } catch(_t){} }, 900);
    setTimeout(function(){ try { location.reload(); } catch(_r){} }, 2600); } catch(e){}
}

// r36 VERSION-GATE CHOKEPOINT: the 13 push functions below each check _writesBlocked(), but the app
// has ~500 scattered Supabase write call sites across every module (workorders.js, worktracking.js,
// quotes.js, field.js, vehicles.js, …) that all share this one global `_sb` client. Guarding them one
// by one is unmaintainable and leaks holes (e.g. _pushWOToCloud in workorders.js had none). Instead we
// gate the CLIENT ITSELF, once, at creation: every write-initiating call (.insert/.update/.upsert/
// .delete on .from(), and the known write RPCs) becomes a no-op while writes are blocked, so NO stale
// build anywhere in the app can push to shared data. READS (.select(), read RPCs, auth, storage) are
// never touched — the user keeps seeing current data and the "refresh to save" bar. This holds the
// structural guarantee app-wide, not just for the paths that happen to call _writesBlocked() by hand.
var _WRITE_RPCS = {
  soft_delete_quote:1, soft_delete_contact:1, soft_delete_team:1, soft_delete_job:1, soft_delete_customer:1,
  set_user_role:1, set_role_by_email:1, set_display_name_by_email:1, set_pay_visibility:1,
  set_user_perm_override:1, replace_quote_line_items:1, record_stock_adjustment:1, adjust_item_stock:1,
  deactivate_user:1, restore_team:1, purge_team_from_list:1, merge_company_settings:1, next_number:1,
  wt_apply_photo_rule:1   // r696
};
// A stand-in for Supabase's PostgrestFilterBuilder: every chained method (.eq/.select/.single/.order/…)
// returns the same stand-in, and awaiting it yields a benign no-network result, so a suppressed write
// never throws and never looks like a server error to downstream code.
function _makeBlockedBuilder(){
  var res = { data: null, error: null, count: 0, status: 200, statusText: 'suppressed: app out of date' };
  var proxy = new Proxy(function(){ return proxy; }, {
    apply: function(){ return proxy; },
    get: function(t, prop){
      if (prop === 'then')    return function(onF){ return Promise.resolve(res).then(onF); };
      if (prop === 'catch')   return function(){ return proxy; };
      if (prop === 'finally') return function(cb){ try { cb && cb(); } catch(e){} return Promise.resolve(res); };
      if (prop === Symbol.toPrimitive || prop === 'toJSON') return function(){ return res; };
      return function(){ return proxy; };   // any other builder method chains on
    }
  });
  return proxy;
}
// Wrap a freshly-created Supabase client so writes route through the version gate. Called once from
// initSupabase(). Only .from()'s write methods and write RPCs are intercepted; reads pass through
// unchanged, and when writes are NOT blocked every call behaves exactly as the raw client.
var _GATE_EXEMPT = { time_events: 1, clock_sessions: 1 };
// r551: a person's OWN clock requests, lunch-flag answers and absence reports also go through on an out-of-date build
// (measured 12/19: an old tab said "Sent — the office will check it" while the request sat on the phone until a refresh).
// Only rows in these collections whose person is the signed-in person pass; anything else — an office decision on
// someone else's request, any other collection — stays blocked. The server guard (fn_collections_guard) still decides what
// a requester may change (a decided request can't be reopened by its requester).
var _GATE_OWN_COLL = { clockRequests: 1, lunchFlags: 1, absences: 1 };
function _gateOwnCollRows(table, method, args){
  try {
    if (table !== 'app_collections' || (method !== 'upsert' && method !== 'insert' && method !== 'update')) return false;
    var me = (typeof _currentUser !== 'undefined' && _currentUser && _currentUser.full_name) ? String(_currentUser.full_name).trim().toLowerCase() : '';
    if (!me) return false;
    var rows = args && args[0]; rows = Array.isArray(rows) ? rows : (rows ? [rows] : []);
    if (!rows.length) return false;
    return rows.every(function(r){
      // an update carries no collection in its row (it's in the filter) — it passes only when the item it writes is mine
      // (e.g. marking an approval the office gave as used); an office decision on someone else's request stays blocked
      var collOk = (method === 'update') ? !r.collection : !!_GATE_OWN_COLL[r.collection];
      if (method === 'update' && (r.is_active === false)) return false;   // retiring stays blocked
      return r && collOk && r.data && String(r.data.techName || '').trim().toLowerCase() === me;
    });
  } catch(e){ return false; }
}
function _installWriteGate(sb){
  try {
    if (!sb || sb.__writeGated) return sb;
    var rawFrom = sb.from.bind(sb);
    sb.from = function(table){
      var qb = rawFrom(table);
      // r513: clock punches always go through — they are append-only (time_events) or the person's own session row
      // (clock_sessions), so an older build can't overwrite newer data with them; blocking them LOST punches (Dawn 12/17).
      if (_GATE_EXEMPT[table] && !window.__PB_VIEW_AS) return qb;   // r619: nothing is exempt in a View As tab
      ['insert','update','upsert','delete'].forEach(function(m){
        if (typeof qb[m] !== 'function') return;
        var orig = qb[m].bind(qb);
        qb[m] = function(){
          if (window.__PB_VIEW_AS) { _viewAsWriteNote(); return _makeBlockedBuilder(); }   // r619: View As is read-only
          if (_writesBlocked() && !(typeof _gateOwnCollRows === 'function' && _gateOwnCollRows(table, m, arguments))) {
            try { console.warn('[version-gate] '+m+'() on "'+table+'" suppressed — app out of date'); } catch(e){}
            // r562: a backstop for any instant-save control the editor stops don't cover (status boxes, stage bars):
            // the change is NOT on the server and is gone after the refresh — say so (at most every 15 s; bell reads
            // and the audit log are bookkeeping, not the person's change).
            try { if (table !== 'wt_notifications' && table !== 'probid_audit' && (!window.__staleWarnAt || Date.now() - window.__staleWarnAt > 15000)) {
              window.__staleWarnAt = Date.now();
              setTimeout(function(){ try { showToast('ProBid was updated — tap the blue bar to refresh, then do that again. It was not saved.', 'error', 7000); } catch(_t){} }, 400);
            } } catch(_w){}
            return _makeBlockedBuilder();
          }
          return orig.apply(qb, arguments);
        };
      });
      return qb;
    };
    var rawRpc = sb.rpc.bind(sb);
    sb.rpc = function(fn, args, opts){
      if (window.__PB_VIEW_AS && _WRITE_RPCS[fn]) { _viewAsWriteNote(); return _makeBlockedBuilder(); }   // r619 (the server refuses writes too)
      if (_writesBlocked() && _WRITE_RPCS[fn]) {
        try { console.warn('[version-gate] rpc "'+fn+'" suppressed — app out of date; will apply after refresh'); } catch(e){}
        return _makeBlockedBuilder();
      }
      return rawRpc(fn, args, opts);
    };
    sb.__writeGated = true;
  } catch(e){ try { console.error('version-gate install failed', e); } catch(_){} }
  return sb;
}

// r735: a new customer whose account # is already used by another customer was refused FOREVER (unique index
// customers_account_number_uidx) — Lisa's 3 customers, 12/16 → 1/2, while her work orders saved pointing at them.
// Now: take a fresh number from the server counter and try once more, and tell the person.
function _custAcctTaken(err){
  if (!err) return false;
  return /customers_account_number_uidx/.test(String(err.message || err) + ' ' + String(err.details || ''));
}
async function _custRenumber(c){
  try {
    var mx = 0;
    (DB.customers || []).forEach(function(x){ var n = parseInt(x && x.accountNumber, 10); if (!isNaN(n) && n > mx) mx = n; });
    var old = c.accountNumber;
    var r = (typeof allocNumber === 'function') ? await allocNumber('customer', mx) : null;
    if (!r || String(r) === String(old)) return false;
    c.accountNumber = String(r);
    try { if (typeof saveDB === 'function') saveDB(); } catch(_s){}
    if (typeof showToast === 'function') showToast('Account #' + old + ' was already used by another customer — "' + (c.name || 'the new customer') + '" is now #' + r + '.', 'warning', 9000);
    return true;
  } catch(e){ return false; }
}
// r735: returns { ok:true } once the cloud has the customer, else { ok:false, error } (callers that care now wait for it).
async function _pushCustomerToCloud(c, _r735retried) { if (_writesBlocked()) return { ok:false, error:'this tab does not save' };
  if (!_sb || !_currentUser || !c) return { ok:false, error:'not signed in' };
  try {
    var cId = (typeof ensureUUID === 'function') ? ensureUUID(c) : c.id;
    if (typeof coStamp === 'function') coStamp('customer', c);   // r373: company + assigned person on a brand-new customer
    var _cSentH = _officeHashFor('customers', c);   // r372: the version being sent
    var { error } = await _sb.from('customers').upsert({
      id: cId,
      name: c.name || '',
      company: c.company || null,
      email: c.email || null,
      phone: c.phone || null,
      phone_alt: c.phone2 || null,
      address: c.address || null,
      street: c.street || null,
      city: c.city || null,
      state: c.state || null,
      zip: c.zip || null,
      ...(('defaultTerms' in c) ? { default_terms: c.defaultTerms || 'Due on Receipt' } : {}), /* stale client must not clobber a custom term with the default */
      ...(('taxExempt' in c) ? { tax_exempt: !!c.taxExempt } : {}), /* stale client must not silently un-exempt */
      ...(('defaultTaxRate' in c) ? { default_tax_rate: (c.defaultTaxRate!=null && c.defaultTaxRate!=='') ? c.defaultTaxRate : null } : {}), /* r71 per-customer default tax; same stale-client guard */
      hot_note_tech: c.hotNoteTech || null,
      hot_note_office: c.hotNoteOffice || null,
      ...((c.accountNumber!=null && c.accountNumber!=='') ? { account_number: String(c.accountNumber) } : {}), /* account# is permanent: only ever SET from client, never null-out — a stale client lacking the field must not wipe the cloud value. DB trigger trg_protect_account_number is the hard backstop. */
      office_alert_scope: c.officeAlertScope || null,
      invoicing_contact: c.invoicingContact || null,
      invoicing_email: c.invoicingEmail || null,
      ...(('billTo' in c) ? { bill_to: c.billTo || null } : {}),   /* r430: only when present — an old cached copy can't wipe a Bill To */
      ...(('defaultContactId' in c) ? { default_contact_id: c.defaultContactId || null } : {}), /* r220: primary/default contact — now persisted to cloud (was local-only). Guard so a stale client lacking the field can't wipe it. */
      ...(('partsMarkupPct' in c) ? { parts_markup_pct: (c.partsMarkupPct!=null && c.partsMarkupPct!=='') ? c.partsMarkupPct : null } : {}), /* stale client lacking the field must not null the markup; a present value (even blank) still honors a real clear */
      module_alerts: c.moduleAlerts || null,
      notes: c.notes || null,
      is_active: c.active !== false,
      ...(c.ownerCo ? { owner_co: c.ownerCo } : {}),          /* r373: omit-on-absent — an old cached copy can't null it */
      ...(c.assignedTo ? { assigned_to: c.assignedTo } : {}),
      created_by: c.createdBy || _currentUser.id   // r410: the creator stays the creator
    });
    if (error && !_r735retried && _custAcctTaken(error) && await _custRenumber(c)) return _pushCustomerToCloud(c, true);   // r735
    if (error) { console.warn('[Customer Push]', error.message); return { ok:false, error:error }; }
    _markConfirmed('customers', c, _cSentH);   // r372: cloud confirmed THIS version (survives a reload)
    return { ok:true };
  } catch (e) { console.warn('[Customer Push]', e.message || e); return { ok:false, error:e }; }
}

async function _pushContactToCloud(ct) { if (_writesBlocked()) return;
  if (!_sb || !_currentUser || !ct) return;
  try {
    var ctId = (typeof ensureUUID === 'function') ? ensureUUID(ct) : ct.id;
    if (typeof coStamp === 'function') coStamp('contact', ct);   // r373: a new contact takes its customer's company
    var _isUUID = function(v){ return v && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v); };
    var ctBase = {
      id:          ctId,
      name:        ct.name || '',
      customer_id: _isUUID(ct.customerId) ? ct.customerId : null,
      phone:       ct.phone || null,
      email:       ct.email || null,
      title:       ct.role || ct.title || null,
      notes:       ct.notes || null,
      is_active:   true,
      ...(ct.ownerCo ? { owner_co: ct.ownerCo } : {})   // r373 omit-on-absent
    };
    var ctFull = Object.assign({}, ctBase, {
      company:      ct.company || null,
      contact_type: ct.contactType || null,
      contact_pref: ct.contactPref || null
    });
    var _ctSentH = _officeHashFor('contacts', ct);   // r372: the version being sent
    var ctRes = await _sb.from('contacts').upsert(ctFull);
    if (ctRes.error && ctRes.error.message && ctRes.error.message.includes('column')) {
      var _ctB1 = await _sb.from('contacts').upsert(ctBase);
      if (!(_ctB1 && _ctB1.error)) _markConfirmed('contacts', ct, _ctSentH);
    } else if (ctRes.error) {
      console.warn('[Contact Push]', ctRes.error.message);
    } else {
      _markConfirmed('contacts', ct, _ctSentH);   // r372: cloud confirmed THIS version (survives a reload)
    }
  } catch (e) { console.warn('[Contact Push]', e.message || e); }
}

async function _pushInvoiceToCloud(inv0) { if (_writesBlocked()) return;
  if (!_sb || !_currentUser || !inv0 || !inv0.id) return;
  _lwBegin('invoices', inv0.id);   // r420: first line — same tick as the change that called us
  try {
    if (typeof coStamp === 'function') coStamp('invoice', inv0);   // r373: a new invoice takes its work order's company
    var _invRow = {
      id:            inv0.id,
      num:           inv0.num || null,
      inv_type:      inv0.type || (inv0.woId ? 'workorder' : 'manual'),
      status:        inv0.status || null,
      customer_name: inv0.clientName || (inv0.job && inv0.job.customer) || inv0.customerName || null,
      total:         (inv0.total != null) ? inv0.total : ((inv0.amount != null) ? inv0.amount : null),
      invoice_date:  inv0.invoiceDate || inv0.date || null,
      data:          inv0,
      ...(inv0.ownerCo ? { owner_co: inv0.ownerCo } : {}),   // r373 omit-on-absent
      updated_at:    new Date().toISOString()
    };
    var { error } = await _sb.from('app_invoices').upsert(_invRow, { onConflict: 'id' });
    if (error) { console.warn('[Invoice Push]', error.message); return error; }
    inv0._synced = true;
    // r38: mark clean in the changed-only snapshot ONLY on a real persisted write (not when the version
    // gate suppressed it), so a suppressed edit stays dirty and re-pushes after the stale tab reloads.
    try { if (typeof _writesBlocked!=='function' || !_writesBlocked()) { if (typeof _officeMarkSynced==='function') _officeMarkSynced('invoices', inv0); } } catch(e){}
    return null;
  } catch (e) { console.warn('[Invoice Push]', e.message || e); return e; }
  finally { _lwEnd('invoices', inv0.id); }
}

async function _pushWOExpenseToCloud(we) { if (_writesBlocked()) return;
  if (!_sb || !_currentUser || !we || !we.id) return;
  try {
    var { error } = await _sb.from('wo_expenses').upsert({
      id:            we.id,
      wo_id:         we.woId || null,
      category:      we.category || null,
      description:   we.description || null,
      amount:        (we.amount != null) ? we.amount : null,
      payment_type:  we.paymentType || null,
      logged_by:     we.loggedBy || null,
      expense_date:  we.date || null,
      receipt_url:   we.receiptUrl || null,
      receipt_doc_id:we.receiptDocId || null,
      created_at:    we.createdAt || new Date().toISOString(),
      // Expenses Review (2026-10): review + reimbursement tracking
      review_status: we.reviewStatus || 'pending',
      review_note:   we.reviewNote || null,
      reviewed_by:   we.reviewedBy || null,
      reviewed_at:   we.reviewedAt || null,
      reimbursed:    !!we.reimbursed,
      reimbursed_at: we.reimbursedAt || null
    }, { onConflict: 'id' });
    if (error) { console.warn('[Expense Push]', error.message); return error; }
    // r40: mark confirmed-in-cloud so the full-replace expense pull preserves genuinely-local
    // (not-yet-synced) rows but correctly drops ones deleted elsewhere. Not when the gate suppressed it.
    try { if (typeof _writesBlocked!=='function' || !_writesBlocked()) { we._synced = true; _officeMarkSynced('wo_expenses', we); } } catch(e){}  // r75: seed so the sweep won't redundantly re-push
    return null;
  } catch (e) { console.warn('[Expense Push]', e.message || e); return e; }
}

async function _pushWOChecklistToCloud(wc) { if (_writesBlocked()) return;
  if (!_sb || !_currentUser || !wc || !wc.id) return;
  try {
    var { error } = await _sb.from('wo_checklist').upsert({
      id:           wc.id,
      wo_id:        wc.woId||null,
      item:         wc.item||null,
      completed:    !!wc.completed,
      completed_by: wc.completedBy||null,
      completed_at: wc.completedAt||null,
      created_at:   wc.createdAt||new Date().toISOString()
    }, { onConflict: 'id' });
    if (error) { console.warn('[WO Checklist Push]', error.message); return error; }
    try { if (typeof _writesBlocked!=='function' || !_writesBlocked()) { wc._synced = true; _officeMarkSynced('wo_checklist', wc); } } catch(e){}  // r41 confirmed-in-cloud + r75 snapshot seed
    return null;
  } catch (e) { console.warn('[WO Checklist Push]', e.message || e); return e; }
}

async function _pushWOPartToCloud(wp) { if (_writesBlocked()) return;
  if (!_sb || !_currentUser || !wp || !wp.id) return;
  try {
    var { error } = await _sb.from('wo_parts').upsert({
      id:           wp.id,
      wo_id:        wp.woId||null,
      part_name:    wp.name||null,
      part_num:     wp.partNum||null,
      quantity:     wp.qty||0,
      unit:         wp.unit||null,
      unit_cost:    (wp.unitCost!=null)?wp.unitCost:0,
      status:       wp.status||'requested',
      notes:        wp.notes||null,
      requested_by: wp.requestedBy||null,
      item_id:      wp.itemId||null,
      source:       wp.source||null,
      from_location:wp.fromLocation||null,
      created_at:   wp.createdAt||new Date().toISOString()
    }, { onConflict: 'id' });
    if (error) { console.warn('[WO Part Push]', error.message); return error; }
    try { if (typeof _writesBlocked!=='function' || !_writesBlocked()) { wp._synced = true; _officeMarkSynced('wo_parts', wp); } } catch(e){}  // r41 confirmed-in-cloud + r75 snapshot seed
    return null;
  } catch (e) { console.warn('[WO Part Push]', e.message || e); return e; }
}

// Unified item master (Step 0): stock is the tracked subset of DB.catalog. This derives the
// DB.inventory working array the Inventory page + scanner read, from the catalog master, so
// there is one source of truth. Quantity is summed from the per-location map.
function _deriveInventoryFromCatalog() {
  DB.inventory = (DB.catalog || []).filter(function(c){ return c && c.tracked; }).map(function(c){
    var locs = c.locations || {};
    var qty = Object.keys(locs).reduce(function(s,k){ return s + (parseFloat(locs[k])||0); }, 0);
    return {
      id:         c.id,
      name:       c.name,
      tag:        c.tag || '',
      cat:        c.cat || 'General',
      partNum:    c.partNum || c.part || '',
      barcode:    c.barcode || '',
      returnable: !!c.returnable,
      locations:  locs,                 // SAME object ref as the master, so qty edits propagate
      qty:        qty,
      minQty:     c.minQty || 0,
      cost:       (c.mc != null ? c.mc : (c.cost || 0)),
      notes:      c.notes || '',
      createdAt:  c.createdAt || c.created_at
      // NB: no backref to the master — DB.inventory is serialized by saveDB(), a backref would
      // make it circular. Writers locate the master by id in DB.catalog instead.
    };
  });
}

// Stock-quantity write-through for check-out/in/transfer/receiving. Goes through the
// adjust_item_stock RPC (SECURITY DEFINER) so ANY active user — including field techs, who cannot
// write the catalog master directly — can move stock, while price-book fields stay office-only.
async function _pushStockQtyToCloud(id, locations) { if (_writesBlocked()) return;
  if (!id) return;
  var m = (DB.catalog || []).find(function(c){ return String(c.id) === String(id); });
  if (m) { m.locations = locations || {}; m.tracked = true;
           if (typeof _deriveInventoryFromCatalog === 'function') _deriveInventoryFromCatalog(); }
  // Wave 3e — offline-resilient stock moves. The local change is already applied above; the cloud
  // write goes through the adjust_item_stock RPC. If we're offline (or the RPC fails), queue the move
  // (absolute per-item location map, so replaying the latest entry is idempotent) and drain it on
  // reconnect. Covers the scanner, receiving, replenishment and WO issue — every stock move.
  var _offline = (typeof navigator !== 'undefined' && navigator.onLine === false);
  if (!_sb || !_currentUser) return;                    // not signed in — nothing to sync to
  if (_offline) { _enqueueStockSync(id, locations); return; }
  try {
    var { error } = await _sb.rpc('adjust_item_stock', { p_id: id, p_locations: locations || {} });
    if (error) { console.warn('[Stock adjust]', error.message); _enqueueStockSync(id, locations); }
    else { _dequeueStockSync(id); }
  } catch (e) { console.warn('[Stock adjust]', e.message || e); _enqueueStockSync(id, locations); }
  if (typeof _updateOfflineIndicator === 'function') _updateOfflineIndicator();
}

// ---- Offline stock-sync queue (Wave 3e) ----
// One entry per item id holding the latest absolute location map. saveDB persists it to localStorage,
// so queued moves survive a reload/offline period.
function _enqueueStockSync(id, locations) {
  if (!DB.stockSyncQueue) DB.stockSyncQueue = [];
  var i = DB.stockSyncQueue.findIndex(function(o){ return String(o.id) === String(id); });
  var entry = { id: id, locations: locations || {}, ts: new Date().toISOString() };
  if (i >= 0) DB.stockSyncQueue[i] = entry; else DB.stockSyncQueue.push(entry);
  try { saveDB(); } catch(e) {}
  if (typeof _updateOfflineIndicator === 'function') _updateOfflineIndicator();
}
function _dequeueStockSync(id) {
  if (!DB.stockSyncQueue || !DB.stockSyncQueue.length) return;
  DB.stockSyncQueue = DB.stockSyncQueue.filter(function(o){ return String(o.id) !== String(id); });
}
// Replay every queued stock move through the RPC. Successful ops are removed; failures stay queued.
async function flushStockSync() {
  if (!_sb || !_currentUser) return { done: 0, left: (DB.stockSyncQueue || []).length };
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return { done: 0, left: (DB.stockSyncQueue || []).length, offline: true };
  var q = (DB.stockSyncQueue || []).slice(), done = 0;
  for (var k = 0; k < q.length; k++) {
    var op = q[k];
    try {
      var { error } = await _sb.rpc('adjust_item_stock', { p_id: op.id, p_locations: op.locations || {} });
      if (!error) { _dequeueStockSync(op.id); done++; }
    } catch (e) { /* keep queued */ }
  }
  // r363: save only when the queue changed. pushAllToCloud calls this every pass, and saveDB() schedules another
  // pushAllToCloud 2 s later — an unconditional save here kept the full push running forever on an idle page.
  if (done) { try { saveDB(); } catch(e) {} }
  if (typeof _updateOfflineIndicator === 'function') _updateOfflineIndicator();
  return { done: done, left: (DB.stockSyncQueue || []).length };
}

// Write a stock item through to the unified master (catalog table). Sets tracked=true and the
// stock columns; OMITS price-book columns (description/unit/default_hours) so a PostgREST upsert
// preserves them on update. Also updates the in-memory DB.catalog master + re-derives inventory.
async function _pushInventoryToCloud(inv) { if (_writesBlocked()) return;
  if (!_sb || !_currentUser || !inv || !inv.id) return;
  // Full item-master write-through (office save path). Respects the item type + active flag and the
  // Wave 1d fields (unit, manufacturer, mfr part, vendor, photo). Stock items are tracked; non-stock
  // and service items are not.
  var _type = inv.itemType || 'stock';
  var _tracked = (inv.tracked != null) ? !!inv.tracked : (_type === 'stock');
  var _active = (inv.active != null) ? !!inv.active : true;
  try {
    var { error } = await _sb.from('catalog').upsert({
      id:           inv.id,
      name:         inv.name,
      category:     inv.cat || 'General',
      unit:         inv.unit || 'ea',
      part_num:     inv.partNum || null,
      barcode:      inv.barcode || null,
      manufacturer: inv.manufacturer || null,
      mfr_part:     inv.mfrPart || null,
      vendor:       inv.vendor || null,
      photo_url:    inv.photoUrl || null,
      returnable:   !!inv.returnable,
      locations:    inv.locations || {},
      min_qty:      inv.minQty || 0,
      reorder_qty:  inv.reorderQty || 0,
      reorder_max:  inv.reorderMax || 0,
      loc_pars:     inv.locPars || {},
      bins:         inv.bins || {},
      serialized:   !!inv.serialized,
      purchase_unit: inv.purchaseUnit || null,
      conversion_factor: (inv.conversionFactor != null ? inv.conversionFactor : 1),
      kit_components: inv.kitComponents || [],
      photos: inv.photos || [],
      ...(('cost' in inv) ? { default_cost: inv.cost || 0 } : {}), /* stale client must not zero the cost */
      ...(('msrp' in inv) ? { msrp: (inv.msrp != null ? inv.msrp : null) } : {}),
      price_mode:   inv.priceMode || 'cost',
      notes:        inv.notes || null,
      item_type:    _type,
      tracked:      _tracked,
      is_active:    _active
    }, { onConflict: 'id' });
    if (error) console.warn('[Inventory Push]', error.message);
  } catch (e) { console.warn('[Inventory Push]', e.message || e); }
}

async function _pushQuoteToCloud(q, opts) { if (_writesBlocked()) return { ok:false, error:'saving is paused on this device' };
  if (!_sb || !_currentUser || !q) return { ok:false, error:'not signed in' };
  try {
    var qId = (typeof ensureUUID === 'function') ? ensureUUID(q) : q.id;
    // Mark this quote as just-saved so a sync in the next few minutes won't drop it from the
    // list before the cloud has it (see the grace guard in syncAllFromCloud).
    try { window._qqRecentSaves = window._qqRecentSaves || {}; var _nowSave = Date.now();
      window._qqRecentSaves[qId] = _nowSave; if (q.id) window._qqRecentSaves[q.id] = _nowSave; if (q.num) window._qqRecentSaves['num:'+q.num] = _nowSave; } catch(e){}
    // r719: only the boxes this person changed are sent (_quoteMergePush). The result goes back to the caller, so a
    // refused save is never reported as "Saved".
    var res = await _quoteMergePush(q, qId, opts || {});
    if (!res.ok && !res.conflict) console.warn('[Quote Push]', res.error);
    return res;
  } catch (e) { console.warn('[Quote Push]', e.message || e); return { ok:false, error: (e && e.message) || String(e) }; }
}

async function _pushJobToCloud(jb) { if (_writesBlocked()) return;
  if (!_sb || !_currentUser || !jb) return;
  try {
    var jbId = (typeof ensureUUID === 'function') ? ensureUUID(jb) : jb.id;
    var jobStatusMap = {
      'Scheduled':'pending','scheduled':'pending','In Progress':'active','in_progress':'active',
      'Active':'active','Paused':'on_hold','On Hold':'on_hold','on_hold':'on_hold',
      'Complete':'completed','Completed':'completed','complete':'completed','Closed':'closed',
      'closed':'closed','Invoiced':'invoiced','invoiced':'invoiced'
    };
    var _isUUIDjb = function(v){ return v && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v); };
    var jbBase = {
      id:              jbId,
      job_number:      jb.num || null,
      name:            jb.name || '',
      customer_id:     _isUUIDjb(jb.customerId) ? jb.customerId : null,
      status:          jobStatusMap[jb.status] || 'pending',
      site_address:    jb.address || null,
      scheduled_start: jb.scheduledDate || jb.startDate || null,
      scheduled_end:   jb.endDate || null,
      is_active:       true,
      created_by:      _currentUser.id
    };
    var jbFull = Object.assign({}, jbBase, {
      customer_name:      jb.customer || null,
      primary_quote_id:   jb.quoteId || null,
      assigned_to:        jb.assignedTo || null,
      crew:               jb.crew || [],
      scheduled_date:     jb.scheduledDate || null,
      scheduled_time:     jb.scheduledTime || null,
      scheduled_duration: jb.scheduledDuration || null,
      est_labor_hours:    jb.estLaborHours || null,
      actual_labor_hours: jb.actualLaborHours || null,
      est_total:          jb.estTotal || null,
      address:            jb.address || null,
      notes:              jb.notes || null,
      dispatch_notes:     jb.dispatchNotes || null,
      contact_id:         jb.contactId || null,
      quote_id:           jb.quoteId || null
    });
    var jbRes = await _sb.from('jobs').upsert(jbFull);
    if (jbRes.error && jbRes.error.message && jbRes.error.message.includes('column')) {
      await _sb.from('jobs').upsert(jbBase);
    } else if (jbRes.error) {
      var _jmsg2 = jbRes.error.message || '';
      // Benign duplicate job_number (imported-history job under a different id) — already in
      // cloud, skip quietly. See the full-sync loop for the full rationale.
      if (!(_jmsg2.indexOf('jobs_job_number_key') >= 0 || (/duplicate key/i.test(_jmsg2) && /job_number/i.test(_jmsg2)))) {
        console.warn('[Job Push]', jbRes.error.message);
      }
    }
  } catch (e) { console.warn('[Job Push]', e.message || e); }
}

// time-off row mappers (per-row sync — shared by push + pull)
function _timeOffToRow(r){
  return {
    id: r.id,
    tech_name: r.techName || null,
    tech_id: r.techId || null,
    type: r.type || 'vacation',
    start_date: r.startDate || null,
    end_date: r.endDate || r.startDate || null,
    hours: (r.hours != null ? r.hours : null),
    note: r.note || null,
    status: r.status || 'pending',
    submitted_at: r.submittedAt || null,
    approved_by: r.resolvedBy || null,
    resolved_at: r.resolvedAt || null,
    resolved_by: r.resolvedBy || null,
    deny_reason: r.denyReason || null,
    advanced_hrs: (r.advancedHrs != null ? r.advancedHrs : null),   // r332: hours advanced before they were earned
    advanced_by: r.advancedBy || null,
    advanced_at: r.advancedAt || null,
    deleted: !!r.deleted,
    updated_at: new Date().toISOString()
  };
}
function _timeOffRowToObj(t){
  return {
    id: t.id,
    techName: t.tech_name || '',
    techId: t.tech_id || null,
    type: t.type || 'vacation',
    startDate: t.start_date || '',
    endDate: t.end_date || '',
    hours: (t.hours != null ? Number(t.hours) : null),   // r330: blank = the full workdays in the range (was forced to 8 → a 4-day request paid 1 day)
    note: t.note || '',
    status: t.status || 'pending',
    submittedAt: t.submitted_at || '',
    resolvedAt: t.resolved_at || '',
    resolvedBy: t.resolved_by || '',
    denyReason: t.deny_reason || '',
    advancedHrs: (t.advanced_hrs != null ? Number(t.advanced_hrs) : null),
    advancedBy: t.advanced_by || null,
    advancedAt: t.advanced_at || null
  };
}

// ---- item_serials mappers (Wave 3c) ----
function _serialToRow(s){
  return {
    id: s.id,
    item_id: s.itemId || null,
    serial: s.serial || null,
    lot: s.lot || null,
    status: s.status || 'in_stock',
    location: s.location || null,
    wo_id: s.woId || null,
    customer_id: s.customerId || null,
    customer_name: s.customerName || null,
    install_date: s.installDate || null,
    warranty_expires: s.warrantyExpires || null,
    cost: (s.cost != null && s.cost !== '' ? s.cost : null),
    notes: s.notes || null,
    deleted: !!s.deleted,
    updated_at: new Date().toISOString()
  };
}
function _serialRowToObj(s){
  return {
    id: s.id,
    itemId: s.item_id || '',
    serial: s.serial || '',
    lot: s.lot || '',
    status: s.status || 'in_stock',
    location: s.location || '',
    woId: s.wo_id || '',
    customerId: s.customer_id || '',
    customerName: s.customer_name || '',
    installDate: s.install_date || '',
    warrantyExpires: s.warranty_expires || '',
    cost: (s.cost != null ? Number(s.cost) : null),
    notes: s.notes || ''
  };
}

// ---- count_sessions mappers (Wave 3d) ----
function _countToRow(c){
  return {
    id: c.id,
    name: c.name || null,
    location: c.location || null,
    scope: c.scope || 'all',
    status: c.status || 'open',
    assigned_to: c.assignedTo || null,
    assigned_name: c.assignedName || null,
    lines: c.lines || [],
    notes: c.notes || null,
    posted_at: c.postedAt || null,
    deleted: !!c.deleted,
    updated_at: new Date().toISOString()
  };
}
function _countRowToObj(c){
  return {
    id: c.id,
    name: c.name || '',
    location: c.location || '',
    scope: c.scope || 'all',
    status: c.status || 'open',
    assignedTo: c.assigned_to || '',
    assignedName: c.assigned_name || '',
    lines: Array.isArray(c.lines) ? c.lines : [],
    notes: c.notes || '',
    postedAt: c.posted_at || '',
    createdAt: c.created_at || ''
  };
}

// ============================================================
// Notify-recipient hygiene (build gq)
// Several alert settings store copied email/phone snapshots that are NOT
// linked to the team table, so removing someone from the team never removed
// them here; and the whole-DB last-writer-wins sync could resurrect a stale
// copy. Fix: reconcile against the team roster — drop any entry whose email
// or phone belongs to a REMOVED (inactive / soft-deleted) team member, unless
// that same email/phone also belongs to an ACTIVE member (re-hire safety).
// Covered lists:
//   • DB.settings.notifyRecipients  — Quote Proposal Response (objects, by email)
//   • DB.settings.vehIssueEmailTo   — Vehicle-issue alert (comma string, by email)
//   • DB.settings.absenceAlertSmsTo — Absence alert (comma string, by phone)
//   • DB.settings.urgentWOAlertSmsTo— Urgent work-order alert (comma string, by phone)
// Entries that match NO team record (shared mailboxes like shop@/fleet@, the
// office line, outside contacts) are always kept — only a departed employee's
// own email/phone is pruned. Runs once at the end of every cloud pull
// (authoritative clean) and again synchronously before every full push.
// ============================================================
var _removedTeamEmails = null;   // cache: { emailLower: true }
var _removedTeamPhones = null;   // cache: { last10digits: true }

function _normPhone(p) {
  var d = String(p == null ? '' : p).replace(/\D/g, '');
  if (d.length === 11 && d.charAt(0) === '1') d = d.slice(1); // drop US country code
  return d.length >= 10 ? d.slice(-10) : '';                   // compare on last 10 digits
}

async function refreshRemovedTeamContacts() {
  try {
    // RLS "Authenticated users can read team" = true, so inactive/deleted rows
    // are visible here even though the normal roster pull filters is_active=true.
    var res = await _sb.from('team').select('email,phone,is_active,deleted_at');
    if (!res || res.error || !res.data) return;
    var activeEm = {}, remEm = {}, activePh = {}, remPh = {};
    res.data.forEach(function(r){
      var gone = (r.is_active === false) || !!r.deleted_at;
      var em = (r && r.email ? String(r.email).trim().toLowerCase() : '');
      var ph = _normPhone(r && r.phone);
      if (em) { if (gone) remEm[em] = true; else activeEm[em] = true; }
      if (ph) { if (gone) remPh[ph] = true; else activePh[ph] = true; }
    });
    Object.keys(activeEm).forEach(function(k){ delete remEm[k]; }); // re-hire safety
    Object.keys(activePh).forEach(function(k){ delete remPh[k]; });
    _removedTeamEmails = remEm;
    _removedTeamPhones = remPh;
  } catch(e) { /* keep previous cache on failure */ }
}

// Prune a comma-separated email/phone string against a removed-set.
// Returns the cleaned string; leaves order/spacing of survivors tidy.
function _pruneCsv(str, removedSet, normFn) {
  if (!str || typeof str !== 'string') return str;
  var kept = str.split(',').map(function(s){ return s.trim(); }).filter(function(s){
    if (!s) return false;
    var key = normFn(s);
    return !(key && removedSet[key]);
  });
  return kept.join(', ');
}

function pruneNotifyRecipients() {
  var changed = false;
  try {
    if (!DB || !DB.settings) return false;

    // Build removed email + phone sets (cloud caches + local inactive backstop).
    var remEm = Object.assign({}, _removedTeamEmails || {});
    var remPh = Object.assign({}, _removedTeamPhones || {});
    (DB.team || []).forEach(function(t){
      if (!t) return;
      if (t.active === false || t.is_active === false || t.deletedAt || t.deleted_at) {
        if (t.email) remEm[String(t.email).trim().toLowerCase()] = true;
        var ph = _normPhone(t.phone); if (ph) remPh[ph] = true;
      }
    });

    // 1) notifyRecipients — array of {name,email,phone}; match by email.
    if (Array.isArray(DB.settings.notifyRecipients)) {
      var before = DB.settings.notifyRecipients.length;
      DB.settings.notifyRecipients = DB.settings.notifyRecipients.filter(function(r){
        var em = (r && r.email ? String(r.email).trim().toLowerCase() : '');
        return !(em && remEm[em]);
      });
      if (DB.settings.notifyRecipients.length !== before) changed = true;
    }

    // 2) vehIssueEmailTo — comma-separated emails.
    if (typeof DB.settings.vehIssueEmailTo === 'string') {
      var v2 = _pruneCsv(DB.settings.vehIssueEmailTo, remEm, function(s){ return s.trim().toLowerCase(); });
      if (v2 !== DB.settings.vehIssueEmailTo) { DB.settings.vehIssueEmailTo = v2; changed = true; }
    }

    // 3) absenceAlertSmsTo — comma-separated phones.
    if (typeof DB.settings.absenceAlertSmsTo === 'string') {
      var v3 = _pruneCsv(DB.settings.absenceAlertSmsTo, remPh, _normPhone);
      if (v3 !== DB.settings.absenceAlertSmsTo) { DB.settings.absenceAlertSmsTo = v3; changed = true; }
    }

    // 4) urgentWOAlertSmsTo — comma-separated phones.
    if (typeof DB.settings.urgentWOAlertSmsTo === 'string') {
      var v4 = _pruneCsv(DB.settings.urgentWOAlertSmsTo, remPh, _normPhone);
      if (v4 !== DB.settings.urgentWOAlertSmsTo) { DB.settings.urgentWOAlertSmsTo = v4; changed = true; }
    }
  } catch(e) { return false; }
  return changed;
}

// (build ig) FIELD-LEVEL SETTINGS MERGE. The settings blob is one big object; a
// wholesale write clobbers a concurrent editor's change (the "John Wilson"
// notify-list resurrection). When _settingsMerge() is on, each push sends ONLY
// the keys this session changed since load, merged atomically server-side via
// merge_company_settings(), so two people changing different settings both stick.
// Dormant by default; ?setmerge=0 reverts instantly.
window._settingsMerge = function _settingsMerge(){
  // r678: always — the per-setting save is the only one the server checks (permissions, size, audit). The old
  // ?setmerge=0 switch fell back to writing the whole settings row directly; that path is gone.
  return true;
};
function _settingsSnapshot(){
  try {
    var o = JSON.parse(JSON.stringify(Object.assign({}, DB.settings, { _woSettings: DB.woSettings||null, _msSettings: DB.msSettings||null })));
    ['mgKey','csKey','csUser'].forEach(function(k){ delete o[k]; });   // r497: sending keys are never part of a settings save
    return o;
  } catch(e){ return {}; }
}
function _settingsDelta(){
  var cur = _settingsSnapshot(), base = window.__settingsBaseline || {}, delta = {};
  for (var k in cur){ if (cur.hasOwnProperty(k)){ if (JSON.stringify(cur[k]) !== JSON.stringify(base[k])) delta[k] = cur[k]; } }
  return delta;
}
// r484: keys this session removed (in the baseline, gone now) — sent as remove_keys so a real removal reaches the cloud.
function _settingsRemoved(){
  var cur = _settingsSnapshot(), base = window.__settingsBaseline, out = [];
  if (!base) return out;   // no baseline (pull failed) → never remove anything
  for (var k in base){ if (base.hasOwnProperty(k) && !cur.hasOwnProperty(k)) out.push(k); }
  return out;
}
// Merge-aware push: sends only changed keys through the atomic merge RPC.
// r485: the changed FIELDS, not whole keys — descends into plain objects (payroll, dccBrand, _woSettings …) so two
// people changing different fields of the same section don't overwrite each other. Arrays and plain values are
// replaced whole at their own path. Returns { sets:[{path,value}], removes:[path] }.
function _isPlainObj(v){ return v !== null && typeof v === 'object' && !Array.isArray(v); }
function _settingsPaths(){
  var cur = _settingsSnapshot(), base = window.__settingsBaseline, sets = [], removes = [];
  function walk(b, c, path){
    if (_isPlainObj(b) && _isPlainObj(c)){
      for (var k in c){ if (c.hasOwnProperty(k)) walk(b[k], c[k], path.concat(k)); }
      for (var k2 in b){ if (b.hasOwnProperty(k2) && !c.hasOwnProperty(k2)) removes.push(path.concat(k2)); }
      return;
    }
    if (JSON.stringify(b) !== JSON.stringify(c)) sets.push({ path: path, value: (c === undefined ? null : c) });
  }
  // r676: NO baseline = this session has not downloaded the company settings yet, so this device's copy may be days old.
  // Before r676 it sent EVERY key (~106, 287 KB) and erased newer values (office GPS point, quote approval for Chris + TCSS,
  // No Margin, the menu) — 12/22, 12/24, 12/26 from Joe's PC, Mac and iPhone. Now it sends nothing until the download lands.
  if (!base) return { sets: [], removes: [], held: true };
  walk(base, cur, []);
  return { sets: sets, removes: removes };
}
async function _settingsMergePush(){
  var ch = _settingsPaths();
  if (ch.held) { try { console.warn('[Settings] not sent — company settings not downloaded yet this session (r676)'); } catch(e){} return { error:null, noop:true, held:true }; }
  if (!ch.sets.length && !ch.removes.length) return { error:null, noop:true };
  var rr = await _sb.rpc('merge_company_settings_paths', { p_sets: ch.sets, p_removes: ch.removes });
  if (rr && rr.error && (rr.error.code === 'PGRST202' || /merge_company_settings_paths/.test(rr.error.message||''))) {
    // the field-by-field function isn't on this database yet — fall back to the key-by-key merge (r484)
    var delta = _settingsDelta(), rm = _settingsRemoved();
    rr = await _sb.rpc('merge_company_settings', rm.length ? { delta: delta, remove_keys: rm } : { delta: delta });
  }
  if (!rr.error) { try { window.__settingsBaseline = _settingsSnapshot(); } catch(e){} }
  return rr;
}

// Targeted settings-only push (same mapping as pushAllToCloud's company_settings
// upsert) so a load-time prune can clean the cloud copy without a full sync.
async function _pushSettingsToCloud() { if (_writesBlocked()) return;
  if (!_sb || !DB || !DB.settings) return;
  if (typeof _settingsMerge==='function' && _settingsMerge()) { return _settingsMergePush(); }
  return _sb.from('company_settings').upsert({
    id: 1,
    company_name: DB.settings.cname || '',
    default_labor_rate: DB.settings.laborRate || 100,
    default_target_margin: DB.settings.targetMargin !== undefined ? DB.settings.targetMargin : 35,
    ma_enabled: DB.settings.managerApproval ? !!DB.settings.managerApproval.enabled : false,
    ma_below_floor_only: DB.settings.managerApproval ? !!DB.settings.managerApproval.belowFloorOnly : true,
    ma_pin_hash: DB.settings.managerApproval ? (DB.settings.managerApproval.pinHash || '') : '',
    ma_pin_salt: DB.settings.managerApproval ? (DB.settings.managerApproval.pinSalt || '') : '',
    settings_json: Object.assign({}, DB.settings, { _woSettings: DB.woSettings || null, _msSettings: DB.msSettings || null })
  });
}

// ============================================================
// Blob-collection anti-clobber (build gr)
// tools, toolCheckouts, inventory locations, etc. sync as whole-array
// blobs in app_state (last-writer-wins). A background PULL overwrites
// local with the cloud copy — so a just-made local change (a tool
// checkout, a transfer, a return, a Required-vs-Optional kit edit) is
// WIPED if a pull lands before that change is pushed. Observed live:
// a checkout vanished on the next sync and the tool reverted to Available.
// Fix: note when local blob data changes (every saveDB), and on a pull
// FLUSH those local blobs to the cloud first so the read reflects them
// instead of clobbering them. On boot (no local change yet) the pull is
// unchanged and still receives other devices' data — important so a
// stale/empty local copy never overwrites good cloud data.
// ============================================================
var _BLOB_KEYS = ['tools','toolCheckouts','checkoutLog','invLocations','invTransfers','absences',
  'lunchFlags','payrollLog','timeCorrections','geoReviews','leaveForfeiture','clockRequests'];   // GPS step 3: geoReviews
// NOTE: 'toolLoans' intentionally removed — tool loans now live in their OWN table (tool_loans),
// written directly via _sb from tools.js (works for field techs, who can't use this blob path).
// (build ii) low-churn blob collections moved to the generic per-row store (CollectionsDB).
var _COLLECTION_KEYS = ['invTransfers','checkoutLog','absences','lunchFlags','timeCorrections','payrollLog','leaveForfeiture','clockRequests','geoReviews'];   // r453: clockRequests · GPS step 3: geoReviews (office "reviewed" marks on punches away from the site)
function _isCollKey(k){ return _COLLECTION_KEYS.indexOf(k) >= 0 && typeof _collectionsPerRow==='function' && _collectionsPerRow() && !!window.CollectionsDB; }
if (!window.__collBaselines) window.__collBaselines = {};
if (typeof window.__blobDirtyAt !== 'number')  window.__blobDirtyAt = 0;
if (typeof window.__blobPushedAt !== 'number') window.__blobPushedAt = 0;

// Mark blob data dirty on every local save. saveDB lives in core.js; wrap it
// once, lazily, so load order can't matter.
function _ensureSaveDBWrapped() {
  try {
    if (typeof window.saveDB === 'function' && !window.saveDB.__blobWrapped) {
      var _orig = window.saveDB;
      window.saveDB = function(){ window.__blobDirtyAt = Date.now(); return _orig.apply(this, arguments); };
      window.saveDB.__blobWrapped = true;
    }
  } catch(e) {}
}

// True only when a local change happened AFTER the last successful blob push,
// within a safety window (so a stuck push can't block pulls forever).
function _blobHasUnpushedChanges() {
  return window.__blobDirtyAt > window.__blobPushedAt &&
         (Date.now() - window.__blobDirtyAt) < 120000;
}

// Flush the blob collections to the cloud (same mapping pushAllToCloud uses).
// r535: a helper (field) tech never ran either push path, so what only HE adds — a "Forgot to clock?" request, the lunch flag
// written when he ends a day without lunch, a "Report Absence" — stayed on his phone forever (staging 12/17: TCSS Tech #1's
// request + lunch flag never reached the office; prod: 0 such rows from any helper-tech login, ever). The database already
// decides (app_coll_ok: own rows only), so a helper tech syncs exactly these collections, through the same changed-only path.
var _OWN_COLL_KEYS = ['clockRequests','lunchFlags','absences'];
var _ownCollBusy = false;
async function _pushOwnCollections(){
  if (_ownCollBusy){ clearTimeout(window._ownCollTimer); window._ownCollTimer = setTimeout(_pushOwnCollections, 3000); return; }
  if (!_sb || !_currentUser || !window.CollectionsDB) return;
  // r551: on an out-of-date build only the person's OWN items are sent (any role), nothing is retired, and the baseline is
  // kept — the full sync after the refresh does the rest. The client gate (_gateOwnCollRows) allows exactly these rows.
  var _stale = _writesBlocked();
  var _meL = String(_currentUser.full_name||'').trim().toLowerCase();
  _ownCollBusy = true;
  try {
    if (!window.__collBaselines) window.__collBaselines = {};
    for (var _oi=0; _oi<_OWN_COLL_KEYS.length; _oi++){
      var _ok = _OWN_COLL_KEYS[_oi]; if (!_isCollKey(_ok)) continue;
      try {
        var _items = _stale ? (DB[_ok]||[]).filter(function(x){ return x && String(x.techName||'').trim().toLowerCase() === _meL; }) : (DB[_ok]||[]);
        var _or = await CollectionsDB.syncArray(_ok, _items, _stale ? [] : (window.__collBaselines[_ok]||[]));
        if (_or && _or.error){ console.warn('[coll sync own]', _ok, _or.error); try { localStorage.setItem(_envKey('probid_pendingPush'),'1'); } catch(_){} }
        else if (!_stale) window.__collBaselines[_ok] = (DB[_ok]||[]).map(function(x){ return String(x && x.id); });
      } catch(e){ console.warn('[coll sync own]', _ok, e && e.message); }
    }
  } finally { _ownCollBusy = false; }
}
window._pushOwnCollections = _pushOwnCollections;
async function _pushBlobsToCloud() { if (_writesBlocked()) return (typeof _pushOwnCollections==='function') ? _pushOwnCollections() : undefined;   // r551: own clock requests still go
  if (!_sb || !_currentUser) return;
  if (_currentUser.role === 'helper_tech') return _pushOwnCollections();   // r535
  for (var _bk of _BLOB_KEYS) {
    if (_bk==='tools' && typeof _toolsPerRow==='function' && _toolsPerRow()) continue; // (hc) tools are per-row now
    if (_bk==='toolCheckouts' && typeof _checkoutsPerRow==='function' && _checkoutsPerRow()) continue; // (ib) checkouts are per-row now
    if (_bk==='invLocations' && typeof _invLocPerRow==='function' && _invLocPerRow()) continue; // (ie) inventory locations are per-row now
    if (_isCollKey(_bk)) { try { var _csr2 = await CollectionsDB.syncArray(_bk, DB[_bk]||[], window.__collBaselines[_bk]||[]); if (_csr2 && _csr2.error) { console.warn('[coll sync]', _bk, _csr2.error); try { localStorage.setItem(_envKey('probid_pendingPush'),'1'); } catch(_){} } else { window.__collBaselines[_bk] = (DB[_bk]||[]).map(function(x){ return String(x && x.id); }); } } catch(e){ console.warn('[coll sync]', _bk, e && e.message); } continue; } // (ii) per-row generic store; r357: on a refusal keep the baseline + flag a retry (full pass reports it)
    try { await _sb.from('app_state').upsert({ key: _bk, data: DB[_bk] || [], updated_at: new Date().toISOString() }, { onConflict: 'key' }); }
    catch(e) { console.warn('[BlobFlush]', _bk, e && e.message); }
  }
  window.__blobPushedAt = Date.now();
}

// r738: top level (was inside pushAllToCloud, so the quote / customer screens could not reach it and showed raw database text)
function _pushErrPlain(t){
  t = String(t == null ? '' : t);
  var i = t.indexOf(': '), who = i > 0 ? t.slice(0, i) : t, why = i > 0 ? t.slice(i + 2) : '';
  var _lm = /link_missing: its (.+?) is not saved yet/.exec(why);   // r737: the database refuses a record that points at a missing one
  if (_lm) why = 'its ' + _lm[1] + ' isn\'t in the cloud yet or was deleted; it retries on its own once that is saved';
  else if (/customers_account_number_uidx/.test(why)) why = 'its account # is already used by another customer';
  else if (/customer_id_fkey/.test(why)) why = 'its customer is not saved yet';
  else if (/duplicate key/i.test(why)) why = 'a record with the same number already exists';
  else if (/row-level security|permission denied|42501/i.test(why)) why = 'not allowed for your login';
  return who + (why ? ' (' + why + ')' : '');
}
async function pushAllToCloud() {
  if (_writesBlocked()) return (typeof _pushOwnCollections==='function') ? _pushOwnCollections() : undefined;   // r35 version gate; r551: own clock requests still go
  if (!_sb || !_currentUser) return;
  if (_currentUser.role === 'helper_tech') return _pushOwnCollections();   // r535: only what a field tech adds himself
  _ensureSaveDBWrapped();
  try { pruneNotifyRecipients(); } catch(e) {}   // never push a removed employee
  // Concurrency lock — prevent overlapping pushes which cause duplicate line item inserts
  if (_pushInProgress) {
    // Re-schedule for after current push completes
    clearTimeout(window._syncTimer);
    window._syncTimer = setTimeout(pushAllToCloud, 3000);
    return;
  }
  _pushInProgress = true;
  var _snapWasReady = !!_officeSnapReady;   // r348: a pass before the first pull skips office records — never 'all clear' then
  // Background push — silent, no spinner, no UI blocking
  var syncEl = document.getElementById('dash-last-updated');
  if (syncEl) syncEl.textContent = 'Saving...';
  // SF-3: Supabase returns {error} on a failed write instead of throwing, so the old
  // per-section try/catch (which only caught throws) let write failures pass and the
  // status still read "Saved". Collect every write failure here and reflect it honestly
  // in the final status instead of always claiming success.
  var _pushErrors = [];
  // r518: a failed cloud save in plain words — the record's name plus the reason (database wording → what to do).
function _pushErr(label, res, table, rec, rowH) {
    if (table && rec) _noteRefusal(table, rec, res && res.error, rowH);   // r433: remember a refused row (cleared when a save succeeds)
    if (res && res.error) _pushErrors.push(label + ': ' + (res.error.message || res.error)); return res;
  }
  try {
    // First — process any pending deletions so they don't get restored by upserts below
    if (DB.deletedIds) {
      var dq = DB.deletedIds.quotes   || [];
      var dt = DB.deletedIds.team     || [];
      var dc = DB.deletedIds.customers|| [];
      var dct= DB.deletedIds.contacts || [];
      var dj = DB.deletedIds.jobs     || [];
      // Keep ONLY the tombstones whose cloud delete failed, so they retry next push.
      // Previously this cleared ALL tombstones unconditionally — a failed/blocked
      // delete then left no record and the row resurrected on the next upsert.
      var keepQ=[], keepT=[], keepC=[], keepCt=[], keepJ=[];
      // IMPORTANT: append .select('id') to every delete. Without it, Supabase RLS
      // that blocks the DELETE returns NO error and 0 rows — the old `if (_rq.error)`
      // check saw no error, cleared the tombstone, and the row resurrected on the next
      // pull/upsert. With .select('id') we can tell a real delete (data.length>0) from a
      // blocked/no-op one (empty data) and KEEP the tombstone so the pull filter keeps
      // suppressing the row. A tombstone that never clears is harmless; a lost one is the bug.
      function _delFailed(r){ return !r || r.error || !(r.data && r.data.length); }
      // r349 (2026-12-04): a delete that matched NOTHING kept its tombstone forever, so every device re-sent the same
      // deletes on every save (prod: 2 POs ×53, 2 wo_labor ids ×166 in 24 h — rows long gone). Now 0 rows → look the row
      // up: absent (no error) = already deleted → done; still there (= the delete was refused) or the lookup failed →
      // keep retrying. A row that doesn't exist can't be pulled back, so clearing is safe.
      async function _delDone(table, id, r){
        if (!r || r.error) return false;
        if (r.data && r.data.length) return true;
        try { var _chk = await _sb.from(table).select('id').eq('id', id).limit(1); return !_chk.error && !(_chk.data && _chk.data.length); }
        catch(_ce){ return false; }
      }
      // Quotes delete via the authorized soft-delete RPC (role check + audit +
      // recoverable). The RPC returns an error only on real failure/refusal, so a
      // clean return clears the tombstone; an error keeps it for the next retry.
      for (var qDel of dq) { var _rq = await _sb.rpc('soft_delete_quote', { p_id: qDel }); if (_rq && _rq.error) keepQ.push(qDel); }
      for (var tDel of dt)   { var _rt  = await _sb.rpc('soft_delete_team', { p_id: tDel }); if (_rt  && _rt.error)  keepT.push(tDel); }
      // Customers/contacts/jobs delete via their authorized soft-delete RPCs (role
      // check + audit + recoverable), NOT raw DELETE — same model as quotes. A clean
      // return clears the tombstone; an error keeps it for the next retry.
      for (var cDel of dc)   { var _rc  = await _sb.rpc('soft_delete_customer', { p_id: cDel }); if (_rc  && _rc.error)  keepC.push(cDel); }
      for (var ctDel of dct) { var _rct = await _sb.rpc('soft_delete_contact',  { p_id: ctDel }); if (_rct && _rct.error) keepCt.push(ctDel); }
      for (var jDel of dj)   { var _rj  = await _sb.rpc('soft_delete_job',       { p_id: jDel }); if (_rj  && _rj.error)  keepJ.push(jDel); }
      // catalog/templates/inventory soft-delete via an is_active flag (not an RPC). Retry
      // the flag flip; keep the tombstone only if the update actually errored.
      var dcat = DB.deletedIds.catalog||[], dtmpl = DB.deletedIds.templates||[], dinv = DB.deletedIds.inventory||[];
      var keepCat=[], keepTmpl=[], keepInv=[];
      // r370: these three tables have uuid ids. A tombstone that is NOT a uuid can never match a row (the DB answers
      // 'invalid input syntax for type uuid' → 400) — prod 2026-12-04: Joe's PC re-sent inventory 'inv-1788642022481'
      // on every push pass for weeks. Such a delete is already done: drop it instead of retrying forever.
      var _uuidId = function(v){ return typeof isUUID === 'function' ? isUUID(String(v)) : /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v)); };
      for (var _ic of dcat)  { if (!_uuidId(_ic)) continue; var _r1 = await _sb.from('catalog').update({is_active:false}).eq('id',_ic).select('id');   if (_r1 && _r1.error) keepCat.push(_ic); }
      for (var _it of dtmpl) { if (!_uuidId(_it)) continue; var _r2 = await _sb.from('templates').update({is_active:false}).eq('id',_it).select('id'); if (_r2 && _r2.error) keepTmpl.push(_it); }
      for (var _ii of dinv)  { if (!_uuidId(_ii)) continue; var _r3 = await _sb.from('inventory').update({is_active:false}).eq('id',_ii).select('id'); if (_r3 && _r3.error) keepInv.push(_ii); }
      // Work orders and purchase orders are HARD-delete tables (no soft-delete flag).
      // Same RLS-silent-block guard: append .select('id') so a blocked delete (no error,
      // 0 rows) keeps its tombstone instead of resurrecting the row on the next pull.
      var dwo = DB.deletedIds.workOrders||[], dpo = DB.deletedIds.purchaseOrders||[];
      var keepWO=[], keepPO=[];
      for (var _iw of dwo) { var _r4 = await _sb.from('work_orders').delete().eq('id',_iw).select('id'); if (!(await _delDone('work_orders', _iw, _r4))) keepWO.push(_iw); }
      for (var _ip of dpo) {
        // Cascade line items first so no orphan po_line_items rows are left behind.
        try { await _sb.from('po_line_items').delete().eq('po_id',_ip); } catch(e) {}
        var _r5 = await _sb.from('purchase_orders').delete().eq('id',_ip).select('id'); if (!(await _delDone('purchase_orders', _ip, _r5))) keepPO.push(_ip);
      }
      // Time entries soft-delete (deleted=true). UPDATE, so it re-matches on every retry
      // and clears the tombstone once the flag is confirmed persisted. Payroll-sensitive:
      // the tombstone keeps a deleted entry deleted through a pull until the flag reaches
      // the cloud, so deleted hours can't re-inflate pay.
      var dte = DB.deletedIds.timeEntries||[]; var keepTE=[];
      for (var _ite of dte) {
        var _le = (DB.timeEntries||[]).find(function(x){ return String(x.id)===String(_ite); });
        var _r6 = await _sb.from('time_entries').update({
          deleted:true,
          deleted_by: (_le && _le.deletedBy) || (_currentUser ? _currentUser.full_name : null),
          deleted_at: (_le && _le.deletedAt) || new Date().toISOString()
        }).eq('id',_ite).select('id');
        if (!(await _delDone('time_entries', _ite, _r6))) keepTE.push(_ite);
      }
      // Contracts and recurring contracts are HARD-delete tables (no soft-delete flag).
      // Same RLS-silent-block guard as WO/PO: .select('id') so a blocked delete keeps its
      // tombstone instead of resurrecting on the next pull.
      var dcon = DB.deletedIds.contracts||[], drc = DB.deletedIds.recurringContracts||[];
      var keepCon=[], keepRC=[];
      for (var _icn of dcon) { var _r7 = await _sb.from('contracts').delete().eq('id',_icn).select('id'); if (!(await _delDone('contracts', _icn, _r7))) keepCon.push(_icn); }
      for (var _irc of drc) { var _r8 = await _sb.from('recurring_contracts').delete().eq('id',_irc).select('id'); if (!(await _delDone('recurring_contracts', _irc, _r8))) keepRC.push(_irc); }
      // SC-3b: WO parts are a HARD-delete table (text ids). Same RLS-silent-block guard:
      // .select('id') so a blocked/no-op delete keeps its tombstone rather than letting
      // the row resurrect on the next full-replace pull.
      var dwp = DB.deletedIds.woParts||[]; var keepWP=[];
      for (var _iwp of dwp) { var _r9 = await _sb.from('wo_parts').delete().eq('id',_iwp).select('id'); if (!(await _delDone('wo_parts', _iwp, _r9))) keepWP.push(_iwp); }
      // WO child records (labor / expenses / checklist) — HARD-delete tables (text ids).
      // Delete-guard hardening: same single-writer + RLS-silent-block .select('id') pattern
      // as WO parts. deleteWOLabor previously did NO cloud delete at all (payroll-adjacent
      // resurrection risk); deleteWOExpense/deleteWOChecklistItem used unguarded
      // fire-and-forget deletes. Routing all three through here makes deletes reliable,
      // offline-safe (tombstone retries), and RLS-block-safe.
      var dwl = DB.deletedIds.woLabor||[], dwe = DB.deletedIds.woExpenses||[], dwcl = DB.deletedIds.woChecklist||[];
      var keepWL=[], keepWE=[], keepWCl=[];
      for (var _iwl of dwl)  { var _r10 = await _sb.from('wo_labor').delete().eq('id',_iwl).select('id');     if (!(await _delDone('wo_labor', _iwl, _r10))) keepWL.push(_iwl); }
      for (var _iwe of dwe)  { var _r11 = await _sb.from('wo_expenses').delete().eq('id',_iwe).select('id');  if (!(await _delDone('wo_expenses', _iwe, _r11))) keepWE.push(_iwe); }
      for (var _iwc of dwcl) { var _r12 = await _sb.from('wo_checklist').delete().eq('id',_iwc).select('id'); if (!(await _delDone('wo_checklist', _iwc, _r12))) keepWCl.push(_iwc); }
      // RED #4: invoices — hard-delete table (text ids), same single-writer + .select('id') guard.
      var dinvc = DB.deletedIds.invoices||[]; var keepInvoices=[];
      for (var _iinv of dinvc) { var _r13 = await _sb.from('app_invoices').delete().eq('id',_iinv).select('id'); if (!(await _delDone('app_invoices', _iinv, _r13))) keepInvoices.push(_iinv); }
      // Only confirmed cloud deletes (a row actually came back from .select) clear the
      // tombstone; blocked/no-op deletes stay tombstoned so the row never resurrects.
      DB.deletedIds = {quotes:keepQ, team:keepT, customers:keepC, contacts:keepCt, jobs:keepJ, catalog:keepCat, templates:keepTmpl, inventory:keepInv, workOrders:keepWO, purchaseOrders:keepPO, timeEntries:keepTE, contracts:keepCon, recurringContracts:keepRC, woParts:keepWP, woLabor:keepWL, woExpenses:keepWE, woChecklist:keepWCl, invoices:keepInvoices};
      try { if (typeof _scheduleLocalPersist==='function') _scheduleLocalPersist(); } catch(e) {}   // r363: one coalesced, off-thread persist
    }
    // Push settings to company_settings (single row, id=1)
    if (typeof _settingsMerge==='function' && _settingsMerge()) {
      // (ig) field-level merge: only the keys this session changed, atomic, no clobber
      var _sm = await _settingsMergePush(); if (_sm && _sm.error) _pushErr('company_settings(merge)', _sm);
    } else {
    _pushErr('company_settings', await _sb.from('company_settings').upsert({
      id: 1,
      company_name: DB.settings.cname || '',
      default_labor_rate: DB.settings.laborRate || 100,
      default_target_margin: DB.settings.targetMargin !== undefined ? DB.settings.targetMargin : 35,
      ma_enabled: DB.settings.managerApproval ? !!DB.settings.managerApproval.enabled : false,
      ma_below_floor_only: DB.settings.managerApproval ? !!DB.settings.managerApproval.belowFloorOnly : true,
      ma_pin_hash: DB.settings.managerApproval ? (DB.settings.managerApproval.pinHash || '') : '',
      ma_pin_salt: DB.settings.managerApproval ? (DB.settings.managerApproval.pinSalt || '') : '',
      // Bundle the per-module settings blobs so they persist + round-trip (RED #5/#6).
      settings_json: Object.assign({}, DB.settings, { _woSettings: DB.woSettings || null, _msSettings: DB.msSettings || null })
    }));
    }

    // r66: only push the owner/back_office-managed reference tables when THIS user's role is
    // actually allowed to write them server-side. Otherwise every row is rejected by RLS and the
    // failures pile into the "N changes could not be saved" toast (546 catalog + 32 templates +
    // 8 margin_floors = the 586 field users were seeing). Non-privileged roles only READ these
    // tables, so skipping the push is correct — nothing is lost, and the doomed writes stop.
    var _role66 = (_currentUser && _currentUser.role) || '';
    var _canWriteRef66    = (_role66 === 'owner' || _role66 === 'back_office');  // catalog + templates
    // r422: the catalog follows the matrix (Edit Price Catalog or Add / Edit Inventory Items); templates keep the old rule for now
    var _canWriteCat422 = (typeof hasPermission === 'function') ? (hasPermission('settings.catalog') || hasPermission('inventory.edit')) : _canWriteRef66;
    var _canWriteFloors66 = (_role66 === 'owner');                               // margin_floors

    // Push margin floors — upsert each row (owner only; RLS blocks everyone else)
    if (_canWriteFloors66 && _getMFList) {
      var mfList = _getMFList();
      for (var mf of mfList) {
        if (!mf || !mf.jobType) continue;
        var _mfRow = _marginFloorRow(mf);
        if (!_rowDirty('margin_floors', mf.jobType, _mfRow)) continue;   // r357: changed-only (was 9 upserts on every save)
        try {
          var _mfRes = _pushErr('margin_floors', await _sb.from('margin_floors').upsert(_mfRow, { onConflict: 'job_type' }));
          if (_mfRes && !_mfRes.error) _rowSynced('margin_floors', mf.jobType, _mfRow);
        } catch(mfErr) { console.warn('[Push] Margin floor:', mfErr.message||mfErr); }
      }
      // r217: RECONCILE — delete cloud margin_floors rows no longer in the local list (handles deletes
      // AND renames), so the additive pull can't resurrect a removed floor. Owner-only (same gate above).
      // r357: only when a floor the cloud confirmed is gone from the local list (or there is no baseline yet) —
      // it used to SELECT every save.
      var _mfKeys = Object.keys(_rowSnap.margin_floors || {});
      var _mfLocal = {}; mfList.forEach(function(m){ if (m && m.jobType) _mfLocal[m.jobType] = 1; });
      var _mfNeedRec = !_mfKeys.length || _mfKeys.some(function(k){ return !_mfLocal[k]; });
      if (_mfNeedRec) try {
        var _mfCloud = await _sb.from('margin_floors').select('job_type');
        if (_mfCloud && !_mfCloud.error && _mfCloud.data) {
          var _mfKeep = {}; mfList.forEach(function(m){ if(m&&m.jobType) _mfKeep[m.jobType]=1; });
          for (var _cf of _mfCloud.data) {
            if (_cf && _cf.job_type && !_mfKeep[_cf.job_type]) {
              var _mfDel = _pushErr('margin_floors delete', await _sb.from('margin_floors').delete().eq('job_type', _cf.job_type));
              if (_mfDel && !_mfDel.error && _rowSnap.margin_floors) delete _rowSnap.margin_floors[_cf.job_type];
            }
          }
        }
      } catch(_mfRecErr) { console.warn('[Push] Margin floor reconcile:', _mfRecErr.message||_mfRecErr); }
    }

    // Push quotes
    for (var q of (DB.quotes || [])) {
      if (!q) continue;
      // r410 (rule 88): a tab whose person lacks quote.create (central matrix — the same key the quotes/quote_line_items
      // write policies enforce) never SENDS quotes: anything in its copy came from someone else (found 2026-12-06:
      // Test Tech's tab re-sent 9 inherited quotes; one, Q-2028, was taken over through the approval-link policy)
      if (typeof hasPermission === 'function' && !hasPermission('quote.create')) continue;
      if (!_officeSnapReady) continue;             // r34: no office push until the first pull rebuilt the snapshot (prevents the empty-snapshot reload clobber)
      if (!_officeDirty('quotes', q)) continue;   // r32: unchanged since last sync → skip (re-pushing could only clobber a newer copy)
      try {
        var qId = ensureUUID(q);
        // Map app status values to schema enum values
        var statusMap = {
          'draft': 'Draft', 'Draft': 'Draft',
          'sent': 'Sent', 'Sent': 'Sent',
          'review': 'Review', 'Review': 'Review',
          'followup': 'Review',
          'approved': 'Approved', 'Approved': 'Approved',
          'won': 'Won', 'Won': 'Won',
          'declined': 'Lost', 'lost': 'Lost', 'Lost': 'Lost',
          'rejected': 'Rejected', 'Rejected': 'Rejected',
          'expired': 'Expired', 'Expired': 'Expired'
        };
        // r719: the background sweep saves through the same merge as the editor — only changed boxes, and when someone
        // else changed the same box it sends NOTHING (the quote stays unsaved here until it is opened and saved by hand).
        // ICEBERG GUARD (SF-7) lives in _quoteMergePush: a background save never sends an empty item list.
        var _mr = await _quoteMergePush(q, qId, { background: true });
        if (_mr && _mr.ok) { var _qNow = (DB.quotes||[]).find(function(x){ return x && String(x.id) === String(qId); }); _officeMarkSynced('quotes', _qNow || q); }
        else if (_mr && _mr.conflict) console.warn('[Push] Quote', q.num, 'not sent: someone else changed the same box (open it and save to choose)');
        else _pushErr('quote '+(q.num||qId), { error: { message: (_mr && _mr.error) || 'not saved' } }, 'quotes', q);
      } catch(qErr) {
        console.warn('[Push] Quote error for', q.num, qErr);
      }
    }

    // UUID helpers for legacy IDs
    function isUUID(s) {
      return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
    }
    function makeUUID() {
      return ([1e7]+-1e3+-4e3+-8e3+-1e11).replace(/[018]/g,function(c){
        return (c^crypto.getRandomValues(new Uint8Array(1))[0]&15>>c/4).toString(16);
      });
    }
    function ensureUUID(obj) {
      if (!obj.id || !isUUID(obj.id)) {
        // Generate a new UUID and UPDATE the object in DB so it persists
        // This ensures next sync uses the same UUID — no duplicates
        var newId = makeUUID();
        obj.id = newId;
        // saveDB() will be called at end of push cycle
      }
      return obj.id;
    }

    // Assign UUIDs to any customers/quotes with non-UUID IDs BEFORE pushing
    // Do this in one pass so saveDB() captures stable IDs.
    // IMPORTANT: before minting a brand-new UUID for a customer, check whether a
    // matching customer already exists in the cloud (same name + same phone/email).
    // Without this check, the same customer entered independently on two devices/
    // sessions before either had synced would each get their own fresh UUID and
    // become permanent duplicate rows once pushed. This was the root cause of the
    // "Blue Ridge Medical Ctr" duplicate records.
    var needsSave = false;
    var _localNonUuidCustomers = (DB.customers||[]).filter(function(c){ return c && c.id && !isUUID(c.id); });
    if (_localNonUuidCustomers.length) {
      try {
        var { data: _existingCusts } = await _sbSelectAll(function(){ return _sb.from('customers').select('id,name,phone,email'); });
        _existingCusts = _existingCusts || [];
        _localNonUuidCustomers.forEach(function(c){
          var norm = function(s){ return (s||'').toString().trim().toLowerCase().replace(/[^a-z0-9]/g,''); };
          var cName = norm(c.name), cPhone = norm(c.phone), cEmail = norm(c.email);
          var match = _existingCusts.find(function(e){
            var eName = norm(e.name), ePhone = norm(e.phone), eEmail = norm(e.email);
            if (!eName || eName !== cName) return false;
            if (cPhone && ePhone && cPhone === ePhone) return true;
            if (cEmail && eEmail && cEmail === eEmail) return true;
            return false;
          });
          if (match) {
            c.id = match.id; // adopt existing cloud record instead of creating a duplicate
          } else {
            c.id = makeUUID();
          }
          needsSave = true;
        });
      } catch(e) {
        // If the existing-customer lookup fails for any reason, fall back to the
        // old behavior (mint a new UUID) rather than blocking the sync entirely.
        _localNonUuidCustomers.forEach(function(c){ c.id = makeUUID(); needsSave = true; });
      }
    }
    (DB.quotes||[]).forEach(function(q){
      if (q && q.id && !isUUID(q.id)) { q.id = makeUUID(); needsSave = true; }
    });
    if (needsSave) { try { saveDB(); } catch(e) {} }

    // Push customers
    var _r433Cust = _canPushTable('customers');   // r433: no Edit Customers → this device sends no customer rows
    for (var c of (DB.customers || [])) {
      if (!c || !_r433Cust) continue;
      if (!_officeSnapReady) continue;               // r34: gate until first pull rebuilt the snapshot
      if (!_officeDirty('customers', c)) continue;   // r32: unchanged since last sync → skip
      try {
        var cId = ensureUUID(c);
        coStamp('customer', c);   // r373
        var _cSentH2 = _officeHashFor('customers', c);   // r372: the version being sent
        var _cUp = await _sb.from('customers').upsert({
          id: cId,
          name: c.name || '',
          company: c.company || null,
          email: c.email || null,
          phone: c.phone || null,
          phone_alt: c.phone2 || null,
          address: c.address || null,
          street: c.street || null,
          city: c.city || null,
          state: c.state || null,
          zip: c.zip || null,
          ...(('defaultTerms' in c) ? { default_terms: c.defaultTerms || 'Due on Receipt' } : {}),
          ...(('taxExempt' in c) ? { tax_exempt: !!c.taxExempt } : {}),
          ...(('defaultTaxRate' in c) ? { default_tax_rate: (c.defaultTaxRate!=null && c.defaultTaxRate!=='') ? c.defaultTaxRate : null } : {}), /* r71 */
          hot_note_tech:   c.hotNoteTech || null,
          hot_note_office: c.hotNoteOffice || null,
      ...((c.accountNumber!=null && c.accountNumber!=='') ? { account_number: String(c.accountNumber) } : {}), /* account# is permanent: only ever SET from client, never null-out — a stale client lacking the field must not wipe the cloud value. DB trigger trg_protect_account_number is the hard backstop. */
          office_alert_scope: c.officeAlertScope || null,
          invoicing_contact: c.invoicingContact || null,
          invoicing_email:   c.invoicingEmail || null,
          ...(('billTo' in c) ? { bill_to: c.billTo || null } : {}),   /* r430 */
          ...(('defaultContactId' in c) ? { default_contact_id: c.defaultContactId || null } : {}), /* r220: primary/default contact persisted (bulk-sync path) */
          ...(('partsMarkupPct' in c) ? { parts_markup_pct: (c.partsMarkupPct!=null && c.partsMarkupPct!=='') ? c.partsMarkupPct : null } : {}), /* same stale-client guard as account_number */
          module_alerts:     c.moduleAlerts || null,
          notes: c.notes || null,
          is_active: c.active !== false,
          ...(c.ownerCo ? { owner_co: c.ownerCo } : {}),          /* r373 omit-on-absent */
          ...(c.assignedTo ? { assigned_to: c.assignedTo } : {}),
          created_by: c.createdBy || _currentUser.id   // r410: the creator stays the creator
        });
        var _cRetried = false;
        if (_cUp && _cUp.error && _custAcctTaken(_cUp.error) && await _custRenumber(c)) {   // r735: account # taken → new number, once
          var _cRr = await _pushCustomerToCloud(c, true); _cRetried = true;
          _cUp = (_cRr && _cRr.ok) ? { error:null } : { error:(_cRr && _cRr.error) || _cUp.error };
        }
        _pushErr('customer '+(c.name||cId), _cUp, 'customers', c);
        if (!_cRetried && !(_cUp && _cUp.error)) _markConfirmed('customers', c, _cSentH2);   // r32 + r372 persisted baseline
      } catch(cErr) {
        console.warn('[Push] Customer error for', c.name, cErr);
      }
    }

    // Push catalog (owner / back_office only — RLS blocks others, so don't even try)
    // r347: CHANGED-ONLY — an unchanged row is skipped; the baseline moves only on a confirmed upsert.
    for (var item of (_canWriteCat422 ? (DB.catalog || []) : [])) {
      if (!item) continue;
      try {
        var itemId = ensureUUID(item);
        var _catRow = _catalogRow(item, itemId);
        if (!_rowDirty('catalog', itemId, _catRow)) continue;
        var _catRes = _pushErr('catalog '+(item.name||itemId), await _sb.from('catalog').upsert(_catRow));
        if (_catRes && !_catRes.error) _rowSynced('catalog', itemId, _catRow);
      } catch(iErr) {
        console.warn('[Push] Catalog error for', item.name, iErr);
      }
    }

    // Push templates (owner / back_office only — RLS blocks others, so don't even try) — r347 changed-only
    for (var t of (_canWriteRef66 ? (DB.templates || []) : [])) {
      if (!t) continue;
      try {
        var tId = ensureUUID(t);
        var _tRow = _templateRow(t, tId);
        if (!_rowDirty('templates', tId, _tRow)) continue;
        var _tRes = _pushErr('template '+(t.name||tId), await _sb.from('templates').upsert(_tRow));
        if (_tRes && !_tRes.error) _rowSynced('templates', tId, _tRow);
      } catch(tErr) {
        console.warn('[Push] Template error for', t.name, tErr);
      }
    }

    // Push contacts
    var _r433Ct = _canPushTable('contacts');   // r433
    for (var ct of (DB.contacts || [])) {
      if (!_r433Ct) continue;
      if (!ct || !ct.name) continue;
      if (!_officeSnapReady) continue;               // r34: gate until first pull rebuilt the snapshot
      if (!_officeDirty('contacts', ct)) continue;   // r32: unchanged since last sync → skip
      try {
        var ctId = ensureUUID(ct);
        coStamp('contact', ct);   // r373
        // Try with extended columns first; fall back to base schema if columns not yet added
        // Only send customer_id if it looks like a UUID — legacy 'cust-XXXX' IDs are not valid uuid type
        var _isUUID = function(v){ return v && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v); };
        var ctBase = {
          id:          ctId,
          name:        ct.name || '',
          customer_id: _isUUID(ct.customerId) ? ct.customerId : null,
          phone:       ct.phone || null,
          email:       ct.email || null,
          title:       ct.role || ct.title || null,
          notes:       ct.notes || null,
          is_active:   true,
          ...(ct.ownerCo ? { owner_co: ct.ownerCo } : {})   // r373 omit-on-absent
        };
        var ctFull = Object.assign({}, ctBase, {
          company:      ct.company || null,
          contact_type: ct.contactType || null,
          contact_pref: ct.contactPref || null
        });
        var _ctSentH2 = _officeHashFor('contacts', ct);   // r372: the version being sent
        var ctRes = await _sb.from('contacts').upsert(ctFull);
        if (ctRes.error && ctRes.error.message && ctRes.error.message.includes('column')) {
          var _ctB = await _sb.from('contacts').upsert(ctBase);
          _pushErr('contact '+(ct.name||ctId), _ctB, 'contacts', ct);
          if (!(_ctB && _ctB.error)) _markConfirmed('contacts', ct, _ctSentH2);   // r32 + r372
        } else if (ctRes.error) {
          console.warn('[Push] Contact error for', ct.name, ctRes.error.message);
          _pushErrors.push('contact '+(ct.name||ctId)+': '+ctRes.error.message);
        } else {
          _markConfirmed('contacts', ct, _ctSentH2);   // r32 + r372 persisted baseline
        }
      } catch(ctErr) {
        console.warn('[Push] Contact error for', ct.name, ctErr.message || ctErr);
      }
    }

    // Push team — r347 changed-only. r454: only people with "Manage Team / Users" (settings.team) write the staff list —
    // the database refuses everyone else, so a device never sends it for them.
    var _tmCanPush = (typeof hasPermission !== 'function') || hasPermission('settings.team');
    for (var tm of (_tmCanPush ? (DB.team || []) : [])) {
      if (!tm || !tm.name) continue;
      try {
        var tmId = ensureUUID(tm);
        var _tmRow = _teamRow(tm, tmId);
        if (!_rowDirty('team', tmId, _tmRow)) continue;
        var { error: tmErr } = await _sb.from('team').upsert(_tmRow);
        if (tmErr) { console.warn('[Push] Team error for', tm.name, tmErr.message); _pushErrors.push('team '+(tm.name)+': '+tmErr.message); }
        else _rowSynced('team', tmId, _tmRow);
      } catch(tmCatch) {
        console.warn('[Push] Team error for', tm.name, tmCatch.message || tmCatch);
      }
    }

    // Push time entries — one shared row mapper (_timeEntryToRow) with the manual
    // push, so both write the identical full column set including the deleted flag.
    for (var te of (DB.timeEntries || [])) {
      if (!te || !te.id) continue;
      if (!_officeSnapReady) continue;                   // r76: no payroll push before first pull rebuilt the snapshot
      if (!_officeDirty('time_entries', te)) continue;   // r76: unchanged since last sync → skip (prevents stale clobber of payroll)
      try {
        var teRow = (typeof _timeEntryToRow === 'function') ? _timeEntryToRow(te) : null;
        if (!teRow) continue;
        var { error: teErr } = await _sb.from('time_entries').upsert(teRow, {onConflict:'id'});
        _noteRefusal('time_entries', te, teErr);   // r433
        if (teErr) { console.warn('[Push] Time entry error:', teErr.message); _pushErrors.push('time entry '+(te.id)+': '+teErr.message); }
        else if (typeof _writesBlocked!=='function' || !_writesBlocked()) { te._synced = true; _officeMarkSynced('time_entries', te); }  // r76
      } catch(teCatch) { console.warn('[Push] Time entry error:', teCatch.message||teCatch); }
    }

    // Push work days (payroll) — migration _15. Previously local-only, so payroll data
    // lived per-device; now synced per-row via _workDayToRow, same model as time_entries.
    // workDays has no delete path, so no tombstones — pure upsert.
    for (var wd of (DB.workDays || [])) {
      if (!wd || !wd.id) continue;
      if (!_officeSnapReady) continue;                      // r76
      if (!_officeDirty('app_work_days', wd)) continue;     // r76: unchanged → skip
      try {
        var wdRow = (typeof _workDayToRow === 'function') ? _workDayToRow(wd) : null;
        if (!wdRow) continue;
        // #2: schema-safe — never let the new `segments` column block a payroll write (see _wdUpsertSafe).
        var _wdRes = (typeof _wdUpsertSafe==='function') ? await _wdUpsertSafe(wdRow) : await _sb.from('app_work_days').upsert(wdRow, {onConflict:'id'});
        var wdErr = _wdRes && _wdRes.error;
        _noteRefusal('app_work_days', wd, wdErr);   // r433
        if (wdErr) { console.warn('[Push] Work day error:', wdErr.message); _pushErrors.push('work day '+(wd.id)+': '+wdErr.message); }
        else if (typeof _writesBlocked!=='function' || !_writesBlocked()) { _officeMarkSynced('app_work_days', wd); }  // r76
      } catch(wdCatch) { console.warn('[Push] Work day error:', wdCatch.message||wdCatch); }
    }

    // Push invoices — migration _16 (RED #4). Whole invoice object as jsonb `data`
    // plus queryable columns, mapped across the three shapes (WO / recurring-MSC /
    // manual). Per-row upsert, deletes handled by the tombstone loop above.
    // r38 INV2: CHANGED-ONLY + ready-gated, same as quotes/customers/contacts/work_orders. Previously
    // this re-upserted EVERY invoice in memory on every sweep; because the WHOLE invoice is stored as
    // `data` jsonb, a long-open stale tab could revert an entire invoice (status, due date, line items)
    // over an edit made elsewhere — the worst place for the clobber, since this is the money entity.
    var _invTomb = (DB.deletedIds && DB.deletedIds.invoices) || [];
    var _r433Inv = _canPushTable('invoices');   // r433
    for (var inv0 of (DB.invoices || [])) {
      if (!_r433Inv) continue;
      if (!inv0 || !inv0.id) continue;
      if (!_officeSnapReady) continue;                         // no invoice sweep before the first pull rebuilt the snapshot
      if (_invTomb.indexOf(String(inv0.id)) >= 0) continue;    // being deleted → don't re-create via upsert
      if (!_officeDirty('invoices', inv0)) continue;           // unchanged since last sync → skip (prevents stale whole-invoice revert)
      try {
        coStamp('invoice', inv0);   // r373
        var _invRow = {
          id:            inv0.id,
          num:           inv0.num || null,
          inv_type:      inv0.type || (inv0.woId ? 'workorder' : 'manual'),
          status:        inv0.status || null,
          customer_name: inv0.clientName || (inv0.job && inv0.job.customer) || inv0.customerName || null,
          total:         (inv0.total != null) ? inv0.total : ((inv0.amount != null) ? inv0.amount : null),
          invoice_date:  inv0.invoiceDate || inv0.date || null,
          data:          inv0,
          ...(inv0.ownerCo ? { owner_co: inv0.ownerCo } : {}),   // r373 omit-on-absent
          updated_at:    new Date().toISOString()
        };
        _lwBegin('invoices', inv0.id);   // r420
        var { error: invErr } = await Promise.resolve(_sb.from('app_invoices').upsert(_invRow, {onConflict:'id'})).finally(function(){ _lwEnd('invoices', inv0.id); });
        _noteRefusal('invoices', inv0, invErr);   // r433
        if (invErr) { console.warn('[Push] Invoice error:', invErr.message); _pushErrors.push('invoice '+(inv0.id)+': '+invErr.message); }
        else { inv0._synced = true; _officeMarkSynced('invoices', inv0); }  // pushed → clean; load-on-demand bounding may drop it from memory
      } catch(invCatch) { console.warn('[Push] Invoice error:', invCatch.message||invCatch); }
    }

    // Push inventory — the write-only mirror of the tracked catalog subset (nothing reads this table; stock lives in
    // catalog.locations). r347 changed-only: before this, every device re-sent all ~1,000 rows every cycle.
    var _invMirrorOk = _canWriteInventoryMirror();   // r612
    if (!_invMirrorOk && DB._refused && DB._refused.inventory) delete DB._refused.inventory;   // r612: old refusals were never this person's changes
    for (var inv of (_invMirrorOk ? (DB.inventory || []) : [])) {
      if (!inv || !inv.id) continue;
      try {
        var _invMRow = _inventoryRow(inv);
        if (!_rowDirty('inventory', inv.id, _invMRow)) continue;
        var _invMRes = _pushErr('inventory '+(inv.name||inv.id), await _sb.from('inventory').upsert(_invMRow, {onConflict:'id'}), 'inventory', inv, _rowHash(_invMRow));   // r434
        if (_invMRes && !_invMRes.error) _rowSynced('inventory', inv.id, _invMRow);
      } catch(invErr) { console.warn('[Push] Inventory:', invErr.message||invErr); }
    }

    // SC-2: removed an orphan push of DB.wtCheckoffs into the `work_tracking` table.
    // That was dead/wrong on two counts: (1) DB.wtCheckoffs is a legacy global that
    // nothing populates from the cloud anymore (it is initialized empty in core.js and
    // only read by legacy report code), and (2) the live work-tracking module persists
    // check-offs to the `wt_checkoffs` table with its own upsert/delete path
    // (js/worktracking.js). The `work_tracking` table is empty and unused. Writing an
    // always-empty array to a dead table did nothing but risk future confusion.

    // Push jobs — DISABLED 2026-10-27 (data-corruption fix). This loop pushed every ACTIVE WORK
    // ORDER (via _getActiveWOsAsJobs) into the `jobs` table; because a WO id is not a UUID,
    // ensureUUID minted a NEW id on every pass → a fresh DUPLICATE jobs row on EVERY save. That
    // generated 10,000+ junk rows (WO descriptions stored as job names). Work Orders are the unit
    // and are pushed to the work_orders table; nothing should write them to `jobs`, which is being
    // retired. Feeding the loop an empty list makes it a harmless no-op (dead block removed later).
    var _activeJobsForStats = [];
  for (var jb of _activeJobsForStats) {
      if (!jb || !jb.name) continue;
      try {
        var jbId = ensureUUID(jb);
        // Map app status to Supabase enum — exact values: pending, active, on_hold, completed, invoiced, closed
        var jobStatusMap = {
          'Scheduled':   'pending',
          'scheduled':   'pending',
          'In Progress': 'active',
          'in_progress': 'active',
          'Active':      'active',
          'Paused':      'on_hold',
          'On Hold':     'on_hold',
          'on_hold':     'on_hold',
          'Complete':    'completed',
          'Completed':   'completed',
          'complete':    'completed',
          'Closed':      'closed',
          'closed':      'closed',
          'Invoiced':    'invoiced',
          'invoiced':    'invoiced'
        };
        var _isUUIDjb = function(v){ return v && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v); };
        // Base schema columns — always safe to push
        var jbBase = {
          id:              jbId,
          job_number:      jb.num || null,
          name:            jb.name || '',
          customer_id:     _isUUIDjb(jb.customerId) ? jb.customerId : null,
          status:          jobStatusMap[jb.status] || 'pending',
          site_address:    jb.address || null,
          scheduled_start: jb.scheduledDate || jb.startDate || null,
          scheduled_end:   jb.endDate || null,
          is_active:       true,
          created_by:      _currentUser.id
        };
        // Extended custom columns (require ALTER TABLE — see master ref 3.1)
        var jbFull = Object.assign({}, jbBase, {
          customer_name:      jb.customer || null,
          primary_quote_id:   jb.quoteId || null,
          assigned_to:        jb.assignedTo || null,
          crew:               jb.crew || [],
          scheduled_date:     jb.scheduledDate || null,
          scheduled_time:     jb.scheduledTime || null,
          scheduled_duration: jb.scheduledDuration || null,
          est_labor_hours:    jb.estLaborHours || null,
          actual_labor_hours: jb.actualLaborHours || null,
          est_total:          jb.estTotal || null,
          address:            jb.address || null,
          notes:              jb.notes || null,
          dispatch_notes:     jb.dispatchNotes || null,
          contact_id:         jb.contactId || null,
          quote_id:           jb.quoteId || null
        });
        var jbRes = await _sb.from('jobs').upsert(jbFull);
        if (jbRes.error && jbRes.error.message && jbRes.error.message.includes('column')) {
          // Custom columns not yet added — fall back to base schema
          console.warn('[Push] Job falling back to base schema for', jb.name);
          var jbRes2 = await _sb.from('jobs').upsert(jbBase);
          if (jbRes2.error) { console.warn('[Push] Job base error for', jb.name, jbRes2.error.message); _pushErrors.push('job '+(jb.name)+': '+jbRes2.error.message); }
        } else if (jbRes.error) {
          var _jmsg = jbRes.error.message || '';
          // Benign: a job with this number already exists in the cloud (imported-history job
          // held under a different id). Upsert keys on id, so the unique job_number constraint
          // trips for these — the record is already there, nothing is lost. Skip quietly instead
          // of spamming the console + error list on every full sync. Normal same-id edits still
          // update correctly (they don't collide). Real errors still surface below.
          if (_jmsg.indexOf('jobs_job_number_key') >= 0 || (/duplicate key/i.test(_jmsg) && /job_number/i.test(_jmsg))) {
            /* already in cloud — no-op */
          } else {
            console.warn('[Push] Job error for', jb.name, jbRes.error.message);
            if (jbRes.error.details) console.warn('[Push] Job details:', jbRes.error.details);
            if (jbRes.error.hint) console.warn('[Push] Job hint:', jbRes.error.hint);
            _pushErrors.push('job '+(jb.name)+': '+jbRes.error.message);
          }
        }
      } catch(jbErr) {
        console.warn('[Push] Job error for', jb.name, jbErr.message || jbErr);
      }
    }

    // r37 WO2: push the WORK ORDER PARENT record. Until now pushAllToCloud pushed WO children
    // (parts/labor/expenses/checklist) but NOT the work_orders row itself — the only WO push was the
    // fire-and-forget _pushWOToCloud at save time, with no offline queue and no retry. An edit made
    // offline (or whose immediate push failed transiently) therefore never reached the cloud and was
    // clobbered by the next cloud-wins pull. This sweep retries it. CHANGED-ONLY (_officeDirty) +
    // ready-gated (_officeSnapReady), identical to the quote/customer/contact loops, so a long-open
    // tab never re-pushes a stale WO over a newer edit made elsewhere. _pushWOToCloud marks the WO
    // clean on a real success, so a clean WO is skipped next sweep.
    var _woTomb = (DB.deletedIds && DB.deletedIds.workOrders) || [];
    for (var _swo of (DB.workOrders||[])) {
      if (!_officeSnapReady) continue;                      // no WO sweep until the first pull rebuilt the snapshot
      if (!_swo || _swo.id==null) continue;
      if (_woTomb.indexOf(String(_swo.id)) >= 0) continue;  // being deleted → don't re-create via upsert
      if (!_officeDirty('work_orders', _swo)) continue;     // unchanged since last sync → skip (prevents stale clobber)
      try { var _woErr = await _pushWOToCloud(_swo); if (_woErr) _pushErrors.push('work_order '+_swo.id+': '+(_woErr.message||_woErr)); }
      catch(e){ _pushErrors.push('work_order '+_swo.id+': '+(e&&e.message||e)); }
    }

    // SC-3b: Push WO parts. Previously parts were pulled but NEVER pushed, so any part
    // created locally — from the WO Parts tab, the inventory scanner, or a PO receipt,
    // all of which write to DB.woParts — was wiped on the next full-replace pull. This
    // one bulk upsert covers every creation path uniformly (each calls saveDB(), which
    // schedules this push). Text ids ('wop-…') match the table, so no UUID conversion.
    // Tombstoned ids are skipped so a part being deleted isn't re-created by its own upsert.
    var _wpTomb = (DB.deletedIds && DB.deletedIds.woParts) || [];
    for (var wp of (DB.woParts||[])) {
      if (!wp || !wp.id) continue;
      if (_wpTomb.indexOf(String(wp.id)) >= 0) continue;
      if (!_officeSnapReady) continue;                 // r75: no push before first pull rebuilt the snapshot
      if (!_officeDirty('wo_parts', wp)) continue;     // r75: unchanged since last sync → skip (prevents stale clobber)
      try {
        var _wpRes = _pushErr('wo_part '+(wp.name||wp.id), await _sb.from('wo_parts').upsert({
          id:           wp.id,
          wo_id:        wp.woId||null,
          part_name:    wp.name||null,
          part_num:     wp.partNum||null,
          quantity:     wp.qty||0,
          unit:         wp.unit||null,
          unit_cost:    (wp.unitCost!=null)?wp.unitCost:0,
          status:       wp.status||'requested',
          notes:        wp.notes||null,
          requested_by: wp.requestedBy||null,
          item_id:      wp.itemId||null,
          source:       wp.source||null,
          from_location:wp.fromLocation||null,
          created_at:   wp.createdAt||new Date().toISOString()
        }, {onConflict:'id'}), 'wo_parts', wp);
        if (!(_wpRes && _wpRes.error) && (typeof _writesBlocked!=='function' || !_writesBlocked())) { wp._synced = true; _officeMarkSynced('wo_parts', wp); }  // r41 + r75
      } catch(wpErr) { console.warn('[Push] WO part:', wpErr.message||wpErr); }
    }

    // Push WO labor / expenses / checklist (sync-audit RED #1-3). These previously had NO
    // create/edit push (expenses none; labor only a manual-add insert; checklist only a
    // create insert, never the toggle) — so records were lost or reverted on the next
    // full-replace pull. Bulk upsert covers create AND edit for all three, same model as
    // wo_parts. Deletes are already tombstone-guarded above. Skip tombstoned ids.
    var _wlTomb = (DB.deletedIds && DB.deletedIds.woLabor) || [];
    for (var wl of (DB.woLabor||[])) {
      if (!wl || !wl.id) continue;
      if (_wlTomb.indexOf(String(wl.id)) >= 0) continue;
      if (!_officeSnapReady) continue;                 // r75
      if (!_officeDirty('wo_labor', wl)) continue;     // r75: changed-only
      try {
        var _wlRes = _pushErr('wo_labor '+wl.id, await _sb.from('wo_labor').upsert({
          id:         wl.id,
          wo_id:      wl.woId||null,
          tech_name:  wl.techName||null,
          tech_id:    wl.techId||null,
          entry_type: wl.entryType||'work',
          clock_in:   wl.clockIn||null,
          clock_out:  wl.clockOut||null,
          hours:      (wl.hours!=null)?wl.hours:null,
          rate:       (wl.rate!=null)?wl.rate:null,
          notes:      wl.notes||null,
          created_at: wl.createdAt||new Date().toISOString()
        }, {onConflict:'id'}), 'wo_labor', wl);
        if (!(_wlRes && _wlRes.error) && (typeof _writesBlocked!=='function' || !_writesBlocked())) { wl._synced = true; _officeMarkSynced('wo_labor', wl); }  // r41 + r75
      } catch(wlErr) { console.warn('[Push] WO labor:', wlErr.message||wlErr); }
    }
    var _weTomb = (DB.deletedIds && DB.deletedIds.woExpenses) || [];
    for (var we of (DB.woExpenses||[])) {
      if (!we || !we.id) continue;
      if (_weTomb.indexOf(String(we.id)) >= 0) continue;
      if (!_officeSnapReady) continue;                 // r75
      if (!_officeDirty('wo_expenses', we)) continue;  // r75: changed-only
      try {
        var _weRes = _pushErr('wo_expense '+we.id, await _sb.from('wo_expenses').upsert({
          id:            we.id,
          wo_id:         we.woId||null,
          category:      we.category||null,
          description:   we.description||null,
          amount:        (we.amount!=null)?we.amount:null,
          payment_type:  we.paymentType||null,
          logged_by:     we.loggedBy||null,
          expense_date:  we.date||null,
          receipt_url:   we.receiptUrl||null,
          receipt_doc_id:we.receiptDocId||null,
          created_at:    we.createdAt||new Date().toISOString()
        }, {onConflict:'id'}), 'wo_expenses', we);
        // r40: mark confirmed-in-cloud so the full-replace expense pull preserves it correctly.
        if (!(_weRes && _weRes.error) && (typeof _writesBlocked!=='function' || !_writesBlocked())) { we._synced = true; _officeMarkSynced('wo_expenses', we); }  // r40 + r75
      } catch(weErr) { console.warn('[Push] WO expense:', weErr.message||weErr); }
    }
    var _wcTomb = (DB.deletedIds && DB.deletedIds.woChecklist) || [];
    for (var wc of (DB.woChecklist||[])) {
      if (!wc || !wc.id) continue;
      if (_wcTomb.indexOf(String(wc.id)) >= 0) continue;
      if (!_officeSnapReady) continue;                   // r75
      if (!_officeDirty('wo_checklist', wc)) continue;   // r75: changed-only
      try {
        var _wcRes = _pushErr('wo_checklist '+wc.id, await _sb.from('wo_checklist').upsert({
          id:           wc.id,
          wo_id:        wc.woId||null,
          item:         wc.item||null,
          completed:    !!wc.completed,
          completed_by: wc.completedBy||null,
          completed_at: wc.completedAt||null,
          created_at:   wc.createdAt||new Date().toISOString()
        }, {onConflict:'id'}), 'wo_checklist', wc);
        if (!(_wcRes && _wcRes.error) && (typeof _writesBlocked!=='function' || !_writesBlocked())) { wc._synced = true; _officeMarkSynced('wo_checklist', wc); }  // r41 + r75
      } catch(wcErr) { console.warn('[Push] WO checklist:', wcErr.message||wcErr); }
    }

    // Push recurring contracts (Managed Services) — CHANGED-ONLY + ready-gated, same discipline as
    // invoices/WOs. Critical: the nightly auto-biller advances next_billing_date/last_billed_date on the
    // SERVER; a blind re-push of an unedited contract from a stale tab would revert that advance and the
    // contract would be re-billed (a double invoice). Gating on _officeDirty means an unedited contract is
    // never pushed, so the server's billing dates survive; a contract the user actually edited still syncs.
    var _rcTomb = (DB.deletedIds && DB.deletedIds.recurringContracts) || [];
    var _r433Rc = _canPushTable('recurring_contracts');   // r433
    for (var rc of (DB.recurringContracts||[])) {
      if (!rc || !rc.id || !_r433Rc) continue;
      if (!_officeSnapReady) continue;                          // no sweep before the first pull rebuilt the snapshot
      if (_rcTomb.indexOf(String(rc.id)) >= 0) continue;        // being deleted → don't re-create via upsert
      if (!_officeDirty('recurring_contracts', rc)) continue;   // unchanged locally → skip (prevents billing-date revert)
      try {
        var _rcRes = _pushErr('recurring contract '+(rc.number||rc.id), await _sb.from('recurring_contracts').upsert({
          id:rc.id, number:rc.number, client:rc.client, type:rc.type,
          billing_cycle:rc.billingCycle, billing_day:rc.billingDay||1,
          status:rc.status||'active', auto_renew:!!rc.autoRenew,
          delivery_method:rc.deliveryMethod||'email', client_email:rc.clientEmail||null,
          contract_start:rc.contractStart||null, contract_end:rc.contractEnd||null,
          next_billing_date:rc.nextBillingDate||null, last_billed_date:rc.lastBilledDate||null,
          line_items:rc.lineItems||[], notes:rc.notes||null,
          do_not_bill:!!rc.doNotBill, sort_order:rc.sortOrder||0,
          renewal_mode:rc.renewalMode||'perpetual', delivery_mode:rc.deliveryMode||'send',
          payments_total:(rc.paymentsTotal!=null?rc.paymentsTotal:null), payments_made:parseInt(rc.paymentsMade,10)||0,
          price_history:rc.priceHistory||[], created_at:rc.createdAt||new Date().toISOString()
        }), 'recurring_contracts', rc);
        if (!(_rcRes && _rcRes.error) && (typeof _writesBlocked!=='function' || !_writesBlocked())) { rc._synced = true; _officeMarkSynced('recurring_contracts', rc); }
      } catch(rcErr) { console.warn('[Push] RC:', rcErr.message||rcErr); }
    }

    // Push contracts (standalone contract register). Contracts used to reach the cloud ONLY
    // via a fire-and-forget upsert on save, with no retry — a failed save left the record
    // stranded on one device. Re-pushing them here, like every other table, makes the sync
    // self-healing: any contract not yet in the cloud is retried on the next sync.
    var _r433Ctr = _canPushTable('contracts');   // r433
    for (var ctr of (DB.contracts||[])) {
      if (!_r433Ctr) continue;
      try {
        var _ctrRow = _contractRow(ctr);
        if (!_rowDirty('contracts', ctr.id, _ctrRow)) continue;   // r347 changed-only
        var _ctrRes = _pushErr('contract '+(ctr.number||ctr.id), await _sb.from('contracts').upsert(_ctrRow, {onConflict:'id'}), 'contracts', ctr, _rowHash(_ctrRow));   // r434
        if (_ctrRes && !_ctrRes.error) _rowSynced('contracts', ctr.id, _ctrRow);
      } catch(ctrErr) { console.warn('[Push] contract:', ctrErr.message||ctrErr); }
    }

    // Persist secondary collections that have no dedicated table (tools & assets,
    // tool checkouts, checkout log, inventory locations/transfers). Stored as whole-
    // collection JSON blobs in app_state so they survive reloads and reach every device.
    // Blob collections (tools, checkouts, inventory locations/transfers, payroll/tool
    // side-records). Whole-array last-write-wins; see _BLOB_KEYS / anti-clobber above.
    for (var _bk of _BLOB_KEYS) {
      if (_bk==='tools' && typeof _toolsPerRow==='function' && _toolsPerRow()) continue; // (hc) tools are per-row now
      if (_bk==='toolCheckouts' && typeof _checkoutsPerRow==='function' && _checkoutsPerRow()) continue; // (ib) checkouts are per-row now
      if (_bk==='invLocations' && typeof _invLocPerRow==='function' && _invLocPerRow()) continue; // (ie) inventory locations are per-row now
      if (_isCollKey(_bk)) { try { var _csr = await CollectionsDB.syncArray(_bk, DB[_bk]||[], window.__collBaselines[_bk]||[]); if (_csr && _csr.error) { _pushErr('app_collections '+_bk, { error:_csr.error }); } else { window.__collBaselines[_bk] = (DB[_bk]||[]).map(function(x){ return String(x && x.id); }); } } catch(_ce){ _pushErr('app_collections '+_bk, { error:(_ce && _ce.message) || String(_ce) }); } continue; } // (ii) per-row generic store; r357: changed-only + a refused write reaches the r348 unsent list
      try { await _sb.from('app_state').upsert({ key: _bk, data: DB[_bk] || [], updated_at: new Date().toISOString() }, { onConflict: 'key' }); }
      catch(_be) { console.warn('[Push] app_state', _bk, _be && _be.message); }
    }
    window.__blobPushedAt = Date.now();   // local blobs are now in the cloud

    // time_off_requests — per-row upsert + tombstone (replaces the app_state blob for this collection)
    try {
      for (var _tor of (DB.timeOffRequests || [])) {
        if (!_tor || !_tor.id) continue;
        if (!_officeSnapReady) continue;                                  // r333: not before the first pull this session
        if (!_officeDirty('time_off_requests', _tor)) continue;           // r333: unchanged → never re-push a stale copy
        var _torRes = await _sb.from('time_off_requests').upsert(_timeOffToRow(_tor), { onConflict: 'id' });
        _pushErr('time_off '+(_tor.techName || _tor.id), _torRes);
        if (!(_torRes && _torRes.error)) _officeMarkSynced('time_off_requests', _tor);
      }
      var _torDel = (DB.deletedIds && DB.deletedIds.timeOffRequests) || [];
      for (var _tid of _torDel) {
        await _sb.from('time_off_requests').update({ deleted: true, updated_at: new Date().toISOString() }).eq('id', _tid);
      }
    } catch(_te) { console.warn('[Push] time_off_requests', _te && _te.message); }

    // item_serials — per-row upsert + tombstone (Wave 3c).
    try {
      for (var _ser of (DB.itemSerials || [])) {
        if (!_ser || !_ser.id) continue;
        _pushErr('serial '+(_ser.serial || _ser.id), await _sb.from('item_serials').upsert(_serialToRow(_ser), { onConflict: 'id' }));
      }
      var _serDel2 = (DB.deletedIds && DB.deletedIds.itemSerials) || [];
      for (var _sid of _serDel2) {
        await _sb.from('item_serials').update({ deleted: true, updated_at: new Date().toISOString() }).eq('id', _sid);
      }
    } catch(_se) { console.warn('[Push] item_serials', _se && _se.message); }

    // count_sessions — per-row upsert + tombstone (Wave 3d).
    try {
      for (var _cs of (DB.countSessions || [])) {
        if (!_cs || !_cs.id) continue;
        _pushErr('count '+(_cs.name || _cs.id), await _sb.from('count_sessions').upsert(_countToRow(_cs), { onConflict: 'id' }));
      }
      var _csDel2 = (DB.deletedIds && DB.deletedIds.countSessions) || [];
      for (var _csid of _csDel2) {
        await _sb.from('count_sessions').update({ deleted: true, updated_at: new Date().toISOString() }).eq('id', _csid);
      }
    } catch(_cse) { console.warn('[Push] count_sessions', _cse && _cse.message); }

    // Wave 3e — drain any queued offline stock moves as part of the normal sync.
    try { if (typeof flushStockSync === 'function') await flushStockSync(); } catch(_fe) { console.warn('[Push] stockSync', _fe && _fe.message); }

  } catch(e) {
    console.error('Push error:', e);
    _pushErrors.push('sync aborted: ' + (e.message || e));
    showToast('Sync error — changes saved locally', 'warning');
  } finally {
    _pushInProgress = false;
  }
  // SF-3: tell the truth. Only claim "Saved" when every cloud write actually
  // succeeded; otherwise show that some writes failed (they stay in local storage
  // and retry on the next push) instead of a misleading green "Saved".
  var syncEl = document.getElementById('dash-last-updated');
  var _now = new Date().toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',hour12:true});
  if (_pushErrors.length) {
    console.warn('[Push] '+_pushErrors.length+' write(s) failed this sync:', _pushErrors);
    if (syncEl) { syncEl.textContent = '⚠ '+_pushErrors.length+' item(s) not synced — kept locally, will retry'; syncEl.title = _pushErrors.slice(0,10).map(_pushErrPlain).join('\n'); }
    if (typeof showToast === 'function') showToast(_pushErrors.length+' change(s) could not be saved to the cloud — kept locally and will retry: ' + _pushErrors.slice(0,3).map(_pushErrPlain).join('; ') + (_pushErrors.length > 3 ? '; …' : ''), 'warning', 9000);   // r518: say WHICH and WHY (Lisa 12/17 saw only a count for a day)
  } else {
    if (syncEl) { syncEl.textContent = 'Saved ' + _now; syncEl.title = ''; }
  }
  _pushOutcome(_pushErrors, _snapWasReady);   // r348: remember + retry failed writes until they land
  // No hideSpinner — push runs silently in background
}

// Cloud push is now built into saveDB directly — no override needed

// Toast notification
function showSpinner(msg) {
  var el = document.getElementById('tc-spinner-overlay');
  var msgEl = document.getElementById('tc-spinner-msg');
  if (el) { el.style.display = 'flex'; }
  if (msgEl) msgEl.textContent = msg || 'Loading...';
}
function hideSpinner() {
  var el = document.getElementById('tc-spinner-overlay');
  if (el) el.style.display = 'none';
}

function showToast(msg, type, duration) {
  type = type || 'info';
  duration = duration || 3000;
  var colors = { success:'#2e7d32', error:'#c62828', warning:'#e65100', info:'#1565c0' };
  var toast = document.getElementById('tcss-toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'tcss-toast';
    toast.style.cssText = 'position:fixed;bottom:24px;right:24px;padding:12px 20px;border-radius:10px;color:#fff;font-size:13px;font-weight:600;z-index:100600;box-shadow:0 4px 16px rgba(0,0,0,.2);transition:opacity .3s;pointer-events:none';   // r726: above the Customize windows (100000)
    document.body.appendChild(toast);
  }
  toast.textContent = msg;
  toast.style.background = colors[type] || colors.info;
  // r551: the "Update required" bar sits in the same corner — show the message above it, never behind it
  try {
    var _ub = document.getElementById('app-update-bar');
    if (_ub) { var _r = _ub.getBoundingClientRect(); toast.style.bottom = Math.max(24, Math.round(window.innerHeight - _r.top + 12)) + 'px'; toast.style.zIndex = '100600'; }
    else { toast.style.bottom = '24px'; toast.style.zIndex = '100600'; }   // r726: a message shown while a Customize window is open was hidden behind it
  } catch(e){}
  toast.style.opacity = '1';
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(function(){ toast.style.opacity='0'; }, duration);
}

// ---- AUTH MODAL ----
// r526 (Joe 12/17): the sign-in screen opens with the last email used on this browser (per environment), and the hidden
// "username" box next to the password carries that email — before, it was always empty, so Chrome saved the password
// against a blank username and filled the password but never the email. Only the email is kept, never the password.
function _authLastEmailKey(){ return (typeof _envKey === 'function') ? _envKey('probid_lastEmail') : 'probid_lastEmail'; }
function _authSyncUsername(){
  var e = document.getElementById('auth-email'), u = document.getElementById('auth-username-mirror');
  if (e && u) u.value = e.value || '';
}
function _authPrefillEmail(){
  var e = document.getElementById('auth-email'); if (!e) return;
  if (!e.value) { try { var v = localStorage.getItem(_authLastEmailKey()); if (v) e.value = v; } catch(_){} }
  _authSyncUsername();
}
function _authRememberEmail(email){ try { if (email) localStorage.setItem(_authLastEmailKey(), String(email).trim().toLowerCase()); } catch(_){} }
function showAuthModal() {
  var modal = document.getElementById('modal-auth');
  if (modal) modal.style.display = 'flex';
  if (typeof window._hideBootSplash === 'function') window._hideBootSplash();   // r85: lift boot splash — login is ready
  showSignIn();
  try { _authPrefillEmail(); } catch(_){}   // r526
  // Handle magic link / password reset redirect. Use the arrival flag captured at
  // boot (the URL hash may already be stripped by detectSessionInUrl by now).
  var hash = window.location.hash;
  var arrived = (window.__pbAuthArrival) || (hash && (hash.includes('access_token') || hash.includes('type=recovery')));
  if (arrived && !window.__pbArrivalHandled) {
    window.__pbArrivalHandled = true;
    _handleAuthRedirect();
  }
}
function hideAuthModal() {
  var modal = document.getElementById('modal-auth');
  if (modal) modal.style.display = 'none';
  if (typeof window._hideBootSplash === 'function') window._hideBootSplash();   // r85: lift boot splash — app is ready
}
function showSignIn() {
  var sf = document.getElementById('auth-signin-form');
  var ff = document.getElementById('auth-forgot-form');
  if (sf) sf.style.display = '';
  if (ff) ff.style.display = 'none';
  clearAuthMessages();
}
function showForgotPassword() {
  var sf = document.getElementById('auth-signin-form');
  var ff = document.getElementById('auth-forgot-form');
  if (sf) sf.style.display = 'none';
  if (ff) ff.style.display = '';
  clearAuthMessages();
  var resetEl = document.getElementById('auth-reset-email');
  var emailEl = document.getElementById('auth-email');
  if (resetEl && emailEl) resetEl.value = emailEl.value;
}
function clearAuthMessages() {
  var errEl = document.getElementById('auth-error');
  var sucEl = document.getElementById('auth-success');
  if (errEl) { errEl.style.display='none'; errEl.textContent=''; }
  if (sucEl) { sucEl.style.display='none'; sucEl.textContent=''; }
}
function showAuthError(msg) {
  var errEl = document.getElementById('auth-error');
  if (errEl) { errEl.style.display=''; errEl.textContent=msg; }
}
function showAuthSuccess(msg) {
  var sucEl = document.getElementById('auth-success');
  if (sucEl) { sucEl.style.display=''; sucEl.textContent=msg; }
}

async function doPasswordReset() {
  var email = ((document.getElementById('auth-reset-email')||{}).value||'').trim();
  if (!email) { showAuthError('Enter your email address'); return; }
  if (!_sb) { showAuthError('Not connected'); return; }
  clearAuthMessages();
  var btn = document.querySelector('#auth-forgot-form button');
  if (btn) { btn.textContent = 'Sending...'; btn.disabled = true; }
  var redirectTo = window.location.origin + window.location.pathname;
  var { error } = await _sb.auth.resetPasswordForEmail(email, { redirectTo: redirectTo });
  if (btn) { btn.textContent = 'Send Reset Link'; btn.disabled = false; }
  if (error) { showAuthError(error.message); return; }
  showAuthSuccess('✓ Reset link sent to '+email+' — check your inbox');
  setTimeout(showSignIn, 4000);
}

async function _handleAuthRedirect() {
  if (!_sb) return;
  // Recovery vs invite: prefer the flag captured at boot (the URL hash is usually
  // already stripped by detectSessionInUrl by the time this runs), falling back to
  // whatever is still on the hash.
  var _hash = String(window.location.hash || '');
  var _isRecovery = !!window.__pbAuthRecovery || /type=recovery/.test(_hash);
  var { data, error } = await _sb.auth.getSession();
  if (data && data.session) {
    hideAuthModal();
    var u = (data.session.user) || {};
    var meta = u.user_metadata || {};
    // MANDATORY set-password gate. A new member onboards via a passwordless magic-link
    // invite (signInWithOtp) and would otherwise never have a real password — leaving
    // magic links as the only way in. Force them to choose one now. A recovery link
    // (Forgot password) also lands here and must let them set the new password.
    var needsPassword = _isRecovery || (meta.password_set !== true);
    if (needsPassword) {
      // Strip the tokens from the URL right away while the gate is up.
      history.replaceState(null, '', window.location.pathname);
      _showSetPasswordGate({ recovery: _isRecovery, name: (u.email || '') });
      return; // The gate drives the rest of onboarding once a password is saved.
    }
    await loadCurrentUserProfile();
    syncAllFromCloud();
    // Clear hash from URL
    history.replaceState(null, '', window.location.pathname);
  }
}

// MANDATORY set-password gate (full-screen, blocking). Shown when a member arrives
// via a magic-link invite (no password chosen yet, user_metadata.password_set!==true)
// or a password-recovery link. The app stays locked behind this until a permanent
// password is saved via _sb.auth.updateUser(). We stamp user_metadata.password_set=true
// so returning members go straight through and only ever see this once.
// Onboarding order: password first (here) -> loadCurrentUserProfile(), which then shows
// the pending-approval screen if an admin hasn't activated the account yet.
function _showSetPasswordGate(opts) {
  opts = opts || {};
  var recovery = !!opts.recovery;
  var ov = document.getElementById('set-password-overlay');
  if (!ov) { ov = document.createElement('div'); ov.id = 'set-password-overlay'; document.body.appendChild(ov); }
  ov.style.cssText = 'position:fixed;inset:0;z-index:2100000;background:#0d1b2a;color:#fff;display:flex;align-items:center;justify-content:center;text-align:center;padding:24px;font-family:system-ui,Arial,sans-serif';
  var title = recovery ? 'Set a New Password' : 'Set Your Password';
  var lead = recovery
    ? 'Choose a new password for your ProBid account. You’ll use it to sign in from now on.'
    : 'Welcome to ProBid! Before you continue, choose a password for your account. From now on you’ll sign in with your email and this password.';
  ov.innerHTML =
    '<div style="max-width:420px;width:100%">'+
      '<div style="font-size:44px;margin-bottom:10px">🔐</div>'+
      '<h2 style="margin:0 0 10px;font-size:22px">'+title+'</h2>'+
      '<p style="font-size:14px;line-height:1.6;color:#cfd8e3">'+lead+'</p>'+
      '<div style="margin-top:18px;text-align:left">'+
        '<input id="spg-pw1" type="password" autocomplete="new-password" placeholder="New password (min 8 characters)" style="width:100%;box-sizing:border-box;padding:12px 14px;border-radius:8px;border:1px solid #456;background:#12263a;color:#fff;font-size:15px;margin-bottom:10px">'+
        '<input id="spg-pw2" type="password" autocomplete="new-password" placeholder="Confirm password" style="width:100%;box-sizing:border-box;padding:12px 14px;border-radius:8px;border:1px solid #456;background:#12263a;color:#fff;font-size:15px">'+
        '<div id="spg-err" style="display:none;color:#ff8a80;font-size:13px;margin-top:10px"></div>'+
      '</div>'+
      '<div style="margin-top:18px">'+
        '<button id="spg-save" style="background:#1565c0;color:#fff;border:none;border-radius:8px;padding:12px 24px;font-size:15px;font-weight:700;cursor:pointer;width:100%">Save Password &amp; Continue</button>'+
      '</div>'+
      '<div style="margin-top:14px">'+
        '<button id="spg-signout" style="background:none;border:none;color:#90a4ae;font-size:13px;cursor:pointer;text-decoration:underline">Sign out</button>'+
      '</div>'+
    '</div>';
  var errEl = document.getElementById('spg-err');
  var showErr = function(m){ if(errEl){ errEl.style.display=''; errEl.textContent=m; } };
  var btn = document.getElementById('spg-save');
  var submit = async function(){
    var p1 = ((document.getElementById('spg-pw1')||{}).value) || '';
    var p2 = ((document.getElementById('spg-pw2')||{}).value) || '';
    if (p1.length < 8) { showErr('Password must be at least 8 characters.'); return; }
    if (p1 !== p2) { showErr('Passwords don’t match — please re-type them.'); return; }
    if (errEl) errEl.style.display = 'none';
    if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }
    try {
      var r = await _sb.auth.updateUser({ password: p1, data: { password_set: true } });
      if (r && r.error) {
        showErr(r.error.message || 'Could not save password.');
        if (btn) { btn.disabled = false; btn.textContent = 'Save Password & Continue'; }
        return;
      }
    } catch(e) {
      showErr('Could not save password — please try again.');
      if (btn) { btn.disabled = false; btn.textContent = 'Save Password & Continue'; }
      return;
    }
    // Saved. Tear down the gate and finish onboarding (pending-approval screen next
    // if the account still isn't active).
    if (ov && ov.parentNode) ov.parentNode.removeChild(ov);
    try { showToast('✓ Password set — use your email and this password to sign in next time.','success',5000); } catch(e){}
    await loadCurrentUserProfile();
    syncAllFromCloud();
  };
  if (btn) btn.onclick = submit;
  var signout = document.getElementById('spg-signout');
  if (signout) signout.onclick = async function(){ try { await _sb.auth.signOut({ scope: 'local' }); } catch(e){} location.reload(); };
  var pw2 = document.getElementById('spg-pw2');
  if (pw2) pw2.addEventListener('keydown', function(e){ if (e.key === 'Enter') submit(); });
  var pw1 = document.getElementById('spg-pw1');
  if (pw1) setTimeout(function(){ try { pw1.focus(); } catch(e){} }, 60);
}

// r360: removed the unused TCSS_USERS roster — it shipped staff names, personal emails and cell numbers in this
// public file and nothing referenced it. People live in the team table only.

// ---- MOBILE NAVIGATION ----
function toggleMobileMenu() {
  var sidebar = document.getElementById('sidebar');
  var overlay = document.getElementById('mobile-overlay');
  if (!sidebar) return;
  var isOpen = sidebar.classList.contains('mobile-open');
  if (isOpen) {
    sidebar.classList.remove('mobile-open');
    sidebar.style.transform = 'translateX(-220px)';
    sidebar.style.boxShadow = 'none';
    if (overlay) overlay.classList.remove('visible');
  } else {
    sidebar.classList.add('mobile-open');
    sidebar.style.transform = 'translateX(0)';
    sidebar.style.boxShadow = '4px 0 20px rgba(0,0,0,.4)';
    if (overlay) overlay.classList.add('visible');
  }
}

function checkMobileMode() {
  // Use screen width as the ONLY trigger — avoids false positives on touch laptops
  var isMobile  = window.innerWidth <= 900;
  var mobileNav = document.getElementById('mobile-nav');
  var menuBtn   = document.getElementById('mobile-menu-btn');
  var sidebar   = document.getElementById('sidebar');
  var content   = document.getElementById('content');
  var topbar    = document.getElementById('topbar');

  if (isMobile) {
    if (mobileNav) mobileNav.style.display = 'flex';
    if (menuBtn)   menuBtn.style.display   = 'block';
    if (sidebar)   { sidebar.style.transform='translateX(-220px)'; sidebar.style.boxShadow='none'; }
    if (content)   { content.style.marginLeft='0'; content.style.paddingBottom='72px'; }
    if (topbar)    topbar.style.left = '0';
    document.body.classList.add('is-mobile');
  } else {
    if (mobileNav) mobileNav.style.display = 'none';
    if (menuBtn)   menuBtn.style.display   = 'none';
    if (sidebar)   { sidebar.style.transform='translateX(0)'; sidebar.style.boxShadow=''; }
    if (content)   { content.style.marginLeft=''; content.style.paddingBottom=''; }   // let CSS var(--sidebar) drive width (respects rail collapse)
    if (topbar)    topbar.style.left = '';
    document.body.classList.remove('is-mobile');
    var overlay = document.getElementById('mobile-overlay');
    if (overlay) overlay.classList.remove('visible');
  }
}

function mobileNav(page) {
  // Update bottom nav active state
  var items = document.querySelectorAll('.mob-nav-item');
  items.forEach(function(item){ item.classList.remove('active'); });
  var active = document.getElementById('mobf-' + page) || document.getElementById('mob-' + page);   // r388: favorites bar first
  if (active) active.classList.add('active');
  // Navigate
  goPage(page);
  // Close sidebar if open
  var sidebar = document.getElementById('sidebar');
  var overlay = document.getElementById('mobile-overlay');
  if (sidebar) sidebar.classList.remove('mobile-open');
  if (overlay) overlay.classList.remove('visible');
}

// Mobile nav sync is now built into goPage directly

// ---- AUTH HELPERS ----
async function doSignIn() {
  var email    = ((document.getElementById('auth-email')||{}).value||'').trim();
  var password = (document.getElementById('auth-password')||{}).value || '';
  if (!email || !password) {
    showAuthError('Please enter your email and password.');
    return;
  }
  clearAuthMessages();
  var btn = document.getElementById('auth-btn');
  if (btn) { btn.textContent='Signing in...'; btn.disabled=true; }
  var result = await signIn(email, password);
  if (result.error) {
    var msg = result.error.message||'Sign in failed.';
    if (msg.includes('Invalid login')) msg = 'Incorrect email or password. Check your credentials or use Forgot Password.';
    if (msg.includes('Email not confirmed')) msg = 'Check your inbox — you need to verify your email before signing in.';
    showAuthError(msg);
    if (btn) { btn.textContent='Sign In →'; btn.disabled=false; }
  } else {
    // r686: never keep the password on the page after a sign-in (the box stays in the page, hidden, for the whole session)
    var pw = document.getElementById('auth-password'); if (pw) pw.value = '';
    if (btn) { btn.textContent='Sign In →'; btn.disabled=false; }
  }
}

async function doSignOut() {
  hideUserMenu();
  if ((await showConfirm('Sign out of TCSS ProBid?', { title:'Sign out', okLabel:'Sign out' }))) await signOut();   // r370: in-app dialog
}

function showUserMenu() {
  var menu = document.getElementById('user-menu');
  if (!menu) return;
  if (menu.style.display==='none'||!menu.style.display) {
    var nameEl  = document.getElementById('user-menu-name');
    var roleEl  = document.getElementById('user-menu-role');
    var adminEl = document.getElementById('user-menu-admin');
    if (nameEl && _currentUser) nameEl.textContent = _currentUser.full_name;
    if (roleEl && _currentUser) roleEl.textContent = _currentUser.role.charAt(0).toUpperCase()+_currentUser.role.slice(1)+' — '+(_currentUser.job_title||'');
    if (adminEl) adminEl.style.display = (_currentUser&&_currentUser.role==='owner') ? 'flex' : 'none';
    // Set/change PIN — available to EVERY user when App Lock is on for the company
    var pinEl = document.getElementById('user-menu-pin');
    if (pinEl) {
      var lockOn = false;
      try { lockOn = !!(window.AppLock && window.AppLock.cfg().enabled); } catch (e) {}
      pinEl.style.display = lockOn ? 'flex' : 'none';
    }
    menu.style.display = 'block';
    setTimeout(function(){ document.addEventListener('pointerdown', hideUserMenuOutside); }, 10);
  } else {
    hideUserMenu();
  }
}

function hideUserMenu() {
  try { document.removeEventListener('pointerdown', hideUserMenuOutside); } catch(e) {}
  var m = document.getElementById('user-menu');
  if (m) m.style.display = 'none';
}

function hideUserMenuOutside(e) {
  var menu  = document.getElementById('user-menu');
  var badge = document.getElementById('user-badge');
  if (menu && badge && !menu.contains(e.target) && e.target !== badge) hideUserMenu();
}

// NOTE: the active showForgotPassword() is defined earlier in this file — it opens the
// in-page "Reset Password" panel (#auth-forgot-form), whose "Send Reset Link" button calls
// doPasswordReset() (inline success/error, no browser alert()s). A second, alert()-based
// copy used to live here and shadowed that panel (last definition wins); it was removed so
// the cleaner in-page form is what runs. Do not re-add a duplicate here.

function continueOffline() {
  hideAuthModal();
  showToast('Working offline — data saves locally and syncs when connected', 'warning', 4000);
}

// ============================================================
// SESSION TIMEOUT — auto sign-out after 30 min inactivity
// ============================================================
var _sessionTimer    = null;
var _sessionWarned   = false;
var SESSION_TIMEOUT  = 8 * 60 * 60 * 1000;        // 8 hours (a workday) — overnight safety cutoff, not a nuisance
var SESSION_WARN     = (8 * 60 * 60 - 60) * 1000; // warn 1 minute before (at 7h59m)

function startSessionTimeout() {
  clearTimeout(_sessionTimer);
  _sessionWarned = false;
  if (typeof PROBID_ENV !== 'undefined' && PROBID_ENV === 'staging') return;   // r527 (Joe 12/17): no idle sign-out on staging — test windows sit for hours
  _sessionTimer = setTimeout(function() {
    if (!_sessionWarned) {
      _sessionWarned = true;
      // If the per-site App Lock is on and this device can quick-unlock, lock to
      // the PIN/biometric screen instead of a full sign-out. Otherwise sign out.
      try {
        if (window.AppLock && window.AppLock.cfg().enabled && window.AppLock.onIdleTimeout()) return;
      } catch (e) {}
      showToast('Session expiring in 1 minute due to inactivity', 'warning', 8000);
      _sessionTimer = setTimeout(function() {
        showToast('Session expired — signing out', 'warning', 3000);
        setTimeout(function() { signOut(); }, 1500);
      }, 60 * 1000);
    }
  }, SESSION_WARN);
}

function resetSessionTimeout() {
  if (!_currentUser) return;
  startSessionTimeout();
}

// Reset timer on any user interaction
['mousedown','keydown','touchstart','scroll'].forEach(function(evt) {
  document.addEventListener(evt, function() {
    if (_currentUser) resetSessionTimeout();
  }, { passive: true });
});

// ============================================================
// SHOW / HIDE PASSWORD  (reusable eye toggle)
// Masked by default; the user opts to reveal. Used on the login
// screen and the PIN screens. Never auto-reveals.
// ============================================================
var EYE_SHOW_SVG = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z"></path><circle cx="12" cy="12" r="3"></circle></svg>';
var EYE_HIDE_SVG = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path><line x1="1" y1="1" x2="23" y2="23"></line></svg>';

function togglePwVisibility(inputId, btn) {
  try {
    var el = document.getElementById(inputId);
    if (!el) return;
    var reveal = (el.type === 'password');
    el.type = reveal ? 'text' : 'password';
    if (btn) {
      btn.innerHTML = reveal ? EYE_HIDE_SVG : EYE_SHOW_SVG;
      btn.setAttribute('aria-label', reveal ? 'Hide password' : 'Show password');
      btn.title = reveal ? 'Hide password' : 'Show password';
    }
    try { el.focus(); var n = el.value.length; el.setSelectionRange(n, n); } catch(_e) {}
  } catch(e) {}
}

// Paint the initial eye icon(s) and ensure fields start masked.
function _initPwEyes() {
  try {
    document.querySelectorAll('[data-pw-eye]').forEach(function(btn) {
      var el = document.getElementById(btn.getAttribute('data-pw-eye'));
      if (el) el.type = 'password';
      btn.innerHTML = EYE_SHOW_SVG;
    });
    var le = document.getElementById('auth-password-eye');
    if (le && !le.innerHTML.trim()) le.innerHTML = EYE_SHOW_SVG;
  } catch(e) {}
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', _initPwEyes);
else _initPwEyes();

// ============================================================
// AUTO-SYNC — every 15 minutes while logged in
// ============================================================
var _autoSyncTimer = null;
var AUTO_SYNC_INTERVAL = 15 * 60 * 1000; // 15 minutes

// r25: push local changes UP on reconnect. saveDB schedules a push on every save, but a push that
// fired while offline just failed and nothing retried it — so an edit made offline (a quote, customer,
// contact, work order…) sat in local storage until the next ONLINE save. Auto-sync only PULLS, so it
// never sent them either. Flush on reconnect, and once on load if an offline edit is still pending from
// a prior session. pushAllToCloud is a guarded, lock-protected upsert reconciler; it no-ops for
// helper_tech (whose field data syncs via its own clock / WT queues), so this targets office records.
// r348 (2026-12-04, Dawn's Frank Thomas): a write the DATABASE refused (403 / timeout / 500) was only retried on the
// next local save — reopening the app did not resend it (the start-up retry was for OFFLINE edits only, ran before the
// first pull so customers/contacts were skipped, and cleared its flag anyway), auto-sync only pulls, and the warning
// vanished on reload. The record looked saved on her screen and never reached the cloud. Now: every failed pass leaves
// 'probid_pendingPush' + 'probid_unsent' (count/time/first items) on the device and retries with back-off; the flag is
// cleared ONLY by a pass that ran after the first pull with zero errors; after the first pull of every page load one
// pass runs (changed-only → sends only what isn't in the cloud); the warning is shown again after a reload.
var _PUSH_RETRY_STEPS = [2, 5, 10, 15];   // minutes; then every 15
var _pushRetryN = 0, _pushRetryTimer = null;
function _pushOutcome(errs, snapReady){
  try {
    if (errs && errs.length) {
      localStorage.setItem(_envKey('probid_pendingPush'), '1');
      var prev = null; try { prev = JSON.parse(localStorage.getItem(_envKey('probid_unsent')) || 'null'); } catch(_p){}
      localStorage.setItem(_envKey('probid_unsent'), JSON.stringify({ n: errs.length, since: (prev && prev.since) || new Date().toISOString(), last: new Date().toISOString(), items: errs.slice(0, 10) }));
      var mins = _PUSH_RETRY_STEPS[Math.min(_pushRetryN, _PUSH_RETRY_STEPS.length - 1)];
      _pushRetryN++;
      clearTimeout(_pushRetryTimer);
      _pushRetryTimer = setTimeout(function(){ _pushRetryTimer = null; _flushLocalChanges('retry'); }, mins * 60000);
    } else if (snapReady) {
      localStorage.removeItem(_envKey('probid_pendingPush'));
      localStorage.removeItem(_envKey('probid_unsent'));
      _pushRetryN = 0; clearTimeout(_pushRetryTimer); _pushRetryTimer = null;
    }
    // r433: rows the database refused are not retried; say so once, in the save-status line (until they change or go away)
    var _rfN = _refusedCount();
    if (_rfN && !(errs && errs.length)) {
      var _rfEl = document.getElementById('dash-last-updated');
      if (_rfEl) { _rfEl.textContent = '⚠ ' + _rfN + ' change(s) you’re not allowed to save — kept on this device only'; _rfEl.title = 'The database refused these (no permission). Ask the office if they should be saved.'; }
    }
  } catch(e){ console.warn('[Sync] pushOutcome', e && e.message); }
}
function _unsentNotice(){
  try {
    var u = JSON.parse(localStorage.getItem(_envKey('probid_unsent')) || 'null');
    if (!u || !u.n) return null;
    var el = document.getElementById('dash-last-updated');
    if (el) { el.textContent = '⚠ ' + u.n + ' item(s) not synced — kept locally, will retry'; el.title = (u.items || []).join('\n'); }
    if (typeof showToast === 'function') showToast(u.n + ' change(s) from earlier are not saved to the cloud yet — kept on this device, retrying now', 'warning', 6000);
    return u;
  } catch(e){ return null; }
}
var _firstPullPushDone = false;
function _afterFirstPull(){
  if (_firstPullPushDone) return;
  _firstPullPushDone = true;
  if (typeof _currentUser === 'undefined' || !_currentUser || _currentUser.role === 'field') return;   // same roles saveDB never pushes for
  if (_currentUser.role === 'helper_tech'){ setTimeout(function(){ try { _pushOwnCollections(); } catch(e){} }, 1500); return; }   // r535: anything kept on the phone goes now
  _unsentNotice();
  setTimeout(function(){ _flushLocalChanges('after-first-pull'); }, 1500);
}

function _flushLocalChanges(reason){
  try {
    if (typeof navigator!=='undefined' && navigator.onLine===false) return;
    if (typeof _sb==='undefined' || !_sb || typeof _currentUser==='undefined' || !_currentUser) return;
    if (typeof pushAllToCloud!=='function') return;
    console.log('[Sync] flushing local changes ('+(reason||'event')+')');
    pushAllToCloud();   // r348: the flag is cleared by _pushOutcome only after a clean pass — not here
  } catch(e){ console.warn('[Sync] flush failed', e&&e.message); }
}
var _reconnectPushTimer = null;
if (typeof window !== 'undefined'){
  window.addEventListener('online', function(){
    clearTimeout(_reconnectPushTimer);
    _reconnectPushTimer = setTimeout(function(){ _flushLocalChanges('reconnect'); }, 1500);
  });
}

function startAutoSync() {
  clearInterval(_autoSyncTimer);
  _autoSyncTimer = setInterval(function() {
    if (_currentUser && _sb) {
      // Never interrupt active work: skip this cycle if the user is typing or has an
      // unsaved quote in progress. It'll sync on the next tick when they're idle.
      var ae = document.activeElement;
      var editing = (ae && (/^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName) || ae.isContentEditable)) || (typeof _qqDirty !== 'undefined' && _qqDirty);
      if (editing) { console.log('[AutoSync] skipped — user is editing'); return; }
      console.log('[AutoSync] Running silent background sync');
      syncAllFromCloud(true);   // silent = non-blocking, no spinner
    } else {
      clearInterval(_autoSyncTimer);
    }
  }, AUTO_SYNC_INTERVAL);
}

function stopAutoSync() {
  clearInterval(_autoSyncTimer);
  _autoSyncTimer = null;
}

// ============================================================
// LIVE PERMISSION REFRESH
// Picks up a role / per-user-override / pay-visibility / active-status change made
// by an admin in another session and applies it to THIS open session without a
// reload. Polls the current user's profile row on a short interval, and also on
// tab focus for a near-instant update. Server-side RLS is still the hard floor;
// this just keeps the UI honest live.
// ============================================================
var _permRefreshTimer = null;
var _permSig = null;               // signature of the last-known role/overrides/pay/active
var _permRefreshListenersBound = false;
var PERM_REFRESH_INTERVAL = 30000; // 30s safety net (focus/visibility make it feel instant)

function _profileSig(p) {
  if (!p) return '';
  var role = (p.role === 'office') ? 'back_office' : (p.role || '');
  return [role, p.can_view_pay ? 1 : 0, (p.is_active === false) ? 0 : 1,
          JSON.stringify(p.perm_overrides || {})].join('|');
}

async function refreshCurrentUserPermissions() {
  // Never refresh while previewing someone else (View As), while signed out, or mid-edit.
  if (!_sb || !_currentUser || !_currentUser.id) return;
  if (typeof _viewAsActive !== 'undefined' && _viewAsActive) return;
  try {
    var res = await _sb.from('profiles').select('*').eq('id', _currentUser.id).single();
    if (res.error || !res.data) return;
    var p = res.data;
    if (p.role === 'office') p.role = 'back_office';   // same legacy alias as load
    var sig = _profileSig(p);
    if (_permSig === null) { _permSig = sig; return; } // first observation: baseline only
    if (sig === _permSig) return;                      // nothing changed
    _permSig = sig;

    // Deactivated mid-session → block access immediately.
    if (p.is_active === false) {
      _currentUser = null;
      clearInterval(_permRefreshTimer);
      if (typeof _showPendingApprovalScreen === 'function') _showPendingApprovalScreen(p.full_name || '');
      return;
    }

    // Apply the new role / overrides / pay flag live.
    _currentUser = p;
    if (typeof applyRolePermissions === 'function') applyRolePermissions(_currentUser.role);
    if (typeof enforceNavPermissions === 'function') enforceNavPermissions();
    if (typeof updateUserBadge === 'function') updateUserBadge(_currentUser);
    if (typeof loadUiPrefs === 'function') loadUiPrefs();

    // Re-render the page they're on so its controls reflect the new access. If they
    // lost access to the current page, bounce to the Dashboard.
    try {
      var active = document.querySelector('.page.active');
      var pid = active ? active.id.replace(/^page-/, '') : 'dash';
      if (typeof _canAccessPage === 'function' && !_canAccessPage(pid)) {
        if (typeof goPage === 'function') goPage('dash');
      } else if (typeof goPage === 'function') {
        goPage(pid);
      }
    } catch (e) {}

    if (typeof showToast === 'function') showToast('Your access level was updated','info',5000);
  } catch (e) { /* silent — retry next tick */ }
}

// Pull fresh cloud data when the user returns to the tab/window, so a change another
// user made (a checkout, a hand-off, a photo) shows WITHOUT a hard refresh. Debounced,
// and skipped while editing or with a modal open so it never yanks the view mid-action.
var _lastReturnSyncAt = 0;
function _syncDataOnReturn() {
  if (!_sb || !_currentUser) return;
  if (typeof _viewAsActive !== 'undefined' && _viewAsActive) return;
  var ae = document.activeElement;
  var editing = (ae && (/^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName) || ae.isContentEditable)) || (typeof _qqDirty !== 'undefined' && _qqDirty);
  if (editing) return;
  if (typeof _anyModalVisible==='function' ? _anyModalVisible() : document.querySelector('.modal-overlay')) return;
  var now = Date.now();
  if (now - _lastReturnSyncAt < 8000) return;
  // r362: never start a pull while one runs, and not again within 60 s of the last one finishing
  if (typeof _syncInFlight !== 'undefined' && _syncInFlight) return;
  if (typeof _lastSyncDoneAt !== 'undefined' && now - _lastSyncDoneAt < 60000) return;
  _lastReturnSyncAt = now;
  try { syncAllFromCloud(true); } catch(e){}
  try { if (typeof wtLoadNotifications==='function') wtLoadNotifications(); } catch(e){}
}

// r528 (Stories 2 + 3): a NEW alert means a record changed somewhere — download it. Before, the r57 download was dropped
// (not retried) whenever a window was open, a field had focus, or the last download was under 60 s ago, so the screen
// stayed old for up to 15 minutes. Now it waits its turn and runs; an open work order window redraws itself after
// (woRefreshOpenAfterSync), and typing in progress is never touched — that case just retries a little later.
var _alertSyncTimer = null;
function _syncForNewAlert(tries){
  tries = tries || 0;
  if (!_sb || !_currentUser) return;
  if (typeof _viewAsActive !== 'undefined' && _viewAsActive) return;
  clearTimeout(_alertSyncTimer);
  var ae = document.activeElement;
  var typing = (ae && (/^(INPUT|TEXTAREA)$/.test(ae.tagName) || ae.isContentEditable)) || (typeof _qqDirty !== 'undefined' && _qqDirty);
  var wait = 0, now = Date.now();
  if (typing) wait = 20000;
  else if (typeof _syncInFlight !== 'undefined' && _syncInFlight) { _syncAgain = true; return; }
  else if (typeof _lastSyncDoneAt !== 'undefined' && now - _lastSyncDoneAt < 60000) wait = 60000 - (now - _lastSyncDoneAt) + 500;
  if (wait) { if (tries < 30) _alertSyncTimer = setTimeout(function(){ _syncForNewAlert(tries + 1); }, wait); return; }
  try { syncAllFromCloud(true); } catch(e){}
}
window._syncForNewAlert = _syncForNewAlert;

// Keep the notification bell live app-wide (hand-offs, WO assignments, etc.) instead of
// only loading it once at login. Light poll; the focus/visibility handler above makes it
// feel instant when the user returns to the tab.
var _notifPollTimer = null;
// r530 (Story 3 re-run, measured on staging AND prod): the bell poll and the 15-minute auto-download were started only
// inside signIn() — i.e. after typing a password. Opening the app with the sign-in saved on the device (every reload,
// every app update, the installed app) never started them, so new alerts showed only when the person came back to the
// tab, and an open work order never refreshed. Now they start whenever the signed-in profile loads. Idempotent.
function _startLiveTimers(){
  try { if (!_notifPollTimer) startNotifPoll(); } catch(e){}
  try { if (typeof _autoSyncTimer === 'undefined' || !_autoSyncTimer) startAutoSync(); } catch(e){}
  // r531 (Joe 12/17 "make it work like it's supposed to"): the idle timer also starts on open — before, a window that
  // was opened with a saved sign-in and never touched had no idle timer (it started on the first click/key/scroll).
  // PIN lock vs sign-out is still decided inside startSessionTimeout (App Lock first). Staging: off (r527).
  try { if (!_sessionTimer) startSessionTimeout(); } catch(e){}
}
function startNotifPoll() {
  clearInterval(_notifPollTimer);
  _notifPollTimer = setInterval(function(){
    if (_currentUser && _sb) { try { if (typeof wtLoadNotifications==='function') wtLoadNotifications(); } catch(e){} }
    else clearInterval(_notifPollTimer);
  }, 15000);  // r272: tightened 45s→15s so a customer approval/change-request surfaces on the bell faster
}

function startPermRefresh() {
  clearInterval(_permRefreshTimer);
  _permSig = _profileSig(_currentUser);   // baseline from the just-loaded profile
  _permRefreshTimer = setInterval(function() {
    if (_currentUser && _sb) refreshCurrentUserPermissions();
    else clearInterval(_permRefreshTimer);
  }, PERM_REFRESH_INTERVAL);

  // Near-instant when the user returns to the tab (bind once).
  if (!_permRefreshListenersBound) {
    _permRefreshListenersBound = true;
    document.addEventListener('visibilitychange', function() {
      if (document.visibilityState === 'visible') { refreshCurrentUserPermissions(); _syncDataOnReturn(); }
    });
    window.addEventListener('focus', function() { refreshCurrentUserPermissions(); _syncDataOnReturn(); });
  }
}

// ---- INIT ----
// Start app
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}


// ============================================================
// VIEW AS — owner testing mode
// ============================================================

var _viewAsActive = false;
var _realUser = null;

// r619 (Joe 12/21): View As is REAL — it opens the chosen LOGIN in its own tab, where the database answers as that person
// (their rules, role, companies, own-only) and nothing can be saved. The old in-page View As borrowed the owner's sign-in
// and the team row (no personal settings), so it showed the owner's data — Joe found it showed far more than Eric sees.
async function initViewAsCard() {
  var card = document.getElementById('view-as-card');
  var sel  = document.getElementById('view-as-select');
  if (!card || !sel) return;
  var isOwner = _currentUser && _currentUser.role === 'owner' && !window.__PB_VIEW_AS;
  card.style.display = isOwner ? 'block' : 'none';
  if (!isOwner) return;
  var ppl = [];
  try { ppl = (typeof coLoadPeople === 'function') ? (await coLoadPeople(true)) || [] : []; } catch(e){}
  ppl = ppl.filter(function(p){ return p && p.id && p.id !== _currentUser.id; })
           .sort(function(a,b){ return String(a.full_name||'').localeCompare(String(b.full_name||'')); });
  sel.innerHTML = '<option value="">— Pick a person with a login —</option>' +
    ppl.map(function(p){ return '<option value="'+escHtml(p.id)+'">'+escHtml(p.full_name||p.id)+(p.role?' ('+escHtml(typeof getRoleLabel==='function'?getRoleLabel(p.role):p.role)+')':'')+'</option>'; }).join('');
}

function _viewAsUrl(loginId){
  var env = (typeof _probidEnvName === 'function') ? _probidEnvName() : '';
  return location.origin + location.pathname + '?' + (env ? 'env=' + encodeURIComponent(env) + '&' : '') + 'viewas=' + encodeURIComponent(loginId) + '#/dash';
}
function activateViewAs() {
  var sel = document.getElementById('view-as-select');
  if (!sel || !sel.value) { showToast('Pick a person first','error'); return; }
  var w = null;
  try { w = window.open(_viewAsUrl(sel.value), '_blank'); } catch(e){}
  if (!w) showToast('Your browser blocked the new tab — allow pop-ups for ProBid and try again.', 'error', 7000);
  else showToast('Opened in a new tab — close that tab to stop viewing.', 'info', 4000);
}
// r619: lock the client in a View As tab — no sign-out (it would sign the owner out of every tab), no server functions
// (they act on the owner's sign-in: email, texts), no file uploads. Reads go through as the viewed person.
function _viewAsLockClient(sb){
  try {
    if (sb.auth && sb.auth.signOut) sb.auth.signOut = function(){ try { showToast('This is a View As tab — close it to stop viewing.', 'info', 5000); } catch(e){} return Promise.resolve({ error: null }); };
    if (sb.functions && sb.functions.invoke) sb.functions.invoke = function(){ _viewAsWriteNote(); return Promise.resolve({ data: null, error: { message: 'View As is read-only' } }); };
    if (sb.storage && sb.storage.from) { var rawSt = sb.storage.from.bind(sb.storage); sb.storage.from = function(b){ var o = rawSt(b);
      ['upload','update','remove','move','copy'].forEach(function(m){ if (typeof o[m] === 'function') o[m] = function(){ _viewAsWriteNote(); return Promise.resolve({ data: null, error: { message: 'View As is read-only' } }); }; });
      return o; }; }
  } catch(e){}
}
// r619: the banner in a View As tab (shown once the viewed person is loaded).
function _viewAsBanner(){
  if (!window.__PB_VIEW_AS) return;
  var b = document.getElementById('view-as-banner'); if (!b) return;
  var n = document.getElementById('view-as-name'), r = document.getElementById('view-as-role');
  if (n) n.textContent = (_currentUser && _currentUser.full_name) || '';
  if (r) r.textContent = (_currentUser && (typeof getRoleLabel==='function' ? getRoleLabel(_currentUser.role) : _currentUser.role)) || '';
  b.style.display = 'flex';
  var sidebar = document.getElementById('sidebar'), main = document.getElementById('main-content');
  if (sidebar) sidebar.style.marginTop = '38px';
  if (main) main.style.marginTop = '38px';
  try { document.title = '👁 ' + ((_currentUser && _currentUser.full_name) || '') + ' — View As'; } catch(e){}
}

function deactivateViewAs() {
  if (window.__PB_VIEW_AS) {   // r619: a View As tab ends by closing it (it never changed anything)
    try { sessionStorage.removeItem('probid_viewas'); } catch(e){}
    try { window.close(); } catch(e){}
    setTimeout(function(){ try { showToast('Close this tab to stop viewing.', 'info', 5000); } catch(e){} }, 300);
    return;
  }
  if (!_realUser) return;
  _currentUser = _realUser;
  _realUser = null;
  _viewAsActive = false;

  // Hide banner
  var banner = document.getElementById('view-as-banner');
  if (banner) banner.style.display = 'none';

  // Restore margins
  var sidebar = document.getElementById('sidebar');
  var main    = document.getElementById('main-content');
  if (sidebar) sidebar.style.marginTop = '';
  if (main)    main.style.marginTop    = '';

  // Restore owner permissions
  applyRolePermissions(_currentUser.role);
  updateUserBadge(_currentUser);
  goPage('settings');
  showToast('Back to Owner view','success',2000);
}

