// r381 — Leads step 4c (Addendum 3 rule 71): the Leads page (board/list/form/timeline/assign/delete), the menu entry
// that follows the module switch, the page routing, the r380 follow-ups, and the r381 database changes (backup + delete guard).
const fs = require('fs');
const R = (f) => fs.readFileSync(__dirname + '/../' + f, 'utf8');
const leads = R('js/leads.js'), auth = R('js/auth.js'), core = R('js/core.js'), html = R('index.html');
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
console.log('── r381 Leads page ──');

// ── wiring ──
ok('menu entry exists, hidden until the module check says so', /<a class="nav-item" data-page="leads" href="#\/leads" style="display:none">/.test(html));
ok('page container + body slot exist', /id="page-leads"/.test(html) && /id="leads-body"/.test(html));
ok('direct navigation is gated by page.leads (core + nav maps)', /'leads':'page\.leads'/.test(core) && /'leads':'page\.leads'/.test(auth));
ok('opening the page renders it', /if \(id==='leads'\)\s+\{ if \(typeof renderLeadsPage==='function'\) renderLeadsPage\(\); \}/.test(core));
ok('menu check runs after every nav enforcement (owner path and everyone else)', (auth.match(/if \(typeof ldApplyNav === 'function'\) ldApplyNav\(\);/g) || []).length === 2);
ok('saving Settings → Leads re-checks the menu', /ldApplyNav\(true\)/.test(leads));
ok('leads load by direct query, deleted ones excluded, never through the local sync', /q\('leads'\)\.is\('deleted_at', null\)/.test(leads) && !/DB\.leads/.test(leads));
ok('no company named in leads.js (rule 58)', !/['"](TCSS|DCC)['"]/.test(leads));
const all = fs.readdirSync(__dirname + '/../js').filter(f => f.endsWith('.js')).map(f => R('js/' + f)).join('\n') + html;
const names = (leads.match(/^(?:async )?function (\w+)\(/gm) || []).map(s => s.replace(/^(async )?function /, '').replace('(', ''));
const dup = names.filter(n => (all.match(new RegExp('function ' + n + '\\(', 'g')) || []).length !== 1);
ok('every leads.js function declared exactly once across the app (' + names.length + ')', names.length > 40 && dup.length === 0);
if (dup.length) console.log('    duplicates: ' + dup.join(', '));
ok('every script tag has an r-number token for the edited files', /js\/leads\.js\?v=r[0-9]+/.test(html) && /js\/auth\.js\?v=r[0-9]+/.test(html) && /js\/core\.js\?v=r[0-9]+/.test(html));

// ── r380 follow-ups ──
ok('retired rows fade only the name, not the Restore button', /\.ldc-row\.retired input\.ldc-lbl/.test(leads) && !/\.ldc-row\.retired\{opacity/.test(leads));
ok('module switch reads "Turn on the Leads module for …"', /Turn on the Leads module for/.test(leads));
ok('moving an item up/down is audited', /Moved "' \+ row\.label/.test(leads));

// ── database file (prod) ──
const sqlPath = __dirname + '/../migrations/r381-backup-lead-tables-PROD.sql';
const sql = fs.existsSync(sqlPath) ? fs.readFileSync(sqlPath, 'utf8') : '';
if (sql) {
  ok('prod file says where to run it', /^-- RUN ON: PROD only/.test(sql));
  ok('backup list gains all 7 lead tables', ['leads','lead_activities','lead_pipelines','lead_stages','lead_sources','lead_lost_reasons','lead_settings'].every(t => sql.includes("'" + t + "'")));
  ok('soft delete needs lead.delete (owner + manager) — the old value is kept otherwise', /if NEW\.deleted_at is distinct from OLD\.deleted_at then\s+if not public\.app_perm_or_default\('lead\.delete', array\['owner','manager'\]\) then\s+NEW\.deleted_at := OLD\.deleted_at/.test(sql));
  ok('a new lead can never arrive already deleted', /NEW\.deleted_at := null; NEW\.deleted_by := null;/.test(sql));
} else console.log('  (r381 SQL file not in this checkout — database checks skipped)');

// ── behaviour against a stub database ──
let toasts = [], audits = [], calls = [];
global.showToast = (m, t) => toasts.push({ m, t });
global.auditLog = (e, t, id, d) => audits.push({ e, id, d });
global.coShortName = (c) => c;
global.coPersonName = (id) => ({ u1: 'Owner One', u2: 'Tech Two' })[id] || '';
global.escHtml = (s) => String(s);
let perms = { 'lead.edit': true, 'lead.reassign': true, 'lead.delete': true, 'page.leads': true };
global.hasPermission = (k) => !!perms[k];
global._currentUser = { id: 'u1', role: 'manager', companies: ['C1'], home_company: 'C1' };
global.coMine = () => ({ home: 'C1', list: ['C1'], multi: false });
const els = {};
global.document = { getElementById: (id) => els[id] || null, querySelector: () => null, body: { appendChild(){} }, createElement: () => ({ set innerHTML(v){}, firstChild: null }) };
let reply = () => ({ data: [] });
function q(table){ const b = { t: table, op: 'select', patch: null, filters: [],
  select(){ calls.push({ t: this.t, op: this.op, patch: this.patch, filters: this.filters }); return Object.assign(Promise.resolve(reply(this.t, this.op, this.patch, this.filters)), this); },
  update(p){ this.op = 'update'; this.patch = p; return this; }, insert(p){ this.op = 'insert'; this.patch = p; return this; },
  eq(c, v){ this.filters.push([c, v]); return this; }, in(){ return this; }, is(){ return this; }, order(){ return this; }, limit(){ return this; } };
  return b; }
global._sb = { from: q };
global.showConfirm = async () => true;
eval(leads.replace(/^var (_ldc?\w*|_LD\w+|_LDC\w+) =/gm, 'global.$1 ='));

(async () => {
  // module check: only my companies with the switch on
  reply = (t) => t === 'lead_settings' ? { data: [{ owner_co: 'C1', module_enabled: true }, { owner_co: 'C2', module_enabled: true }, { owner_co: 'C3', module_enabled: false }] } : { data: [] };
  let cos = await ldEnabledCompanies(true);
  ok('module check: a non-owner gets only their own companies that have the module on', cos.join() === 'C1');
  global._currentUser.role = 'owner'; cos = await ldEnabledCompanies(true);
  ok('module check: an owner gets every company with the module on', cos.join() === 'C1,C2');
  global._currentUser.role = 'manager';
  perms['page.leads'] = false;
  const navEl = { style: { _d: '', removeProperty(){ this._d = ''; }, setProperty(k, v){ this._d = v; } }, closest: () => null };
  global.document.querySelector = (s) => s === '.nav-item[data-page="leads"]' ? navEl : null;
  await ldApplyNav(true);
  ok('menu entry hidden without page.leads even when the module is on', navEl.style._d === 'none');
  perms['page.leads'] = true; await ldApplyNav(true);
  ok('menu entry shown with page.leads + module on', navEl.style._d === '');
  reply = (t) => t === 'lead_settings' ? { data: [{ owner_co: 'C1', module_enabled: false }] } : { data: [] };
  await ldApplyNav(true);
  ok('menu entry hidden when the module is off', navEl.style._d === 'none');

  // set up a loaded board
  Object.assign(global._ld, { cos: ['C1'], co: 'C1', pipe: 'p1', loaded: true,
    pipes: [{ id: 'p1', owner_co: 'C1', label: 'Sales', is_active: true, sort_order: 1 }],
    stages: [{ id: 'sOpen', pipeline_id: 'p1', owner_co: 'C1', label: 'New', kind: 'open', is_active: true, sort_order: 1 },
             { id: 'sWon', pipeline_id: 'p1', owner_co: 'C1', label: 'Won', kind: 'won', is_active: true, sort_order: 2 },
             { id: 'sLost', pipeline_id: 'p1', owner_co: 'C1', label: 'Lost', kind: 'lost', is_active: true, sort_order: 3 }],
    sources: [], reasons: [{ id: 'r1', owner_co: 'C1', label: 'Price', is_active: true }],
    leads: [{ id: 'L1', owner_co: 'C1', pipeline_id: 'p1', stage_id: 'sOpen', status: 'open', title: 'Big job', assigned_to: 'u2', est_value: 5000 }] });
  const board = _ldBoardHTML();
  ok('board draws one column per active stage, card in its column, value total shown', (board.match(/class="ld-col"/g) || []).length === 3 && /Big job/.test(board) && /\$5,000/.test(board));
  ok('cards are draggable only for people who can edit', /draggable="true"/.test(board));
  perms['lead.edit'] = false;
  ok('…and not draggable without lead.edit, no "+ Add lead"', /draggable="false"/.test(_ldBoardHTML()) && !/\+ Add lead/.test(_ldBoardHTML()));
  calls = []; toasts = [];
  await ldMoveStage('L1', 'sWon');
  ok('without lead.edit a move is refused before anything is sent', calls.length === 0 && /view leads but not change/.test(toasts[0].m));
  perms['lead.edit'] = true;

  // moving to Lost asks for a reason; cancelling sends nothing
  eval('ldAskLost = async () => null');
  calls = [];
  await ldMoveStage('L1', 'sLost');
  ok('moving to a Lost stage asks why; cancelling sends nothing', calls.length === 0);
  eval("ldAskLost = async () => ({ reasonId: 'r1', note: 'too high' })");
  reply = (t, op, p) => ({ data: [Object.assign({}, _ld.leads[0], p, { status: 'lost' })] });
  calls = [];
  await ldMoveStage('L1', 'sLost');
  ok('…choosing a reason sends stage + reason + note in one update and reads the row back', calls.length === 1 && calls[0].op === 'update' && calls[0].patch.stage_id === 'sLost' && calls[0].patch.lost_reason_id === 'r1' && calls[0].patch.lost_note === 'too high');
  ok('local copy follows what the database returned', _ld.leads[0].status === 'lost');
  reply = (t, op, p) => ({ data: [Object.assign({}, _ld.leads[0], p, { status: 'open' })] });
  await ldMoveStage('L1', 'sOpen');
  ok('moving out of Lost clears the reason', calls[calls.length - 1].patch.lost_reason_id === null);

  // refused update (0 rows) → honest message, local copy untouched
  reply = () => ({ data: [] }); toasts = [];
  const before = JSON.stringify(_ld.leads[0]);
  await ldMoveStage('L1', 'sWon');
  ok('a move the database refused says "Not saved" and changes nothing locally', /Not saved/.test(toasts[0].m) && JSON.stringify(_ld.leads[0]) === before);

  // list view sorts by next action, overdue in red
  _ld.leads.push({ id: 'L2', owner_co: 'C1', pipeline_id: 'p1', stage_id: 'sOpen', status: 'open', title: 'Second', next_action_date: '2000-01-01', assigned_to: 'u1' });
  _ld.status = 'open';
  const list = _ldListHTML();
  ok('list: leads with the earliest next action first, overdue shown in red', list.indexOf('Second') < list.indexOf('Big job') && /color:#c62828;font-weight:700/.test(list));
  _ld.q = 'second';
  ok('search filters by name / company / contact / person', _ldFiltered().length === 1);
  _ld.q = '';

  // delete: refused by database (deleted_at stays null) → not removed locally
  reply = () => ({ data: [{ id: 'L2', deleted_at: null }] }); toasts = [];
  await ldDelete('L2');
  ok('a delete the database kept off (no permission) is reported and the lead stays', /Not (deleted|trashed)/.test(toasts[0].m) && _ld.leads.some(l => l.id === 'L2'));
  reply = () => ({ data: [{ id: 'L2', deleted_at: '2026-12-05T00:00:00Z' }] }); audits = [];
  await ldDelete('L2');
  // r721: the database records the trash (fn_audit_row_change, deleted_at set → "Deleted"); the app no longer writes its own line.
  ok('a real delete removes it locally (the database records the trash — no app audit line)', !_ld.leads.some(l => l.id === 'L2') && !audits.some(a => a.e === 'lead_deleted'));
  ok('delete is a soft delete (update of deleted_at), never a hard delete', /from\('leads'\)\.update\(\{ deleted_at:/.test(leads) && !/from\('leads'\)\.delete\(/.test(leads));

  // activity: only manual types offered; blank refused
  ok('the activity form offers only call / email / text / meeting / note', /\[\['call', 'Call'\], \['email', 'Email'\], \['text', 'Text'\], \['meeting', 'Meeting'\], \['note', 'Note'\]\]/.test(leads));
  els['ld-a-type'] = { value: 'call' }; els['ld-a-body'] = { value: '   ' }; toasts = []; calls = [];
  await ldAddActivity('L1');
  ok('a blank activity is refused before anything is sent', calls.length === 0 && /Write what happened/.test(toasts[0].m));

  // save: new lead without reassign permission does not send assigned_to (the database assigns the creator)
  ok('a new lead sends assigned_to only when the person may pick someone (else the database assigns the creator)', /if \(wantAsg\) row\.assigned_to = wantAsg;/.test(leads) && /canReassign\s*\n?\s*\? '<select id="ld-f-asg"/.test(leads));
  ok('a reassignment the database kept is reported, not shown as saved', /the assignment was kept/.test(leads));
  ok('every reassignment is audited with old / new / note', /auditLog\('lead_reassigned', 'lead', l\.id, \{ old: \{ id: l\.assigned_to/.test(leads));
  ok('Lost needs a reason in the form too', /stage\.kind === 'lost' && !g\('ld-f-lost'\)/.test(leads));

  console.log('  ' + pass + ' passed, ' + fail + ' failed');
  if (fail) process.exit(1);
})();
