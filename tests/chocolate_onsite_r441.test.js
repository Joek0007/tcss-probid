// r441 — "Chocolate" (Joe 12/08, Dawn + Lisa picked it): on site = Break · Lunch · Leave site; Leave site asks where;
// 5-minute Undo after Break, Lunch and any Leave-site choice; arrival at the office = End day or keep working; tap cards.
const fs = require('fs');
const R = p => fs.readFileSync(__dirname + '/../' + p, 'utf8');
const field = R('js/field.js'), wt = R('js/worktracking.js'), wo = R('js/workorders.js');
let pass = 0, fail = 0;
function ok(n, c, x){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (x ? ' — ' + x : '')); } }
console.log('── r441 chocolate on-site clock ──');

// --- the day replay drops an undone pair (time_events are append-only; Undo adds a closing punch noted UNDO:) ---
const a = wt.indexOf('function _reconstructClockState(events){'), b = wt.indexOf('if (typeof module !== \'undefined\'', a);
const rebuild = new Function(wt.slice(a, b) + '; return _reconstructClockState;')();
const T = h => new Date('2026-12-08T' + h + ':00-05:00').toISOString();
const base = [
  { event_type:'day_start', timestamp:T('07:00') },
  { event_type:'travel_start', timestamp:T('07:10'), job_id:'wo-1', job_name:'WO-1' },
  { event_type:'clock_in', timestamp:T('08:00'), job_id:'wo-1', job_name:'WO-1' },
];
let s = rebuild(base.concat([
  { event_type:'lunch_start', timestamp:T('09:00'), job_id:'wo-1' },
  { event_type:'lunch_end',   timestamp:T('09:01'), job_id:'wo-1', note:'UNDO: Lunch started by mistake' },
]));
ok('lunch tapped by mistake + Undo → no lunch counted (no 0-minute lunch to trip the lunch flag), still on site', s.lunchCount === 0 && s.lunchMins === 0 && s.status === 'onsite', JSON.stringify({c:s.lunchCount,m:s.lunchMins,st:s.status}));
s = rebuild(base.concat([
  { event_type:'lunch_start', timestamp:T('09:00') },
  { event_type:'lunch_end',   timestamp:T('09:40') },
]));
ok('a real lunch still counts', s.lunchCount === 1 && s.lunchMins === 40);
s = rebuild(base.concat([
  { event_type:'break_start', timestamp:T('09:00') },
  { event_type:'break_end',   timestamp:T('09:02'), note:'UNDO: Break started by mistake' },
]));
ok('break + Undo → no break counted', s.breakMins === 0 && s.status === 'onsite');
s = rebuild(base.concat([
  { event_type:'job_change', timestamp:T('10:00'), job_id:'wo-2', job_name:'WO-2' },
  { event_type:'clock_in',   timestamp:T('10:03'), job_id:'wo-1', job_name:'WO-1', note:'UNDO: Heading to WO-2 by mistake' },
]));
ok('wrong job picked + Undo → back on site at the first job, on-site time unbroken, no travel added', s.status === 'onsite' && s.jobId === 'wo-1' && s.travelOutMins === 50 && new Date(s.onsiteStart).toISOString() === T('08:00'), JSON.stringify({st:s.status,j:s.jobId,t:s.travelOutMins,o:s.onsiteStart}));
s = rebuild(base.concat([
  { event_type:'return_office', timestamp:T('11:00') },
  { event_type:'clock_in',      timestamp:T('11:01'), job_id:'wo-1', note:'UNDO: Heading back to the office by mistake' },
]));
ok('home base by mistake + Undo → still on site', s.status === 'onsite' && s.returnTo === 'base');
s = rebuild(base.concat([{ event_type:'clock_out', timestamp:T('11:00') }, { event_type:'clock_in', timestamp:T('11:40'), job_id:'wo-1' }]));
ok('an ordinary (not undone) arrive is untouched', s.status === 'onsite' && s.onsiteMins === 180);
ok('restore reads the note column (so it can see an Undo)', /\.select\('event_type,timestamp,job_id,job_name,session_id,note'\)/.test(wt));

// --- the screen ---
ok('on site: Break, Lunch, one big Leave site — no Next-Job drop-down / Return / Leave-End-Day trio', /onclick="clockLeaveOpen\(\)"[^>]*>.*Leave site</.test(field) && !/onclick="doNextJob\(\)"/.test(field) && !/Leave Site — End Day<\/button>/.test(field));
ok('"Where are you headed?" → another job (cards) or home base, with Cancel', /Where are you headed\?/.test(field) && /clockLeaveToJob/.test(field) && /clockLeaveHome\(\)/.test(field) && /Cancel — stay on site/.test(field));
ok('home base: the office → return_office (choose on arrival); hotel → clock_out (end day)', /function clockLeaveHome\(\)\{\s*if \(_clockState\.outOfTown\) doLeaveOnSite\(\);[^\n]*\n\s*else doReturnToOffice\(\);/.test(field));
ok('arrival at the office: End day OR keep working there', /Arrived — End day/.test(field) && /Arrived — keep working at the office/.test(field));
ok('Undo is 5 minutes and armed by Break, Lunch, next job, office, hotel', /CLOCK_UNDO_MS = 5 \* 60 \* 1000/.test(field) && (field.match(/_clockArmUndo\('(break|lunch|leave)'/g) || []).length === 5);
ok('Undo adds a closing punch noted UNDO: (never deletes)', /logTimeEvent\(endType, null, null, null, 'UNDO: '/.test(field) && !/from\('time_events'\)\.delete/.test(field));
ok('Undo only while nothing else happened since', /if \(_clockState\.status!==u\.after\.status \|\| _clockState\.jobId!==u\.after\.jobId\) return 0;/.test(field));
ok('job pick = tap cards, today first, search past 5 jobs', /function _clockJobCardsHtml\(/.test(field) && /jobs\.length>5/.test(field) && /scheduledDate===today\)\?0:1/.test(field));
ok('no city or company name hardwired for home base', !/Asheboro/.test(field));
ok('Field Logs Due card shows plain text, not raw HTML', /stripHtmlToText\(wo\.description\)/.test(field));
ok('Labor tab no longer points at the removed timers', !/Use the timers at the bottom/.test(wo));

// r442 (live check 12/08: with 70 assigned jobs, Home base and End Day were pages down) — only 5 cards show until searched / Show all.
{
  const a2 = field.indexOf('function _clockJobSort('), b2 = field.indexOf('// Start-of-day / office pick');
  const mk = new Function('getTodayISO','_fieldJobLabel','escHtml', field.slice(a2, b2) + '; return _clockJobCardsHtml;');
  const cards = mk(() => '2026-12-08', j => j.id, x => String(x));
  const jobs = Array.from({length: 8}, (_, i) => ({ id: 'wo-' + i, scheduledDate: i === 7 ? '2026-12-08' : '' }));
  const h = cards(jobs, 'clockLeaveToJob', '', 'bx');
  const shown = (h.match(/class="clock-jobcard"(?![^>]*data-more)/g) || []).length, hidden = (h.match(/data-more="1"/g) || []).length;
  ok('8 jobs → 5 cards showing, 3 tucked behind "Show all 8 jobs", plus search', shown === 5 && hidden === 3 && /Show all 8 jobs/.test(h) && /Search your jobs/.test(h), shown + '/' + hidden);
  ok("today's job is first", h.indexOf("clockLeaveToJob('wo-7')") < h.indexOf("clockLeaveToJob('wo-0')"));
  ok('4 jobs → all show, no Show all, no search', !/Show all/.test(cards(jobs.slice(0, 4), 'x', '', 'b')) && !/data-more/.test(cards(jobs.slice(0, 4), 'x', '', 'b')));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
