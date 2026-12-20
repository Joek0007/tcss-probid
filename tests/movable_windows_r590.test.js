// r590: every pop-up window moves by its title bar, fills the screen (▢ / double-click), and a backdrop click doesn't close it
const assert=require('assert'),fs=require('fs');
const W=fs.readFileSync(__dirname+'/../js/windows.js','utf8'), H=fs.readFileSync(__dirname+'/../index.html','utf8');
new Function(W);
assert.ok(/classList\.contains\('modal-overlay'\)\) \{ e\.stopImmediatePropagation\(\); e\.preventDefault\(\); \}/.test(W) && /\}, true\);/.test(W), 'backdrop click stopped in capture phase');
assert.ok(H.indexOf('js/windows.js?v=') > 0 && H.indexOf('js/windows.js?v=') < H.indexOf('js/unsaved.js?v='), 'windows.js loads before unsaved.js');
assert.ok(/'\.modal-head, \.modal-header, \[data-win-head\]'/.test(W) && /'\.modal-box, \.modal'/.test(W), 'title bars + windows covered');
assert.ok(/var lo = Math\.min\(0, vw - w\), hi = Math\.max\(0, vw - w\);/.test(W), 'moved window keeps its full width on screen');
assert.ok(/\/ z/.test(W), 'drag math divides by Text Size zoom');
assert.ok(/win-max-btn/.test(W) && /addEventListener\('dblclick'/.test(W), 'maximize button + double-click');
assert.ok(/querySelectorAll\('\[data-win-css\]'\), reset\)/.test(W), 'closing resets position/size');
assert.ok(/id="windows-css"/.test(H) && /\.modal-overlay\.win-moved-ov\{background:rgba\(0,0,0,\.12\)!important\}/.test(H) && /\.modal-overlay \.win-max\{position:fixed!important/.test(H), 'styles');
console.log('r590: movable windows ok');
// r591: a window whose overlay has its own onclick (site editor) still drags; ▢ sits by the ✕
assert.ok((W.match(/var sk = e\.target\.closest\(SKIP\); if \(sk && sk !== head && head\.contains\(sk\)\) return;/g)||[]).length===2, 'skip only title-bar controls');
assert.ok(/\.win-max-btn\{margin-left:auto;margin-right:4px\}/.test(H), 'max button next to close');
console.log('r591: drag inside onclick overlays ok');
// r592: lead window title row is a title bar; unsaved prompts = Stay / Save and Close + small leave link
const L=fs.readFileSync(__dirname+'/../js/leads.js','utf8'), C=fs.readFileSync(__dirname+'/../js/core.js','utf8');
assert.ok(/<div data-win-head="1"/.test(L), 'lead window title bar');
assert.ok(/onclick="qqNavWarnSave\(\)" class="btn btn-primary"[^>]*>Save and Close/.test(H) && /async function qqNavWarnSave\(\)/.test(H) && !/auto-saved as a draft quote/.test(C), 'quote: Save and Close, no contradictory text');
assert.ok(/onclick="woNavWarnSave\(\)" class="btn btn-primary"[^>]*>Save and Close/.test(H) && /onclick="woNavWarnStay\(\)"[^>]*>Stay on Work Order/.test(H), 'work order: Stay on Work Order / Save and Close');
console.log('r592: lead window + two-choice prompts ok');
// r593: work order ✕ uses the shared Stay / Save and Close prompt
const WO=fs.readFileSync(__dirname+'/../js/workorders.js','utf8');
assert.ok(/var ans = \(typeof window\._unsavedAsk === 'function'\) \? await window\._unsavedAsk\(\)/.test(WO) && !/okLabel:'Discard & Close'/.test(WO), 'WO close prompt = shared two-choice prompt');
console.log('r593: WO close prompt ok');
