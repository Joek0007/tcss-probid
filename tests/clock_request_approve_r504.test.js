// r504 — approving a "forgot to clock" request is one real step: it never stops half-way, waits for the server, and
// a refusal leaves the request waiting (Joe 12/16: three approvals "done" that never saved).
const fs = require('fs');
const field = fs.readFileSync(__dirname + '/../js/field.js', 'utf8');
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
function slice(src, name){ var i = src.indexOf('function ' + name + '('); if (i < 0) return ''; var j = src.indexOf('{', i), d = 0;
  for (; j < src.length; j++){ if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; } return src.slice(i, j + 1); }
function load(name){ var src = slice(field, name); var async = field.indexOf('async function ' + name + '(') >= 0;
  eval((async ? 'global.' + name + ' = async function' : 'global.' + name + ' = function') + src.slice(src.indexOf('('))); }
console.log('── r504 clock request approval is one real step ──');

var toasts = [], upserts = [], updates = [], confirms = [], dialog = null, serverErr = null;
global.showToast = function(m, t){ toasts.push((t||'') + ':' + m); };
global.showConfirm = async function(m){ confirms.push(m); return true; };
global._crApproveDialog = async function(r, s, e, note){ dialog = { s:s, e:e, note:note }; return (s && e) ? { start:s, end:e } : { start:s, end:'08:30' }; };
global._crNameL = function(n){ return String(n||'').trim().toLowerCase(); };
global._isClockEntry = function(e){ return e.isManual === false; };
global._crCanDecide = function(){ return true; };
global._crMine = function(){ return false; };
global._dayEditBlockMsg = function(){ return ''; };
global._tcFmt12 = function(h){ return h; };
global._currentUser = { full_name:'Joe Kucinski', role:'owner' };
global.saveDB = function(){}; global.renderClockExceptions = function(){}; global.loadTimesheets = function(){};
global.auditTimeEntry = function(){}; global._rebuildDaySummary = function(){};
global._timeEntryToRow = function(e){ return { id:e.id, start_time:e.startTime, end_time:e.endTime }; };
global._sb = { from: function(t){ return {
  upsert: function(row){ upserts.push(row); return { select: async function(){ return { error: serverErr }; } }; },
  update: function(row){ var q = { eq: function(){ return q; }, select: async function(){ updates.push(row); return { error:null }; } }; return q; }
}; } };
['_crClockStart','clockReqApprove','_crAddEntryAndApprove','_crSetDecision'].forEach(load);
function req(id, o){ return Object.assign({ id:id, techName:'Dawn Brown', date:'2026-12-10', kind:'in', start:'07:30', end:'', reason:'forgot', status:'pending' }, o||{}); }

(async function(){
  // A: clock already starts at 7:30 → one tap, nothing added
  global.DB = { timeEntries:[{ id:'c', techName:'Dawn Brown', date:'2026-12-10', startTime:'07:30', endTime:'16:00', isManual:false }], clockRequests:[req('a')] };
  await clockReqApprove('a');
  ok('already clocked from 7:30 → approved with one tap, no extra time', DB.clockRequests[0].status === 'approved' && upserts.length === 0 && updates.length === 1);
  // B: clocked in at 8:05 → fills 7:30–8:05, server first, then approved
  global.DB = { timeEntries:[{ id:'c', techName:'Dawn Brown', date:'2026-12-10', startTime:'08:05', endTime:'16:00', isManual:false }], clockRequests:[req('b')] };
  dialog = null; upserts = []; updates = [];
  await clockReqApprove('b');
  ok('clocked in later → the window shows 7:30 to their clock-in (8:05)', dialog && dialog.s === '07:30' && dialog.e === '08:05');
  ok('the time is saved on the server, then the request is approved', upserts.length === 1 && upserts[0].end_time === '08:05' && DB.clockRequests[0].status === 'approved' && updates.length === 1);
  ok('the entry is on the timesheet with who approved it', DB.timeEntries.some(function(e){ return e.isManual && /approved by Joe Kucinski/.test(e.notes); }));
  // C: never clocked in → end asked for; a server refusal leaves the request waiting
  global.DB = { timeEntries:[], clockRequests:[req('c', { techName:'Lisa Lammonds' })] };
  dialog = null; upserts = []; updates = []; serverErr = { message:'refused' };
  await clockReqApprove('c');
  ok('no clock that day → the window asks for the end time', dialog && dialog.e === '');
  ok('server refuses → request still pending, nothing added here', DB.clockRequests[0].status === 'pending' && DB.timeEntries.length === 0 && /Not approved/.test(toasts.slice(-1)[0]));
  serverErr = null;
  // D: cancel the window → still waiting, and said so
  global._crApproveDialog = async function(){ return null; };
  global.DB = { timeEntries:[], clockRequests:[req('d')] };
  await clockReqApprove('d');
  ok('closing the window says it is NOT approved', DB.clockRequests[0].status === 'pending' && /Not approved — the request is still waiting/.test(toasts.slice(-1)[0]));
  ok('deny is sent at once too', /await _crSetDecision\(r, 'denied', null\);/.test(field));
  ok('a same-day "forgot to clock in" offers to start the clock from that time', /doStartDay\(null, _at\)/.test(field) && /async function doStartDay\(afterJob, startAt\)/.test(field));
  ok('the day_start punch carries the given start time', /logTimeEvent\('day_start', lat, lng, acc, startAt \? \('Forgot to clock in — start time given by '/.test(field));
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  if (fail) process.exit(1);
})();
