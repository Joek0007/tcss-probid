// r414 (found live 2026-12-06): Test Tech pressed Start Day (at base, no clock session yet) and Test Owner could still
// clock him in on the crew clock with no warning — base time is on the timesheet, so it would count twice.
const fs = require('fs');
const R = p => fs.readFileSync(__dirname + '/../' + p, 'utf8');
const field = R('js/field.js'), html = R('index.html'), sw = R('sw.js');
let pass = 0, fail = 0;
function ok(n, c, x){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (x ? ' — ' + x : '')); } }
console.log('── r414 own clock at base ──');
(async () => {
  const oc = (field.match(/async function _tcOwnClockOpen\(name\)\{[\s\S]*?\n\}/)||[''])[0];
  function q(rows, log, tbl){ const o = { select(){ return o; }, is(){ return o; }, gte(k){ log.push(tbl+':gte:'+k); return o; }, or(f){ log.push(tbl+':or:'+f); return o; }, eq(k,v){ log.push(tbl+':eq:'+k+'='+v); return o; }, order(){ return o; }, limit(){ return Promise.resolve({ data: rows, error: null }); } }; return o; }
  const run = (sess, evs, lid, log) => new Function('_sb', '_tcLoginIdFor', oc + '; return _tcOwnClockOpen;')({ from: t => q(t === 'clock_sessions' ? sess : evs, log, t) }, () => lid);
  let log = [];
  let r = await run([], [{ event_type:'day_start', timestamp:'2026-12-07T02:16:26Z', job_name:null }, { event_type:'day_end', timestamp:'2026-12-07T02:09:18Z' }], 'L1', log)('Test Tech');
  ok('Start Day at base (no session) counts as on the clock, since the day_start', r && r.clock_in_at === '2026-12-07T02:16:26Z' && r.job_name === 'at base');
  ok('…punches read by login id or name, last 24 h', log.includes('time_events:or:user_id.eq.L1,user_name.eq."Test Tech"') && log.includes('time_events:gte:timestamp'));
  r = await run([], [{ event_type:'clock_in', timestamp:'2026-12-07T03:00:00Z', job_name:'WO-9' }, { event_type:'travel_start', timestamp:'2026-12-07T02:30:00Z' }, { event_type:'day_start', timestamp:'2026-12-07T02:00:00Z' }], 'L1', [])('Test Tech');
  ok('mid-day: start time = the day_start, job = latest job', r && r.clock_in_at === '2026-12-07T02:00:00Z' && r.job_name === 'WO-9');
  r = await run([], [{ event_type:'day_end', timestamp:'2026-12-07T02:09:18Z' }, { event_type:'day_start', timestamp:'2026-12-07T01:00:00Z' }], 'L1', [])('Test Tech');
  ok('day ended → not on the clock', r === null);
  r = await run([], [], null, [])('Aron Smith');
  ok('no punches → not on the clock', r === null);
  r = await run([{ id:'s1', clock_in_at:'x' }], [{ event_type:'day_start', timestamp:'y' }], 'L1', [])('Test Tech');
  ok('an open session still wins', r && r.id === 's1');
  const _num = t => parseInt((t || '').replace(/\D/g, ''), 10) || 0;
  ok('SHELL_VERSION / APP_BUILD r414 or later', _num((sw.match(/var SHELL_VERSION = '(r\d+)';/)||[])[1]) >= 414 && _num((html.match(/window\.APP_BUILD = 'v9 · (r\d+)';/)||[])[1]) >= 414);
  ok('field.js carries ?v=r414 or later', _num((html.match(/js\/field\.js\?v=(r\d+)/)||[])[1]) >= 414);
  console.log(pass + ' passed, ' + fail + ' failed'); if (fail) process.exit(1);
})().catch(e => { console.log('  ✗ crashed — ' + (e && e.message)); process.exit(1); });
