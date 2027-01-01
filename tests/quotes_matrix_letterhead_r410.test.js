// r410 (rules 88 + 67): (A) quotes follow the central permission matrix — the DB write policies use quote.create and the
// approval-link loophole is closed; a tab without quote.create never sends quotes; the creator is never rewritten by a save.
// (B) the letterhead carries quote → work order → invoice, and a new quote from a customer's profile starts on that
// customer's company letterhead. Found during Joe's DCC isolation test on staging, 2026-12-06.
const fs = require('fs');
const R = p => fs.readFileSync(__dirname + '/../' + p, 'utf8');
const auth = R('js/auth.js'), quotes = R('js/quotes.js'), crm = R('js/crm.js'), wo = R('js/workorders.js'), html = R('index.html'), sw = R('sw.js');
let pass = 0, fail = 0;
function ok(n, c, x){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (x ? ' — ' + x : '')); } }
console.log('── r410 quotes follow the matrix; letterhead carries quote → WO → invoice ──');

// (A) SQL — checked only when the hand-run files are present (the deploy zip and CI don't carry *.sql — rule 73)
const _sqlP = __dirname + '/../migrations/r410-quotes-follow-matrix-close-approval-loophole.sql';
const _backP = __dirname + '/../migrations/r410-quotes-RELAX-BACK.sql';
if (fs.existsSync(_sqlP) && fs.existsSync(_backP)) {
  const sql = fs.readFileSync(_sqlP, 'utf8');
  const back = fs.readFileSync(_backP, 'utf8');
  ok('SQL has a RUN ON header naming the database', /^-- RUN ON: .*jzvoksidbelxibzbizvi/m.test(sql));
  ok('approval-link update policy is dropped', /drop policy if exists "Public can update quote approval" on public\.quotes;/.test(sql) && !/create policy "Public can update quote approval"/.test(sql));
  ok('the open (true) line-item delete policy is dropped and not recreated', /drop policy if exists "probid delete quote_line_items"/.test(sql) && !/using \(true\)/.test(sql));
  const perm = "public.app_perm_or_default('quote.create', array['owner','manager','back_office','estimator'])";
  // quotes: insert(check) + update(using+check) = 3; line items: insert 1 + update 2 + delete 1 = 4 → 7
  ok('quotes + line-item writes all use quote.create with the PERM_DEFS defaults', (sql.split('on public.quotes\n').length - 1) === 2 && (sql.split(perm).length - 1) === 7);
  const dflt = (R('js/dispatch.js').match(/\{key:'quote\.create',[^}]*defaults:\{([^}]*)\}/) || [])[1] || '';
  const on = dflt.split(',').filter(s => /:1$/.test(s.trim())).map(s => s.split(':')[0].trim()).sort().join(',');
  ok('SQL defaults = matrix defaults for quote.create', on === 'back_office,estimator,manager,owner', on);
  ok('relax-back file restores the old policies', /create policy "Public can update quote approval"/.test(back) && /create policy "probid delete quote_line_items"/.test(back) && /^-- RUN ON:/m.test(back));

} else console.log('  · SQL files not in this copy (deploy zip / CI) — SQL checks skipped');

// (A) app
ok('a tab without quote.create never sends quotes in the sweep (matrix, no role names)', /if \(typeof hasPermission === 'function' && !hasPermission\('quote\.create'\)\) continue;/.test(auth) && !/_currentUser\.role === 'helper_tech' \|\| _currentUser\.role === 'lead_tech'\) continue;/.test(auth));
ok('quote pull keeps the creator', /createdBy: q\.created_by \|\| null,/.test(auth));
ok('customer pull keeps the creator', /createdBy: c\.created_by \|\| null/.test(auth));
ok('every quote/customer push sends the stored creator first', (auth.match(/created_by: q\.createdBy \|\| _currentUser\.id/g) || []).length >= 1 && /_quoteMergePush\(q, qId, \{ background: true \}\)/.test(auth) && (auth.match(/created_by: c\.createdBy \|\| _currentUser\.id/g) || []).length === 2);
ok('the quote editor carries the stored creator through a save', /if \(idx >= 0 && DB\.quotes\[idx\] && DB\.quotes\[idx\]\.createdBy && !q\.createdBy\) q\.createdBy = DB\.quotes\[idx\]\.createdBy;/.test(quotes));

// (B) letterhead — run the real resolver
const fnSrc = quotes.match(/function _resolveInvoiceBrand\(ctx\)\{[\s\S]*?\n\}/)[0];
const DB = { invoices: [], quotes: [{ id: 'q1', brand: 'DCC' }], workOrders: [{ id: 'w1', quoteId: 'q1', brand: null }] };
const resolve = new Function('DB', fnSrc + '; return _resolveInvoiceBrand;')(DB);
ok('resolver: brandless WO from a DCC quote → DCC (with the quote link)', resolve({ quoteId: 'q1', woId: 'w1' }) === 'DCC');
ok('resolver: same WO WITHOUT the quote link → TCSS (the bug r410 removes)', resolve({ woId: 'w1' }) === 'TCSS');
const inv = wo.slice(wo.indexOf('async function createWOInvoice'), wo.indexOf('DB.invoices.push(inv);', wo.indexOf('async function createWOInvoice')));
ok('Create Invoice (from a WO) carries quoteId + resolved brand', /quoteId:wo\.quoteId\|\|null,/.test(inv) && /brand:\(typeof _resolveInvoiceBrand==='function'\) \? _resolveInvoiceBrand\(\{ quoteId:wo\.quoteId\|\|'', woId:woId \}\)/.test(inv));
const conv = crm.slice(crm.indexOf('async function confirmConvertJob'), crm.indexOf('DB.workOrders.unshift(wo);', crm.indexOf('async function confirmConvertJob')));
ok('Convert Quote to Job copies the quote letterhead to the WO (r522: via woCo = the quote\'s company unless a manager/owner confirms another)', /brand:\s+woCo,/.test(conv) && /function _ctjQuoteCo\(q\)\{ return \(q && \(q\.brand==='DCC'\|\|q\.brand==='TCSS'\)\) \? q\.brand : 'TCSS'; \}/.test(crm));
ok('opening a brandless WO shows its linked quote letterhead before the person default', /var _lq = wo\.quoteId \? \(DB\.quotes\|\|\[\]\)\.find\(function\(x\)\{ return x\.id===wo\.quoteId; \}\) : null;/.test(wo));
const oq = crm.slice(crm.indexOf('function openQuoteForCustomer'), crm.indexOf('// Patch newContact'));
ok('new quote from a customer profile starts on the customer company letterhead, before the customer is filled in', oq.indexOf('_applyBrandPickerGate(cust.ownerCo)') > 0 && oq.indexOf('_applyBrandPickerGate(cust.ownerCo)') < oq.indexOf('selectCustomer(cust.id)'));

// versions — r410 or later (a test must never pin an exact build: the next bump would break it)
const _num = t => parseInt((t || '').replace(/\D/g, ''), 10) || 0;
ok('SHELL_VERSION r410 or later', _num((sw.match(/var SHELL_VERSION = '(r\d+)';/) || [])[1]) >= 410);
ok('APP_BUILD r410 or later', _num((html.match(/window\.APP_BUILD = 'v9 · (r\d+)';/) || [])[1]) >= 410);
ok('edited files carry ?v=r410 or later', ['auth', 'quotes', 'crm', 'workorders'].every(f => _num((html.match(new RegExp('js/' + f + '\\.js\\?v=(r\\d+)')) || [])[1]) >= 410));
console.log(pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
