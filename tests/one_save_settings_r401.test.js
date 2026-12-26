// r401 (Joe 2026-12-06 12:29 PM): every Settings tab is saved by the ONE 💾 Save Settings (top + bottom). Runs the real
// saveAllSettings() with stand-in save functions to prove: only changed groups save; loadSettings / the cloud push are held
// during the run and done ONCE at the end; a failing group (validation / permission message) doesn't stop the others,
// stays marked changed, and skips the final refill; one summary message. Plus static checks that no tab kept its own
// save button and that every old saver is still registered (nothing stranded).
const fs = require('fs');
const R = p => fs.readFileSync(__dirname + '/../' + p, 'utf8');
const html = R('index.html'), sg = R('js/settingsave.js'), wt = R('js/worktracking.js'), core = R('js/core.js'), disp = R('js/dispatch.js'), py = R('js/payroll.js');
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
console.log('── r401 one Save Settings for every tab ──');

// ---- static: no tab keeps its own save button; every old saver is registered; the main ids match the main save ----
const settingsHtml = html.slice(html.indexOf('<div class="page" id="page-settings"'), html.indexOf('<!-- end page-settings -->'));
const OLD = ['saveDCCBrand','saveFieldSettings','saveAccessPolicy','saveSecuritySettings','saveTermsAdmin','saveEmailTemplates','saveClickSendSettings','saveEmailSendSettings','saveNotificationSettings','saveMarginFloors','savePaymentTerms','saveMsTimeSettings'];
ok('no per-tab save button left on the Settings page', OLD.every(f => settingsHtml.indexOf('onclick="' + f + '(') < 0));
ok('no per-tab save button built in code (margin floors, payment terms, time & payroll)', !/onclick="saveMarginFloors\(\)"/.test(core) && !/onclick="savePaymentTerms\(\)"/.test(disp) && !/onclick="saveMsTimeSettings\(\)"/.test(py));
ok('exactly two buttons on the page call Save Settings (top + bottom)', (settingsHtml.match(/onclick="saveSettings\(\)"/g) || []).length === 2);
ok('every old saver is registered in the one save (nothing stranded)', OLD.every(f => new RegExp("save:'" + f + "'").test(sg)));
ok('every old saver still exists', OLD.every(f => new RegExp('function ' + f + '\\(').test(wt + core + disp + py + R('js/permissions.js'))));
ok('the Notifications tab no longer says NOT to use Save Settings', !/<b>not<\/b> the “Save Settings” button/.test(html));
const mainSrc = (wt.match(/function _saveMainSettings\(\) \{[\s\S]*?\n\}/) || [''])[0];
const mainIds = Array.from(new Set((mainSrc.match(/gv\('([a-z0-9-]+)'\)|getElementById\('([a-z0-9-]+)'\)/g) || []).map(m => m.replace(/^.*\('|'\)$/g, '')))).filter(id => id !== 'company-badge').sort();
const sgMain = (sg.match(/var _SG_MAIN_IDS = \[([\s\S]*?)\];/) || [, ''])[1].replace(/['\s]/g, '').split(',').filter(Boolean).sort();
ok('the main group tracks exactly the boxes the main save reads (' + mainIds.length + ')', mainIds.length > 25 && JSON.stringify(mainIds) === JSON.stringify(sgMain));
ok('saveSettings() = the one combined save', /function saveSettings\(\)\{ return \(typeof saveAllSettings === 'function'\) \? saveAllSettings\(\) : _saveMainSettings\(\); \}/.test(wt));
ok('script loaded', /<script src="js\/settingsave\.js\?v=r\d+"><\/script>/.test(html));
ok('leaving a tab or the Settings page asks first', /settingsLeaveGuard\(function\(\)\{ switchMsTab\(tab\); \}, _sgActiveTab\(\)\)/.test(disp) && /settingsLeaveGuard\(function\(\)\{ goPage\(id, true\); \}\)/.test(core));
ok('the question has Save / Discard / Keep editing; ✕ and Esc = keep editing', /data-ac="stay">Stay on Settings/.test(sg) && /data-ac="discard"[^>]*>Leave without saving/.test(sg) && /data-ac="save">Save and Close/.test(sg) && /aria-label="Close">&#x2715;/.test(sg) && /'Escape'\) \{ e\.stopPropagation\(\); done\('stay'\)/.test(sg));
ok('the clause library reset (saves itself after asking) does not mark it changed', /resetTermsAdmin/.test(sg));


// r402: Margin Floors + Payment Terms typing goes to a WORKING COPY — found live: Discard showed the typed 41 again because
// typing wrote straight into DB.marginFloors / DB.settings.paymentTerms (and any later save could store it unasked)
const nc = s => s.replace(/\/\/.*$/mg, '');
const mfu = nc((core.match(/function mfUpdateRow\([\s\S]*?\n\}/) || [''])[0]), ptu = nc((disp.match(/function updatePaymentTerm\([\s\S]*?\n\}/) || [''])[0]);
ok('typing a margin floor edits the working copy, never DB.marginFloors', /_mfWork\(\)/.test(mfu) && !/DB\.marginFloors\s*=/.test(mfu));
ok('typing a payment term edits the working copy, never DB.settings', /_ptWork\(\)/.test(ptu) && !/DB\.settings/.test(ptu));
ok('both editors draw the working copy while it exists', /var list = _mfDraft \|\| _getMFList\(\);/.test(core) && /var terms = _ptDraft \|\| getPaymentTermsList\(\);/.test(disp));
ok('Save stores the working copy and clears it', /DB\.marginFloors = list; _mfDraft = null;\s*saveDB\(\);\s*var note/.test(core) && /_ptCommit\(terms\);\s*saveDB\(\);\s*\/\/ Refresh all payment terms/.test(disp));
ok('Discard drops the working copy (both)', /reload:_sgCall\('mfDiscardDraft'\)/.test(sg) && /reload:_sgCall\('ptDiscardDraft'\)/.test(sg) && /function mfDiscardDraft\(\)\{ _mfDraft = null; renderMarginFloorsEditor\(\); \}/.test(core) && /function ptDiscardDraft\(\)\{ _ptDraft = null; renderMsPaymentTerms\(\); \}/.test(disp));
ok('add / remove / reorder still store right away (as before)', /DB\.marginFloors = list; _mfDraft = null;\s*saveDB\(\);\s*renderMarginFloorsEditor/.test(core) && (disp.match(/_ptCommit\(terms\);\s*saveDB\(\); renderMsPaymentTerms\(\);/g) || []).length === 3);

// ---- behaviour: run the real saveAllSettings ----
(async function(){
  global.window = global;
  const log = [], toasts = [];
  let pushes = 0, refills = 0;
  window.showToast = (m, t) => toasts.push({ m, t: t || 'info' });
  window.loadSettings = () => { refills++; log.push('loadSettings'); };
  window._pushSettingsToSupabase = () => { pushes++; log.push('push'); };
  window.flashSavedBtn = () => {};
  window.__settingsBaseline = {};   // r676: a real session has downloaded the settings before Save works
  window._saveMainSettings = () => { log.push('main'); window._pushSettingsToSupabase(); window.showToast('Settings saved', 'success'); };
  window.saveDCCBrand = () => { log.push('dcc'); window._pushSettingsToSupabase(); window.showToast('DCC brand saved', 'success'); };
  window.saveEmailTemplates = () => { log.push('emailtpl'); window._pushSettingsToSupabase(); window.loadSettings(); window.showToast('Email templates saved', 'success'); };
  window.saveEmailSendSettings = () => { log.push('mail'); window.showToast('Sending domain looks wrong — e.g. yourcompany.com', 'error'); };
  window.saveMsTimeSettings = () => { log.push('time'); window._pushSettingsToSupabase(); window.showToast('Time & Payroll settings saved', 'success'); };
  window.saveFieldSettings = () => { log.push('field'); };
  const M = require('../js/settingsave.js');
  const el = (id, sel) => ({ id, closest: s => (sel && s === sel) ? {} : (s === '.ms-section' ? { id: 'ms-x' } : null) });

  // 1) nothing changed → only the main save runs; one push; no refill
  let r = await M.saveAllSettings();
  ok('nothing changed: only the main settings save', JSON.stringify(log) === JSON.stringify(['main', 'push']) && r.ok && r.saved.join() === 'Company & defaults');
  ok('… and one plain "Settings saved" message', toasts.length === 1 && toasts[0].m === 'Settings saved' && toasts[0].t === 'success');

  // 2) DCC + email templates + time changed → each saves once, loadSettings + push held then done ONCE at the end
  log.length = 0; toasts.length = 0; pushes = 0; refills = 0;
  M._sgMark(el('s-dcc-cname')); M._sgMark(el('s-sgsubject')); M._sgMark(el('', '#ms-time-content'));
  ok('changes are tracked per group', M.settingsDirtyGroups().map(g => g.key).join() === 'dcc,emailtpl,time');
  r = await M.saveAllSettings();
  ok('the changed groups save once each, main first, in order', log.filter(x => x !== 'push' && x !== 'loadSettings').join() === 'main,dcc,emailtpl,time');
  ok('ONE cloud push, after every group has saved', pushes === 1 && log[log.length - 2] === 'push');
  ok('ONE refill (loadSettings), at the very end — never between groups', refills === 1 && log[log.length - 1] === 'loadSettings');
  ok('one summary message naming the groups', toasts.length === 1 && /^Settings saved — DCC Brand, Email templates, Time & Payroll$/.test(toasts[0].m));
  ok('saved groups are no longer marked changed', M.settingsDirtyGroups().length === 0 && r.ok);

  // 3) a failing group: the others still save, it stays changed, its message shows, NO refill (typing stays on screen)
  log.length = 0; toasts.length = 0; pushes = 0; refills = 0;
  M._sgMark(el('s-mg-domain')); M._sgMark(el('s-sgsubject'));
  r = await M.saveAllSettings();
  ok('a failing group does not stop the others', log.indexOf('emailtpl') >= 0 && log.indexOf('mail') >= 0 && r.saved.indexOf('Email templates') >= 0);
  ok('the failing group stays marked changed', M.settingsDirtyGroups().map(g => g.key).join() === 'mail' && !r.ok);
  // r402: the app shows ONE message at a time — the reason must be INSIDE the one summary, not a separate message it covers
  ok('ONE message (the app shows one at a time)', toasts.length === 1);
  ok('it says what saved, what did not, and WHY', toasts[0].t === 'error' && /^Saved: Company & defaults, Email templates\. Not saved — Email sending \(Mailgun\): Sending domain looks wrong/.test(toasts[0].m));
  ok('no refill when something failed (the typing stays)', refills === 0);
  ok('the push still happens once for what did save', pushes === 1);

  // 4) the real functions are put back after the run
  ok('showToast / loadSettings / push are restored after saving', window.showToast.toString().indexOf('toasts.push') >= 0 && window.loadSettings.toString().indexOf('refills++') >= 0 && window._pushSettingsToSupabase.toString().indexOf('pushes++') >= 0);

  // 5) a saver that throws is a failure, not a crash
  delete M._sgDirty.mail; window.saveFieldSettings = () => { throw new Error('boom'); };
  M._sgMark(el('s-office-addr')); toasts.length = 0;
  r = await M.saveAllSettings();
  ok('a save that throws is reported as not saved, and the run finishes', !r.ok && r.failed[0].label === 'Field Operations' && toasts.length === 1 && /Not saved — Field Operations: boom\./.test(toasts[0].m));

  console.log(pass + ' passed, ' + fail + ' failed');
  if (fail) process.exit(1);
})();
