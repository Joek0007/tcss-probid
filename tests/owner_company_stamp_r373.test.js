// r373 — stamp the owning company (owner_co) on create (rule 67). Runs the REAL company helpers from js/core.js
// against the agreed cases, then checks every push builder sends owner_co omit-on-absent and every pull maps it back.
const fs = require('fs');
const R = (f) => fs.readFileSync(__dirname + '/../js/' + f, 'utf8');
const core = R('core.js'), auth = R('auth.js'), wo = R('workorders.js'), po = R('purchaseorders.js'),
      sites = R('sites.js'), reports = R('reports.js'), quotes = R('quotes.js');
const html = fs.readFileSync(__dirname + '/../index.html', 'utf8');
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
function grab(src, name){ const i = src.indexOf('function ' + name + '('); if (i < 0) return null; let d = 0, j = src.indexOf('{', i); for (; j < src.length; j++){ if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; } return src.slice(i, j + 1); }
console.log('── r373 owning company stamped on create ──');

const FNS = ['coRegistry','coIsCompany','coShortName','coMine','coFromBrand','coForLetterhead','coInstaller','_coCustomerOf','_coWOOf','coStamp','coPickerHTML'];
FNS.forEach(n => { const f = grab(core, n); ok('core.js has ' + n, !!f); if (f) eval('global.' + n + ' = ' + f.replace(/^function \w+/, 'function')); });
global._CO_REG = [
  { code:'TCSS', name:'Total Communications', short_name:'TCSS', default_installer:true },
  { code:'DCC',  name:'Davis Coastal Cabling', short_name:'DCC',  default_installer:false }
];
global.DB = { customers:[{ id:'cD', ownerCo:'DCC' }], workOrders:[{ id:'wD', ownerCo:'DCC' }] };
const as = (u) => { global._currentUser = u; };
const JOE    = { id:'u-joe',    home_company:'TCSS', companies:['TCSS','DCC'] };
const JORDAN = { id:'u-jordan', home_company:'DCC',  companies:['TCSS','DCC'] };
const ERIC   = { id:'u-eric',   home_company:'DCC',  companies:['DCC'] };
const TECH   = { id:'u-tech',   home_company:'TCSS', companies:['TCSS'] };

as(JOE);    ok('Joe: home TCSS, sees a choice (two companies)', coMine().home === 'TCSS' && coMine().multi === true);
as(ERIC);   ok('Eric: home DCC, one company, no choice', coMine().home === 'DCC' && coMine().multi === false);

// Quotes follow the letterhead — only for a company the person belongs to
as(JOE);    ok('quote on DCC letterhead by Joe → DCC', coStamp('quote', { brand:'DCC' }) === 'DCC');
as(JOE);    ok('quote on TCSS letterhead by Joe → TCSS', coStamp('quote', { brand:'TCSS' }) === 'TCSS');
as(TECH);   ok('quote on DCC letterhead by a TCSS-only person → their home TCSS (not a company they belong to)', coStamp('quote', { brand:'DCC' }) === 'TCSS');
as(ERIC);   ok('quote by Eric (DCC only) → DCC whatever the letterhead', coStamp('quote', { brand:'TCSS' }) === 'DCC');

// Work orders → the installing company (registry flag), when the person belongs to it
as(JOE);    ok('WO by Joe → TCSS (installer)', coStamp('wo', {}) === 'TCSS');
as(JORDAN); ok('WO by Jordan (home DCC) → TCSS, the installer — Joe 2026-12-05', coStamp('wo', {}) === 'TCSS');
as(ERIC);   ok('WO by Eric (not in TCSS) → DCC', coStamp('wo', {}) === 'DCC');

// Customers → home company + assigned to the creator
as(JOE);    { const c = {}; coStamp('customer', c); ok('customer by Joe → TCSS, assigned to Joe', c.ownerCo === 'TCSS' && c.assignedTo === 'u-joe'); }
as(JORDAN); { const c = {}; coStamp('customer', c); ok('customer by Jordan → DCC (his home), assigned to Jordan', c.ownerCo === 'DCC' && c.assignedTo === 'u-jordan'); }

// Contacts / sites → their customer's company; POs / invoices → their WO's company
as(JOE);    ok('contact of a DCC customer → DCC', coStamp('contact', { customerId:'cD' }) === 'DCC');
as(JOE);    ok('site of a DCC customer → DCC', coStamp('site', { customerId:'cD' }) === 'DCC');
as(JOE);    ok('PO on a DCC work order → DCC', coStamp('po', { woId:'wD' }) === 'DCC');
as(JOE);    ok('PO with no work order → home company', coStamp('po', {}) === 'TCSS');
as(JOE);    ok('invoice from a DCC work order → DCC', coStamp('invoice', { woId:'wD' }) === 'DCC');

// Never re-stamp
as(ERIC);   { const r = { ownerCo:'TCSS' }; coStamp('quote', r); ok('a record that already has a company keeps it', r.ownerCo === 'TCSS'); }
as(ERIC);   { const r = { _synced:true }; coStamp('wo', r); ok('a cloud-confirmed record is never stamped', !r.ownerCo); }
as(ERIC);   { const r = { _coExisting:true }; coStamp('po', r); ok('an editor-rebuilt existing record (_coExisting) is never stamped', !r.ownerCo); }
as(ERIC);   { const r = { _synced:true }; coStamp('customer', r); ok('a confirmed customer is not re-assigned', !r.assignedTo); }

// Picker only for multi-company people
as(TECH);   ok('one-company person: no Company choice rendered', coPickerHTML('x', 'TCSS') === '');
as(JORDAN); { const h = coPickerHTML('x', 'DCC'); ok('two-company person: Company choice lists both, current one selected', /value="TCSS"/.test(h) && /value="DCC" selected/.test(h)); }

// r375: no company helper may share a name with another global function (coLabel collided with the tenant-name helper)
{
  const all = fs.readdirSync(__dirname + '/../js').filter(f => f.endsWith('.js')).map(f => R(f)).join('\n');
  const dup = FNS.concat(['coLoadRegistry','coPickerVal','coMountPicker','onPOCompanyChange']).filter(n => (all.match(new RegExp('function ' + n + '\\s*\\(', 'g')) || []).length !== 1);
  ok('every company helper is declared exactly once across js/ (no name collisions)', dup.length === 0);
  if (dup.length) console.log('    duplicates: ' + dup.join(', '));
}
ok('Company options show the company short name (DCC reads "DCC")', (() => { as(JORDAN); return />DCC<\/option>/.test(coPickerHTML('x','DCC')); })());
ok('a new PO\'s letterhead starts out matching its company', /if \(!_prior && _co\)[^\n]*_bs\.value = _co/.test(po));
// No company literals inside the stamping logic (rule 59 — multi-tenant)
ok('coStamp / coMine / coInstaller / coFromBrand hold no company codes', ['coStamp','coMine','coInstaller','coFromBrand'].every(n => !/'(TCSS|DCC)'/.test(grab(core, n))));

// Builders: omit-on-absent everywhere
const omit = (s, v) => (s.match(new RegExp('\\.\\.\\.\\(' + v + '\\.ownerCo \\? \\{ owner_co: ' + v + '\\.ownerCo \\} : \\{\\}\\)', 'g')) || []).length;
ok('customers: both builders send owner_co omit-on-absent', omit(auth, 'c') >= 2);
ok('customers: both builders send assigned_to omit-on-absent', (auth.match(/\.\.\.\(c\.assignedTo \? \{ assigned_to: c\.assignedTo \} : \{\}\)/g) || []).length >= 2);
ok('contacts: both builders send owner_co omit-on-absent', omit(auth, 'ct') >= 2);
ok('quotes: the shared builder sends owner_co omit-on-absent (both pushes use it — r719)', omit(auth, 'q') >= 1 && /_quoteMergePush\(q, qId, \{ background: true \}\)/.test(auth));
ok('invoices: both builders send owner_co omit-on-absent', omit(auth, 'inv0') >= 2);
ok('work orders: builder sends owner_co omit-on-absent', omit(wo, 'wo') === 1);
ok('purchase orders: builder sends owner_co omit-on-absent', omit(po, 'po') === 1);
ok('job sites: builder sends owner_co omit-on-absent', omit(sites, 's') === 1);
ok('no builder ever sends owner_co: null', !/owner_co\s*:\s*[a-zA-Z0-9_.]+\s*\|\|\s*null/.test(auth + wo + po + sites));
ok('every builder stamps before it builds', /coStamp\('wo', wo\)/.test(wo) && /coStamp\('po', po\)/.test(po) && /coStamp\('site', site\)/.test(sites) && (auth.match(/coStamp\('invoice', inv0\)/g)||[]).length === 2 && (auth.match(/coStamp\('quote', q\)/g)||[]).length >= 1 && /_quoteMergePush\(q, qId, \{ background: true \}\)/.test(auth))   /* r719: the merge push stamps before it builds */;

// Pull mappers bring the company back
ok('mappers: customers, contacts, quotes, WOs, POs, sites map owner_co → ownerCo',
  /ownerCo:c\.owner_co\|\|null/.test(auth) && /ownerCo:\s*c\.owner_co \|\| null/.test(auth) && /ownerCo: q\.owner_co \|\| null/.test(auth) &&
  /ownerCo:w\.owner_co\|\|null/.test(auth) && /ownerCo:p\.owner_co\|\|null/.test(auth) && /ownerCo:r\.owner_co\|\|null/.test(sites));
ok('invoice pulls copy the owner_co column onto the invoice (3 pull paths)', (auth.match(/d\.ownerCo = (x|r|r\.data\[0\])\.owner_co/g)||[]).length === 3);
ok('WO change-detection hash includes ownerCo (a company change is pushed)', /_WO_HASH_KEYS[\s\S]{0,800}'ownerCo'/.test(auth));

// Editors
ok('editors mark a cloud-confirmed record as existing (WO, PO, quote, invoice)',
  /_existingWO\._synced === true\) data\._coExisting = true/.test(wo) && /_poPrior\._synced === true\) po\._coExisting = true/.test(po) &&
  /existing\._synced === true\) \? true : undefined/.test(reports) && /_invPrior\._synced === true\) invData\._coExisting = true/.test(quotes));
ok('Company choice slots on the customer, WO and PO forms', /id="m-cco-wrap"/.test(html) && /id="wo-co-wrap"/.test(html) && /id="po-co-wrap"/.test(html));
ok('changing a PO\'s company moves its letterhead', !!grab(po, 'onPOCompanyChange') && /sel\.value = co/.test(grab(po, 'onPOCompanyChange')));
ok('a customer created from a quote takes the quote\'s company', /cust\.ownerCo = _qCo/.test(quotes));
ok('the registry loads after sign-in', /coLoadRegistry\(\)/.test(auth));

console.log('  ' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
