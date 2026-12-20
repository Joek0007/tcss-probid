// r404 (Joe 2026-12-06 2:56 PM "yes"): Ctrl+S / ⌘+S presses the main save of the window in front. Static checks that every
// plain Save button in the app is marked data-save-main (nothing stranded), that no send / print / invite / "and another" /
// "as new" / submit button is ever marked, and that the one handler follows the rules in js/savekey.js.
const fs = require('fs'), path = require('path');
const R = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const html = R('index.html'), sk = R('js/savekey.js');
const files = ['index.html'].concat(fs.readdirSync(path.join(__dirname, '..', 'js')).filter(f => f.endsWith('.js')).map(f => 'js/' + f));
let pass = 0, fail = 0;
function ok(n, c, extra){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (extra ? ' — ' + extra : '')); } }
console.log('── r404 Ctrl+S saves the window in front ──');

// every <button> with its handler + label, across the app
const buttons = [];
files.forEach(f => {
  const s = R(f), rx = /<button\b([^>]*)>([\s\S]*?)<\/button>/g; let m;
  while ((m = rx.exec(s))) {
    const a = m[1], h = a.match(/(?:onclick|data-action)=\\?["'](?:return\s+)?([\w.$]+)/);
    if (!h) continue;
    buttons.push({ f, fn: h[1], marked: /data-save-main/.test(a), label: m[2].replace(/<[^>]+>|'\s*\+\s*'|\s+/g, ' ').trim() });
  }
});
const NEVER = ['saveCustomerAndAnother','saveContactAndAnother','saveAndInviteTeamMember','duplicateContract','saveAsTemplate','saveAsCompanyDefault',
  'woNavWarnSave','qqNavWarnSave','qqSaveSiteFromQuote','woSaveSiteFromWO','saveAndPrintInvoice','printQuote','AppLock.savePinSetup','saveRFQAward','saveCheckoutModal',
  'saveFieldLogEntry','_pdSavePay','savePaymentRecord','submitTimeOffRequest','emailInvoiceDirect','createWOInvoice','saveQuoteSortDefault','saveWTRooms',
  'closeModal'];   // the count sheet's "Save &amp; Close" only closes — each count saves as it is typed
const badWords = /send|e-?mail|invite|print|another|as new|company default|leave|as a site|pdf|award|check out|submit|record payment/i;

const marked = buttons.filter(b => b.marked);
ok('main save buttons are marked across the app (index.html + the windows built in code)', marked.length >= 49 && marked.some(b => b.f !== 'index.html'), String(marked.length));
const wrong = marked.filter(b => NEVER.indexOf(b.fn) >= 0 || badWords.test(b.label));
ok('no send / email / invite / print / "and another" / "as new" / submit button is marked', wrong.length === 0, wrong.map(b => b.fn + ' "' + b.label + '"').join(', '));
const plainSave = /^(✓\s*|💾\s*|&#128190;\s*|&#10003;\s*)?Save\b/i;
const stranded = buttons.filter(b => !b.marked && plainSave.test(b.label) && NEVER.indexOf(b.fn) < 0 && !badWords.test(b.label));
ok('every plain "Save…" button is marked (nothing left out)', stranded.length === 0, stranded.map(b => b.f + ' ' + b.fn + ' "' + b.label + '"').join(', '));
ok('the customer and contact windows mark Save, not "Save + Add Another"', buttons.filter(b => b.fn === 'saveCustomer' && b.marked).length === 2 && buttons.filter(b => b.fn === 'saveContact' && b.marked).length === 1);
ok('the work order marks its Save (header + footer), not Create Invoice', buttons.filter(b => b.fn === 'saveWorkOrder' && b.marked).length === 2);
ok('Settings: both 💾 Save Settings buttons are marked', buttons.filter(b => b.fn === 'saveSettings' && b.marked).length === 2);
ok('the settings drawer is a window of its own (counts only while open)', /<div id="settings-drawer" data-save-scope>/.test(html) && /if \(el\.hasAttribute && el\.hasAttribute\('data-save-scope'\)\) return el\.classList\.contains\('open'\);/.test(sk));
ok('savekey.js is loaded once', (html.match(/<script src="js\/savekey\.js\?v=r[0-9]+"><\/script>/g) || []).length === 1);

// the handler's rules
const M = require('../js/savekey.js');
const k = o => Object.assign({ ctrlKey:false, metaKey:false, shiftKey:false, altKey:false, key:'', code:'' }, o);
ok('Ctrl+S and ⌘+S count; Shift/Alt combinations and plain S do not', M._ksIsSaveKey(k({ ctrlKey:true, key:'s' })) && M._ksIsSaveKey(k({ metaKey:true, key:'S' })) && M._ksIsSaveKey(k({ ctrlKey:true, code:'KeyS', key:'ß' }))
  && !M._ksIsSaveKey(k({ ctrlKey:true, shiftKey:true, key:'S' })) && !M._ksIsSaveKey(k({ ctrlKey:true, altKey:true, key:'s' })) && !M._ksIsSaveKey(k({ key:'s' })));
ok('the browser\'s "Save page" box is always stopped, before anything else', /if \(!_ksIsSaveKey\(e\)\) return;\s*e\.preventDefault\(\);\s*if \(e\.repeat\) return;\s*if \(_ksBlocked\(\)\) return;/.test(sk));
ok('stands down for an in-app question, the PIN lock, or no one signed in', /applock-overlay/.test(sk) && /!_currentUser\) return true/.test(sk) && /querySelectorAll\('\[data-ac\]'\)/.test(sk));
ok('it CLICKS the real button (same checks and messages as the mouse)', /btn\.click\(\);/.test(sk) && !/window\[[^\]]*save/i.test(sk));
ok('focus leaves the box before the click (so its change is counted) and comes back after', /a\.blur\(\);\s*btn\.click\(\);\s*setTimeout\(function\(\)\{ if \(a && a\.isConnected/.test(sk));
ok('front window = highest layer, then the later one in the page; otherwise the open page', /\.modal-overlay, \[data-save-scope\]/.test(sk) && /_ksZ\(a\) - _ksZ\(b\)/.test(sk) && /document\.querySelector\('\.page\.active'\)/.test(sk));
ok('r405: windows drawn as their own full-screen layer count as the front window (Review & Send, per diem, user access …)', /function _ksCoverLayers\(\)/.test(sk) && /cs\.position === 'fixed'\) \{ var r = el\.getBoundingClientRect\(\); if \(r\.width >= W \* 0\.9 && r\.height >= H \* 0\.9\) return 1;/.test(sk) && /_ksCoverLayers\(\)\.forEach\(function\(el\)\{ if \(open\.indexOf\(el\) < 0\) open\.push\(el\); \}\);/.test(sk));
ok('hidden windows and pages are skipped whole (fast)', /if \(cs\.display === 'none' \|\| cs\.visibility === 'hidden'\) return 2;/.test(sk));
ok('nothing to press → a plain message, nothing else happens', /showToast\('Nothing to save on this screen', 'info'\)/.test(sk));
ok('save buttons explain the shortcut on hover', /b\.title = 'Save \(' \+ _ksHint\(\) \+ '\)'/.test(sk));
['_ksVisible','_ksCoverLayers','_ksScopeOpen','_ksBlocked','_ksFrontScope','_ksMainSave','_ksOnKey','_ksIsSaveKey'].forEach(n => {
  const c = files.reduce((t, f) => t + (R(f).match(new RegExp('function ' + n + '\\(', 'g')) || []).length, 0);
  ok(n + ' is declared exactly once (rule 69)', c === 1, String(c));
});

console.log(pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
