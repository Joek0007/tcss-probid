// r500 — the same person can't ask for the same days twice (app refuses, database refuses), and a sent request shows on the Time Clock page at once.
const fs = require('fs');
const root = __dirname + '/../';
const wt = fs.readFileSync(root + 'js/worktracking.js', 'utf8');
const field = fs.readFileSync(root + 'js/field.js', 'utf8');
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
function slice(src, name){ var i = src.indexOf('function ' + name + '('); if (i < 0) return ''; var j = src.indexOf('{', i), d = 0;
  for (; j < src.length; j++){ if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; } return src.slice(i, j + 1); }
console.log('── r500 time off: no repeat requests, shown at once ──');

var els = {}, toasts = [], rendered = 0;
global.document = { getElementById: function(id){ return els[id] || (els[id] = { value:'', innerHTML:'' }); } };
global.showToast = function(m, t){ toasts.push(t + ':' + m); };
global.saveDB = function(){}; global.closeModal = function(){}; global.getTodayISO = function(){ return '2026-12-16'; };
global.renderTimeOffTab = function(){}; global.renderFieldTimeOffList = function(){ rendered++; };
global.hasPermission = function(){ return true; };
global._currentUser = { full_name:'Dawn Brown', id:'u1' };
global.DB = { team:[{ name:'Dawn Brown' }], timeOffRequests:[ { id:'tor-1', techName:'Dawn Brown', startDate:'2026-12-28', endDate:'2026-12-29', status:'approved' } ] };
eval(slice(wt, '_torOverlaps')); eval(slice(wt, '_torSpan')); eval(slice(wt, 'submitTimeOffRequest'));
function form(o){ els = {}; Object.keys(o).forEach(function(k){ els[k] = { value:o[k] }; }); }

form({ 'toff-name':'Dawn Brown', 'toff-type':'vacation', 'toff-start':'2026-12-29', 'toff-end':'2026-12-30', 'toff-hours':'' });
submitTimeOffRequest();
ok('overlapping an approved request → refused, nothing saved', DB.timeOffRequests.length === 1 && /already has an approved request \(2026-12-28 – 2026-12-29\)/.test(toasts.slice(-1)[0]));
DB.timeOffRequests.push({ id:'tor-2', techName:'Dawn Brown', startDate:'2027-01-05', endDate:'2027-01-05', status:'pending' });
form({ 'toff-name':'Dawn Brown', 'toff-type':'pto', 'toff-start':'2027-01-05', 'toff-end':'2027-01-05', 'toff-hours':'4' });
submitTimeOffRequest();
ok('same days as a pending request → refused too', DB.timeOffRequests.length === 2 && /a pending request/.test(toasts.slice(-1)[0]));
DB.timeOffRequests.push({ id:'tor-3', techName:'Dawn Brown', startDate:'2027-02-01', endDate:'2027-02-01', status:'denied' });
form({ 'toff-name':'Dawn Brown', 'toff-type':'vacation', 'toff-start':'2027-02-01', 'toff-end':'2027-02-01', 'toff-hours':'' });
try { submitTimeOffRequest(); } catch(e){}
ok('days of a denied request can be asked for again', DB.timeOffRequests.length === 4 && DB.timeOffRequests[3].status === 'pending');
ok('the Time Clock list is redrawn the moment a request is sent', rendered === 1);

// Time Clock list: newest first, pending shown
eval(slice(field, 'renderFieldTimeOffList'));
global.escHtml = function(s){ return String(s); };
els = {};
renderFieldTimeOffList();
var h = els['field-timeoff-status'].innerHTML;
ok('pending request shows as ⏳ Pending', /2027-02-01<\/span><span[^>]*>⏳ Pending/.test(h));
ok('newest request listed first', h.indexOf('2027-02-01') < h.indexOf('2026-12-28'));
ok('page render uses the same list function', /try\{ renderFieldTimeOffList\(\); \}catch\(e\)\{\}/.test(field));
ok('a database refusal takes the request back off the device', /already asked\/i\.test\(r\.error\.message/.test(wt) && /filter\(function\(x\)\{ return x\.id!==_newTor\.id; \}\)/.test(wt));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
