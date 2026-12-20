// r609 — Leads estimator ↔ manager (Joe 12/20): "assigned to you" bell through the one engine, Assigned-to filter for people
// who see others' leads, Team follow-up report.
const fs = require('fs'), vm = require('vm');
const R = (f) => fs.readFileSync(__dirname + '/../' + f, 'utf8');
const L = R('js/leads.js'), N = R('js/notifrules.js');
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
console.log('── r609 leads team ──');
ok('default rule "Lead assigned to you" on event updated (not assigned — the tech rule listens there)', /name:'Lead assigned to you → assigned person', module:'lead', event:'updated'/.test(N));
ok('seed version 18+ so existing companies get it once', /notifDefaultsSeededV\)>=(1[8-9]|[2-9]\d)\)/.test(N) && /notifDefaultsSeededV = (1[8-9]|[2-9]\d);/.test(N));
ok('Assigned-to filter only when more than one person is visible', /_ldVisiblePeople\(\)\.length > 1 \?/.test(L) && /if \(_ld\.person && \(l\.assigned_to \|\| ''\) !== _ld\.person\) return false;/.test(L));
ok('company switch clears the person filter', /function ldSetCo\(c\)\{ _ld\.co = c; _ld\.drill = null; _ld\.person = '';/.test(L));
ok('report draws Team follow-up first', /box\.innerHTML = _ldTeamHTML\(team, r\) \+ _ldReportHTML\(res\.data\);/.test(L));
ok('team activity counts only logged types, read through row security', /\.in\('type', \['call', 'email', 'text', 'meeting', 'note'\]\)/.test(L));

// behaviour: team rows from loaded leads + activity
const ctx = { console, Date, Number, Object, Math, _sb: null };
vm.createContext(ctx);
const pick = (n) => { const i = L.indexOf(n); return L.slice(i, L.indexOf('\n}\n', i) + 2); };
vm.runInContext([pick('async function _ldTeamRows('), pick('function _ldTeamHTML('), pick('function _ldUSD('), pick('function _ldWhyText(')].join('\n') + '\nfunction _ldRate(w, l){ return (w + l) ? Math.round(1000 * w / (w + l)) / 10 + "%" : "—"; }' +   // r613: team table uses these
  "\nvar _ld = { co: 'DCC', pipe: 'p1', leads: [] }; function _ldToday(){ return '2026-12-20'; } function _ldLocalDay(t){ return String(t||'').slice(0,10); }" +
  "\nfunction _ldPerson(id){ return { e: 'Eric', m: 'Manny' }[id] || ''; } function _ldcEsc(s){ return String(s); }", ctx);
ctx._ld.leads = [
  { id: 'a', owner_co: 'DCC', pipeline_id: 'p1', assigned_to: 'e', status: 'open', est_value: 1000, next_action_date: '2026-12-19', last_activity_at: '2026-12-10T12:00:00Z' },
  { id: 'b', owner_co: 'DCC', pipeline_id: 'p1', assigned_to: 'e', status: 'open', est_value: 500, next_action_date: null },
  { id: 'c', owner_co: 'DCC', pipeline_id: 'p1', assigned_to: 'e', status: 'won', stage_changed_at: '2026-12-15T12:00:00Z' },
  { id: 'd', owner_co: 'DCC', pipeline_id: 'p1', assigned_to: 'm', status: 'lost', stage_changed_at: '2026-11-01T12:00:00Z' },
  { id: 'x', owner_co: 'TCSS', pipeline_id: 'p9', assigned_to: 'm', status: 'open' }
];
ctx._sb = { from: () => { const q = { select(){ return q; }, in(){ return q; }, gte(){ return q; }, lte(){ return q; },
  limit(){ return Promise.resolve({ data: [{ lead_id: 'a', type: 'call', actor: 'e' }, { lead_id: 'a', type: 'call', actor: 'e' }, { lead_id: 'b', type: 'note', actor: 'm' }] }); } }; return q; } };
vm.runInContext("_ldTeamRows({ from: '2026-12-01', to: '2026-12-20', person: '' }).then(r => { globalThis.out = r; })", ctx);
setTimeout(() => {
  const out = ctx.out || [], e = out.find(x => x.id === 'e'), m = out.find(x => x.id === 'm');
  ok('open, value, overdue and no-next-step per person', e && e.open === 2 && e.est === 1500 && e.overdue === 1 && e.noNext === 1);
  ok('won counted inside the period, lost outside it not counted', e && e.won === 1 && m && m.lost === 0);
  ok('activity counted for whoever logged it', e && e.acts.call === 2 && m && m.acts.note === 1);
  ok('other company / pipeline left out', out.length === 2);
  ok('table renders a row per person', /Eric/.test(ctx._ldTeamHTML(out, {})) && /Manny/.test(ctx._ldTeamHTML(out, {})));
  console.log('  ' + pass + ' passed, ' + fail + ' failed');
  if (fail) process.exit(1);
}, 50);
