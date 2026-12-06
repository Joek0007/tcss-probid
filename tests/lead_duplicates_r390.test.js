// r390 — Leads slice 4g part 1: possible duplicates when a new lead is saved. The database side (lead_dup_check) was
// verified by a self-undoing test on staging: name / email / phone matches, lost leads ignored, another rep's lead shown
// with name + owner but not openable, a company the caller is not in refused.
const fs = require('fs');
const R = p => fs.readFileSync(__dirname + '/../' + p, 'utf8');
const leads = R('js/leads.js'), html = R('index.html');
const sqlPath = __dirname + '/../migrations/r390-lead-dup-check-PROD.sql';
const sql = fs.existsSync(sqlPath) ? fs.readFileSync(sqlPath, 'utf8') : '';
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
function fn(src, name){
  const i = src.search(new RegExp('(async )?function ' + name + '\\('));
  if (i < 0) throw new Error('missing ' + name);
  let d = 0; for (let k = src.indexOf('{', i); k < src.length; k++){ if (src[k] === '{') d++; else if (src[k] === '}'){ d--; if (!d) return src.slice(i, k + 1); } }
}
console.log('── r390 lead duplicates ──');
var DB = { customers: [], contacts: [] }, _ld = { settings: [] }, rpcCalls = [], rpcResult = [];
var _sb = { rpc: async (n, a) => { rpcCalls.push([n, a]); return { data: rpcResult, error: null }; } };
['_ldNormName','_ldNormPhone','_ldCustById','_ldDupCustomers','_ldDupCheck']
  .forEach(n => eval(fn(leads, n).replace(/^(async )?function (\w+)/, (m, a, b) => b + ' = ' + (a || '') + 'function')));
(async function(){
  ok('name normaliser: case, punctuation and Inc/LLC/Co/Corp/Ltd/The don\'t make a new company', _ldNormName('  The ABC Plant, Inc. ') === 'abc plant' && _ldNormName('abc plant llc') === 'abc plant' && _ldNormName('Costco') === 'costco');
  ok('phone normaliser: last 10 digits, too-short numbers ignored', _ldNormPhone('+1 (336) 555-0384') === '3365550384' && _ldNormPhone('555-12') === '');
  DB.customers = [{ id: 'c1', name: 'ABC Plant, Inc.', ownerCo: 'TCSS', email: 'office@abc.test' }, { id: 'c2', name: 'ABC Plant', ownerCo: 'DCC' },
                  { id: 'c3', name: 'Old ABC', ownerCo: 'TCSS', active: false, phone: '336-555-0384' }, { id: 'c4', name: 'Other', ownerCo: 'TCSS' }];
  DB.contacts = [{ id: 'k1', customerId: 'c4', name: 'Pat', email: 'pat@abc.test', phone: '(336) 555-0384' }];
  var h = _ldDupCustomers('TCSS', { company_name: 'the abc plant', contact_email: 'PAT@abc.test', contact_phone: '336.555.0384' });
  ok('customers: same name in this company + a customer whose contact has the email/phone; the other company and inactive customers are not offered',
     h.map(x => x.cust.id).join() === 'c1,c4' && /contact Pat has this email/.test(h[1].why.join()) && /contact Pat has this phone/.test(h[1].why.join()));
  ok('nothing to compare → no customer check', _ldDupCustomers('TCSS', {}).length === 0);
  _ld.settings = [{ owner_co: 'TCSS', dup_check_enabled: false }];
  var r = await _ldDupCheck('TCSS', { company_name: 'ABC Plant' });
  ok('the company switch off → no check, no database call', r.action === 'save' && rpcCalls.length === 0);
  _ld.settings = [{ owner_co: 'TCSS', dup_check_enabled: true }]; DB.customers = []; DB.contacts = []; rpcResult = [];
  r = await _ldDupCheck('TCSS', { company_name: 'Brand New Co', contact_email: 'x@y.test', contact_phone: '919-555-1212' });
  ok('switch on, nothing matches → saves without asking; the database is asked with the lead\'s name / email / phone',
     r.action === 'save' && rpcCalls[0][0] === 'lead_dup_check' && rpcCalls[0][1].p_co === 'TCSS' && rpcCalls[0][1].p_name === 'Brand New Co' && rpcCalls[0][1].p_phone === '919-555-1212');
  ok('ldSave runs the check only for NEW leads and acts on the answer (cancel / open the existing lead / link the customer)',
     /var dup = await _ldDupCheck\(co, row\);\s*\n\s*if \(dup\.action === 'cancel'\) return;\s*\n\s*if \(dup\.action === 'open'\) \{ ldClose\(\); ldOpenFromNotif\(dup\.id\); return; \}/.test(leads) && /if \(dup\.customerId\) row\.customer_id = dup\.customerId;/.test(leads));
  ok('another rep\'s lead shows name + owner + stage and no Open button (Joe 9:20 PM)', /assigned to ' \+ _ldcEsc\(h\.assigned \|\| '—'\)/.test(leads) && /h\.can_open \? '<button class="btn btn-outline btn-sm" data-open=/.test(leads) && /another rep\\'s lead/.test(leads));
  ok('dialog choices: Open it / Use this customer / Save as a new lead anyway / Cancel', /data-open=/.test(leads) && /Use this customer<\/button>/.test(leads) && /Save as a new lead anyway/.test(leads) && /id="ld-dup-c">Cancel/.test(leads));
  var names = ['_ldNormName','_ldNormPhone','_ldDupCustomers','_ldDupCheck'];
  var all = fs.readdirSync(__dirname + '/../js').filter(f => f.endsWith('.js')).map(f => R('js/' + f)).join('\n') + html;
  ok('new global functions declared exactly once (rule 69)', names.every(n => (all.match(new RegExp('function ' + n + '\\(', 'g')) || []).length === 1));
  ok('no company code hardwired in the new code (rule 58)', !/['"](TCSS|DCC)['"]/.test(leads.slice(leads.indexOf('// r390 (step 4g part 1)'))));
  if (sql) {
    ok('SQL file says where to run it', /^-- RUN ON: PROD only — staging already applied by Claude/.test(sql));
    ok('the database normaliser matches the screen\'s (same suffix list)', /\(inc\|llc\|co\|corp\|corporation\|company\|ltd\|the\)/.test(sql) && /\(inc\|llc\|co\|corp\|corporation\|company\|ltd\|the\)/.test(leads));
    ok('caller must have the Leads page and be in that company; anonymous visitors can\'t call it', /app_perm_or_default\('page\.leads', array\['owner','manager'\]\) and public\.app_in_company\(p_co\)/.test(sql) && /from public, anon;/.test(sql));
    ok('only OPEN, non-deleted leads of that company; returns label / stage / owner name / can_open only', /l\.owner_co = p_co and l\.deleted_at is null and l\.status = 'open'/.test(sql) && /'can_open', \(not v_own_only or l\.assigned_to = auth\.uid\(\)\)/.test(sql) && !/'contact_email'|'contact_phone'|'est_value'/.test(sql));
  } else console.log('  (SQL file not shipped here — database checks skipped)');
  console.log('  ' + pass + ' passed, ' + fail + ' failed');
  if (fail) process.exit(1);
})();
