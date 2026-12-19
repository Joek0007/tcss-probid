// r502 — forgotten clock-outs are asked about (never paid overnight), manual time can't overlap clocked time,
// a renumbered record is announced, and the evening "still clocked in" alert has its rule + setting.
const fs = require('fs');
const root = __dirname + '/../';
const field = fs.readFileSync(root + 'js/field.js', 'utf8');
const wt = fs.readFileSync(root + 'js/worktracking.js', 'utf8');
const auth = fs.readFileSync(root + 'js/auth.js', 'utf8');
const pay = fs.readFileSync(root + 'js/payroll.js', 'utf8');
const nr = fs.readFileSync(root + 'js/notifrules.js', 'utf8');
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
function slice(src, name){ var i = src.indexOf('function ' + name + '('); if (i < 0) return ''; var j = src.indexOf('{', i), d = 0;
  for (; j < src.length; j++){ if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; } return src.slice(i, j + 1); }
console.log('── r502 forgotten clock-outs, no overlapping time, renumbered records ──');

// --- manual time overlap (same rule as the database trigger)
global.DB = { timeEntries: [
  { id:'c1', techName:'Dawn Brown', date:'2026-12-04', startTime:'08:11', endTime:'08:13', isManual:false, isPaid:true, entryType:'work' },
  { id:'z0', techName:'Dawn Brown', date:'2026-12-04', startTime:'07:00', endTime:'07:00', isManual:false, isPaid:true, entryType:'work' },
  { id:'l1', techName:'Lisa', date:'2026-12-04', startTime:'12:00', endTime:'12:30', isManual:true, isPaid:false, entryType:'lunch' },
  { id:'o1', techName:'Lisa', date:'2026-12-04', startTime:'13:00', endTime:'', isManual:false, isPaid:true, entryType:'office' }
] };
eval(slice(field, '_teOverlap').replace(/^function _teOverlap/, 'global._teOverlap = function'));
ok('Dawn 12/04: 8:00–8:45 by hand over her 8:11–8:13 clock line → overlap found', !!_teOverlap('dawn brown ', '2026-12-04', '08:00', '08:45', ''));
ok('a zero-length line ("started by mistake") does not count', !_teOverlap('Dawn Brown', '2026-12-04', '06:30', '07:30', ''));
ok('back-to-back time (ends when the other starts) is fine', !_teOverlap('Dawn Brown', '2026-12-04', '08:13', '09:00', ''));
ok('lunch lines never block', !_teOverlap('Lisa', '2026-12-04', '12:00', '12:30', ''));
ok('an open clock line counts until now', !!_teOverlap('Lisa', '2026-12-04', '15:00', '16:00', ''));
ok('editing an entry does not collide with itself', !_teOverlap('Dawn Brown', '2026-12-04', '08:11', '08:13', 'c1'));
ok('saveManualTimeEntry refuses paid overlaps before saving', /if \(isPaid && typeof _teOverlap==='function'\)/.test(field) && /can\\'t be counted twice/.test(slice(field, 'saveManualTimeEntry')));

// --- forgotten clock-out
var fo = slice(field, '_forgotOpenDay');
global._localDateStr = function(d){ return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); };
global._currentUser = { id:'u1', full_name:'Lisa' };
eval(fo.replace(/^function _forgotOpenDay/, 'global._forgotOpenDay = function'));
var y = new Date(); y.setDate(y.getDate() - 1); y.setHours(15, 29, 0, 0);
global._clockState = { status:'at_homebase', dayStart:y };
ok('a clock still running from yesterday is caught', !!_forgotOpenDay());
global._clockState = { status:'onsite', dayStart:new Date(Date.now() - 15*3600e3) };
ok('a clock running more than 14 hours is caught', !!_forgotOpenDay());
global._clockState = { status:'onsite', dayStart:new Date(Date.now() - 2*3600e3) };
var _sameDay = new Date(Date.now() - 2*3600e3).getDate() === new Date().getDate();
ok('a normal day in progress is left alone', !_sameDay || !_forgotOpenDay());
global._clockState = { status:'out', dayStart:y };
ok('nothing to ask when clocked out', !_forgotOpenDay());
var ab = slice(field, '_doArriveBackActual');
ok('End Day can end at a given time (no GPS for a past moment)', /var now = opts \? new Date\(opts\.endAt\) : (\(_site && _site\.at\) \? new Date\(_site\.at\) : )?new Date\(\);/.test(ab) && /function\(cb\)\{ cb\(null,null,null\); \}/.test(ab));
ok('the day_end punch carries the given time + a note', /logTimeEvent\('day_end',lat,lng,acc, opts \? \('Forgot to clock out — time given by '/.test(ab) && /now\.toISOString\(\)\);/.test(ab));
ok('the day record is marked forgotOut for the office', /forgotOut:\s+\(opts && opts\.forgot\) \? opts\.forgot : undefined/.test(ab));
ok('the day line belongs to the day the clock started', /return 'te-clock-'\+tid\+'-'\+_clockDayDate\(\);/.test(field));
ok('the answer must be after the last punch and not in the future', /It has to be after your last punch/.test(field) && /That time hasn\\'t happened yet/.test(field));
ok('"I\'m still working" snoozes it (real overnight work)', /endAt === 'still'\)\{ _forgotSnoozeUntil = Date\.now\(\)\+2\*3600e3/.test(field));
ok('asked after a restore and when the app comes back to the front', /_forgotClockOutCheck\(\); \}catch\(e\)\{\} \}, 800\)/.test(wt) && /visibilitychange/.test(field));
ok('restore looks back 4 days when no session is open', /if \(!sess\)\{ var _lb=now\.getTime\(\)-4\*86400e3;/.test(wt));
ok('forgot_out is sent only when present and read back', /\.\.\.\(wd\.forgotOut \? \{ forgot_out: wd\.forgotOut \} : \{\}\)/.test(field) && /forgotOut: w\.forgot_out\|\|undefined/.test(auth));
ok('Exceptions lists a forgotten day once until it is approved', /kind:'forgot'/.test(field) && /_foSeen\[k\]/.test(field));
ok('Clock a Teammate refuses (no "anyway") when they are on their own clock', !/Clock in anyway/.test(field) && /ask them to End Day on their phone first/.test(field));

// --- evening alert: setting + rule + bell routing
ok('setting "Still clocked in alert" (default 7:00 PM, blank = off)', /stillClockedIn: '19:00'/.test(pay) && /id="mts-still"/.test(pay) && /return \/\^\\d\{1,2\}:\\d\{2\}\$\/\.test\(x\) \? x : ''/.test(pay));
ok('rule "Still clocked in → the person" seeded (v16)', /module:'clockout', event:'date'/.test(nr) && /notifDefaultsSeededV\)>=(1[6-9]|[2-9]\d)/.test(nr));
ok('the bell opens the Time Clock', /clockout: \{ page:'field'/.test(wt));

// --- renumber message
eval(slice(auth, '_r502NumSnap').replace(/^function _r502NumSnap/, 'global._r502NumSnap = function'));
eval(slice(auth, '_r502NumDiff').replace(/^function _r502NumDiff/, 'global._r502NumDiff = function'));
var toasts = []; global.showToast = function(m){ toasts.push(m); };
global.DB = { workOrders:[{ id:'w1', woNumber:'WO-904540' }], invoices:[{ id:'i1', num:'INV-13022' }], purchaseOrders:[] };
var before = _r502NumSnap();
DB.workOrders[0].woNumber = 'WO-904541';
var msgs = _r502NumDiff(before);
ok('a work order that came back with a new number is announced', msgs.length === 1 && /WO-904540 is now WO-904541/.test(toasts[0]));
ok('nothing announced when nothing changed', _r502NumDiff(_r502NumSnap()).length === 0);
ok('runs around every sync', /var _numsBefore = \(typeof _r502NumSnap==='function'\) \? _r502NumSnap\(\) : null;/.test(auth));

const attn = fs.readFileSync(root + 'js/attention.js', 'utf8');
ok('r503: the offline wrapper passes the given time through (live check found it dropped)', /logTimeEvent = async function\(type,lat,lng,acc,note,atIso\)/.test(wt) && /return _origLogTimeEvent\(type,lat,lng,acc,note,atIso\);/.test(wt));   // r514: the old second queue is gone — every punch goes through field.js (which keeps atIso)
ok('an open Time Off tab redraws after a download (a denied request stopped showing Pending)', /_to && _to\.classList\.contains\('active'\) && typeof renderTimeOffTab === 'function'\) renderTimeOffTab\(\)/.test(attn));
ok('…but not while a window is open on top of it', /var _busy = !!document\.querySelector\('\.modal-overlay\.open, #forgot-out-modal'\)/.test(attn));
var sqlPath = root + 'migrations/r502-finish-clock-and-numbers.sql';
if (fs.existsSync(sqlPath)) {
  var sql = fs.readFileSync(sqlPath, 'utf8');
  ok('SQL: renumber a brand-new record, never refuse', /'number_reassigned'/.test(sql) && /if there then return NEW; end if;/.test(sql));
  ok('SQL: manual overlap refused 42501, crew close allowed', /errcode = '42501'/.test(sql) && /if coalesce\(OLD\.end_time,''\) = '' then return NEW; end if;/.test(sql));
  ok('SQL: unique numbers as the backstop', (sql.match(/create unique index if not exists uq_/g) || []).length === 3);
} else console.log('  (SQL file not in this copy — database checks skipped)');

console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
