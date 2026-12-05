// r380 — Leads step 4b (Addendum 3 rule 71): lead permissions in the ONE central matrix (defaults = the r379 database
// arrays), the "own only" switch covers leads, and the Settings → Leads tab (js/leads.js) run against a stub database.
const fs = require('fs');
const R = (f) => fs.readFileSync(__dirname + '/../' + f, 'utf8');
const disp = R('js/dispatch.js'), leads = R('js/leads.js'), html = R('index.html');
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
console.log('── r380 leads permissions + Settings → Leads ──');

// ── matrix ──
const m = disp.match(/var PERM_DEFS = (\[[\s\S]*?\n\]);/);
let PERM_DEFS = []; try { PERM_DEFS = eval(m[1]); } catch(e){}
const on = (k) => { const p = PERM_DEFS.find(x => x.key === k); return p ? Object.keys(p.defaults).filter(r => p.defaults[r]).sort().join(',') : null; };
ok('page.leads: owner + manager (Joe D3)', on('page.leads') === 'manager,owner');
ok('lead.edit: owner + manager (Joe D3)', on('lead.edit') === 'manager,owner');
ok('lead.delete: owner + manager', on('lead.delete') === 'manager,owner');
ok('lead.reassign: owner + manager', on('lead.reassign') === 'manager,owner');
ok('leads.config: owner only', on('leads.config') === 'owner');
ok('every lead key is overridable per person (fixed:false)', ['page.leads','lead.edit','lead.delete','lead.reassign','leads.config'].every(k => { const p = PERM_DEFS.find(x => x.key === k); return p && p.fixed === false; }));
ok('no key declared twice in the matrix', new Set(PERM_DEFS.map(p => p.key)).size === PERM_DEFS.length);
ok('"own only" switch now says it covers leads too (Joe D1)', /key:'scope\.own_only',\s+label:'Sees Only Customers, Contacts, Quotes & Leads Assigned to Them'/.test(disp));

// ── the database uses the SAME default roles (rule 70/71) ──
const sqlPath = __dirname + '/../migrations/r379-leads-schema-PROD.sql';
const sql = fs.existsSync(sqlPath) ? fs.readFileSync(sqlPath, 'utf8') : '';
if (sql) {
  const arrs = (k) => { const out = []; const re = new RegExp("app_perm_or_default\\(''?" + k.replace('.', '\\.') + "''?, array\\[([^\\]]*)\\]\\)", 'g'); let x; while ((x = re.exec(sql))) out.push(x[1].replace(/'|\s/g, '').split(',').sort().join(',')); return out; };
  [['page.leads'],['lead.edit'],['lead.delete'],['lead.reassign'],['leads.config']].forEach(([k]) => {
    const a = arrs(k);
    ok('database ' + k + ' uses the matrix default roles (' + a.length + ' place(s))', a.length > 0 && a.every(x => x === on(k)));
  });
  ok('own-only in the database uses app_restricted, never app_perm_or_default (owners must never be restricted)', /app_restricted\('scope\.own_only'\)/.test(sql) && !/app_perm_or_default\('scope\.own_only'/.test(sql));
} else console.log('  (r379 SQL file not in this checkout — database comparison skipped)');

// ── Settings wiring ──
ok('Settings → Leads tab is gated by leads.config', /leads:'leads\.config'/.test(disp));
ok('opening the tab renders it', /if \(tab==='leads'\)\s+typeof renderMsLeadsSettings === 'function' && renderMsLeadsSettings\(\)/.test(disp));
ok('tab button + section + content slot exist', /data-tab="leads"/.test(html) && /id="ms-leads"/.test(html) && /id="ms-leads-content"/.test(html));
ok('js/leads.js is loaded with a version token', /<script src="js\/leads\.js\?v=r[0-9]+"><\/script>/.test(html));
ok('leads.js names no company (companies are data — rule 58)', !/['"](TCSS|DCC)['"]/.test(leads));

// ── no global name reused (rule 69) ──
const all = fs.readdirSync(__dirname + '/../js').filter(f => f.endsWith('.js')).map(f => R('js/' + f)).join('\n') + html;
const names = (leads.match(/^(?:async )?function (\w+)\(/gm) || []).map(s => s.replace(/^(async )?function /, '').replace('(', ''));
const dup = names.filter(n => (all.match(new RegExp('function ' + n + '\\(', 'g')) || []).length !== 1);
ok('every leads.js function is declared exactly once across the app (' + names.length + ' functions)', names.length > 10 && dup.length === 0);
if (dup.length) console.log('    duplicates: ' + dup.join(', '));

// ── behaviour against a stub database ──
let toasts = [], audits = [], writes = [];
global.showToast = (msg, t) => toasts.push({ msg, t });
global.auditLog = (e, t, id, d) => audits.push({ e, id, d });
global.coShortName = (c) => c === 'A1' ? 'Alpha' : c;
global.coMine = () => ({ home: 'A1', list: ['A1'], multi: false });
global.hasPermission = () => true;
global.escHtml = (s) => String(s);
global.document = { getElementById: () => null };
let reply = null;
function builder(table){
  const b = { _t: table, _patch: null,
    update(p){ this._patch = p; return this; }, insert(p){ this._patch = p; return this; },
    eq(){ return this; }, order(){ return this; },
    select(){ writes.push({ t: this._t, p: this._patch }); return Promise.resolve(reply(this._t, this._patch)); } };
  return b;
}
global._sb = { from: (t) => builder(t) };
eval(leads.replace(/^var (_ldc\w+) =/gm, 'global.$1 ='));
(async () => {
  global._ldcCo = 'A1';
  global._ldcData = { settings: null, pipelines: [{ id:'p1', label:'Sales', is_active:true, sort_order:1 }],
    stages: [ { id:'s1', pipeline_id:'p1', label:'One', kind:'open', is_active:true, sort_order:1 },
              { id:'s2', pipeline_id:'p1', label:'Two', kind:'won',  is_active:true, sort_order:2 },
              { id:'s3', pipeline_id:'p1', label:'Three', kind:'lost', is_active:true, sort_order:3 } ],
    sources: [ { id:'r1', label:'Ref', is_active:true, sort_order:1 } ], reasons: [] };

  ok('a pipeline with open + won + lost is valid', _ldcStagesOk('p1', _ldcData.stages));
  ok('a pipeline missing a won stage is not', !_ldcStagesOk('p1', _ldcData.stages.filter(x => x.kind !== 'won')));

  // retiring the only won stage is refused before anything is sent
  writes = []; toasts = [];
  await ldcRetire('stages', 's2', false);
  ok('retiring the only "won" stage is refused, nothing sent', writes.length === 0 && /one open, one won and one lost/.test(toasts[0] && toasts[0].msg));

  // changing the only lost stage to open is refused
  writes = []; toasts = []; const sel = { value: 'open' };
  await ldcSetKind('s3', sel);
  ok('changing the only "lost" stage to open is refused and the box goes back', writes.length === 0 && sel.value === 'lost');

  // rename: blank refused
  writes = []; toasts = []; const inp = { value: '   ' };
  await ldcRename('sources', 'r1', inp);
  ok('a blank name is refused and the old name comes back', writes.length === 0 && inp.value === 'Ref');

  // rename: database refuses (0 rows back) → honest message, local copy unchanged, no audit
  reply = () => ({ data: [] }); writes = []; toasts = []; audits = []; inp.value = 'Referral';
  await ldcRename('sources', 'r1', inp);
  ok('a write the database refused (0 rows) says "Not saved", keeps the old name, no audit row', /Not saved/.test(toasts[0] && toasts[0].msg) && inp.value === 'Ref' && _ldcData.sources[0].label === 'Ref' && audits.length === 0);

  // rename: duplicate name
  reply = () => ({ error: { code: '23505', message: 'dup' } }); toasts = []; inp.value = 'Other';
  await ldcRename('sources', 'r1', inp);
  ok('a name already in the list gets a plain message', /already used/.test(toasts[0] && toasts[0].msg));

  // rename: saved → local copy follows the database row, audit uses old/new/note
  reply = (t, p) => ({ data: [Object.assign({}, _ldcData.sources[0], p)] }); toasts = []; audits = []; inp.value = 'Referral';
  await ldcRename('sources', 'r1', inp);
  ok('a saved rename updates the local copy from what the database returned', _ldcData.sources[0].label === 'Referral');
  ok('audit row carries old / new / a readable note (rule 70)', audits.length === 1 && audits[0].d.old === 'Ref' && audits[0].d.new === 'Referral' && /Renamed "Ref" to "Referral"/.test(audits[0].d.note) && /Alpha/.test(audits[0].d.note));
  ok('every write is limited to the company being edited and asks for the row back', /\.eq\('id', id\)\.eq\('owner_co', _ldcCo\)\.select\('\*'\)/.test(leads));

  // moving swaps the order with the neighbour
  reply = (t, p) => ({ data: [Object.assign({}, p)] });
  writes = [];
  _ldcData.stages.forEach(x => { x.id === 's1' && (x.sort_order = 1); });
  global._sb = { from: (t) => { const b = builder(t); const u = b.update.bind(b); let id = null; b.update = (p) => { b._patch = p; return b; }; b.eq = function(col, v){ if (col === 'id') id = v; return this; }; b.select = function(){ writes.push({ t, p: this._patch, id }); return Promise.resolve({ data: [Object.assign({}, _ldcData.stages.find(x => x.id === id) || {}, this._patch)] }); }; return b; } };
  await ldcMove('stages', 's1', 1);
  ok('↓ swaps the stage with the next one (two writes, orders exchanged)', writes.length === 2 && writes[0].id === 's1' && writes[0].p.sort_order === 2 && writes[1].id === 's2' && writes[1].p.sort_order === 1);

  // settings save validates stale days
  ok('settings save checks the untouched-days range and reads the row back', /stale >= 1 && stale <= 365/.test(leads) && /from\('lead_settings'\)\.update\(patch\)\.eq\('owner_co', _ldcCo\)\.select\('\*'\)/.test(leads));
  ok('a new pipeline copies stage names from an existing pipeline (no stage names written in code)', /ldcAddPipeline/.test(leads) && /label: x\.label, kind: x\.kind/.test(leads));
  ok('the module switch says what it does (r381: the menu entry follows it)', /Turn on the Leads module for/.test(leads) && /see Leads in the menu/.test(leads));

  console.log('  ' + pass + ' passed, ' + fail + ' failed');
  if (fail) process.exit(1);
})();
