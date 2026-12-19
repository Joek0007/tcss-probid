// r551 — on an out-of-date build a person's own clock requests / lunch-flag answers / absences still reach the server
// (12/19: an old tab said "Sent" while the request sat on the phone); everything else stays blocked; toasts sit above the
// update bar. Runs the REAL write gate from auth.js with a fake Supabase client.
const fs = require('fs'), path = require('path');
const A = fs.readFileSync(path.join(__dirname, '..', 'js/auth.js'), 'utf8');
const H = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } };
function grab(src, name, pre){ const i = src.indexOf((pre || 'function ') + name + '('); if (i < 0) return ''; let d = 0, j = src.indexOf('{', i);
  for (; j < src.length; j++){ if (src[j] === '{') d++; else if (src[j] === '}'){ d--; if (!d) break; } } return src.slice(i, j + 1); }
console.log('── r551 own clock requests pass the old-build block ──');
const part = A.slice(A.indexOf('var _WRITE_RPCS = {'), A.indexOf('function _installWriteGate(sb){')) + grab(A, '_installWriteGate') + grab(A, '_writesBlocked');
const sent = [];
const fakeSb = { from: t => { const q = {}; ['insert','update','upsert','delete'].forEach(m => q[m] = function(row){ sent.push(t+':'+m+':'+(row && row.collection || '')+':'+(row && row.data && row.data.techName || '')); return Promise.resolve({ data:[1], error:null }); }); q.select = () => q; return q; }, rpc: () => Promise.resolve({}) };
const env = { window:{ _appWritesBlocked:true }, console:{ warn(){}, error(){} }, _currentUser:{ full_name:'TCSS Tech #1' } };
const G = new Function(...Object.keys(env), part + '\nreturn { _installWriteGate, _gateOwnCollRows };')(...Object.values(env));
const sb = G._installWriteGate(fakeSb);
(async () => {
  const row = (c, who) => ({ collection:c, item_id:'x', data:{ techName:who, status:'pending' }, is_active:true });
  await sb.from('app_collections').upsert(row('clockRequests', 'TCSS Tech #1'));
  ok(sent.pop() === 'app_collections:upsert:clockRequests:TCSS Tech #1', 'old build: my own "Forgot to clock?" request is sent');
  await sb.from('app_collections').upsert(row('lunchFlags', ' tcss tech #1 '));
  ok(sent.pop() === 'app_collections:upsert:lunchFlags: tcss tech #1 ', 'old build: my own lunch-flag answer is sent (name match ignores case/spaces)');
  await sb.from('app_collections').upsert(row('absences', 'TCSS Tech #1'));
  ok(sent.pop() === 'app_collections:upsert:absences:TCSS Tech #1', 'old build: my own absence report is sent');
  const before = sent.length;
  await sb.from('app_collections').upsert(row('clockRequests', 'Test Tech'));
  ok(sent.length === before, 'old build: someone else\'s request (an office decision) stays blocked');
  await sb.from('app_collections').upsert(row('payrollLog', 'TCSS Tech #1'));
  ok(sent.length === before, 'old build: other collections (payroll marks) stay blocked');
  await sb.from('app_collections').update({ is_active:false });
  ok(sent.length === before, 'old build: retiring an item (update) stays blocked');
  await sb.from('customers').upsert({ id:'c1' });
  ok(sent.length === before, 'old build: other tables stay blocked');
  await sb.from('app_collections').update({ data:{ techName:'TCSS Tech #1', usedAt:'x' } });
  ok(sent.length === before + 1, 'old build: marking my own approval as used (an update of my item) is sent');
  await sb.from('app_collections').update({ data:{ techName:'Test Tech', status:'approved' } });
  ok(sent.length === before + 1, 'old build: an office decision on someone else\'s request (update) stays blocked');
  const F = fs.readFileSync(path.join(__dirname, '..', 'js/field.js'), 'utf8');
  ok(['clockReqApprove','clockReqDeny','_crSetDecision'].every(n => { const b = F.slice(F.indexOf('async function '+n+'('), F.indexOf('async function '+n+'(') + 300); return /\n  if \(typeof _crStaleBuildStop==='function' && _crStaleBuildStop\(\)\) return false;/.test(b); }), 'old build: office approve / deny asks for a refresh first instead of saying "approved" with nothing saved');

  // the push itself runs on an old build, for any role, with only my own items and nothing retired
  const calls = [];
  const env2 = { window:{ _appWritesBlocked:true }, console:{ warn(){}, error(){} }, localStorage:{ setItem(){} }, _envKey:k=>k, _sb:{},
    _currentUser:{ full_name:'Test Office', role:'back_office' }, _OWN_COLL_KEYS:['clockRequests','lunchFlags','absences'], _isCollKey:()=>true,
    DB:{ clockRequests:[{ id:'a', techName:'Test Office' }, { id:'b', techName:'TCSS Tech #1' }], lunchFlags:[], absences:[] }, setTimeout, clearTimeout };
  env2.window.CollectionsDB = { syncArray: async (c, items, base) => { calls.push(c+':'+items.map(i=>i.id).join('|')+':'+base.length); return { ok:true }; } };
  env2.window.__collBaselines = { clockRequests:['a','b','old'] }; env2.CollectionsDB = env2.window.CollectionsDB;
  const P = new Function(...Object.keys(env2), 'var _ownCollBusy=false;' + grab(A, '_writesBlocked') + grab(A, '_pushOwnCollections', 'async function ') + grab(A, 'pushAllToCloud', 'async function ').split('\n').slice(0,4).join('\n') + '\n}\nreturn { pushAllToCloud };')(...Object.values(env2));
  await P.pushAllToCloud();
  ok(calls[0] === 'clockRequests:a:0', 'old build, office person: the push sends only my own request ("a"), retires nothing ('+calls[0]+')');
  ok(env2.window.__collBaselines.clockRequests.length === 3, 'old build: the baseline is kept for the full sync after the refresh');
  env.window._appWritesBlocked = false;
  await sb.from('customers').upsert({ id:'c1' });
  ok(sent.length === before + 2, 'current build: everything goes through as before');
  ok(/toast\.style\.bottom = Math\.max\(24, Math\.round\(window\.innerHeight - _r\.top \+ 12\)\)/.test(grab(A, 'showToast')), 'a message shows above the update bar, never behind it');
  ok(/Clock punches and your own clock requests still save\./.test(H), 'update bar says requests still save too');
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
