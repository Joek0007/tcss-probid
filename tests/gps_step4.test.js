// GPS step 4 (MAP-gps-honest-clock-2026-12-17): (1) an approved "Ask the office" is used ONCE on any device — the phone
// marks it used on the server before recording the punch and refuses when another phone already did (the database lets
// only the person who asked set usedAt/usedPunchId, once); (2) site-only clock per person — "Clock in at <job>" /
// "Clock out", GPS-checked against the job, pay = time on site; (3) the hotel base gets a map point, kept per person on
// their phone (not company settings), and out-of-town Start Day / Arrived back are measured against it (phone + server).
const fs = require('fs'), path = require('path');
const R = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const F = R('js/field.js'), W = R('js/worktracking.js'), P = R('js/payroll.js'), Q = R('js/quotes.js'), H = R('index.html'),
      PM = R('js/permissions.js'), SG = R('js/settingsave.js');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('  ✗ ' + m); } };
const slice = (src, a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i + 1); if (i < 0 || j < 0) throw new Error('not found: ' + a); return src.slice(i, j); };

(async function main(){
// ── 1. an approval is used once across devices ──────────────────────────────────────────────────────────────────
let mk = null;
try {
  mk = new Function('DB', 'siteById', '_findJobOrWO', '_currentUser', 'saveDB', 'showToast', 'localStorage', 'showGeoAlert', '_crList', '_crMine', 'window', '_sb', '_crEsc',
    'var GEO_RADIUS_FT = 500;\n' + slice(F, 'function geoDistanceFt(', 'function showGeoAlert(') + slice(F, 'var GEO_ACTIONS', 'async function geoAskOffice(') +   // GPS step 5: the one default constant
    '; return { geoCfg, checkGeofence, _geoGate, _geoReqUsable, _geoClaim: typeof _geoClaim==="function"?_geoClaim:null, _geoGateClaimed: typeof _geoGateClaimed==="function"?_geoGateClaimed:null };');
} catch (e) { console.log('  (could not load the gate: ' + e.message + ')'); }
// a fake server holding one clockRequests row, applying the gps4 rule (first usedAt wins; only the asker, approved, geo)
function server(row){
  const srv = { row: JSON.parse(JSON.stringify(row)), down: false, asker: 'Test Tech' };
  srv.sb = { from(){ const q = { _op: 'select', _patch: null,
      select(){ return q; }, eq(){ return q; }, update(p){ q._op = 'update'; q._patch = p; return q; },
      maybeSingle(){ return q._run(); }, then(res, rej){ return q._run().then(res, rej); },
      async _run(){
        if (srv.down) throw new Error('Failed to fetch');
        if (q._op === 'update'){
          const o = srv.row, n = Object.assign({}, q._patch.data);
          const changed = n.usedAt !== o.usedAt || n.usedPunchId !== o.usedPunchId;
          if (changed && (o.usedAt || !(o.techName === srv.asker && o.kind === 'geo' && o.status === 'approved' && n.usedAt && n.usedPunchId))) {
            n.usedAt = o.usedAt; n.usedPunchId = o.usedPunchId; if (n.usedAt === undefined) delete n.usedAt; if (n.usedPunchId === undefined) delete n.usedPunchId;
          }
          srv.row = n; return { data: [{ data: JSON.parse(JSON.stringify(n)) }], error: null };
        }
        return { data: { data: JSON.parse(JSON.stringify(srv.row)) }, error: null };
      } }; return q; } };
  return srv;
}
function device(srv, reqs){
  const store = {}, alerts = [], win = {}, toasts = [];
  const ls = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } };
  const wo = { id: 'w1', siteLat: 35.70, siteLng: -79.80 };
  const DB = { settings: { geoMode: 'block' }, workOrders: [wo], clockRequests: reqs };
  const g = mk(DB, () => null, id => (id === 'w1' ? wo : null), { full_name: 'Test Tech' }, () => {}, m => toasts.push(m), ls,
    m => alerts.push(m), () => DB.clockRequests.filter(r => r.status !== 'cancelled'), r => r.techName === 'Test Tech', win, srv ? srv.sb : undefined, x => String(x));
  return { g, alerts, toasts, DB };
}
if (mk) {
  const FAR = [35.72, -79.80];
  const at = new Date(Date.now() - 20 * 60000).toISOString();
  const req = { id: 'cr-1', kind: 'geo', status: 'approved', techName: 'Test Tech', action: 'arrive', woId: 'w1', at: at, decidedAt: new Date().toISOString(), decidedBy: 'Test Office' };
  const srv = server(req);
  const A = device(srv, [Object.assign({}, req)]), B = device(srv, [Object.assign({}, req)]);
  ok(typeof A.g._geoGateClaimed === 'function' && typeof A.g._geoClaim === 'function', 'the gate has a server check (_geoGateClaimed / _geoClaim)');
  if (A.g._geoGateClaimed) {
    let gA = A.g._geoGate('arrive', A.g.checkGeofence(FAR[0], FAR[1], 'w1'), FAR[0], FAR[1], 10, 'w1');
    ok(gA.go === true && gA.claim && gA.claim.id === 'cr-1', 'phone A: the gate finds the approval and hands it to the server check');
    gA = await A.g._geoGateClaimed(gA);
    ok(gA.go === true && gA.at && gA.at.toISOString() === at, 'phone A: server marks it used → the punch is recorded at the asked time');
    ok(srv.row.usedAt && srv.row.usedPunchId, 'the server copy now holds usedAt + usedPunchId');
    let gB = B.g._geoGate('arrive', B.g.checkGeofence(FAR[0], FAR[1], 'w1'), FAR[0], FAR[1], 10, 'w1');
    ok(gB.go === true, 'phone B (its own copy, never told) still finds the approval on the phone…');
    gB = await B.g._geoGateClaimed(gB);
    ok(gB.go === false && /already used/.test(B.alerts.join(' ')), '…but the server says it was used → refused ("already used … ask the office again")');
    ok(!B.g._geoReqUsable(Object.assign({}, req, { usedAt: '2026-12-18T10:00:00Z' })), 'a downloaded copy with usedAt is no longer usable (no "Record it" button)');
    // no signal: the punch is not blocked; the mark is kept on the phone for the next save
    const srv2 = server(req); srv2.down = true;
    const C = device(srv2, [Object.assign({}, req, { id: 'cr-2' })]);
    srv2.row.id = 'cr-2';
    let gC = await C.g._geoGateClaimed(C.g._geoGate('arrive', C.g.checkGeofence(FAR[0], FAR[1], 'w1'), FAR[0], FAR[1], 10, 'w1'));
    ok(gC.go === true && C.DB.clockRequests[0].usedAt && C.DB.clockRequests[0].usedPunchId, 'no signal: recorded, and the used mark waits on the phone for the next save');
    // the office changed it (denied after approving) → refused
    const srv3 = server(Object.assign({}, req, { id: 'cr-3', status: 'denied' }));
    const D = device(srv3, [Object.assign({}, req, { id: 'cr-3' })]);
    const gD = await D.g._geoGateClaimed(D.g._geoGate('arrive', D.g.checkGeofence(FAR[0], FAR[1], 'w1'), FAR[0], FAR[1], 10, 'w1'));
    ok(gD.go === false && /changed that request/.test(D.alerts.join(' ')), 'the office changed the request on the server → refused');
    // at the site: nothing to claim
    const gE = await A.g._geoGateClaimed(A.g._geoGate('arrive', A.g.checkGeofence(35.70, -79.80, 'w1'), 35.70, -79.80, 10, 'w1'));
    ok(gE.go === true && !gE.claim, 'at the site: no approval needed, nothing claimed');
  } else fail += 9;
} else fail += 10;
['doArriveOnSite', 'doLeaveOnSite', 'doReturnToOffice', 'doStartDay', 'doSiteClockIn', 'doSiteClockOut'].forEach(fn => {
  const i = F.indexOf('async function ' + fn + '('), body = i < 0 ? '' : F.slice(i, F.indexOf('\nasync function ', i + 10) > 0 ? F.indexOf('\nasync function ', i + 10) : i + 4000);
  ok(/await _geoGateClaimed\(_gate\)/.test(body), fn + ': an approval is checked with the server before the punch');
});
const SQL = (() => { try { return fs.readFileSync('/home/claude/out/gps4-geo-approval-once.sql', 'utf8'); } catch (e) { return null; } })();
if (SQL !== null) {
  ok(/^-- RUN ON: BOTH/.test(SQL) && /run AFTER gps1-job-site-location\.sql and gps3-punch-judgement\.sql/.test(SQL), 'gps4 SQL: RUN ON BOTH, after gps1 + gps3');
  ok(/CREATE OR REPLACE FUNCTION public\.fn_collections_guard\(\)/.test(SQL) && /r453: only Edit Time Corrections decides/.test(SQL), 'gps4 SQL: the guard is the current r453 function + step 4');
  ok(/nullif\(old\.data->>'usedAt',''\) is not null/.test(SQL) && /old\.data->>'kind' = 'geo' and old\.data->>'status' = 'approved'/.test(SQL), 'gps4 SQL: used once, only on an approved geo request');
  ok(/new\.data - 'usedAt' - 'usedPunchId'/.test(SQL), 'gps4 SQL: a new request can\'t arrive already "used"');
}

// ── 2. site-only clock ─────────────────────────────────────────────────────────────────────────────────────────
let cs = null;
try { cs = new Function('DB', '_currentUser', slice(F, 'function clockStartFor(', 'function _geoNum(') + '; return { clockStartFor, _clockSiteOnly };'); }
catch (e) { console.log('  (could not load clockStartFor: ' + e.message + ')'); }
if (cs) {
  let g = cs({ settings: {} }, { full_name: 'Temp Tech' });
  ok(g.clockStartFor('Temp Tech') === 'base' && !g._clockSiteOnly(), 'default: pay starts at home base (as before)');
  g = cs({ settings: { clockStartDefault: 'site' } }, { full_name: 'Temp Tech' });
  ok(g.clockStartFor('Temp Tech') === 'site' && g._clockSiteOnly(), 'company default "job site only" applies to everyone not set');
  g = cs({ settings: { clockStartDefault: 'site', payroll: { clockStart: { 'Dawn H': 'base', 'temp tech': 'site' } } } }, { full_name: 'Dawn H' });
  ok(g.clockStartFor('Dawn H') === 'base' && g.clockStartFor('Temp Tech') === 'site' && !g._clockSiteOnly(), 'per person overrides the default (name match ignores case)');
} else fail += 3;
ok(/'<button class="clock-btn clock-in" id="btn-site-clock-in" onclick="doSiteClockIn\(\)"/.test(F) && /Clock in at '\+escHtml/.test(F), 'site-only Time Clock: job cards + "Clock in at <job>" (no Start Day)');
ok(/if \(_clockSiteOnly\(\)\)\{[\s\S]{0,1500}\} else\s*\n\s*btnGrid\.innerHTML=_tsBanner\+'<button class="clock-btn clock-in" onclick="doStartDay\(\)"/.test(F), 'others keep "Start Day at Base"');
ok(/status==='onsite' && _clockSiteOnly\(\)\)\{[\s\S]{0,900}doBreakStart[\s\S]{0,200}doLunchStart[\s\S]{0,300}doSiteClockOut\(\)/.test(F), 'on site: Break, Lunch, Clock out (no "Leave site / where are you headed")');
const sci = F.slice(F.indexOf('async function doSiteClockIn('), F.indexOf('async function doSiteClockOut('));
ok(/checkGeofence\(lat,lng,jobId\)/.test(sci) && /_geoGate\('arrive'/.test(sci) && /logTimeEvent\('clock_in'/.test(sci), 'Clock in: checked against that job, Off/Flag/Block, a clock_in punch');
ok(/homebaseStart=null/.test(sci) && /travelOutStart=null/.test(sci) && /onsiteStart=now/.test(sci) && /session_upsert/.test(sci), 'Clock in: no base, no travel — the day starts on site, with a clock session');
const sco = F.slice(F.indexOf('async function doSiteClockOut('), F.indexOf('// PHASE 4 — ARRIVE BACK / END DAY'));
ok(/_geoGate\('leave'/.test(sco) && /_doArriveBackActual\(\{ siteOut:/.test(sco) && /checkFieldLogBeforeClockOut/.test(sco), 'Clock out: checked against the job, field-log check, then the normal end of day');
ok(/var _site = \(opts && typeof opts==='object' && opts\.siteOut\)/.test(F) && /_site \? function\(cb\)\{ cb\(_site\.lat, _site\.lng, _site\.acc\); \}/.test(F), 'end of day reuses the clock-out location (no second GPS read)');
// pay = time on site (the normal day math)
try {
  const i = F.indexOf('function _computeClockDayTotals('), j = F.indexOf('\n}', i) + 2;
  const tot = new Function(F.slice(i, j) + '; return _computeClockDayTotals;')();
  const t0 = new Date('2026-12-18T08:10:00'), t1 = new Date('2026-12-18T16:40:00');
  const r = tot({ dayStart: t0, homebaseStart: null, onsiteStart: t0, travelOutStart: null, travelOutMins: 0, travelBackMins: 0, lunchMins: 30, breakMins: 10 }, t1);
  ok(r.totalPaidMins === 480 && r.onsiteMins === 480 && r.officeMins === 0 && r.travelMins === 0, 'site-only day 8:10a–4:40p, 30 min lunch → 8h paid, all on site, no office/travel');
} catch (e) { fail++; console.log('  ✗ day totals: ' + e.message); }
// a reload rebuilds a site-only day; a 2nd job later is its own shift
try {
  const a = W.indexOf('function _reconstructClockState(events){'), b = W.indexOf("if (typeof module !== 'undefined'", a);
  const rebuild = new Function('payrollCfg', W.slice(a, b) + '; return _reconstructClockState;')(() => ({ timeZone: '' }));
  const T = h => '2026-12-18T' + h + ':00';
  let s = rebuild([{ event_type: 'clock_in', timestamp: T('08:10'), job_id: 'w1', job_name: 'WO-1', session_id: 's1' },
                   { event_type: 'lunch_start', timestamp: T('12:00') }, { event_type: 'lunch_end', timestamp: T('12:30') }]);
  ok(s.status === 'onsite' && s.dayStart === new Date(T('08:10')).getTime() && s.sessionId === 's1' && s.lunchMins === 30, 'reload mid-day: on site at WO-1, day started at the clock-in, lunch kept');
  s = rebuild([{ event_type: 'clock_in', timestamp: T('07:00'), job_id: 'w1', job_name: 'WO-1', session_id: 's1' },
               { event_type: 'lunch_start', timestamp: T('09:00') }, { event_type: 'lunch_end', timestamp: T('09:30') },
               { event_type: 'day_end', timestamp: T('10:00') },
               { event_type: 'clock_in', timestamp: T('13:00'), job_id: 'w2', job_name: 'WO-2', session_id: 's2' }]);
  ok(s.status === 'onsite' && s.jobId === 'w2' && s.dayStart === new Date(T('13:00')).getTime() && s.lunchMins === 0 && s.sessionId === 's2' && s.todayEvents.length === 1,
     'second job the same day: a new shift from its own clock-in (the first shift\'s lunch and punches don\'t carry over)');
  s = rebuild([{ event_type: 'day_start', timestamp: T('07:00') }, { event_type: 'travel_start', timestamp: T('07:30'), job_id: 'w1', session_id: 's1' },
               { event_type: 'clock_in', timestamp: T('08:00'), job_id: 'w1' }]);
  ok(s.status === 'onsite' && s.dayStart === new Date(T('07:30')).getTime() && s.travelOutMins === 30, 'home-base day unchanged (travel then clock in)');
} catch (e) { fail += 3; console.log('  ✗ rebuild: ' + e.message); }
ok(/if \(typeof _clockSiteOnly==='function' && _clockSiteOnly\(\)\) return;/.test(W), 'no morning "Start Day?" prompt for site-only people');
ok(/if \(r\.action==='arrive'\) return doSiteClockIn\(r\.woId\);/.test(F), 'an office approval for a site-only person records through Clock in / Clock out');
// settings
ok(/id="s-clock-start"/.test(H) && /'s-clock-start'/.test(SG) && /clockStartDefault:cst \?/.test(PM) && /sv\('s-clock-start'/.test(W), 'company default in Settings → Field Operations (saved with Save Settings, shown again on load)');
ok(/id="m-tm-clockstart"/.test(H) && /_tmSaveClockStart\(data\.name\)/.test(Q) && /pay\.clockStart=map/.test(Q) && /'m-tm-clockstart'\]\.forEach/.test(Q), 'per person in Team → Edit (blank = company default), stored with payroll.clockStart');
ok(/clockStart: \{\},/.test(P) && /clockStart: c\.clockStart,/.test(P), 'a Time & Payroll save keeps the per-person choices');

// ── 3. hotel base point ───────────────────────────────────────────────────────────────────────────────────────────
ok(!/\{\s*currentHotel\s*:/.test(F) && !/DB\.settings\.currentHotel\s*=/.test(F) && !/settings\.currentHotel;/.test(F) && /hotelSet\(/.test(F), 'the hotel is no longer written into the COMPANY settings (shared with everyone, refused for techs)');
let ht = null;
try {
  ht = new Function('DB', '_currentUser', '_clockState', 'localStorage',
    slice(F, 'function _geoNum(', 'function jobSiteAnchor(') + slice(F, 'function _hotelKey(', 'function _hotelRenderStatus(') +
    slice(F, 'function logTimeEvent(', '// PHASE 0') +
    '; return { hotelGet, hotelSet, hotelPoint, clockBasePoint, _hotelAddrParts, logTimeEvent, _clockEventBase };');
} catch (e) { console.log('  (could not load hotel: ' + e.message + ')'); }
if (ht) {
  const store = {}, ls = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } };
  const st = { outOfTown: false, jobId: 'office', jobName: 'Office', sessionId: 's1' };
  const sent = [];
  const env = (user, settings) => {
    const f = new Function('DB', '_currentUser', '_clockState', 'localStorage', '_clockNewId', '_clockSubmit', 'clockStartFor',
      slice(F, 'function _geoNum(', 'function jobSiteAnchor(') + slice(F, 'function _hotelKey(', 'function _hotelRenderStatus(') +
      slice(F, 'function logTimeEvent(', '// PHASE 0') +
      '; return { hotelGet, hotelSet, hotelPoint, clockBasePoint, _hotelAddrParts, logTimeEvent };');
    return f({ settings: settings || { officeGpsLat: 35.662188, officeGpsLng: -79.821938 } }, user, st, ls, () => 'id1', op => { sent.push(op.row); return Promise.resolve(true); },
      n => ((settings && settings.payroll && settings.payroll.clockStart && settings.payroll.clockStart[n]) || 'base'));
  };
  let e1 = env({ id: 'u1', full_name: 'Test Tech' });
  e1.hotelSet({ addr: 'Hampton Inn, Wilmington, NC 28405', lat: 34.2, lng: -77.9, src: 'pin', acc: 12 });
  const e2 = env({ id: 'u2', full_name: 'Other Tech' });
  ok(e1.hotelGet() && e1.hotelGet().lat === 34.2 && e2.hotelGet() === null, 'kept per person on the phone (another person signed in on the same phone doesn\'t get it)');
  ok(e1.clockBasePoint().kind === 'office', 'not out of town → the base is the office');
  st.outOfTown = true;
  const bp = e1.clockBasePoint();
  ok(bp.kind === 'hotel' && bp.lat === 34.2 && bp.lng === -77.9, 'out of town with a hotel point → Start Day is measured against the hotel');
  e1.logTimeEvent('day_start', 34.2001, -77.9001, 8);
  e1.logTimeEvent('clock_in', 34.3, -77.9, 8);
  e1.logTimeEvent('day_end', 34.2001, -77.9001, 8);
  ok(sent[0].base_kind === 'hotel' && sent[0].base_lat === 34.2 && sent[0].base_lng === -77.9 && /Hampton Inn/.test(sent[0].base_addr), 'Start Day punch carries the hotel point to the server');
  ok(!('base_kind' in sent[1]), 'a job punch carries no base (judged against the job as before)');
  ok(sent[2].base_kind === 'hotel', '"Arrived back — End Day" carries the hotel point too');
  e1.hotelSet({ addr: 'Somewhere', lat: null, lng: null });
  const bp2 = e1.clockBasePoint();
  ok(bp2.kind === 'hotel' && bp2.lat === null, 'out of town, hotel not pinned yet → not measured against the office');
  e1.logTimeEvent('day_start', 34.2, -77.9, 8);
  ok(sent[3].base_kind === 'hotel' && !('base_lat' in sent[3]), '…and the server is told "hotel, no point" (records no_point, not "away from the office")');
  st.outOfTown = false;
  e1.logTimeEvent('day_start', 35.6622, -79.8219, 8);
  ok(!('base_kind' in sent[4]), 'back home: Start Day is the office as before (no base sent)');
  const e3 = env({ id: 'u3', full_name: 'Temp Tech' }, { payroll: { clockStart: { 'Temp Tech': 'site' } } });
  e3.logTimeEvent('day_end', 35.70, -79.80, 8);
  ok(sent[5].base_kind === 'site_only', 'site-only clock-out (day_end) tells the server to judge it against the job');
  const p = e1._hotelAddrParts('1200 Market St, Wilmington, NC 28401');
  ok(p && p.street === '1200 Market St' && p.city === 'Wilmington' && p.state === 'NC' && p.zip === '28401', 'hotel address split for the lookup: street / city / state / zip');
  ok(e1._hotelAddrParts('Hampton Inn') === null, 'a name alone → no lookup (use "I\'m at the hotel")');
} else fail += 12;
ok(/function hotelUseMyLocation\(\)/.test(F) && /a > 100\)\{ showToast\('Location too rough/.test(F) && /onclick="hotelUseMyLocation\(\)"/.test(H), '"I\'m at the hotel — use my location" (±100 m or better)');
ok(/geocodeAddress\(parts\)/.test(F) && /src:'address'/.test(F), 'or the point is looked up from the hotel address (server geocode function)');
ok(/var _hp = \(typeof hotelPoint==='function'\) \? hotelPoint\(\) : null;/.test(F), 'the "back at base" nudge uses the hotel point while out of town');
ok(/var baseAnchor = \(typeof clockBasePoint==='function'\) \? clockBasePoint\(\)/.test(W), 'the morning prompt uses the hotel point while out of town');
ok(/_geoGate\('start', \{ reason:'office_out', distanceFt:dist, radiusFt:_gc\.radiusFt, base:officeAnchor\.kind \}, lat, lng, acc, officeAnchor\.kind==='hotel'\?'hotel':'office'\)/.test(F), 'Start Day away from the hotel in Block mode → refused + "Ask the office" (labelled Hotel)');
ok(/ev\.geo_point==='hotel' \? 'their hotel point/.test(F), 'office Exceptions say "their hotel point (set on their own phone)"');
if (SQL !== null) {
  ok(/add column if not exists base_kind text/.test(SQL) && /base_kind in \('hotel','site_only'\)/.test(SQL) && /geo_point in \('wo','site','office','hotel'\)/.test(SQL), 'gps4 SQL: base_kind / base_lat / base_lng / base_addr on time_events; geo_point may be hotel');
  ok(/and new\.base_kind = 'hotel' then[\s\S]{0,700}p_src := 'hotel'/.test(SQL) && /coalesce\(new\.base_kind,''\) <> 'site_only'/.test(SQL), 'gps4 SQL: server judges out-of-town punches against the hotel point, site-only clock-out against the job');
}

// ── 4. Joe 12/18: the office SEES each new hotel point (server flag geo_new_base → Exceptions row + Reviewed + dashboard) ──
const AT = R('js/attention.js');
let fl = null;
try { fl = new Function('DB', 'window', 'coDayOf', '_crNameL', '_crISO', slice(F, 'var GEO_FLAG_LABEL', 'async function geoMarkReviewed(') + '; return { geoOpenFlags, geoFlagText, geoFlagLabel: typeof geoFlagLabel==="function"?geoFlagLabel:null };'); }
catch (e) { console.log('  (could not load flags: ' + e.message + ')'); }
if (fl) {
  const win = { _geoFlags: [
    { id: 'h1', user_name: 'Test Tech', event_type: 'day_start', timestamp: '2026-12-15T12:00:00Z', geo_result: 'in_range', geo_point: 'hotel', geo_new_base: true, base_addr: 'Hampton Inn, Wilmington, NC', base_lat: 34.2, base_lng: -77.9 },
    { id: 'h2', user_name: 'Test Tech', event_type: 'day_start', timestamp: '2026-12-16T12:00:00Z', geo_result: 'in_range', geo_point: 'hotel', geo_new_base: false } ] };
  const nl = n => String(n || '').toLowerCase();
  let g = fl({ geoReviews: [], workDays: [] }, win, ts => ts.slice(0, 10), nl, d => d.toISOString().slice(0, 10));
  const open = g.geoOpenFlags(null, '2026-12-14', '2026-12-20');
  ok(open.length === 1 && open[0].id === 'h1', 'a new hotel point shows for the office even though the punch was in range; the same point again does not');
  ok(g.geoFlagLabel && g.geoFlagLabel(win._geoFlags[0]) === 'New hotel point', 'chip: "New hotel point"');
  ok(g.geoFlagText(win._geoFlags[0]) === 'New hotel point — Test Tech · Hampton Inn, Wilmington, NC', 'row: "New hotel point — <tech> · <address>"');
  ok(g.geoFlagText(Object.assign({}, win._geoFlags[0], { base_addr: '' })) === 'New hotel point — Test Tech · no address given', '…or "no address given"');
  g = fl({ geoReviews: [{ eventId: 'h1' }], workDays: [] }, win, ts => ts.slice(0, 10), nl, d => d.toISOString().slice(0, 10));
  ok(g.geoOpenFlags(null, '2026-12-14', '2026-12-20').length === 0, 'Reviewed clears it (same mark as the step-3 rows)');
} else fail += 5;
ok(/\.eq\('geo_new_base', true\)/.test(F) && /base_lat,base_lng,base_addr/.test(F), 'the office reads the server\'s new-hotel flag (a separate read — an older database still shows the step-3 rows)');
ok(/_geoMapLink\(_ev\.base_lat,_ev\.base_lng,'the hotel point'\)/.test(F) && /geoMarkReviewed\(/.test(F), 'Exceptions row: map link to the hotel point + ✓ Reviewed');
ok(/x\.kind === 'geo' && x\.ev && x\.ev\.geo_new_base\) \{ n\.geohotel\+\+/.test(AT) && /grp\('geohotel'/.test(AT), 'dashboard "Needs your attention" counts new hotel points');
if (SQL !== null) {
  ok(/add column if not exists geo_new_base boolean/.test(SQL) && /new\.geo_new_base := null;/.test(SQL), 'gps4 SQL: geo_new_base on time_events, never taken from the phone');
  ok(/new\.geo_new_base := not exists \([\s\S]{0,400}t\.user_id = new\.user_id[\s\S]{0,200}t\.base_kind = 'hotel'[\s\S]{0,300}<= v_def\)/.test(SQL) && /t\.id is distinct from new\.id/.test(SQL),
     'gps4 SQL: the server marks a hotel point that person never used (nothing of theirs within the company distance)');
}

console.log((fail ? '✗' : '✓') + ' gps_step4: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
})();
