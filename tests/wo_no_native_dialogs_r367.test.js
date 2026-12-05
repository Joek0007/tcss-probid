// r367 — staging 2026-12-04: deleting a WO expense opened a native confirm() that froze the page (Addendum 2 rules 16/32).
const fs = require('fs');
const wo = fs.readFileSync(__dirname + '/../js/workorders.js', 'utf8');
const core = fs.readFileSync(__dirname + '/../js/core.js', 'utf8');
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
console.log('── r367 no native dialogs on the work order screen ──');
const code = wo.replace(/\/\*[\s\S]*?\*\//g,'').replace(/(^|[^:'"\\])\/\/.*$/gm,'$1');
const natives = (code.match(/[^.\w](confirm|prompt|alert)\(/g) || []);
ok('workorders.js has no native confirm/prompt/alert except the guarded showConfirm fallback (1)', natives.length <= 1 && (!natives.length || /: confirm\('No labor hours or expenses/.test(code)));
['async function deleteWorkOrder','async function deleteWOLabor','async function deleteWOExpense','async function deleteWOPart','async function deleteWODoc','async function releaseReservedPart','async function wtOpenFromWorkOrder']
  .forEach(sig => { const i = wo.indexOf(sig); const body = wo.slice(i, wo.indexOf('\n}', i)); ok(sig.replace('async function ','') + ' asks with the in-app showConfirm', i >= 0 && /await showConfirm\(/.test(body)); });
ok('renameWODoc uses the in-app showPrompt (keeps the current name as the default)', /await showPrompt\('Rename document', .*\{ value: base, okLabel:'Rename' \}\)/.test(wo));
// run the real showPrompt
const src = core.slice(core.indexOf('function showPrompt('), core.indexOf('function showChoice('));
let listeners = [], nodes = {};
const doc = {
  getElementById: id => nodes[id] || null,
  body: { insertAdjacentHTML: (_, html) => { const m = html.match(/value="([^"]*)"/); nodes['app-prompt-input'] = { value: m ? m[1] : '', focus(){}, select(){} };
    nodes['app-prompt-modal'] = { remove(){ delete nodes['app-prompt-modal']; }, addEventListener: (t, f) => nodes._click = f }; } },
  addEventListener: (t, f) => listeners.push(f), removeEventListener: () => {}
};
const showPrompt = new Function('document', 'setTimeout', src + '; return showPrompt;')(doc, f => f());
(async function(){
  const p = showPrompt('Rename', 'msg', { value: 'Site photo' });
  ok('default value shown', nodes['app-prompt-input'].value === 'Site photo');
  nodes['app-prompt-input'].value = 'Panel photo';
  nodes._click({ target: { closest: () => ({ getAttribute: () => 'ok' }) } });
  ok('OK returns the typed text', (await p) === 'Panel photo');
  const p2 = showPrompt('Rename', 'msg', {});
  nodes._click({ target: { closest: () => ({ getAttribute: () => 'cancel' }) } });
  ok('Cancel returns null (caller stops)', (await p2) === null);
  console.log('  ' + pass + ' passed, ' + fail + ' failed');
  if (fail) process.exit(1);
})();
