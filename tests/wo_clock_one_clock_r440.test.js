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
  // r441 (Joe + Dawn): one place to clock — the work order only says where he is, plus "Go to Time Clock".
  // r586 (Joe): the status words are dropped — every state shows only the Go to Time Clock button
  let r;
  for (const st of [{ status:'out' }, { status:'traveling', jobId:'wo-1', travelOutStart:new Date() }, { status:'onsite', jobId:'wo-1', onsiteStart:new Date() }, { status:'onsite', jobId:'wo-2', jobName:'WO-8 job' }, { status:'returning', jobId:'wo-1' }]) {
    r = run(st, {});
    ok('r586 '+st.status+(st.jobId?'/'+st.jobId:'')+' → only the button, no status words, no clock buttons', /Go to Time Clock/.test(r.html) && !/wo-clock-note|clocked in|since|on the clock|base/i.test(r.html.replace('Go to Time Clock','')) && !/woClock(Go|Arrive|Leave)\(/.test(r.html), r.html);
  }
  ok('every state offers the Time Clock page', /goPage\('field'\)/.test(run({ status: 'out' }, {}).html));
  ok('closed work order → nothing', run({ status: 'out' }, { locked: true }).html === '');
  ok('no "Clock In / Out" permission → nothing', run({ status: 'out' }, { noClock: true }).html === '');
  ok('Start Day can carry the job to travel to (and ignores an onclick event)', /async function doStartDay\(afterJob(, startAt)?\)/.test(field) && /if \(afterJob && \(typeof afterJob !== 'object' \|\| !afterJob\.id\)\) afterJob = null;/.test(field) && /if \(afterJob && typeof _beginTravel === 'function'\) _beginTravel\(afterJob\.id, afterJob\.name\);/.test(field));
  ok('the open work order follows every clock change', /function updateClockUI\(\)\{\s*try \{ if \(typeof _woClockRender === 'function'\) _woClockRender\(\); \}/.test(field) && /_woClockRender\(\);   \/\/ r440/.test(wo));

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
