// r678 — settings follow the permission matrix on the server; a neighbouring tab's old copy never replaces this tab's
// downloaded settings; dark mode is per device; the ?setmerge=0 whole-row write path is gone.
const fs = require('fs'), path = require('path'), vm = require('vm');
const R = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } };
function grab(src, name){ const i = src.indexOf('function ' + name + '('); if (i < 0) throw new Error('missing ' + name); const a = src.lastIndexOf('\n', i) + 1; let d = 0, j = src.indexOf('{', i);
  for (; j < src.length; j++){ if (src[j] === '{') d++; else if (src[j] === '}'){ d--; if (!d) break; } } return src.slice(a, j + 1); }
const A = R('js/auth.js'), W = R('js/worktracking.js');

// 1) cross-tab reload keeps this tab's downloaded settings (run the real handler body)
const h = A.slice(A.indexOf("window.addEventListener('storage'"), A.indexOf("if (qqHasRecoverableDraft())"));
const body = h.slice(h.indexOf('{', h.indexOf('function(e)')) + 1, h.lastIndexOf('});'));
const c = { window: {}, document: { activeElement: null }, DB_KEY: 'k', _pushInProgress: false, _qqDirty: false };
vm.createContext(c);
vm.runInContext(`
  var DB = { settings: { defaultNoMargin: false, payroll: { dayHours: 8, vacTiers: [1] } }, woSettings: { a: 'new' }, msSettings: {}, quotes: [] };
  window.__settingsBaseline = { defaultNoMargin: false };
  function loadDB(){ DB = { settings: { defaultNoMargin: true, payroll: { holidays: [] } }, woSettings: { a: 'old' }, msSettings: {}, quotes: [1,2] }; }   // the other tab's OLD copy
  var handler = function(e){ ${body} };
  handler({ key: 'k' });`, c);
ok(vm.runInContext("DB.quotes.length === 2", c), 'records still reload from the other tab (as before)');
ok(vm.runInContext("DB.settings.defaultNoMargin === false && DB.settings.payroll.dayHours === 8 && DB.woSettings.a === 'new'", c), 'this tab keeps its downloaded settings — the other tab\'s old copy (No Margin, payroll) is not adopted');
vm.runInContext(`window.__settingsBaseline = undefined; DB.settings = { x: 1 }; handler({ key: 'k' });`, c);
ok(vm.runInContext("DB.settings.defaultNoMargin === true", c), 'a tab that has not downloaded yet takes the other tab\'s copy (it sends nothing until its own download — r676)');

// 2) dark mode is per device
const ls = {}; const d = { localStorage: { getItem: k => (k in ls ? ls[k] : null), setItem: (k, v) => { ls[k] = String(v); } },
  document: { body: { classList: { _on: false, toggle(){ this._on = !this._on; return this._on; }, add(){ this._on = true; } } }, getElementById: () => null },
  DB: { settings: { darkMode: false } }, saveDB(){ d.saved = (d.saved || 0) + 1; }, _envKey: b => b + '_staging' };
vm.createContext(d);
vm.runInContext(grab(W, '_darkKey') + grab(W, 'toggleDarkMode') + grab(W, 'applyDarkMode'), d);
vm.runInContext('toggleDarkMode()', d);
ok(ls['probid_dark_staging'] === '1' && d.DB.settings.darkMode === false, 'dark mode is kept on this device — the shared company settings are not touched');
ok(!/DB\.settings = Object\.assign\(\{\}, DB\.settings, \{darkMode/.test(grab(W, 'toggleDarkMode')), 'toggling no longer writes darkMode into the company settings');

// 3) the whole-row write switch is gone
const m = { window: {}, location: { search: '?setmerge=0' }, localStorage: { getItem: () => '0' } };
vm.createContext(m); vm.runInContext(A.slice(A.indexOf('window._settingsMerge = function'), A.indexOf('};', A.indexOf('window._settingsMerge = function')) + 2), m);
ok(vm.runInContext('window._settingsMerge()', m) === true, '?setmerge=0 no longer switches to writing the whole settings row');

// 4) the person is told when the server refuses for permission
ok(/settings_not_allowed/.test(grab(W, '_pushSettingsToSupabase')) && /Ask an owner/.test(grab(W, '_pushSettingsToSupabase')), 'a permission refusal is shown: what was refused, ask an owner');

// 5) server (where the migration file is present; tested live on staging per role)
const MP = path.join(__dirname, '..', 'migrations/r678-settings-permissions.sql');
if (fs.existsSync(MP)) {
  const M = fs.readFileSync(MP, 'utf8');
  ok(/app_settings_path_allowed\(p\)/.test(M) && /settings_not_allowed/.test(M), 'every changed path is checked against the matrix before anything is written');
  ok(/'settings\.roles', array\['owner'\]/.test(M) && /'settings\.payroll', array\['owner','back_office'\]/.test(M) && /'settings\.company', array\['owner','manager'\]/.test(M), 'same keys and defaults as PERM_DEFS (roles, payroll, company)');
  ok(/k2 = 'clockStart'/.test(M) && /settings\.team/.test(M), 'a person\'s clock-start (inside payroll) follows Team access');
  ok(/get_my_role\(\) = 'owner'\) with check \(public\.get_my_role\(\) = 'owner'\)/.test(M), 'direct table writes = owner only');
} else console.log('  (server checks skipped: migration .sql not in this copy)');

console.log('\n' + pass + ' passed, ' + fail + ' failed'); if (fail) process.exit(1);
