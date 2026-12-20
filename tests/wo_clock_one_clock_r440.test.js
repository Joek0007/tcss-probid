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
  let r = run({ status: 'out' }, {});
  ok('clocked out → "Not clocked in" + Go to Time Clock, no clock buttons', /not clocked in/i.test(r.html) && /Go to Time Clock/.test(r.html) && !/woClock(Go|Arrive|Leave)\(/.test(r.html), r.html);
  r = run({ status: 'traveling', jobId: 'wo-1', travelOutStart: new Date() }, {});
  ok('driving to THIS job → says so, no Arrive button here', /driving here since/i.test(r.html) && !/Arrived on site/.test(r.html));
  r = run({ status: 'onsite', jobId: 'wo-1', onsiteStart: new Date() }, {});
  ok('on site at THIS job → "On site here since…", no Leave button here', /on site here since/i.test(r.html) && !/Leave site/.test(r.html));
  r = run({ status: 'onsite', jobId: 'wo-2', jobName: 'WO-8 job' }, {});
  ok('on the clock for ANOTHER job → says which', /on the clock at WO-8 job/i.test(r.html));
  r = run({ status: 'returning', jobId: 'wo-1' }, {});
  ok('after Leave site → "Heading back to base" (r440 said "switch jobs")', /heading back to base/i.test(r.html) && !/switch jobs/.test(r.html));
  ok('every state offers the Time Clock page', /goPage\('field'\)/.test(run({ status: 'out' }, {}).html));
  ok('closed work order → nothing', run({ status: 'out' }, { locked: true }).html === '');
  ok('no "Clock In / Out" permission → nothing', run({ status: 'out' }, { noClock: true }).html === '');
  ok('Start Day can carry the job to travel to (and ignores an onclick event)', /async function doStartDay\(afterJob(, startAt)?\)/.test(field) && /if \(afterJob && \(typeof afterJob !== 'object' \|\| !afterJob\.id\)\) afterJob = null;/.test(field) && /if \(afterJob && typeof _beginTravel === 'function'\) _beginTravel\(afterJob\.id, afterJob\.name\);/.test(field));
  ok('the open work order follows every clock change', /function updateClockUI\(\)\{\s*try \{ if \(typeof _woClockRender === 'function'\) _woClockRender\(\); \}/.test(field) && /_woClockRender\(\);   \/\/ r440/.test(wo));

  // r585: Time Clock button first, then the framed information tag
  r = run({ status: 'out' }, {});
  ok('r585: button before the status tag; tag is not a button', r.html.indexOf('Go to Time Clock') < r.html.indexOf('wo-clock-tag') && /<span id="wo-clock-note" class="wo-clock-tag"/.test(r.html));
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
