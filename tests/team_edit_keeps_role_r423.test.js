// r423 — Team → Edit must never demote a login by accident (Addendum 4 rule 99). Found 2026-12-07 (r422 live check):
// rows downloaded from the cloud carry only `role`; the Edit form read access/systemRole only and fell back to
// Helper Tech, and a plain Save pushed that onto the person's LOGIN via set_role_by_email.
// Runs the real functions from js/quotes.js in a small fake page.
const fs = require('fs'); const vm = require('vm');
const src = fs.readFileSync(__dirname + '/../js/quotes.js', 'utf8');
let pass = 0, fail = 0;
function ok(n, c, x){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (x ? ' — ' + x : '')); } }
console.log('── r423 Team edit keeps the real role ──');

function grab(name){
  const i = src.indexOf('function ' + name + '(');
  if (i < 0) throw new Error('missing ' + name);
  let d = 0, j = src.indexOf('{', i);
  for (let k = j; k < src.length; k++){ if (src[k] === '{') d++; else if (src[k] === '}'){ d--; if (!d) return src.slice(i, k + 1); } }
}
const ROLES = ['owner','manager','back_office','estimator','lead_tech','project_manager','helper_tech','subcontractor'];
function page(loginRows){
  const els = {};
  function el(id){ return els[id] || (els[id] = { id, value: '', checked: false, style: {}, disabled: false, title: '', innerHTML: '',
    get options(){ return ROLES.map(v => ({ value: v })); } }); }
  const listeners = [];
  const rpcCalls = [];
  const ctx = {
    console, Promise, String, Object, setTimeout,
    document: { getElementById: el, addEventListener: (t, f) => listeners.push(f), querySelector: () => null },
    window: {}, DB: { team: [] }, _accessLabels: {}, escHtml: s => s,
    getRoles: () => ROLES, getRoleLabel: r => r, hasPermission: () => true, showToast: () => {},
    _currentUser: { role: 'owner' }, _teamHasLogin: () => false, onTmAccessChange: () => {}, _applyTeamModalPayGate: () => {}, _woPayRowVis: () => {}, _tmPayRowVis: () => {}, openModal: () => {},
    _sb: { rpc: (fn, args) => { rpcCalls.push([fn, args]); return Promise.resolve(fn === 'list_user_profiles' ? { data: loginRows } : { data: 1 }); } },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  const code = ['var _tmAccessOpened = null, _tmAccessTouched = false;', 'var _uapRows;', 'var _LOGIN_ROLES = ' + JSON.stringify(ROLES) + ';',
    grab('_tmAccessChanged'), grab('_tmShowLoginRole'), grab('_lookupLoginRole'), grab('_populateAccessDropdown'),
    'async ' + grab('_syncLoginRoleFromTeam'), grab('editTeamMemberV2'), grab('newTeamMemberV2')].join('\n');
  vm.runInContext(code, ctx);
  const touch = v => { el('m-tmaccess').value = v; vm.runInContext('_tmAccessTouched = true', ctx); };
  return { ctx, el, rpcCalls, touch };
}
const tick = () => new Promise(r => setTimeout(r, 5));

(async () => {
  // 1. A cloud-downloaded row (role only) opens on its role, not Helper Tech
  let p = page([]);
  p.ctx.DB.team = [{ id: 't1', name: 'Dawn Brown', email: 'dawn@x.com', role: 'manager' }];
  p.ctx.editTeamMemberV2('t1'); await tick();
  ok('a member downloaded from the cloud (only `role`) opens on that role — not Helper Tech', p.el('m-tmaccess').value === 'manager', p.el('m-tmaccess').value);

  // 2. The login's real role wins over a stale roster role
  p = page([{ email: 'tech@x.com', role: 'lead_tech' }]);
  p.ctx.DB.team = [{ id: 't2', name: 'Test Tech', email: 'tech@x.com', role: 'back_office' }];
  p.ctx.editTeamMemberV2('t2'); await tick();
  ok('a member with a login opens on the LOGIN role (roster said back_office, login lead_tech)', p.el('m-tmaccess').value === 'lead_tech', p.el('m-tmaccess').value);

  // 3. Saving without touching the box never calls set_role_by_email
  await p.ctx._syncLoginRoleFromTeam({ email: 'tech@x.com', name: 'Test Tech', access: p.el('m-tmaccess').value });
  ok('Save with the Access Level box untouched does NOT change the login role', !p.rpcCalls.some(c => c[0] === 'set_role_by_email'));

  // 4. Even the OLD bad case: box showing Helper Tech, untouched → no role change
  p = page([]);
  p.ctx.DB.team = [{ id: 't3', name: 'Lisa', email: 'lisa@x.com', role: 'back_office' }];
  p.ctx.editTeamMemberV2('t3'); await tick();
  await p.ctx._syncLoginRoleFromTeam({ email: 'lisa@x.com', name: 'Lisa', access: 'helper_tech' });
  ok('a stray value in an untouched box can never reach the login', !p.rpcCalls.some(c => c[0] === 'set_role_by_email'));

  // 5. The owner actually changes the box → login role changes
  p.touch('manager');
  await p.ctx._syncLoginRoleFromTeam({ email: 'lisa@x.com', name: 'Lisa', access: 'manager' });
  const call = p.rpcCalls.find(c => c[0] === 'set_role_by_email');
  ok('when the owner changes the box, Save sets the login role to the chosen level', !!call && call[1].p_role === 'manager' && call[1].p_email === 'lisa@x.com');

  // 6. The owner's choice is not overwritten by the login lookup arriving late
  p = page([{ email: 'tech@x.com', role: 'lead_tech' }]);
  p.ctx.DB.team = [{ id: 't4', name: 'Test Tech', email: 'tech@x.com', role: 'lead_tech' }];
  p.ctx.editTeamMemberV2('t4'); p.touch('back_office'); await tick();
  ok('a slow login lookup never overwrites what the owner already picked', p.el('m-tmaccess').value === 'back_office');

  // 7. A brand-new member's level is always applied (invites)
  p = page([]);
  p.ctx.newTeamMemberV2();
  await p.ctx._syncLoginRoleFromTeam({ email: 'new@x.com', name: 'New', access: 'helper_tech' });
  ok('a new member\'s chosen level is applied to their login', p.rpcCalls.some(c => c[0] === 'set_role_by_email'));

  // 8. Non-owners still can't change roles
  p = page([]); p.ctx._currentUser = { role: 'manager' };
  p.ctx.newTeamMemberV2();
  await p.ctx._syncLoginRoleFromTeam({ email: 'new@x.com', name: 'New', access: 'owner' });
  ok('only the owner changes login roles (unchanged)', !p.rpcCalls.some(c => c[0] === 'set_role_by_email'));

  console.log('  ' + pass + ' passed, ' + fail + ' failed');
  if (fail) process.exit(1);
})();
