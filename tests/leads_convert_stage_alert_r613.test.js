// r613 — Joe's review of Eric's demo leads (12/20): convert asks first; lead stage-change alert through the one engine
// with a per-rule people filter; Reports team table gets win rate + lost reasons per person.
const fs = require('fs'), vm = require('vm');
const R = (f) => fs.readFileSync(__dirname + '/../' + f, 'utf8');
const L = R('js/leads.js'), N = R('js/notifrules.js'), S = fs.existsSync(__dirname + '/../migrations/r613-lead-stage-alert.sql') ? R('migrations/r613-lead-stage-alert.sql') : null;
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
console.log('── r613 convert confirm / stage alert / reports ──');
const cv = L.slice(L.indexOf('async function ldConvert'), L.indexOf('async function ldConvert') + 400);
ok('convert asks before saving or creating anything', /if \(!\(await _ldConfirmConvert\(id, kind\)\)\) return;\s*\n\s*if \(_ldCan\('lead\.edit'\)\) \{ var ok = await ldSave/.test(cv));
// behaviour of the question
const i = L.indexOf('async function _ldConfirmConvert'), j = L.indexOf('async function _ldEnsureCustomer');
async function ask(lead, kind, linked){
  let seen = null;
  const ctx = { _ldOpenLead: () => lead, _ldCustById: (id) => linked && id === linked.id ? linked : null, _ldCustName: (l) => l.company_name || '',
    document: { getElementById: (id) => id === 'ld-f-company' ? { value: lead.company_name } : null },
    showConfirm: async (m, o) => { seen = { m, o }; return false; } };
  vm.createContext(ctx); vm.runInContext(L.slice(i, j), ctx);
  const r = await ctx._ldConfirmConvert('x', kind); return { r, seen };
}
(async () => {
  let a = await ask({ company_name: 'ZZ Dental' }, 'quote', null);
  ok('no customer yet → "Create customer <name> and start a quote?"', a.r === false && /^Create customer ZZ Dental and start a quote\?/.test(a.seen.m) && a.seen.o.okLabel === 'Create customer');
  a = await ask({ company_name: 'ZZ Dental', customer_id: 'c1' }, 'wo', { id: 'c1', name: 'Dental Inc' });
  ok('customer linked → "Start a work order for <customer>?"', /^Start a work order for Dental Inc\?/.test(a.seen.m));
  a = await ask({ company_name: 'ZZ Dental' }, 'customer', null);
  ok('Customer button → "Create customer <name>?"', /^Create customer ZZ Dental\?/.test(a.seen.m));
  // notification rules UI
  ok('event "moves to another stage"', /\{key:'stage',\s*label:'moves to another stage'\}/.test(N));
  ok('people filter shown for lead rules, stored as conditions.owners', /function ownersStep\(ru\)\{\s*\n\s*if\(ru\.module!=='lead'\) return '';/.test(N) && /c\.owners=o; else delete c\.owners;/.test(N));
  ok('default rule seeded OFF, seed v19', /name:'Lead moved to a new stage → owners & managers', module:'lead', event:'stage', status:'', enabled:false/.test(N) && /enabled:d\.enabled!==false/.test(N) && /notifDefaultsSeededV = (19|[2-9]\d)/.test(N));
  if (S) {
    ok('SQL: engine checks conditions.owners against the record owner', /\(conditions->'owners'\) \? p_owner::text/.test(S));
    ok('SQL: trigger on stage change, never alerts the mover', /after update of stage_id on public\.leads/.test(S) && /'skip_uid', coalesce\(auth\.uid\(\)::text,''\)/.test(S));
    ok('SQL: event list allows stage', /'urgent','stage'\]/.test(S));
  }
  // reports
  ok('team table: Win rate + Lost because columns', /'Won', 'Lost', 'Win rate', 'Lost because'\]/.test(L) && /_ldRate\(x\.won, x\.lost\)/.test(L));
  const w = L.indexOf('function _ldWhyText'); const ctx2 = { _ldcEsc: (s) => s }; vm.createContext(ctx2);
  vm.runInContext(L.slice(w, L.indexOf('function ldTeamPerson')), ctx2);
  const t = ctx2._ldWhyText({ Timing: 1, Price: 4 });
  ok('lost reasons listed most first', t.indexOf('Price 4') >= 0 && t.indexOf('Price 4') < t.indexOf('Timing 1') && ctx2._ldWhyText({}) === '—');
  console.log('  ' + pass + ' passed, ' + fail + ' failed');
  if (fail) process.exit(1);
})();
