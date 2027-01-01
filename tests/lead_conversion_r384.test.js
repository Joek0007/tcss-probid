// r384 — Leads slice 4e: an open lead → Create quote / Create work order / Make customer; the lead follows its quote / WO
// (database triggers, verified separately by the self-undoing DB test on staging). This file checks the app side.
const fs = require('fs');
const R = p => fs.readFileSync(__dirname + '/../' + p, 'utf8');
const leads = R('js/leads.js'), auth = R('js/auth.js'), reports = R('js/reports.js'), wo = R('js/workorders.js'),
      crm = R('js/crm.js'), html = R('index.html');
// hand-run SQL files are not shipped in the deploy zip (they are delivered to Joe separately) — check them when present
const sqlPath = __dirname + '/../migrations/r384-lead-conversion-PROD.sql';
const sql = fs.existsSync(sqlPath) ? fs.readFileSync(sqlPath, 'utf8') : '';
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
function fn(src, name){
  const i = src.search(new RegExp('(async )?function ' + name + '\\('));
  if (i < 0) throw new Error('missing ' + name);
  let d = 0; for (let k = src.indexOf('{', i); k < src.length; k++){ if (src[k] === '{') d++; else if (src[k] === '}'){ d--; if (!d) return src.slice(i, k + 1); } }
}
console.log('── r384 lead → quote / work order / customer ──');

// ---- behaviour: the helpers in leads.js ----
var DB = { customers: [], contacts: [], quotes: [], workOrders: [] }, perms = {}, toasts = [], updates = [], pushed = [], confirmCloud = true, askAnswer = null, asked = 0;
var _ld = { leads: [] };
function hasPermission(k){ return !!perms[k]; }
function showToast(m){ toasts.push(m); }
function coShortName(c){ return c; }
function makeUUID(){ return 'u-' + (++makeUUID.n); } makeUUID.n = 0;
async function _allocCustomerNumber(){ return 9001; }
async function _pushCustomerToCloud(c){ pushed.push(['c', c.id]); if (confirmCloud) c._synced = true; }
async function _pushContactToCloud(c){ pushed.push(['ct', c.id]); if (confirmCloud) c._synced = true; }
function saveDB(){}
function auditLog(){}
async function _ldUpdate(id, patch){ updates.push(patch); var l = _ld.leads.find(x => x.id === id); Object.assign(l, patch); return l; }
async function _ldAskCustomer(l, hits){ asked++; return askAnswer; }
['_ldcEsc','_ldcToast','_ldCan','_ldNorm','_ldCustName','_ldCustById','_ldSplitAddr','_ldCustMatches','_ldEnsureCustomer','_ldLinks','_ldNeedsReason']
  .forEach(n => eval(fn(leads, n).replace(/^(async )?function (\w+)/, (m, a, b) => b + ' = ' + (a || '') + 'function')));

(async function(){
  var s = _ldSplitAddr('123 Main St, Asheboro, NC 27205');
  ok('site address "Street, City, ST zip" splits into parts', s.street === '123 Main St' && s.city === 'Asheboro' && s.state === 'NC' && s.zip === '27205');
  s = _ldSplitAddr('Suite 4, 9 Oak Rd, Wilmington, nc');
  ok('extra commas stay in the street; state upper-cased; zip optional', s.street === 'Suite 4, 9 Oak Rd' && s.city === 'Wilmington' && s.state === 'NC' && s.zip === '');
  ok('an address that does not read that way stays whole in the street line', _ldSplitAddr('behind the gym').street === 'behind the gym' && _ldSplitAddr('') === null);

  DB.customers = [{ id: 'cA', name: 'Acme Plant', ownerCo: 'TCSS' }, { id: 'cB', name: 'acme plant', ownerCo: 'DCC' }, { id: 'cC', name: 'Other', ownerCo: 'TCSS' }, { id: 'cD', name: 'Old', active: false, ownerCo: 'TCSS' }];
  DB.contacts = [{ id: 'k1', customerId: 'cC', email: 'Bob@x.com', name: 'Bob' }];
  var m = _ldCustMatches({ owner_co: 'TCSS', company_name: ' ACME plant ', contact_email: 'bob@X.com' }).map(c => c.id).sort().join(',');
  ok('duplicate check: same company + same name (any case) OR a contact with the lead\'s email; the other company is not offered', m === 'cA,cC');
  ok('inactive customers are never offered', _ldCustMatches({ owner_co: 'TCSS', company_name: 'Old' }).length === 0);

  // permission: no lead.edit → nothing happens
  _ld.leads = [{ id: 'L1', owner_co: 'TCSS', assigned_to: 'p9', company_name: 'New Co', contact_name: 'Sue', contact_email: 'SUE@new.co', contact_phone: '555', title: 'Cameras' }];
  perms = {}; toasts = []; var r = await _ldEnsureCustomer(_ld.leads[0]);
  ok('without lead.edit the customer step refuses', r === null && /view leads but not change/.test(toasts[0] || ''));
  perms = { 'lead.edit': 1 }; toasts = []; r = await _ldEnsureCustomer(_ld.leads[0]);
  ok('making a NEW customer needs cust.edit', r === null && /permission to add customers/.test(toasts[0] || ''));

  // new customer: lead's company + lead's person, confirmed by the cloud, contact made, lead linked
  perms = { 'lead.edit': 1, 'cust.edit': 1 }; updates = []; pushed = [];
  r = await _ldEnsureCustomer(_ld.leads[0]);
  var c = r && r.cust;
  ok('new customer takes the LEAD\'s company and assigned person (rule 67/62)', c && c.ownerCo === 'TCSS' && c.assignedTo === 'p9' && c.name === 'New Co' && c.accountNumber === 9001);
  ok('it goes through the normal cloud save and is confirmed before anything links to it', pushed[0][0] === 'c' && c._synced === true);
  ok('the contact is made from the lead (lower-cased email) under that customer', r.contact && r.contact.name === 'Sue' && r.contact.email === 'sue@new.co' && r.contact.customerId === c.id);
  ok('the lead stores customer + contact and the "converted" ids', updates.length === 1 && updates[0].customer_id === c.id && updates[0].converted_customer_id === c.id && updates[0].contact_id === r.contact.id && updates[0].converted_contact_id === r.contact.id);
  updates = []; pushed = []; r = await _ldEnsureCustomer(_ld.leads[0]);
  ok('a second action reuses the linked customer + contact (no duplicates, nothing re-sent)', r.cust.id === c.id && r.contact.id === _ld.leads[0].contact_id && pushed.length === 0 && updates.length === 0);

  // the cloud did not confirm → stop, link nothing
  _ld.leads.push({ id: 'L2', owner_co: 'DCC', assigned_to: 'p8', company_name: 'Bay LLC' });
  confirmCloud = false; updates = []; toasts = [];
  r = await _ldEnsureCustomer(_ld.leads[1]);
  ok('if the cloud has not confirmed the new customer, nothing is linked and the person is told', r === null && updates.length === 0 && /not confirmed/.test(toasts[0] || ''));
  confirmCloud = true;

  // matches found → ask; choosing an existing one links it, no new customer
  _ld.leads.push({ id: 'L3', owner_co: 'TCSS', assigned_to: 'p9', company_name: 'Acme Plant' });
  askAnswer = { id: 'cA' }; asked = 0; pushed = []; updates = [];
  r = await _ldEnsureCustomer(_ld.leads[2]);
  ok('existing matches → the person is asked; picking one links it without creating a customer', asked === 1 && r.cust.id === 'cA' && pushed.length === 0 && updates[0].customer_id === 'cA' && !updates[0].converted_customer_id);
  _ld.leads.push({ id: 'L4', owner_co: 'TCSS', company_name: 'Acme Plant' });
  askAnswer = null; updates = []; r = await _ldEnsureCustomer(_ld.leads[3]);
  ok('Cancel on that question changes nothing', r === null && updates.length === 0);

  // links + why-lost
  DB.quotes = [{ id: 'q1', num: 'Q-2100', status: 'sent' }]; DB.workOrders = [{ id: 'w1', woNumber: 'WO-5', status: 'NEW' }];
  var lk = _ldLinks({ customer_id: 'cA', converted_quote_id: 'q1', converted_wo_id: 'w1' });
  ok('the card lists where the work went: customer, Q-number with status, WO-number with status',
     lk.length === 3 && lk[0].text === 'Acme Plant' && lk[1].text === 'Q-2100 · sent' && lk[1].fn === 'editQuote' && lk[2].text === 'WO-5 · NEW' && lk[2].fn === 'openWorkOrder');
  ok('"⚠ Why lost?" only for a lost lead with no reason', _ldNeedsReason({ status: 'lost' }) && !_ldNeedsReason({ status: 'lost', lost_reason_id: 'x' }) && !_ldNeedsReason({ status: 'open' }));

  // ---- wiring (static) ----
  ok('quote builders send lead_id omit-on-absent (both push paths)', (auth.match(/\.\.\.\(q\.leadId \? \{ lead_id: q\.leadId \} : \{\}\)/g) || []).length >= 1 && /_quoteMergePush\(q, qId, \{ background: true \}\)/.test(auth))   /* r719: one row builder */;
  ok('quote pull maps lead_id → leadId', /leadId: q\.lead_id \|\| ''/.test(auth));
  ok('work order pull maps lead_id → leadId', /leadId:w\.lead_id\|\|''/.test(auth));
  ok('work order builder sends lead_id omit-on-absent', /\.\.\.\(wo\.leadId \? \{ lead_id: wo\.leadId \} : \{\}\)/.test(wo));
  ok('getQData keeps the link on every re-save (form field, else the saved quote)', /leadId:\s+\(document\.getElementById\('qq-lead-id'\)\|\|\{\}\)\.value \|\| \(existing && existing\.leadId\) \|\| ''/.test(reports));
  ok('a new quote clears the link; the local draft and the quote editor carry it', /'qq-site-id','qq-lead-id','qq-jn','qq-num'/.test(reports) && /'qq-site-id','qq-lead-id','qq-jn','qq-jt'/.test(reports) && /setV\('qq-lead-id', q\.leadId\|\|''\)/.test(reports) && /<input type="hidden" id="qq-lead-id">/.test(html));
  ok('a new WO starts unlinked; an edited WO keeps its link; the link is used once', /window\._newWOLeadId = null;   \/\/ r384/.test(wo) && /data\.leadId = isNew \? \(window\._newWOLeadId \|\| null\) : \(\(_existingWO && _existingWO\.leadId\) \|\| null\);\s*\n\s*if \(isNew\) window\._newWOLeadId = null;/.test(wo));
  ok('Leads → Create work order passes the lead through openNewWOForCustomer opts (links on save only)', /function openNewWOForCustomer\(customerId, customerName, opts\)/.test(wo) && /window\._newWOLeadId = opts\.leadId \|\| null;/.test(wo) && /openNewWOForCustomer\(r\.cust\.id, r\.cust\.name, \{\s*leadId: l\.id/.test(leads));
  ok('Leads → Create quote fills the quote and sets the hidden lead id (links on save only)', /var lid = document\.getElementById\('qq-lead-id'\); if \(lid\) lid\.value = l\.id;/.test(leads));
  ok('the three buttons show only on an OPEN lead for someone with lead.edit', /var convBtns = l && canEdit && l\.status === 'open' \? \[/.test(leads) && /ldCreateQuote\(/.test(leads) && /ldCreateWO\(/.test(leads) && /ldMakeCustomer\(/.test(leads));
  ok('Settings → Leads: per-pipeline "when a quote is created" stage (open stages only), guarded against retire / re-kind, copied to new pipelines',
     /onchange="ldcSetQuoteStage\(/.test(leads) && /x\.kind === 'open' && \(x\.is_active \|\| x\.id === p\.quote_stage_id\)/.test(leads) && (leads.match(/_ldcIsQuoteStage\(id\)/g) || []).length === 2 && /quote_stage_id: qs\.id/.test(leads));
  ok('customer profile shows a read-only Leads line', /ldLoadCustomerLeads\(customer\)/.test(crm) && /async function ldLoadCustomerLeads\(customer\)/.test(leads));
  var newCode = leads.slice(leads.indexOf('// r384 (step 4e)'));
  ok('no company code is hardwired in the new lead code (rule 58)', !/['"](TCSS|DCC)['"]/.test(newCode));
  var names = ['_ldNorm','_ldCustName','_ldCustById','_ldSplitAddr','_ldCustMatches','_ldAskCustomer','_ldEnsureCustomer','_ldOpenLead','ldMakeCustomer','ldCreateQuote','ldCreateWO','_ldLinks','ldGoLink','_ldLinksHTML','_ldNeedsReason','ldPickLostReason','ldLoadCustomerLeads','_ldcIsQuoteStage','ldcSetQuoteStage'];
  var all = fs.readdirSync(__dirname + '/../js').filter(f => f.endsWith('.js')).map(f => R('js/' + f)).join('\n') + html;
  ok('every new global function is declared exactly once (rule 69)', names.every(n => (all.match(new RegExp('function ' + n + '\\(', 'g')) || []).length === 1));

  // ---- the database file (when present) ----
  if (sql) {
    ok('SQL file says where to run it', /^-- RUN ON: PROD only — staging already applied by Claude/.test(sql));
    ok('columns are additive with no default (rule 57) and FK to leads', /alter table public\.quotes\s+add column if not exists lead_id uuid references public\.leads\(id\) on delete set null;/.test(sql) && /alter table public\.work_orders add column if not exists lead_id uuid references public\.leads\(id\) on delete set null;/.test(sql));
    ok('link guard: needs lead.edit + a lead the person can see; a WO from a quote inherits its lead', /app_perm_or_default\('lead\.edit', array\['owner','manager'\]\)/.test(sql) && /v_inherited := NEW\.lead_id is not null;/.test(sql));
    ok('the guard never reads quote_id on quotes (plpgsql does not short-circuit)', /if TG_TABLE_NAME = 'work_orders' then\s*\n\s*if NEW\.lead_id is null and v_old is null then/.test(sql) && !/TG_TABLE_NAME = 'work_orders' and NEW/.test(sql));
    ok('quote Won/Approved → won, Lost/Rejected → lost (blank reason), back to Draft/Review/Sent → quote stage', /st in \('Won','Approved'\)/.test(sql) && /st in \('Lost','Rejected'\)/.test(sql) && /st in \('Draft','Review','Sent'\) and not v_new/.test(sql) && /lost_reason_id = null,/.test(sql));
    ok('work order: created → won; voided with no live invoice → lost; "No Charge" untouched (stays won)', /v_void := lower\(coalesce\(NEW\.status,''\)\) like 'void%';/.test(sql) && /i\.data->>'woId' = NEW\.id and lower\(coalesce\(i\.data->>'status', i\.status, ''\)\) <> 'void'/.test(sql) && !/no charge/i.test(sql.replace(/--.*$/gm, '')));
    ok('automatic moves are server-only (not callable by signed-in users)', /revoke all on function public\.lead_auto_move\(uuid,text,uuid,text\) from public, anon, authenticated;/.test(sql));
    ok('the quote stage must be an open stage of its pipeline (checked by the database)', /s\.pipeline_id = NEW\.id and s\.kind = 'open'/.test(sql));
  } else console.log('  (SQL file not shipped here — database checks skipped; they ran where the file exists)');
  console.log('  ' + pass + ' passed, ' + fail + ' failed');
  if (fail) process.exit(1);
})();
