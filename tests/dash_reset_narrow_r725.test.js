// r725 — Joe 12/31: dashboard "Reset to company default" no longer worked. The saved company default held a layout
// captured in the narrow one-column view (every card x 0, width 1–3 of 12), so a reset squeezed every card into a thin
// strip down the left. Such a layout is now ignored (two-column default), and the one-column view never saves a layout.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
let pass = 0, fail = 0; const ok = (n, c) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } };
console.log('── r725 dashboard reset ignores a phone-width layout ──');
const C = fs.readFileSync(path.join(__dirname, '..', 'js', 'core.js'), 'utf8');
const fnA = (C.match(/function _dashLayoutIsNarrowSnapshot\(lay\) \{[\s\S]*?\n\}/) || [''])[0];
const fnB = (C.match(/function _dashUsableLayout\(lay\) \{[^\n]*\}/) || [''])[0];
const ctx = {}; vm.createContext(ctx); vm.runInContext(fnA + '\n' + fnB + '; this.n = _dashLayoutIsNarrowSnapshot; this.u = _dashUsableLayout;', ctx);
// the real prod company default, 12/31
const prod = [{h:32,w:1,x:0,y:0,id:'card-tools'},{h:58,w:3,x:0,y:32,id:'card-quote-pipeline'},{h:68,w:1,x:0,y:90,id:'card-open-work-orders'},{h:32,w:1,x:0,y:158,id:'card-project-progress'},{h:42,w:1,x:0,y:190,id:'card-team-journal'},{h:55,w:1,x:0,y:232,id:'card-field-activity'}];
ok('the real prod company default (12/31) is recognised as a narrow snapshot', ctx.n(prod) === true);
ok('…and is not used (two-column default instead)', ctx.u(prod).length === 0);
const good = [{id:'card-tools',x:0,y:0,w:6},{id:'card-quote-pipeline',x:6,y:0,w:6}];
ok('a normal two-column layout is kept', ctx.n(good) === false && ctx.u(good).length === 2);
const wide = [{id:'a',x:0,y:0,w:12},{id:'b',x:0,y:1,w:12}];
ok('a full-width stacked layout (chosen on a desktop) is kept', ctx.n(wide) === false);
ok('one card or none is never called a snapshot', ctx.n([{id:'a',x:0,w:1}]) === false && ctx.n([]) === false && ctx.n(null) === false);
ok('the grid build uses only a usable layout', /_dashUsableLayout\(eff\.dashLayout\)\.forEach/.test(C));
ok('reset uses only a usable company layout', /_uiPrefs\.dashLayout = _dashUsableLayout\(cd\.dashLayout\)\.slice\(\)/.test(C));
ok('the one-column view never saves a layout', /_dashGrid\.getColumn\(\) !== 12\) return;/.test(C));
ok('"Save as company default" never stores a narrow snapshot', /DB\.settings\.menuDefault\.dashLayout = _dashUsableLayout\(DB\.settings\.menuDefault\.dashLayout\)/.test(C));
// r726 (Joe 12/31: "when you click either of these 2 buttons you can't tell it"): messages were hidden behind the window
const A = fs.readFileSync(path.join(__dirname, '..', 'js', 'auth.js'), 'utf8'), IX = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
ok('r726: messages sit above the Customize windows (100600 > 100000)', /z-index:100600;box-shadow/.test(A) && !/toast\.style\.zIndex = '99999'/.test(A) && /id="modal-customize-dash"[^>]*z-index:100000/.test(IX));
ok('r726: dashboard reset says it reset', /showToast\(_companyDefaultIsSet\(\) \? 'Dashboard reset to the company default\.'/.test(C));
ok('r726: menu reset says it reset', /showToast\(_companyDefaultIsSet\(\) \? 'Menu reset to the company default\.'/.test(C));
ok('r726: Save as company default from the dashboard window says "dashboard"', /onclick="saveAsCompanyDefault\('dash'\)"/.test(IX) && /from === 'dash' \? 'Saved your dashboard/.test(C));
// r727 (Joe 12/31): the button itself changes color when pressed
const flash = (C.match(/function _cmBtnFlash\(id, doneText\) \{[\s\S]*?\n\}/) || [''])[0];
const el = { textContent:'↺ Reset to company default', style:{ background:'', color:'', borderColor:'', width:'', height:'', boxSizing:'', flex:'', minWidth:'', maxWidth:'', minHeight:'', maxHeight:'' }, setAttribute(){}, offsetWidth:166, offsetHeight:43 };
const fc = { document:{ getElementById:(id)=> id==='cd-reset-btn' ? el : null }, getComputedStyle:()=>({ width:'165.9px', height:'43.3px', boxSizing:'border-box' }), setTimeout:(f)=>{ fc._t=f; return 1; }, clearTimeout(){} };
vm.createContext(fc); vm.runInContext(flash + '; this.f = _cmBtnFlash;', fc);
fc.f('cd-reset-btn', '✓ Reset done');
ok('r727: pressed → green with a check', el.textContent === '✓ Reset done' && el.style.background === '#2e7d32' && el.style.color === '#fff');
ok('r728: size locked while green, from the CSS size (not the zoomed screen box), flex pinned', el.style.width === '165.9px' && el.style.height === '43.3px' && el.style.flex === '0 0 165.9px' && el.style.maxWidth === '165.9px');
ok('r728: the on-screen box is not used (Text size zoom made it grow)', !/getBoundingClientRect/.test(flash));
fc._t();
ok('r727: …then back to normal', el.textContent === '↺ Reset to company default' && el.style.background === '' && el.style.color === '');
ok('r728: …and the size lock is released', el.style.width === '' && el.style.height === '' && el.style.flex === '' && el.style.maxWidth === '');
fc.f('missing', 'x');
ok('r727: an id not on the page does nothing', true);
ok('r727: all four buttons flash (dashboard + menu, reset + save)', /_cmBtnFlash\('cm-reset-btn'/.test(C) && /_cmBtnFlash\('cd-reset-btn'/.test(C) && /_cmBtnFlash\(from === 'dash' \? 'cd-save-default' : 'cm-save-default'/.test(C));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
