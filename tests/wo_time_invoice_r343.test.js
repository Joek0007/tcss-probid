// r343 — Dawn 2026-12-04 (prod r339), WO-904526 (Blue Flint):
//   • a manual time entry (07:14–09:10, 1.93 h, linked by wo_id only) showed on the Labor tab as "⏱ ACTIVE" under
//     "Unknown Date", its ✕ did nothing, and Create Invoice skipped it (matched jobId only) → INV-13014/13016 billed $101.65;
//   • Create Invoice → Cancel still created a second invoice (INV-13014, -13015, -13016 on one WO);
//   • the invoice never showed which work order it bills (INV-13013).
const fs = require('fs');
const wo = fs.readFileSync(__dirname + '/../js/workorders.js', 'utf8');
const q = fs.readFileSync(__dirname + '/../js/quotes.js', 'utf8');
const field = fs.readFileSync(__dirname + '/../js/field.js', 'utf8');
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
console.log('── r343 WO time entries, invoice create/cancel, WO # on invoice ──');
function grab(src, name){ const i = src.indexOf('function ' + name + '('); let d = 0, j = src.indexOf('{', i); for (; j < src.length; j++){ if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; } return src.slice(i, j + 1); }
global.dateStr = d => d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
eval('global._woTimeEntries=' + grab(wo, '_woTimeEntries').replace(/^function \w+/, 'function'));

const W = 'wo-1796389680210';
global.DB = { team: [], timeEntries: [
  // the three real prod rows (as the app maps them)
  { id:'te-1796389763900-ghy', techName:'Dawn Brown', date:'2026-12-04', entryType:'work', startTime:'07:14', endTime:'09:10', totalHours:1.93, isManual:true, woId:W, jobId:null },
  { id:'te-clock-…-s1', techName:'Dawn Brown', date:'2026-12-04', entryType:'work', startTime:'08:11', endTime:'08:13', totalHours:0.02, isManual:false, clockIn:'2026-12-04T13:11:40.075Z', clockOut:'2026-12-04T13:13:13.964Z', jobId:W, woId:W },
  { id:'te-clock-…', techName:'Dawn Brown', date:'2026-12-04', entryType:'work', startTime:'08:11', endTime:'08:11', totalHours:0, isManual:false, clockIn:'2026-12-04T13:11:32.445Z', clockOut:'2026-12-04T13:11:40.075Z', jobId:W, woId:W },
  // things that must NOT count
  { id:'del', techName:'Dawn Brown', date:'2026-12-04', totalHours:5, isManual:true, woId:W, deleted:true },
  { id:'lunch', techName:'Dawn Brown', date:'2026-12-04', entryType:'lunch', totalHours:0.5, isManual:true, woId:W },
  { id:'running', techName:'Tech', clockIn:new Date(Date.now()-3600000).toISOString(), jobId:W },
  { id:'other', techName:'X', totalHours:9, woId:'wo-other' } ] };
const rows = _woTimeEntries(W);
const man = rows.find(r => r.id === 'te-1796389763900-ghy');
ok('manual entry linked by woId only is found', !!man);
ok('manual entry is MANUAL, not "⏱ ACTIVE", and keeps its date (not "Unknown Date")', man.kind === 'manual' && !man.isActive && man.date === '2026-12-04' && man.startTime === '07:14');
ok('manual entry is billable at 1.93 h', man.billable && man.hours === 1.93);
const billable = rows.filter(r => r.billable).reduce((s, r) => s + r.hours, 0);
ok('billable total = 1.93 + 0.02 + 0 = 1.95 h (deleted, lunch, running clock and other WOs excluded)', Math.abs(billable - 1.95) < 1e-9);
ok('a running clock is shown as active but never billed', rows.find(r => r.id === 'running').isActive && !rows.find(r => r.id === 'running').billable);

// wiring: one rule everywhere
const inv = grab(wo, 'createWOInvoice'), tab = grab(wo, 'renderWOLaborTab'), team = grab(wo, 'renderAssignedTechs');
ok('Create Invoice bills from the shared rule (no jobId-only filter left)', /_woTimeEntries\(woId\)\.filter\(function\(e\)\{ return e\.billable; \}\)/.test(inv) && !/filter\(function\(t\)\{return t\.jobId===woId\|\|t\.job_id===woId;\}\)/.test(inv));
ok('Labor tab and Team panel use the same rule', /_woTimeEntries\(woId\)/.test(tab) && /_woTimeEntries\(woId\)/.test(team));
ok('Labor tab groups by the entry date and shows manual start/end times', /var d = e\.date \|\|/.test(tab) && /if \(!timeIn && e\.startTime\) timeIn = _hm\(e\.startTime\)/.test(tab));
ok('time-entry lines get Edit (time-entry window: permission + audit + real delete), not the dead ✕', /e\._te[\s\S]{0,400}openEditTimeEntry\(/.test(tab));
ok('deleting / saving a time entry redraws the open WO Labor tab + Team', /_woCurrentId===_eWo\) \{\s*switchWOTab\('labor'\); if \(typeof renderAssignedTechs==='function'\) renderAssignedTechs\(_eWo\)/.test(field) && /switchWOTab\('labor'\);\s*if \(typeof renderAssignedTechs==='function'\) renderAssignedTechs\(woId\)/.test(field));

// create / cancel
ok('existing live invoice: only Open or Cancel — Cancel returns, never creates a second one', /if \(!_goEx\) return;   \/\/ Cancel = nothing created/.test(inv) && !/confirm\('This work order already has invoice/.test(inv));
ok('existing-invoice check also finds a live invoice linked by woId (not void)', /i\.woId===woId && !\/\^\(void\|cancel\)\/i\.test\(i\.status/.test(inv));
const iConfirm = inv.indexOf("title:'Create invoice?'"), iWrite = inv.indexOf('DB.invoices.push(inv)'), iAlloc = inv.indexOf("allocNumber('invoice'");
ok('Create Invoice asks BEFORE a number is taken or anything is written', iConfirm > 0 && iConfirm < iAlloc && iConfirm < iWrite && /if \(!_okCreate\) return;/.test(inv));

// WO number on the invoice
ok('new WO invoices store the WO number', /woNum:wo\.woNumber\|\|''/.test(inv));
const b = grab(q, 'invDocHTML');   // r517: one layout for print + email
ok('invoice prints "Work order WO-…" (stored, or looked up from woId)', /\['Work order', e\(woNum\)/.test(b) && /inv\.woNum \|\| ''/.test(b) && /inv\.woId/.test(b));
ok('opening an invoice fetches an unloaded work order once so the number can print', /fetchWorkOrderById\(inv\.woId\)\.then\(function\(\)\{ reprintInvoice\(invId\); \}/.test(grab(q, 'reprintInvoice')));

console.log('  ' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
