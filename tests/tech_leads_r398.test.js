// r398 (Joe 2026-12-05/06): techs give us leads. 💡 My Leads + "Spotted more work" on a WO → lead_submit_tech() → the person
// set in Settings → Leads → Tech referrals; tech gets bells and a status-only list; referral bonus = ONE type per company
// (fixed $ when the job starts / % per invoice when sent or paid), taken back on void, paid through Payroll.
// The database side was proven by self-undoing tests on staging as Test Tech + Test Owner (2026-12-06): refused before
// setup, routed to the owner after, source "Tech referral", $50 flat once at Open (not at NEW, not twice), reversed on
// Void, % = 0 on draft / $50 sent on $1,000 / $60 after $1,200, payroll shows Test Tech by name+email, mark paid once,
// tech can't mark paid and sees only their own bonus, a paid bonus stays paid after a void.
const fs = require('fs');
const R = p => fs.readFileSync(__dirname + '/../' + p, 'utf8');
const tl = R('js/techleads.js'), leads = R('js/leads.js'), py = R('js/payroll.js'), html = R('index.html'), core = R('js/core.js'),
      auth = R('js/auth.js'), disp = R('js/dispatch.js'), nr = R('js/notifrules.js'), wt = R('js/worktracking.js'), wo = R('js/workorders.js'), sw = R('sw.js');
const sqlPath = __dirname + '/../migrations/r398-tech-leads-PROD.sql';
const sql = fs.existsSync(sqlPath) ? fs.readFileSync(sqlPath, 'utf8') : '';
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
function fn(src, name){
  const i = src.search(new RegExp('(async )?function ' + name + '\\('));
  if (i < 0) throw new Error('missing ' + name);
  let d = 0; for (let k = src.indexOf('{', i); k < src.length; k++){ if (src[k] === '{') d++; else if (src[k] === '}'){ d--; if (!d) return src.slice(i, k + 1); } }
}
console.log('── r398 tech leads ──');

// Permission defaults equal the database array (rule 70)
const pd = disp.match(/\{key:'lead\.submit'[^}]*defaults:\{([^}]*)\}/);
const on = pd ? pd[1].split(',').map(s => s.split(':')).filter(x => x[1].trim() === '1').map(x => x[0].trim()).sort() : [];
const dbArr = (sql.match(/app_perm_or_default\('lead\.submit', array\[([^\]]*)\]\)/) || [,''])[1].replace(/'/g, '').split(',').map(s => s.trim()).filter(Boolean).sort();
ok('lead.submit permission exists in the one matrix', !!pd);
// r432: the .sql file never ships (kept off the public site), so CI has no copy — check it only where it exists.
if (sql) {
ok('lead.submit defaults match the database array exactly (' + on.join(',') + ')', on.length > 0 && JSON.stringify(on) === JSON.stringify(dbArr));
ok('every bonus/perm check in the SQL uses the same lead.submit roles', (sql.match(/'lead\.submit',\s*\n?\s*array\[[^\]]*\]/g) || []).every(m => m.replace(/\s+/g, ' ').includes("'owner','manager','estimator','lead_tech','helper_tech','project_manager'")));
} else console.log('  (SQL file not in this copy — database checks skipped)');

// Page wiring
ok('PAGE_TITLES has myleads', /myleads:'My Leads'/.test(core));
ok('page → permission map (core) myleads = lead.submit', /'myleads':'lead\.submit'/.test(core));
ok('page → permission map (auth menu) myleads = lead.submit', /'myleads':'lead\.submit'/.test(auth));
ok('goPage draws the My Leads page', /if \(id==='myleads'\)\s*\{ if \(typeof renderMyLeadsPage==='function'\) renderMyLeadsPage\(\); \}/.test(core));
// r655: My Leads is a tab of Leads, not its own menu item — the one Leads item (hidden until set up) leads givers to it.
ok('page shell exists; the Leads menu item (hidden until set up) is the one entry', !/class="nav-item[^"]*" data-page="myleads"/.test(html) && /class="nav-item" data-page="leads"[^>]*style="display:none"/.test(html) && /id="page-myleads"/.test(html) && /id="myleads-body"/.test(html));
ok('the menu follows the Leads switch (ldApplyNav → tlkApplyNav) and needs a tech-leads person', /tlkApplyNav\(force\)/.test(leads) && /s\.module_enabled && (s\.tech_enabled && )?s\.tech_assignee/.test(tl));
ok('script loaded with a ?v= token', /<script src="js\/techleads\.js\?v=r\d+"><\/script>/.test(html));
ok('WO header button, shown per WO', /id="wo-btn-techlead"[^>]*onclick="tlkFromWO\(\)"[^>]*display:none/.test(html) && /tlkWOButton\(id\)/.test(wo));
ok('WO button goes through the WO\'s own close (unsaved edits are asked about)', /await woTryClose\(\)/.test(fn(tl, 'tlkFromWO')));

// Submit: one server function, no direct table writes, offline outbox
ok('submit uses lead_submit_tech only — no direct insert into leads', /rpc\('lead_submit_tech'/.test(tl) && !/from\('leads'\)\.insert/.test(tl));
ok('no connection → kept in an outbox and sent on reconnect', /_TLK_OUTBOX/.test(tl) && /addEventListener\('online'/.test(tl) && /offline: true/.test(fn(tl, '_tlkSend')));
ok('the tech list comes from my_referred_leads (no prices — only own bonus)', /rpc\('my_referred_leads'\)/.test(tl) && !/est_value|total_sell|invoiced/.test(tl));

// _tlkCustomerId: exact name match only, WO prefill wins; never a guess on a near name
var DB = { customers: [{ id: 'c1', name: 'Acme Corp' }, { id: 'c2', name: 'Acme Corporation' }], workOrders: [], contacts: [] };
var _tlk = { prefill: null };
eval(fn(tl, '_tlkCustomerId').replace(/^function (\w+)/, '$1 = function'));
ok('customer picked by exact name (case-insensitive)', _tlkCustomerId('acme corp') === 'c1');
ok('a near name is NOT matched (no guessing)', _tlkCustomerId('Acme') === '');
_tlk.prefill = { customer_id: 'cWO', company: 'From The WO' };
ok('the work order\'s customer is used when the name is unchanged', _tlkCustomerId('From the WO') === 'cWO');

// Settings
ok('Settings → Leads has Tech referrals (person, type, value) and Save sends them', /function _ldcTechHTML/.test(leads) && /tech_assignee: g\('ldc-tech-who'\)/.test(leads) && /tech_bonus_type:/.test(leads) && /tech_bonus_value:/.test(leads));
ok('the key redraw keeps the new fields (r396 keep-list)', /_LDC_SETTING_IDS = \[[^\]]*'ldc-tech-who','ldc-tech-type','ldc-tech-val'\]/.test(leads));
ok('percent over 100 or a negative amount is refused', /patch\.tech_bonus_value > 100/.test(leads) && /tech_bonus_value >= 0/.test(leads));

// Payroll matching: email first, then exact name; nobody guessed
var _pyBon = { end: '2026-12-12', rows: [{ tech_email: 'tech@x.test', tech_name: 'Test Tech', total: 50, n: 1, ids: ['b1'] }, { tech_email: 'z@x.test', tech_name: 'Zed Q', total: 10, n: 1, ids: ['b2'] }] };
eval(fn(py, '_pyBonusFor').replace(/^function (\w+)/, '$1 = function'));
ok('payroll bonus matched by login email', (_pyBonusFor({ name: 'T. Tech', email: 'TECH@x.test' }) || {}).total === 50);
ok('payroll bonus matched by exact name when no email', (_pyBonusFor({ name: 'zed q', email: '' }) || {}).total === 10);
ok('no match → null (shown as a warning, never put on someone else)', _pyBonusFor({ name: 'Zed', email: '' }) === null);
ok('unmatched bonuses are listed as a warning on the Payroll tab', /isn\\'t matched to anyone on this payroll list/.test(py));
ok('Mark Processed marks exactly the shown bonuses paid', /rpc\('payroll_mark_bonuses_paid', \{ p_ids: r\.bonus\.ids \}\)/.test(fn(py, 'markPayrollProcessed')));
ok('weekly summary CSV + print carry a Referral Bonus column', /'Referral Bonus \$'/.test(py) && /<th>Referral bonus<\/th>/.test(py));
ok('someone with a bonus but no hours still gets a card', /\|\| !!r\.bonus;/.test(py));

// Reports
ok('Leads report: by referrer + bonuses list + CSV', /Leads by referrer/.test(leads) && /Referral bonuses earned/.test(leads) && /'Bonus earned', 'Tech', 'Lead'/.test(leads));
ok('manual Mark paid uses lead_bonus_mark_paid', /rpc\('lead_bonus_mark_paid'/.test(leads));

// Notifications
ok('rule: New tech lead → assigned person (lead/assigned, record owner)', /name:'New tech lead → assigned person', module:'lead', event:'assigned'/.test(nr));
ok('rule: Lead update → referring tech (lead/status, bell)', /name:'Lead update → referring tech', module:'lead', event:'status', status:''/.test(nr));
ok('seed version 11 or later so existing companies get them once', /notifDefaultsSeededV\)>=(1[1-9]|[2-9]\d)/.test(nr) && /notifDefaultsSeededV = (1[1-9]|[2-9]\d);/.test(nr));
ok('a lead bell for someone without Leads opens 💡 My Leads', /fallback:\{ page:'myleads'/.test(wt) && /m\.fallback && canPage\(m\.fallback\.page\)/.test(wt));

// SQL file
if (sql) {
ok('prod SQL file has the RUN ON header', /^-- RUN ON: PROD/.test(sql));
ok('referral link can only be written by the submit function', /fn_lead_referral_guard/.test(sql) && /probid\.lead_submit/.test(sql));
ok('bonus table: RLS on, no client write policies', /alter table public\.lead_bonuses enable row level security/.test(sql) && !/on public\.lead_bonuses for (insert|update|delete|all) to authenticated/.test(sql));
ok('flat bonus: earned when leaving a "Not started" status, never guessed without flags', /notStarted/.test(sql) && /if v_ns is null then return NEW; end if;/.test(sql));
ok('% bonus: drafts and voids do not count; paid bonuses are not taken back', /not in \('void','draft'\)/.test(sql) && /b\.paid_at is null and not v_live/.test(sql));
ok('lost bell is kind and gives no reason', /didn''t move forward this time\. Thanks for sending it/.test(sql) && !/lost_reason/.test(sql.slice(sql.indexOf('function public.fn_lead_referral_feedback'), sql.indexOf('trg_lead_referral_feedback'))));
} else console.log('  (SQL file not in this copy — database checks skipped)');
ok('no TCSS value hardwired in the new code', !/tcss|asheboro|Victoria|Dawn/i.test(tl + sql.replace(/-- .*$/mg, '')));

// Build bumps
ok('build r398 everywhere', /APP_BUILD = 'v9 · r(39[89]|[4-9]\d\d)'/.test(html) && /SHELL_VERSION = 'r(39[89]|[4-9]\d\d)'/.test(sw));
['core','dispatch','worktracking','payroll','workorders','notifrules','auth','leads','techleads'].forEach(f => ok(f + '.js ?v=r398', new RegExp('js/' + f + '\\.js\\?v=r(39[89]|[4-9]\\d\\d)').test(html)));

console.log(pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
