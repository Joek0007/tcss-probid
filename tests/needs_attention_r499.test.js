// r499 — "Needs your attention" list, time-off duplicates + badge, the old browser-side "not clocked in" alert retired.
const fs = require('fs');
const root = __dirname + '/../';
const wt = fs.readFileSync(root + 'js/worktracking.js', 'utf8');
const core = fs.readFileSync(root + 'js/core.js', 'utf8');
const nr = fs.readFileSync(root + 'js/notifrules.js', 'utf8');
const html = fs.readFileSync(root + 'index.html', 'utf8');
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
function slice(src, name){ var i = src.indexOf('function ' + name + '('); if (i < 0) return ''; var j = src.indexOf('{', i), d = 0;
  for (; j < src.length; j++){ if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; } return src.slice(i, j + 1); }
console.log('── r499 needs your attention / time off / not clocked in ──');

// --- time-off overlap rule ---
global.DB = { timeOffRequests: [
  { id:'a', techName:'Dawn Brown', startDate:'2026-12-28', endDate:'2026-12-29', status:'approved' },
  { id:'b', techName:'dawn brown ', startDate:'2026-12-28', endDate:'2026-12-29', status:'pending' },
  { id:'c', techName:'Dawn Brown', startDate:'2027-01-05', endDate:'2027-01-05', status:'approved' },
  { id:'d', techName:'Lisa Lammonds', startDate:'2026-12-28', endDate:'2026-12-28', status:'approved' },
  { id:'e', techName:'Dawn Brown', startDate:'2026-12-29', endDate:'2026-12-29', status:'denied' } ] };
eval(slice(wt, '_torOverlaps')); eval(slice(wt, '_torSpan'));
ok('pending duplicate finds the approved request for the same days (name case/space-insensitive)', _torOverlaps(DB.timeOffRequests[1], ['approved']).map(x=>x.id).join() === 'a');
ok('other people, other dates and denied requests never count', _torOverlaps({ id:'x', techName:'Dawn Brown', startDate:'2026-12-29', endDate:'2026-12-29' }, ['approved','pending']).map(x=>x.id).sort().join() === 'a,b');
ok('a request never overlaps itself', _torOverlaps(DB.timeOffRequests[0], ['approved']).length === 0);
ok('message names the dates', /approved request \(2026-12-28 – 2026-12-29\)/.test(_torSpan(DB.timeOffRequests[0])));

// --- approve guard comes before any day records are written ---
var rs = slice(wt, 'resolveTimeOff');
ok('approving asks when the same days are already approved', rs.indexOf("_torOverlaps(r, ['approved'])") > 0 && rs.indexOf("_torOverlaps(r, ['approved'])") < rs.indexOf("wd-toff-'+r.id+'-'+x.date"));
ok('"Deny as duplicate" turns the approval into a denial with a reason', /status='denied'; r\.denyReason='Duplicate/.test(rs));
// --- submit warns on duplicates (in-app dialog, never a native one) ---
var sub = slice(wt, 'submitTimeOffRequest');
ok('submit checks pending + approved requests for the same days', /_torOverlaps\(\{ id:'', techName:name/.test(sub) && /\['pending','approved'\]/.test(sub));
ok('a repeat is refused with a message (r500 — no "send anyway"), never a native dialog', /_dupT\.length\) \{[\s\S]{0,260}showToast\([\s\S]{0,200}return;/.test(sub) && !/Send anyway/.test(sub) && !/[^.\w]confirm\(/.test(sub));

// --- badge ---
var els = {}; global.document = { getElementById: function(id){ return els[id] || (els[id] = { innerHTML:'' }); } };
global.hasPermission = function(k){ return k === 'leave.approve'; };
eval(slice(wt, '_torRenderBadge'));
_torRenderBadge();
ok('Time Off tab shows the pending count (1) for an approver', />1</.test(els['ts-tor-badge'].innerHTML));
global.hasPermission = function(){ return false; }; _torRenderBadge();
ok('no badge for someone who cannot approve', els['ts-tor-badge'].innerHTML === '');
ok('badge span is on the Time Off tab', /switchTsTab\('time-off'\)">🏖 Time Off<span id="ts-tor-badge"><\/span>/.test(html));

// --- bell taps ---
ok('timeoff bell → Timesheets → Time Off', /timeoff:\s*\{ page:'timesheet',\s*opener:F\('torOpenFromNotif'\)/.test(wt) && /function torOpenFromNotif\(id\)\{ try\{ switchTsTab\('time-off'\)/.test(wt));
ok('clocklate bell → Dashboard', /clocklate: \{ page:'dash'/.test(wt));

// --- old browser-side alert retired ---
var chk = slice(core, '_checkClockInAnomalies');
ok('_checkClockInAnomalies returns before doing anything', /^function _checkClockInAnomalies\(\) \{\s*(\/\/[^\n]*\n\s*)*return;/.test(chk));
ok('its Settings drawer section is gone', core.indexOf("'Clock-in anomaly alerts'") < 0 && core.indexOf('sd-fi-notif-enabled') < 0);
ok('its Settings → Notifications boxes are gone', html.indexOf('ms-notif-clockin-enabled') < 0);

// --- engine rules ---
ok('two default rules (time off → leave.approve, not clocked in → time.viewall), bell only', /module:'clocklate', event:'date'[\s\S]{0,260}id:'time\.viewall'[^\n]*ch:\{ bell:1 \}/.test(nr) && /module:'timeoff', event:'created'[\s\S]{0,260}id:'leave\.approve'[^\n]*ch:\{ bell:1 \}/.test(nr));
ok('seeded once more (v15) so existing companies get them', /notifDefaultsSeededV\)>=(1[5-9]|[2-9]\d)\)/.test(nr) && /notifDefaultsSeededV = (1[5-9]|[2-9]\d);/.test(nr));
ok('both modules on the Notification Rules screen', /key:'clocklate'/.test(nr) && /key:'timeoff'/.test(nr));

// --- the list ---
const A = require(root + 'js/attention.js');
global.document = { getElementById: function(id){ return els[id] || (els[id] = { style:{}, innerHTML:'', querySelectorAll:function(){ return []; } }); } };
global.hasPermission = function(){ return true; };
global.getTodayISO = function(){ return '2026-12-16'; };
global.qaWaitingItems = function(){ return { approve:[{ q:{ id:'q1', num:'Q-1', cn:'ACME', ia:{ requestedName:'Eric' } } }], returned:[], ready:[] }; };
global.clockExceptionsList = function(){ return [ { kind:'request', name:'Lisa', date:'2026-12-15', req:{ reason:'phone died' } }, { kind:'missing', name:'Dawn', date:'2026-12-15' }, { kind:'missing', name:'Lisa', date:'2026-12-14' } ]; };
global._torOverlaps = _torOverlaps;
global.DB = { timeOffRequests: [ { id:'p1', techName:'Lisa Lammonds', type:'vacation', startDate:'2026-12-31', endDate:'2026-12-31', status:'pending' } ] };
var g = A.attnItems();
var keys = g.map(x => x.src.key).join();
ok('sources: quotes, time off, clock exceptions (not-clocked-in waits for the server)', keys === 'quotes,timeoff,clockexc');
ok('time off line names the person and dates', g[1].items[0].title === 'Lisa Lammonds' && /Vacation · Thu, Dec 31/.test(g[1].items[0].sub));
ok('clock exceptions: each request listed, missing days grouped', g[2].items.length === 2 && /Forgot-to-clock request/.test(g[2].items[0].sub) && /^2 days with no clock-in/.test(g[2].items[1].title));
global.hasPermission = function(k){ return k !== 'leave.approve' && k !== 'time.correct' && k !== 'time.viewall'; };
ok('someone without the permissions sees only their quotes', A.attnItems().map(x => x.src.key).join() === 'quotes');
A.attnRegister({ key:'zz', title:'New type', visible:function(){ return true; }, items:function(){ return [{ title:'x', open:function(){} }]; } });
ok('a new approval type plugs in with one attnRegister call', A.attnItems().some(x => x.src.key === 'zz'));
ok('attention.js is loaded by the app', /<script src="js\/attention\.js\?v=r\d+"><\/script>/.test(html));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
