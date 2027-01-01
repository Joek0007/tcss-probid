// r411 (rules 89 + 90, Joe 2026-12-06): everything is made by the signed-in person (View As = the viewed person's login);
// the bill belongs to whoever sends it (its letterhead's company); the invoicer chooses whether a work-order invoice copies
// the quote's lines; per-person job title; deleting a custom role clears its permission entries.
// Runs the real functions where they are self-contained.
const fs = require('fs');
const R = p => fs.readFileSync(__dirname + '/../' + p, 'utf8');
const core = R('js/core.js'), quotes = R('js/quotes.js'), reports = R('js/reports.js'), auth = R('js/auth.js'), disp = R('js/dispatch.js'), html = R('index.html'), sw = R('sw.js');
let pass = 0, fail = 0;
function ok(n, c, x){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (x ? ' — ' + x : '')); } }
const grab = (src, re) => { const m = src.match(re); return m ? m[0] : ''; };
console.log('── r411 made by the signed-in person; the bill belongs to whoever sends it ──');

// ── company helpers (real code) ──
const regSrc = grab(core, /function coForLetterhead\(brand\)\{[\s\S]*?\n\}/);
const actSrc = grab(core, /function coActorId\(\)\{[\s\S]*?\n\}/);
ok('coForLetterhead + coActorId exist once each (rule 69)', regSrc && actSrc && (core.match(/function coForLetterhead\(/g)||[]).length === 1 && (core.match(/function coActorId\(/g)||[]).length === 1
   && !/function coForLetterhead\(|function coActorId\(/.test(quotes + reports + auth + disp));
let REG = [{ code: 'TCSS' }, { code: 'DCC' }];
const coForLetterhead = new Function('coRegistry', regSrc + '; return coForLetterhead;')(() => REG);
ok('letterhead → its company through the registry', coForLetterhead('DCC') === 'DCC' && coForLetterhead('TCSS') === 'TCSS');
ok('unknown / blank letterhead → null (caller falls back)', coForLetterhead('XYZ') === null && coForLetterhead('') === null);
let CU = { id: 'b6e8f1d2-1111-4c2a-9a1b-123456789abc' };
const coActorId = new Function('box', 'var _currentUser; ' + actSrc + '; return function(){ _currentUser = box.u; return coActorId(); };')({ get u(){ return CU; } });
ok('coActorId returns a login id', coActorId() === CU.id);
CU = { id: 't-1700000000000' };
ok('coActorId never returns a team-list id', coActorId() === null);

// ── invoice company = letterhead company ──
const stamp = grab(core, /function coStamp\(kind, rec\)\{[\s\S]*?\n\}/);
ok('a new invoice is stamped with its letterhead company, else its WO, else home', /else if \(kind === 'invoice'\) \{ var wi = _coWOOf\(rec\.woId\); co = coForLetterhead\(rec\.brand\) \|\| \(wi && wi\.ownerCo\) \|\| m\.home; \}/.test(stamp));
ok('POs still follow their work order', /else if \(kind === 'po'\) \{ var w = _coWOOf\(rec\.woId\); co = \(w && w\.ownerCo\) \|\| m\.home; \}/.test(stamp));
const save = quotes.slice(quotes.indexOf('async function _invSaveFromEditor'), quotes.indexOf('async function _invSaveFromEditor') + 6000);
ok('the invoice editor save moves the invoice to its letterhead company (new and edited)', /var _invCo = \(typeof coForLetterhead === 'function'\) \? coForLetterhead\(invData\.brand\) : null;\s*if \(_invCo\) invData\.ownerCo = _invCo;\s*saveDB\(\);/.test(save));

// ── letterhead order: invoice → WO → quote ──
const resSrc = grab(quotes, /function _resolveInvoiceBrand\(ctx\)\{[\s\S]*?\n\}/);
const mk = DB => new Function('DB', resSrc + '; return _resolveInvoiceBrand;')(DB);
let r = mk({ invoices: [], workOrders: [{ id: 'w1', brand: 'DCC', quoteId: 'q1' }], quotes: [{ id: 'q1', brand: 'TCSS' }] });
ok('a DCC work order wins over a TCSS quote', r({ woId: 'w1', quoteId: 'q1' }) === 'DCC');
r = mk({ invoices: [], workOrders: [{ id: 'w1', brand: null, quoteId: 'q1' }], quotes: [{ id: 'q1', brand: 'DCC' }] });
ok('a brandless (older) WO falls back to its quote', r({ woId: 'w1', quoteId: 'q1' }) === 'DCC');
r = mk({ invoices: [{ id: 'i1', brand: 'TCSS' }], workOrders: [{ id: 'w1', brand: 'DCC' }], quotes: [] });
ok('a saved invoice keeps its own letterhead', r({ invId: 'i1', woId: 'w1' }) === 'TCSS');

// ── $0 work-order invoice: the invoicer chooses ──
const rp = quotes.slice(quotes.indexOf('function reprintInvoice('), quotes.indexOf('function reprintInvoice(') + 4000);
ok('no automatic quote-line copy for an invoice made from a work order', /if \(itemsTotal === 0 && inv\.quoteId && quote && !inv\.woId\) \{\s*_invItems = _invItemsFromQuote\(quote, invJob, inv\);/.test(rp));
ok('one shared quote → invoice lines function', (quotes.match(/function _invItemsFromQuote\(/g)||[]).length === 1 && /_invItemsFromQuote\(q, invJob, \{ total: 0 \}\)/.test(quotes));
ok('"Copy lines from quote" button in the editor, wired', /id="inv-copy-quote-btn"[^>]*onclick="invCopyQuoteLines\(\)"/.test(html) && /async function invCopyQuoteLines\(\)/.test(quotes));
ok('the button shows only when the open invoice is linked to a quote, and is refreshed on every redraw', /function renderInvItemsEditor\(\) \{\s*_invSyncCopyQuoteBtn\(\);/.test(quotes) && /b\.style\.display = q \? '' : 'none';/.test(quotes));
ok('copying asks first when the invoice already has priced lines, and saves nothing by itself', /if \(priced && !\(await showConfirm\(/.test(quotes) && /press Save to keep them/.test(quotes));
// run the real line builder on a sample quote
const fnSrc = grab(quotes, /function _invItemsFromQuote\(quote, invJob, inv\) \{[\s\S]*?\n\}/);
const build = new Function('resolveLaborRate', 'qLineEffRate', fnSrc + '; return _invItemsFromQuote;')(o => o.explicit || 100, (li, r) => r);
const lines = build({ laborRate: 105, items: [{ desc: 'Drop', lh: 1, qty: 2, mc: 0 }, { desc: 'Cable', lh: 0, qty: 1, mc: 50 }], materialSell: 80, total: 290, laborSell: 210 }, { name: 'Job' }, { total: 0 });
ok('quote lines → labor at the quote rate + material at the quote sell price', lines.length === 2 && lines[0].qty === 2 && lines[0].unitPrice === 105 && lines[1].unitPrice === 80);

// ── the signed-in person ──
ok('new quote Sales Rep = signed-in person (not the company-wide Settings name)', /rep\.value = \(typeof _currentUser!=='undefined' && _currentUser && _currentUser\.full_name\) \|\| '';/.test(reports) && !/rep\.value = DB\.settings\.uname/.test(reports));
ok('a new quote stores the rep\'s login id; an existing quote keeps its own', /salesRepId: \(existing && existing\.salesRepId\) \|\| \(existing \? null : \(\(typeof coActorId==='function'\) \? coActorId\(\) : null\)\),/.test(reports));
ok('rep login id is pulled and pushed (both quote pushes, omit-on-absent)', /salesRepId: q\.sales_rep_id \|\| null,/.test(auth) && (auth.match(/\.\.\.\(q\.salesRepId \? \{ sales_rep_id: q\.salesRepId \} : \{\}\)/g)||[]).length >= 1 && /_quoteMergePush\(q, qId, \{ background: true \}\)/.test(auth))   /* r719 */;
ok('approval-link email + inventory checkout use the signed-in person', /var sender  = \(typeof _currentUser!=='undefined' && _currentUser && _currentUser\.full_name\) \|\| cabbr \|\| cname;/.test(quotes) && /'co-to'\)\.value = \(typeof _currentUser!=='undefined' && _currentUser && _currentUser\.full_name\) \|\| '';/.test(quotes));
ok('no code reads the company-wide name as "the person" any more (only inside the rep fallback)', !/s\.uname|settings\.uname/.test(quotes.replace(grab(quotes, /function _quoteRepContact\(q\)\{[\s\S]*?\n\}/), '')) && !/settings\.uname/.test(reports));
ok('proposal emails come from the signed-in person (Review & Send + send)', (quotes.match(/var _me0 = _meSender\(\);|var _meS = _meSender\(\);/g)||[]).length === 2);
// run the real rep-contact rule
// r719: which phone prints is the company setting Settings → Quoting → Phone on proposals (default: office phone, else the
// company main number — a person's mobile prints only when the company picks "mobile").
const rcSrc = grab(quotes, /var QUOTE_PHONE_MODES = \[[\s\S]*?function _quoteRepContact\(q\)\{[\s\S]*?\n\}/);
const RC = new Function('DB', rcSrc + '; return _quoteRepContact;');
const DBt = { settings: { uname: 'Joe Kucinski', utitle: 'President', uphone: '336-1', uemail: 'joe@x.com', cphone: '336-0' }, team: [{ name: 'Dawn Brown', title: 'Office Manager', phone: '336-2', email: 'dawn@x.com' }, { name: 'Lisa L', title: 'Office', phone: '336-3', officePhone: '336-4', email: 'lisa@x.com' }] };
const rc = RC(DBt);
ok('proposal contact = the quote\'s rep from the Team list (default: no office phone → company main number, never the mobile)', JSON.stringify(rc({ rep: 'Dawn Brown' })) === JSON.stringify({ name: 'Dawn Brown', title: 'Office Manager', phone: '336-0', email: 'dawn@x.com' }));
ok('default prints the person\'s office phone when they have one', rc({ rep: 'Lisa L' }).phone === '336-4');
ok('another person\'s details never print on a rep who isn\'t on the Team list', JSON.stringify(rc({ rep: 'Eric K' })) === JSON.stringify({ name: 'Eric K', title: '', phone: '336-0', email: '' }));
ok('the Settings fallback is used only for that same person (older quotes)', rc({ rep: 'joe kucinski' }).title === 'President' && rc({ rep: '' }).name === 'Joe Kucinski');
DBt.settings.quotePhoneMode = 'mobile';  ok('"mobile" setting prints the mobile', rc({ rep: 'Dawn Brown' }).phone === '336-2');
DBt.settings.quotePhoneMode = 'company'; ok('"company" setting prints the company main number', rc({ rep: 'Lisa L' }).phone === '336-0');
DBt.settings.quotePhoneMode = 'none';    ok('"none" setting prints no phone', rc({ rep: 'Lisa L' }).phone === '');
DBt.settings.quotePhoneMode = 'bogus';   ok('an unknown setting falls back to the default', rc({ rep: 'Lisa L' }).phone === '336-4');
ok('all 3 proposal builders use the rep contact', (quotes.match(/_quoteRepContact\(q\);   \/\/ r411/g)||[]).length === 3);

// ── View As ──
// r619 replaced the in-page View As: it now opens the viewed LOGIN in its own read-only tab, so it is the viewed person
// for everything and nothing can be saved (tests/view_as_access_r619.test.js has the details).
ok('View As opens the viewed login in its own tab', /function activateViewAs\(\)/.test(auth) && /viewas=/.test(auth));
ok('… and nothing is saved there', /!!window\.__PB_VIEW_AS/.test(auth));

// ── team job title ──
ok('Team "Job Title" saves to its own field; team.role keeps the access level', /title:       gv\('m-tmrole'\),/.test(quotes) && /role:        gv\('m-tmaccess'\) \|\| \(existing && existing\.role\) \|\| 'field',/.test(quotes) && /sv\('m-tmrole',t\.title\|\|''\);/.test(quotes));
ok('team title is pulled and pushed (omit-on-absent)', /title:        m\.title \|\| '',/.test(auth) && /\.\.\.\(\('title' in tm\) \? \{ title: tm\.title \|\| null \} : \{\}\)/.test(auth));

// ── custom role delete ──
const dc = disp.slice(disp.indexOf('async function deleteCustomRole'), disp.indexOf('function savePermChange'));
ok('deleting a custom role clears its permission entries', /delete _rp\[k\]\[roleId\];/.test(dc) && /if \(!Object\.keys\(_rp\[k\]\)\.length\) delete _rp\[k\];/.test(dc));

// ── SQL (only when the hand-run file is present — rule 73) ──
const sqlP = __dirname + '/../migrations/r411-team-title-PROD.sql';
if (fs.existsSync(sqlP)) { const sql = fs.readFileSync(sqlP, 'utf8'); ok('team.title SQL: header, additive, no default', /^-- RUN ON: PROD only/m.test(sql) && /add column if not exists title text;/.test(sql) && !/default/i.test(sql.split('\n').filter(l => !l.startsWith('--')).join('\n'))); }
else console.log('  · SQL file not in this copy — SQL check skipped');

// ── versions (r411 or later) ──
const _num = t => parseInt((t || '').replace(/\D/g, ''), 10) || 0;
ok('SHELL_VERSION / APP_BUILD r411 or later', _num((sw.match(/var SHELL_VERSION = '(r\d+)';/)||[])[1]) >= 411 && _num((html.match(/window\.APP_BUILD = 'v9 · (r\d+)';/)||[])[1]) >= 411);
ok('edited files carry ?v=r411 or later', ['core', 'quotes', 'reports', 'auth', 'dispatch'].every(f => _num((html.match(new RegExp('js/' + f + '\\.js\\?v=(r\\d+)'))||[])[1]) >= 411));
console.log(pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
