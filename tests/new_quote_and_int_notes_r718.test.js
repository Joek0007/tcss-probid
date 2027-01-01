// r718 — Joe + Dawn 12/31: the sidebar "+" by Quotes opened the last quote instead of a blank one (QUICK_ADD.quotes had
// go:'qq' and nothing to clear the editor). Also found while testing: quote Internal Notes never reached the server
// (the editor keeps intNotes; the push sent internalNotes, which nothing set).
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
let pass = 0, fail = 0; const ok = (n, c) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } };
console.log('── r718 new quote is blank + internal notes sync ──');
const C = fs.readFileSync(path.join(__dirname, '..', 'js', 'core.js'), 'utf8');
const W = fs.readFileSync(path.join(__dirname, '..', 'js', 'worktracking.js'), 'utf8');
const R = fs.readFileSync(path.join(__dirname, '..', 'js', 'reports.js'), 'utf8');
const A = fs.readFileSync(path.join(__dirname, '..', 'js', 'auth.js'), 'utf8');
const IX = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
ok('sidebar + for Quotes runs qqStartNewQuote, not a bare go to the editor', /quotes:\s*\{ fn: 'qqStartNewQuote'/.test(C) && !/quotes:\s*\{ go: 'qq'/.test(C));
ok('top + New Quote uses the same path', /case 'newQuote':[\s\S]{0,200}qqStartNewQuote\(\)/.test(W));
// behaviour: run qqStartNewQuote with stubs
const fn = (C.match(/async function qqStartNewQuote\(\)\{[\s\S]*?\n\}/) || [''])[0];
async function run(dirty, answer){
  const log = []; const ctx = { _qqDirty: dirty, document: { getElementById: (id) => id==='qq-num' ? { value:'Q-1' } : null }, showConfirm: async () => { log.push('ask'); return answer; }, clearQQ: async (s) => log.push('clear:'+s), goPage: (p) => log.push('go:'+p), setTimeout: () => {}, showToast: () => {} };
  vm.createContext(ctx); vm.runInContext(fn + '; this.f = qqStartNewQuote;', ctx);
  const r = await ctx.f(); return { r, log };
}
(async () => {
  let x = await run(false, true);
  ok('clean editor: clears, then opens the editor, no question', x.r === true && x.log.join(',') === 'clear:true,go:qq');
  x = await run(true, false);
  ok('unsaved changes + Cancel: nothing cleared, stays on the quote', x.r === false && x.log.join(',') === 'ask,go:qq');
  x = await run(true, true);
  ok('unsaved changes + Start new: clears after asking', x.r === true && x.log.join(',') === 'ask,clear:true,go:qq');
  ok('save keeps internalNotes in step with the field', /internalNotes: \(document\.getElementById\('qq-int'\)\|\|\{\}\)\.value \|\| ''/.test(R));
  ok('editor shows a pulled quote\'s internalNotes', /setV\('qq-int', q\.intNotes\|\|q\.internalNotes\|\|q\.int\|\|''\)/.test(R));
  ok('both quote pushes send intNotes as internal_notes', (A.match(/internal_notes: \(\('intNotes' in q\) \? q\.intNotes : q\.internalNotes\) \|\| null/g) || []).length >= 1 && /_quoteMergePush\(q, qId, \{ background: true \}\)/.test(A));   // r719: one shared row builder
  ok('pull fills intNotes from internal_notes', /intNotes: q\.internal_notes \|\| ''/.test(A));
  ok('tokens r718 on core / worktracking / reports / auth + build', ['core','worktracking','reports','auth'].every(f => new RegExp('js/' + f + '\\.js\\?v=r7(1[8-9]|[2-9]\\d)').test(IX)) && /APP_BUILD = 'v9 · r7(1[8-9]|[2-9]\d)'/.test(IX));
  console.log((fail ? '❌' : '✅') + ' r718: ' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})();
