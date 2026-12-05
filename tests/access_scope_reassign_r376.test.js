// r376 — company separation step 3 (Addendum 3 rule 70): per-person companies, "own only" switch, reassign permission,
// customer hand-over. Runs the REAL coReassignCustomers from js/core.js against a stub database, then checks the matrix
// keys, the forms, and that the database guard (prod file, mirrored on staging) uses the SAME default roles as the matrix.
const fs = require('fs');
const R = (f) => fs.readFileSync(__dirname + '/../' + f, 'utf8');
const core = R('js/core.js'), disp = R('js/dispatch.js'), quotes = R('js/quotes.js'), html = R('index.html');
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
function grab(src, name){ const i = src.indexOf('function ' + name + '('); if (i < 0) return null; let d = 0, j = src.indexOf('{', i); for (; j < src.length; j++){ if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; } return src.slice(i, j + 1); }
console.log('── r376 access: companies per person, own-only, reassign ──');

// ── central matrix keys ──
const m = disp.match(/var PERM_DEFS = (\[[\s\S]*?\n\]);/);
let PERM_DEFS = []; try { PERM_DEFS = eval(m[1]); } catch(e){}
const re = PERM_DEFS.find(p => p.key === 'cust.reassign'), oo = PERM_DEFS.find(p => p.key === 'scope.own_only');
ok('matrix has cust.reassign (CRM, overridable per person)', re && re.group === 'CRM' && re.fixed === false);
ok('cust.reassign defaults: owner + manager only (Joe 2026-12-05)', re && Object.keys(re.defaults).filter(k => re.defaults[k]).sort().join(',') === 'manager,owner');
ok('matrix has scope.own_only, OFF for every role by default', oo && oo.fixed === false && Object.values(oo.defaults).every(v => !v));
ok('scope.own_only is a restriction key (owner follows the matrix, default off — never auto-on)', /var RESTRICTION_PERMS = \[[^\]]*'scope\.own_only'/.test(disp));

// ── the database guard matches the matrix ──
const sqlPath = '/home/claude/out/r376-guard-assigned-to-PROD.sql';
const sql = fs.existsSync(sqlPath) ? fs.readFileSync(sqlPath, 'utf8') : '';
if (sql) {
  const dbRoles = (sql.match(/app_perm_or_default\('cust\.reassign', array\[([^\]]*)\]\)/) || [])[1] || '';
  ok('database guard uses the same default roles as the matrix', dbRoles.replace(/'|\s/g, '').split(',').sort().join(',') === Object.keys(re.defaults).filter(k => re.defaults[k]).sort().join(','));
  ok('database guard never lets an assigned customer go back to nobody', /NEW\.assigned_to is null and OLD\.assigned_to is not null then\s+NEW\.assigned_to := OLD\.assigned_to/.test(sql));
  ok('database guard keeps the old value silently (no error, so other edits still save)', !/raise exception/i.test(sql.split('list_assignable_people')[0]));
  ok('people list function closed to signed-out visitors', /revoke all on function public\.list_assignable_people\(\) from public, anon/.test(sql));
} else console.log('  (prod SQL file not in this checkout — guard checks skipped)');

// ── coReassignCustomers (real code, stub database) ──
const fn = grab(core, 'coReassignCustomers');
ok('core.js has coReassignCustomers', !!fn);
global._CO_PEOPLE = [{ id:'p-owner', full_name:'Owner' }, { id:'p-tech', full_name:'Tech' }];
eval('global.coPersonName = ' + grab(core, 'coPersonName').replace(/^function \w+/, 'function'));
let canReassign = true; global.coCanReassign = () => canReassign;
let audits = [], confirmed = [], sent = null, dbReturns = null;
global.auditLog = (e, t, id, d) => audits.push({ e, id, d });
global._officeHashFor = (t, r) => JSON.stringify(Object.keys(r).filter(k => k[0] !== '_').sort().map(k => [k, r[k]]));
global._markConfirmed = (t, r) => { r._sh = _officeHashFor(t, r); confirmed.push(r.id); };
global.saveDB = () => {};
global._sb = { from: () => ({ update: (v) => ({ in: (col, ids) => ({ select: async () => { sent = { v, ids }; return { data: dbReturns(ids, v) }; } }) }) }) };
eval('global.coReassignCustomers = ' + fn.replace(/^function \w+/, 'async function'));
(async () => {
  const clean = { id:'c1', name:'A', assignedTo:'p-owner' }; clean._sh = _officeHashFor('customers', clean);
  const dirty = { id:'c2', name:'B', assignedTo:'p-owner', phone:'1' }; dirty._sh = 'old-hash-unsent-edit';
  global.DB = { customers: [clean, dirty] };
  dbReturns = (ids, v) => ids.map(id => ({ id, assigned_to: v.assigned_to }));
  let r = await coReassignCustomers(['c1','c2'], 'p-tech');
  ok('one update of assigned_to only, for all chosen customers', sent && Object.keys(sent.v).join() === 'assigned_to' && sent.ids.join() === 'c1,c2');
  ok('reports changed = 2', r.changed === 2 && r.kept === 0 && r.failed === 0);
  ok('local copies updated', clean.assignedTo === 'p-tech' && dirty.assignedTo === 'p-tech');
  ok('a clean local copy is re-marked confirmed (no pointless re-send)', confirmed.indexOf('c1') >= 0);
  ok('a copy with unsent edits is NOT marked confirmed (its edits still go out)', confirmed.indexOf('c2') < 0);
  ok('one audit row per hand-over, with from/to names in old/new + a readable note', audits.length === 2 && audits[0].d.old.name === 'Owner' && audits[0].d.new.name === 'Tech' && /from Owner to Tech/.test(audits[0].d.note));
  // database kept the old value (guard) for one row
  audits = []; dbReturns = (ids) => ids.map(id => ({ id, assigned_to: id === 'c1' ? 'p-owner' : 'p-owner' }));
  clean.assignedTo = 'p-owner'; dirty.assignedTo = 'p-owner';
  r = await coReassignCustomers(['c1','c2'], 'p-tech');
  ok('when the database keeps the old person, it is reported as "not changed" and the local copy follows the database', r.kept === 2 && r.changed === 0 && clean.assignedTo === 'p-owner');
  ok('no audit row when nothing changed', audits.length === 0);
  canReassign = false; sent = null;
  r = await coReassignCustomers(['c1'], 'p-tech');
  ok('without cust.reassign nothing is sent', sent === null && r.kept === 1);
  canReassign = true; sent = null;
  r = await coReassignCustomers(['c1'], '');
  ok('never sends "nobody" (no empty person)', sent === null && r.changed === 0);

  // ── forms ──
  const mount = grab(quotes, 'custMountAssign');
  ok('customer form: Assigned-to slot exists', /id="m-casg-wrap"/.test(html));
  ok('Assigned-to picker has no "Unassigned" choice (only a disabled placeholder when never assigned)', mount && !/value="">(?!— not assigned yet)/.test(mount) && /selected disabled>— not assigned yet —/.test(mount));
  ok('people without cust.reassign see the name read-only', mount && /coCanReassign\(\)\)\)/.test(mount));
  ok('Assign to… bar only for people with cust.reassign', /_canReassign \? custAssignBarHTML/.test(quotes));
  ok('Save + Add Another clears the previous customer\'s person', /_asgW2\.innerHTML=''/.test(quotes));
  ok('the people list loads once per page (no render loop on failure)', /window\._custPeopleTried = true/.test(quotes));
  const saveCo = grab(quotes, 'uapSaveCompanies');
  ok('Companies editor saves companies + home to profiles, owner only, home must be ticked', saveCo && /from\('profiles'\)\.update\(\{ companies: list, home_company: home \}\)/.test(saveCo) && /role === 'owner'/.test(saveCo) && /list\.indexOf\(home\) < 0/.test(saveCo));
  ok('Companies editor reports a refused save (0 rows back) instead of a false "saved"', saveCo && /!r\.data \|\| !r\.data\.length/.test(saveCo));
  ok('Companies column on User Login Access', /uapCompaniesCell\(u\)/.test(quotes) && />Companies<\/th>/.test(quotes));
  ok('no company codes hard-coded in the new helpers', ['coReassignCustomers','coLoadPeople','coPersonName','custMountAssign','uapOpenCompanies','uapSaveCompanies','custAssignSelected'].every(n => { const f = grab(core, n) || grab(quotes, n); return f && !/'(TCSS|DCC)'/.test(f); }));
  ok('each new global function declared once across js/ (rule 69)', (() => { const all = fs.readdirSync(__dirname + '/../js').filter(f => f.endsWith('.js')).map(f => R('js/' + f)).join('\n'); return ['coLoadPeople','coPersonName','coCanReassign','coReassignCustomers','custMountAssign','custAssignBarHTML','custToggleSel','custSelPage','custClearSel','custAssignSelected','uapCompaniesCell','uapOpenCompanies','uapCompaniesHomeSync','uapCloseCompanies','uapSaveCompanies'].every(n => (all.match(new RegExp('function ' + n + '\\s*\\(', 'g')) || []).length === 1); })());
  // ── r377 fixes found in the live check ──
  ok('r377: hand-over audit uses old/new/note (the only fields auditLog keeps)', audits.length === 0 && /auditLog\('customer_reassigned', 'customer', row\.id, \{ old: \{/.test(core) && /auditLog\('customer_reassigned','customer',id,\{ old:/.test(quotes));
  ok('r377: company-change audit uses old/new/note', /auditLog\('user_companies_changed','profile',uid,\{ old:before, new:/.test(quotes));
  ok('r377: tick boxes have fixed size incl. min-height:0 (app-wide input rules stretched them)', (quotes.match(/width:16px;height:16px;min-width:16px;min-height:0/g) || []).length >= 3);
  ok('r377: narrowing switches read On (restricted) / Off in ⚙ Access', /On \(restricted\)<\/option>/.test(quotes) && /RESTRICTION_PERMS\.indexOf\(p\.key\) >= 0/.test(quotes));
  ok('r378: the chosen person survives a background re-draw of the list', /onchange="_custAssignTo=this\.value"/.test(quotes) && /p\.id===_custAssignTo\?' selected':''/.test(quotes) && /_custSel = \{\}; _custAssignTo = '';/.test(quotes));
  console.log('  ' + pass + ' passed, ' + fail + ' failed');
  if (fail) process.exit(1);
})();
