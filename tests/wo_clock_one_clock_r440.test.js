// r440 — Dawn 12/8: a timer started on a work order "ended up nowhere". The WO's own stopwatch saved nothing while it
// ran and only ever wrote a WO labor line (never the time clock / My Hours / Payroll). The work order now drives the ONE
// time clock: same functions as the Time Clock page.
const fs = require('fs');
const R = p => fs.readFileSync(__dirname + '/../' + p, 'utf8');
const wo = R('js/workorders.js'), field = R('js/field.js'), html = R('index.html');
let pass = 0, fail = 0;
function ok(n, c, x){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (x ? ' — ' + x : '')); } }
console.log('── r440 work order uses the one time clock ──');

ok('the Work Timer / Travel Timer buttons are gone from the work order', !/woStartTimer\('work'\)/.test(html) && !/woStartTimer\('travel'\)/.test(html) && /id="wo-clock-box"/.test(html));

const a = wo.indexOf('function _woClockJobName('), b = wo.indexOf('window._woClockRender = _woClockRender;');
const src = wo.slice(a, b);
function run(state, opts){
  const box = { innerHTML: '' };
  const calls = [];
  const env = {
    document: { getElementById: id => id === 'wo-clock-box' ? box : null },
    DB: { workOrders: [{ id: 'wo-1', woNumber: 'WO-9', workRequested: '<p>Change out UPS</p>', customerName: 'Reeds Jewelers' }, { id: 'wo-2', woNumber: 'WO-8' }] },
    _woCurrentId: opts.cur || 'wo-1',
    _clockState: state,
    hasPermission: k => !(opts.noClock && k === 'time.clock'),
    _isWOLocked: w => !!opts.locked,
    _clockCurrentWOId: () => state.jobId && state.status !== 'out' && state.jobId !== 'office' ? state.jobId : null,
    escHtml: s => String(s),
    showToast: () => {},
    doStartDay: async j => calls.push(['start', j]),
    _beginTravel: async (id, name) => calls.push(['travel', id, name]),
    doArriveOnSite: async () => calls.push(['arrive']),
    doLeaveOnSite: async () => calls.push(['leave']),
    setTimeout: () => {}
  };
  const names = Object.keys(env);
  const F = new Function(...names, src + '; return { _woClockRender, woClockGo, woClockArrive, woClockLeave };');
  const api = F(...names.map(n => env[n]));
  api._woClockRender();
  return { html: box.innerHTML, api, calls };
}
(async () => {
  let r = run({ status: 'out' }, {});
  ok('clocked out → "Start my day & go to this job"', /Start my day &amp; go to this job/.test(r.html) && /woClockGo\(\)/.test(r.html), r.html);
  await r.api.woClockGo();
  ok('… which starts the day with this job to travel to next', r.calls.length === 1 && r.calls[0][0] === 'start' && r.calls[0][1].id === 'wo-1' && /WO-9 · Change out UPS — Reeds Jewelers/.test(r.calls[0][1].name), JSON.stringify(r.calls));
  r = run({ status: 'at_homebase' }, {}); await r.api.woClockGo();
  ok('at base → "Travel to this job" → the clock\'s own travel step for this WO', /Travel to this job/.test(r.html) && r.calls[0][0] === 'travel' && r.calls[0][1] === 'wo-1');
  r = run({ status: 'office', jobId: 'office' }, {});
  ok('working at the office → "Travel to this job"', /Travel to this job/.test(r.html));
  r = run({ status: 'traveling', jobId: 'wo-1', travelOutStart: new Date() }, {}); await r.api.woClockArrive();
  ok('traveling to THIS job → "Arrived on site" → the clock\'s arrive step', /Arrived on site/.test(r.html) && r.calls[0][0] === 'arrive');
  r = run({ status: 'onsite', jobId: 'wo-1', onsiteStart: new Date() }, {}); await r.api.woClockLeave();
  ok('on site at THIS job → "On site since…" + "Leave site"', /On site since/.test(r.html) && /Leave site/.test(r.html) && r.calls[0][0] === 'leave');
  r = run({ status: 'onsite', jobId: 'wo-2', jobName: 'WO-8 job' }, {});
  ok('on the clock for ANOTHER job → says so, no clock-in button (switch on the Time Clock)', /On the clock for WO-8 job/.test(r.html) && !/woClockGo/.test(r.html));
  r = run({ status: 'lunch', jobId: 'wo-1' }, {});
  ok('on lunch → says so', /On lunch/.test(r.html) && !/woClockGo/.test(r.html));
  ok('every state offers the Time Clock page', /goPage\('field'\)/.test(run({ status: 'out' }, {}).html));
  ok('closed work order → nothing', run({ status: 'out' }, { locked: true }).html === '');
  ok('no "Clock In / Out" permission → nothing', run({ status: 'out' }, { noClock: true }).html === '');

  ok('Start Day can carry the job to travel to (and ignores an onclick event)', /async function doStartDay\(afterJob\)/.test(field) && /if \(afterJob && \(typeof afterJob !== 'object' \|\| !afterJob\.id\)\) afterJob = null;/.test(field) && /if \(afterJob && typeof _beginTravel === 'function'\) _beginTravel\(afterJob\.id, afterJob\.name\);/.test(field));
  ok('the open work order follows every clock change', /function updateClockUI\(\)\{\s*try \{ if \(typeof _woClockRender === 'function'\) _woClockRender\(\); \}/.test(field) && /_woClockRender\(\);   \/\/ r440/.test(wo));

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
