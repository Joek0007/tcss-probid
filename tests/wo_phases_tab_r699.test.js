// r699 — the work order's Phases tab showed "0 items · 0%" for every job (found r695 on SAMPLE, measured 12/29 on staging:
// DB.wtData undefined, DB.wtCheckoffs = [] while WT.data had 191 items / 406 check-offs; it also counted a "submitted"
// status that doesn't exist). Runs the REAL renderWOTrackingTab from js/workorders.js.
'use strict';
const fs = require('fs'), path = require('path');
const R = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } }
console.log('r699 work order Phases tab counts the job');
const wosrc = R('js/workorders.js');
const ta = wosrc.indexOf('function wtGetProjData('), tb = wosrc.indexOf('\n}\n', wosrc.indexOf('function renderWOTrackingTab(')) + 3;
const PH = [{ id:'rough_in', label:'Rough-In', short:'RI', color:'#e65100', bg:'#fff3e0' }, { id:'devicing', label:'Devicing & Terminating', short:'D&T', color:'#1565c0', bg:'#e3f2fd' }, { id:'testing', label:'Testing & Labeling', short:'T&L', color:'#2e7d32', bg:'#e8f5e9' }];
function make(opts) {
  const loads = [];
  const WT = { data: opts.data || {} };
  const content = { innerHTML: '' };
  const env = {
    DB: { workOrders: [{ id:'wo-1', wtProjectId: null }], wtProjects: [{ id:'p1', name:'SAMPLE', work_order_id:'wo-1', confirm_mode: opts.confirmMode || null }], wtCheckoffs: [] },
    document: { getElementById: id => id === 'wo-tab-content' ? content : null },
    _isWOLocked: () => false, escHtml: s => String(s == null ? '' : s), WT,
    WT_PHASES: PH,
    wtCoCounts: (co, proj) => !!co && (co.status === 'confirmed' || (co.status === 'complete' && proj.confirm_mode === 'off')),
    wtItemPhases: it => (it.phases_required && it.phases_required.length) ? it.phases_required.filter(x => !/verify/.test(x)) : PH.map(p => p.id),
    wtLoadProjectData: (pid) => { loads.push(pid); return opts.onLoad ? opts.onLoad(WT, pid) : Promise.resolve(); },
    _woTab: 'tracking', _woCurrentId: 'wo-1'
  };
  const names = Object.keys(env);
  const fn = new Function(...names, wosrc.slice(ta, tb) + '; return { render: renderWOTrackingTab, get: wtGetProjData };')(...names.map(n => env[n]));
  return { fn, loads, content, WT };
}
const items = [ { id:'i1' }, { id:'i2' }, { id:'i3', phases_required:['rough_in','rough_in_verify','devicing'] } ];
const cos = [
  { item_id:'i1', phase:'rough_in', status:'complete' },   // older row for i1 rough-in …
  { item_id:'i1', phase:'rough_in', status:'confirmed' },  // … the latest wins
  { item_id:'i2', phase:'rough_in', status:'complete' },
  { item_id:'i3', phase:'rough_in', status:'rejected' },
  { item_id:'i1', phase:'devicing', status:'confirmed' },
  { item_id:'i1', phase:'rough_in_verify', status:'confirmed' }   // retired step: never counted
];
const row = (h, label) => { const m = new RegExp(label.replace(/[&]/g,'&') + '</span>[\\s\\S]*?(\\d+) / (\\d+)').exec(h); return m ? m[1] + '/' + m[2] : 'none'; };
const t = make({ data: { p1: { items, checkoffs: cos } } });
const html = t.fn.render('wo-1');
ok(/3 items/.test(html), 'finds the job\'s items in Work Tracking\'s store (was always 0)');
ok(row(html,'Rough-In') === '1/3', 'confirm on: Rough-In 1 / 3 (confirmed only; latest row wins; sent back not counted)');
ok(row(html,'Devicing & Terminating') === '1/3', 'Devicing 1 / 3');
ok(row(html,'Testing & Labeling') === '0/2', 'Testing 0 / 2 (an item without the step is not counted against it)');
ok(/OVERALL PROGRESS<\/span><span>25%/.test(html), 'overall = finished steps of the steps items have (2 of 8 = 25%)');
ok(!/rough_in_verify|RI Verify/.test(html), 'retired verify steps not shown');
ok(!/#90a4ae;border-radius:4px;transition/.test(html) && /width:50%;background:#e65100|background:#1565c0;border-radius:4px;transition/.test(html), 'bars use the step colours, never gray for "not done yet"');
const off = make({ confirmMode:'off', data: { p1: { items, checkoffs: cos } } }).fn.render('wo-1').replace(/\s+</g,'<');
ok(row(off,'Rough-In') === '2/3', 'confirm off: Done counts too (one counting rule)');
// not loaded yet → loading line, loads once, redraws when it arrives
const nl = make({ data: {}, onLoad: (WT, pid) => { WT.data[pid] = { items, checkoffs: cos }; return Promise.resolve(); } });
const first = nl.fn.render('wo-1');
ok(/data-wo-wt-loading="1"/.test(first) && /Loading the Work Tracking progress for SAMPLE/.test(first) && !/0 items/.test(first), 'not on the device yet → "Loading…", never a false 0');
nl.fn.render('wo-1');
ok(nl.loads.length === 1 && nl.loads[0] === 'p1', 'loads the job once (a second draw while loading doesn\'t load again)');
// a load that brings nothing back → says so once, offers Try again, no endless reloading
const bad = make({ data: {}, onLoad: () => Promise.resolve() });
bad.fn.render('wo-1');
setTimeout(() => {
  ok(/data-wo-wt-failed="1"/.test(bad.content.innerHTML) && /Try again/.test(bad.content.innerHTML) && bad.loads.length === 1, 'load came back empty → "Couldn\'t load … Try again", loaded once (no loop)');
  ok(/data-wo-wt-loading="1"/.test(bad.fn.render('wo-1')) && bad.loads.length === 2, 'Try again (reopening the tab) loads once more');
  ok(/3 items/.test(nl.content.innerHTML), 'redraws the open tab with the real numbers when the data arrives');
  ok(!/DB\.wtData|co\.status==='submitted'|DB\.wtCheckoffs \|\| d\.checkoffs/.test(wosrc.slice(ta, tb)), 'the three old faults are gone');
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}, 20);
