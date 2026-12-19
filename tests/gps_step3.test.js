// GPS step 3 (MAP-gps-honest-clock-2026-12-17): the server judges every punch (time_events.geo_result, written by a
// trigger); the office sees punches away from the site on Exceptions + Payroll and marks them reviewed (geoReviews);
// Block mode never dead-ends — "Ask the office" files a clockRequests item kind 'geo', the office approves it, and the
// person's phone records the punch at the asked time (once). Settings: location-off rule + weak-reading limit.
const fs = require('fs'), path = require('path');
const R = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const F = R('js/field.js'), W = R('js/worktracking.js'), P = R('js/payroll.js'), A = R('js/auth.js'), C = R('js/core.js'),
      AT = R('js/attention.js'), H = R('index.html'), PM = R('js/permissions.js'), SG = R('js/settingsave.js');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('  ✗ ' + m); } };

// ── 1. the gate: Block → refused + "Ask the office"; an approval is used once, at the asked time ──
let mk = null;
try {
  const a = F.indexOf('function geoDistanceFt('), b = F.indexOf('function showGeoAlert(');
  const c = F.indexOf('var GEO_ACTIONS'), d = F.indexOf('async function geoAskOffice(');
  if (a < 0 || b < 0 || c < 0 || d < 0) throw new Error('GPS step 3 gate not in field.js');
  mk = new Function('DB', 'siteById', '_findJobOrWO', '_currentUser', 'saveDB', 'showToast', 'localStorage', 'showGeoAlert', '_crList', '_crMine', 'window',
    'var GEO_RADIUS_FT = 500;\n' + F.slice(a, b) + F.slice(c, d) + '; return { geoCfg, checkGeofence, _geoGate, _geoReqUsable };');   // GPS step 5: the one default constant
} catch (e) { console.log('  (could not load: ' + e.message + ')'); }
const SITE = { lat: 35.70, lng: -79.80 };
function env(settings, reqs) {
  const store = {}, alerts = [], win = {};
  const ls = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } };
  const wo = { id: 'w1', siteLat: SITE.lat, siteLng: SITE.lng };
  const me = { full_name: 'Test Tech' };
  const g = mk({ settings: settings || {}, workOrders: [wo] }, () => null, id => (id === 'w1' ? wo : null), me, () => {}, () => {}, ls,
    m => alerts.push(m), () => (reqs || []), r => r.techName === 'Test Tech', win);
  return { g, alerts, win, store };
}
if (mk) {
  const FAR = [35.72, -79.80];   // ≈7,300 ft from the site
  let e = env({ geoMode: 'flag' });
  ok(e.g._geoGate('arrive', e.g.checkGeofence(FAR[0], FAR[1], 'w1'), FAR[0], FAR[1], 10, 'w1').go === true, 'Flag mode: far away still clocks (flagged)');
  ok(e.g.geoCfg().noLocation === 'allow' && e.g.geoCfg().weakM === 150, 'defaults: location off = allow, weak reading above 150 m');
  e = env({ geoMode: 'block' });
  let r = e.g._geoGate('arrive', e.g.checkGeofence(FAR[0], FAR[1], 'w1'), FAR[0], FAR[1], 10, 'w1');
  ok(r.go === false && /Ask the office/.test(e.alerts.join(' ')) && e.win._geoBlockCtx && e.win._geoBlockCtx.action === 'arrive', 'Block: refused with an "Ask the office" button (not a dead end)');
  ok(e.win._geoBlockCtx.distanceFt > 7000 && e.win._geoBlockCtx.jobId === 'w1', 'the ask carries the distance and the job');
  r = e.g._geoGate('arrive', e.g.checkGeofence(SITE.lat, SITE.lng, 'w1'), SITE.lat, SITE.lng, 10, 'w1');
  ok(r.go === true && r.at === null, 'Block: at the site → clocks normally');
  // location off: allowed by default, refused when the company says so
  e = env({ geoMode: 'block' });
  ok(e.g._geoGate('arrive', e.g.checkGeofence(null, null, 'w1'), null, null, null, 'w1').go === true, 'location off + "allow" → clocks (the server flags it)');
  e = env({ geoMode: 'block', geoNoLocation: 'refuse' });
  r = e.g._geoGate('leave', e.g.checkGeofence(null, null, 'w1'), null, null, null, 'w1');
  ok(r.go === false && e.win._geoBlockCtx.why === 'no_location' && /location is turned off/.test(e.alerts.join(' ')), 'location off + "refuse" → refused, ask the office');
  // an approval from the office: used once, at the asked time, with the note
  const at = new Date(Date.now() - 20 * 60000).toISOString();
  const req = { id: 'cr-1', kind: 'geo', status: 'approved', techName: 'Test Tech', action: 'arrive', woId: 'w1', at: at, decidedAt: new Date().toISOString(), decidedBy: 'Test Office' };
  e = env({ geoMode: 'block' }, [req]);
  r = e.g._geoGate('arrive', e.g.checkGeofence(FAR[0], FAR[1], 'w1'), FAR[0], FAR[1], 10, 'w1');
  ok(r.go === true && r.at && r.at.toISOString() === at && r.note === 'Approved outside geofence by Test Office', 'approved → recorded at the asked time with "Approved outside geofence by <office>"');
  r = e.g._geoGate('arrive', e.g.checkGeofence(FAR[0], FAR[1], 'w1'), FAR[0], FAR[1], 10, 'w1');
  ok(r.go === false, 'an approval is used once');
  e = env({ geoMode: 'block' }, [Object.assign({}, req, { action: 'leave' })]);
  ok(e.g._geoGate('arrive', e.g.checkGeofence(FAR[0], FAR[1], 'w1'), FAR[0], FAR[1], 10, 'w1').go === false, 'an approval for another action does not unlock this one');
  e = env({ geoMode: 'block' }, [Object.assign({}, req, { decidedAt: new Date(Date.now() - 5 * 3600e3).toISOString() })]);
  ok(!e.g._geoReqUsable(e.g && req && Object.assign({}, req, { decidedAt: new Date(Date.now() - 5 * 3600e3).toISOString() })), 'an approval older than 4 hours has expired');
  e = env({ geoMode: 'block' }, [Object.assign({}, req, { status: 'pending' })]);
  ok(e.g._geoGate('arrive', e.g.checkGeofence(FAR[0], FAR[1], 'w1'), FAR[0], FAR[1], 10, 'w1').go === false, 'a pending request does not unlock the punch');
} else { fail++; }

// ── 2. every location-checked punch goes through the gate ──
['doArriveOnSite', 'doLeaveOnSite', 'doReturnToOffice'].forEach(fn => {
  const body = F.slice(F.indexOf('async function ' + fn + '('), F.indexOf('async function ' + fn + '(') + 2500);
  ok(/_geoGate\('(arrive|leave|return)'/.test(body) && /_gate\.at\|\|new Date\(\)/.test(body), fn + ' uses the gate (and the approved time)');
});
ok(/_geoGate\('start'/.test(F.slice(F.indexOf('async function doStartDay('), F.indexOf('async function doStartDay(') + 3000)), 'Start Day away from the office uses the gate');
ok(!/Clock-in blocked\. Move closer and try again/.test(F), 'the old dead-end message is gone');

// ── 3. the request + approve path reuse "Forgot to clock?" ──
ok(/geo:'Clock away from the job site'/.test(F), 'clockRequests kind geo has its label (bells use kindLabel)');
ok(/if \(r\.kind==='geo'\) return _geoReqApprove\(r\)/.test(F), 'office Approve on a geo request → its own confirm, then the normal decision');
ok(/_geoReqApprove[\s\S]{0,900}_crSetDecision\(r, 'approved'/.test(F), 'approval goes through _crSetDecision (sent at once, bell to the person)');
ok(/geoReqRecord\(/.test(F) && /Record it \(/.test(F), 'the person gets "Record it" on the Time Clock card after approval');

// ── 4. office sees judged punches: Exceptions row + reviewed + Payroll note + dashboard ──
let fl = null;
try {
  const a = F.indexOf('var GEO_FLAG_LABEL'), b = F.indexOf('async function geoMarkReviewed(');
  if (a < 0 || b < 0) throw new Error('GPS step 3 flags not in field.js');
    fl = new Function('DB', 'window', 'coDayOf', '_crNameL', '_crISO', F.slice(a, b) + '; return { geoOpenFlags, geoFlagText };');
} catch (e) { console.log('  (could not load flags: ' + e.message + ')'); }
if (fl) {
  const win = { _geoFlags: [
    { id: 'e1', user_name: 'Test Tech', event_type: 'clock_in', job_name: 'WO-1', timestamp: '2026-12-15T14:00:00Z', geo_result: 'outside', geo_distance_ft: 1240, geo_radius_ft: 500, geo_point: 'wo' },
    { id: 'e2', user_name: 'Test Tech', event_type: 'clock_out', timestamp: '2026-12-16T21:00:00Z', geo_result: 'weak', accuracy: 900 },
    { id: 'e3', user_name: 'Other', event_type: 'clock_in', timestamp: '2026-12-15T14:00:00Z', geo_result: 'outside', geo_distance_ft: 9000 },
    { id: 'e4', user_name: 'Test Tech', event_type: 'clock_in', timestamp: '2026-12-15T15:00:00Z', geo_result: 'in_range' } ] };
  const day = ts => ts.slice(0, 10), nl = n => String(n || '').toLowerCase();
  let DB = { geoReviews: [], workDays: [] };
  let g = fl(DB, win, day, nl, d => d.toISOString().slice(0, 10));
  ok(g.geoOpenFlags('Test Tech', '2026-12-14', '2026-12-20').length === 2, 'per person, in range ignored');
  ok(g.geoFlagText(win._geoFlags[0]) === 'Clocked in 1,240 ft from WO-1 (500 ft allowed)', 'row text: "Clocked in 1,240 ft from WO-1"');
  DB = { geoReviews: [{ eventId: 'e1' }], workDays: [] };
  g = fl(DB, win, day, nl, d => d.toISOString().slice(0, 10));
  ok(g.geoOpenFlags('Test Tech', '2026-12-14', '2026-12-20').length === 1, 'a reviewed punch drops off');
  DB = { geoReviews: [], workDays: [{ techName: 'Test Tech', date: '2026-12-16', approved: true }] };
  g = fl(DB, win, day, nl, d => d.toISOString().slice(0, 10));
  ok(g.geoOpenFlags('Test Tech', '2026-12-14', '2026-12-20').length === 1, 'approving the day clears it too (like a forgotten clock-out)');
} else { fail++; }
ok(/kind:'geo', name:ev\.user_name/.test(F) && /x\.kind==='geo'/.test(F) && /geoMarkReviewed\(/.test(F) && /google\.com\/maps\/search/.test(F), 'Exceptions: a row per judged punch, map link, ✓ Reviewed');
ok(/from\('time_events'\)\.select\([^)]*geo_result[^)]*\)\s*\.in\('geo_result',\['outside','weak','no_location'\]\)/.test(F), 'office reads the server judgement (not the phone\'s)');
ok(/geoOpenFlags\(r\.name, p\.startStr, p\.endStr\)/.test(P) && /outside the job site/.test(P), 'Payroll: "N punches outside the job site" for the period');
ok(/geo:0/.test(AT) && /grp\('geo'/.test(AT), 'dashboard "Needs your attention" counts punches away from the site');
ok(/_BLOB_KEYS = \[[^\]]*'geoReviews'/.test(A) && /_COLLECTION_KEYS = \[[^\]]*'geoReviews'/.test(A) && /DB\.geoReviews/.test(C), 'geoReviews syncs like the other shared lists');

// ── 5. the tech's own day log shows "⚠ outside" (also after a reload, from the server's judgement) ──
ok(/⚠ outside the job site/.test(F), 'day log marker reads "⚠ outside the job site"');
ok(/  function _geoEvFlag\(e\)\{ return !!\(e && \(e\.geo_result==='outside'/.test(W) && /flagged:_geoEvFlag\(e\)/.test(W), 'a restored day keeps the marker (geo_result)');
ok(/select\('event_type,timestamp,job_id,job_name,session_id,note,geo_result'\)/.test(W) && /\/geo_result\/\.test\(evRes\.error\.message/.test(W), 'restore asks for geo_result, and still restores if the database lacks it');

// ── 6. settings ──
ok(/id="s-geo-noloc"/.test(H) && /id="s-geo-weak"/.test(H), 'Settings: location-off rule + weak-reading limit');
ok(/geoNoLocation:noloc/.test(PM) && /geoWeakM:weak/.test(PM) && /'s-geo-noloc','s-geo-weak'/.test(SG), 'saved with Field Operations');

console.log((fail ? '✗' : '✓') + ' gps_step3: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
