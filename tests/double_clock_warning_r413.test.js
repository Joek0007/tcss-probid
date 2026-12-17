// r413 (found verifying r412 live on staging, 2026-12-06): Test Tech's OWN clock was running (started on his phone) and
// Test Owner also had him on the crew clock — nothing warned either side, so the same time could be paid twice.
// Also: the timer label kept the last state ("At Base") after End Day / Undo.
const fs = require('fs');
const R = p => fs.readFileSync(__dirname + '/../' + p, 'utf8');
const field = R('js/field.js'), html = R('index.html'), sw = R('sw.js');
let pass = 0, fail = 0;
function ok(n, c, x){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (x ? ' — ' + x : '')); } }
const grab = (src, re) => { const m = src.match(re); return m ? m[0] : ''; };
console.log('── r413 double clock warnings ──');

(async () => {
  // crew clock: checks the teammate's own phone clock first
  const ci = field.slice(field.indexOf('async function teamClockIn(){'), field.indexOf('function teamClockOut(){'));
  ok('Clock a Teammate checks the teammate\'s own clock before clocking them in', /var _own = await _tcOwnClockOpen\(tech\);/.test(ci) && /is already clocked in on their own phone since/.test(ci) && /ask them to End Day on their phone first/.test(ci));   // r502: refused, no "anyway"
  ok('…and re-checks for an open crew shift after the wait', ci.indexOf("if (_findOpenTeamShift(tech)){ showToast(tech+' is already clocked in','warning'); return; }   // checked again") > ci.indexOf('var _own = await'));
  const oc = grab(field, /async function _tcOwnClockOpen\(name\)\{[\s\S]*?\n\}/);
  const calls = [];
  function q(rows){ const o = { select(c){ calls.push('select'); return o; }, is(k){ calls.push('is:' + k); return o; }, gte(k){ calls.push('gte:' + k); return o; }, or(f){ calls.push('or:' + f); return o; }, eq(k, v){ calls.push('eq:' + k + '=' + v); return o; }, order(){ return o; }, limit(){ return Promise.resolve({ data: rows, error: null }); } }; return o; }
  const run = (rows, lid) => new Function('_sb', '_tcLoginIdFor', oc + '; return _tcOwnClockOpen;')({ from: () => q(rows) }, () => lid);
  let r = await run([{ id: 's1', clock_in_at: '2026-12-06T20:46:00', job_name: 'WO-1' }], 'L1')('Test Tech');
  ok('own clock found: open session (no clock-out) started in the last 24 h, by login id or name', r && r.id === 's1' && calls.indexOf('is:clock_out_at') >= 0 && calls.some(c => c.indexOf('gte:clock_in_at') === 0) && calls.some(c => c === 'or:user_id.eq.L1,user_name.eq."Test Tech"'));
  calls.length = 0;
  r = await run([], null)('Aron Smith');
  ok('no login → matched by name only; nothing open → null', r === null && calls.indexOf('eq:user_name=Aron Smith') >= 0);

  // teammate's own screen
  ok('the teammate\'s screen warns "on two clocks" while their own clock runs', /function _renderTeamDupWarn\(btnGrid\)\{/.test(field) && /You\\'re on two clocks\.<\/b>/.test(field) && /_renderTeamDupWarn\(btnGrid\);   \/\/ r413/.test(field));
  ok('…only when their own clock is running (out → the r412 banner instead)', /if \(!btnGrid \|\| _clockState\.status === 'out'/.test(field));

  // timer label
  ok('timer label resets to "Start your day" when the clock is out', /_lb\.textContent='Start your day';\}   \/\/ r413/.test(field));

  ok('new helpers declared once', ['_renderTeamDupWarn', '_tcOwnClockOpen'].every(n => (field.match(new RegExp('function ' + n + '\\(', 'g'))||[]).length === 1));
  const _num = t => parseInt((t || '').replace(/\D/g, ''), 10) || 0;
  ok('SHELL_VERSION / APP_BUILD r413 or later', _num((sw.match(/var SHELL_VERSION = '(r\d+)';/)||[])[1]) >= 413 && _num((html.match(/window\.APP_BUILD = 'v9 · (r\d+)';/)||[])[1]) >= 413);
  ok('field.js carries ?v=r413 or later', _num((html.match(/js\/field\.js\?v=(r\d+)/)||[])[1]) >= 413);
  console.log(pass + ' passed, ' + fail + ' failed');
  if (fail) process.exit(1);
})().catch(e => { console.log('  ✗ crashed — ' + (e && e.message)); process.exit(1); });
