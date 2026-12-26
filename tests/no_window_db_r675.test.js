// r675 — the app's DB is a LEXICAL global (window.DB is undefined). Code that read window.DB silently saw nothing:
// tool tags never printed ("Tool not found"), the Notification Rules kill switch never switched (r674).
const fs = require('fs'), path = require('path'), vm = require('vm');
const R = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } };

// 1) guard: no code line reads window.DB except as the fallback after the lexical DB
const files = fs.readdirSync(path.join(__dirname, '..', 'js')).filter(f => f.endsWith('.js'));
const bad = [];
for (const f of files) R('js/' + f).split('\n').forEach((ln, i) => {
  const code = ln.replace(/\/\/.*$/, '');
  if (/window\.DB\b/.test(code) && !/typeof DB !== 'undefined'/.test(code)) bad.push(f + ':' + (i + 1));
});
ok(bad.length === 0, 'no js file reads window.DB without trying the real (lexical) DB first' + (bad.length ? ' — ' + bad.join(', ') : ''));

// 2) run the real tool-tag code with a lexical DB, like the app
const T = R('js/tooltags.js');
const ctx = { toasts: [], opened: [], setTimeout: (f) => 0, document: { createElement: () => ({ toDataURL: () => 'data:image/png;base64,AAA' }), head: { appendChild(){} } } };
ctx.window = { JsBarcode: function(){}, open: function(){ const doc = { html: '', write(h){ this.html += h; }, close(){} }; const w = { document: doc, focus(){}, print(){} }; ctx.opened.push(w); return w; } };
vm.createContext(ctx);
vm.runInContext("const DB = { tools: [ { id: 't1', tag: 'TCSS-001', name: 'Hammer Drill' }, { id: 't2', tag: '', name: 'No tag' }, { id: 't3', tag: 'TCSS-003', name: 'Splicer' } ], settings: { cname: 'Total Communications Systems & Solutions, Inc.', cabbr: 'TCSS', cphone: '336-629-7474', tagLabelW: '2in' } };" +
  "function showToast(m){ toasts.push(m); } function hasPermission(){ return true; } function escHtml(s){ return String(s); }", ctx);
vm.runInContext(T, ctx);
// make the promise resolve synchronously enough
async function run(){
  vm.runInContext("window.printToolTag('t1')", ctx); await new Promise(r => setImmediate(r));
  const one = ctx.opened[0] && ctx.opened[0].document.html;
  ok(!ctx.toasts.includes('Tool not found') && !!one, '🏷️ Tag finds a real tool and opens the print window (said "Tool not found" before r675)');
  ok(one && /TCSS-001/.test(one) && /PROPERTY OF/.test(one), 'the label carries the tool\'s tag number');
  ok(one && /<div class="nm">TCSS<\/div>/.test(one) && /336-629-7474/.test(one), 'company short name (Settings cabbr) + phone on the label, not the long legal name');
  ok(one && /width:2in/.test(one), 'label size comes from Settings (tagLabelW)');
  vm.runInContext("window.printAllToolTags()", ctx); await new Promise(r => setImmediate(r));
  const all = ctx.opened[1] && ctx.opened[1].document.html;
  ok(all && /Asset Tags \(2\)/.test(all) && /TCSS-003/.test(all) && !/No tag/.test(all), 'Print Tags prints every tool that has a tag (2 of 3)');
  console.log('\n' + pass + ' passed, ' + fail + ' failed'); if (fail) process.exit(1);
}
run();
