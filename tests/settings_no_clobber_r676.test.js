// r676 — out-of-date devices erased newer company settings (office GPS point, quote approval for Chris + TCSS,
// No Margin, the menu): a push before the settings download sent EVERY key; the Settings page wrote untouched boxes back.
const fs = require('fs'), path = require('path'), vm = require('vm');
const R = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } };
function grab(src, name){ const i = src.indexOf('function ' + name + '('); if (i < 0) throw new Error('missing ' + name); const a = src.lastIndexOf('\n', i) + 1; let d = 0, j = src.indexOf('{', i);
  for (; j < src.length; j++){ if (src[j] === '{') d++; else if (src[j] === '}'){ d--; if (!d) break; } } return src.slice(a, j + 1); }
const A = R('js/auth.js'), S = R('js/settingsave.js'), W = R('js/worktracking.js');
const MP = path.join(__dirname, '..', 'migrations/r676-settings-guard-audit.sql'), M = fs.existsSync(MP) ? fs.readFileSync(MP, 'utf8') : null;   // .sql files are not shipped in the zip

// 1) no baseline → nothing is sent (was: every key)
const c = { window: {}, console: { warn(){}, log(){} } };
vm.createContext(c);
vm.runInContext("var DB = { settings: { officeGpsLat: null, defaultNoMargin: true, quoteApproval: { people: {} } } };" +
  grab(A, '_settingsSnapshot') + grab(A, '_isPlainObj') + grab(A, '_settingsPaths'), c);
let r = vm.runInContext('_settingsPaths()', c);
ok(r.held === true && r.sets.length === 0 && r.removes.length === 0, 'no baseline yet → nothing sent (an old copy can no longer erase newer settings)');
vm.runInContext("window.__settingsBaseline = JSON.parse(JSON.stringify(Object.assign({}, DB.settings, {_woSettings:null,_msSettings:null}))); DB.settings.defaultNoMargin = false;", c);
r = vm.runInContext('_settingsPaths()', c);
ok(!r.held && r.sets.length === 1 && r.sets[0].path.join('.') === 'defaultNoMargin', 'with a baseline → only the one changed setting is sent');
ok(/if \(ch\.held\)[^\n]*return \{ error:null, noop:true, held:true \}/.test(grab(A, '_settingsMergePush')), 'the push stops before the server call (also before the older key-by-key fallback)');

// 2) Settings page: an untouched box never writes an old value over a newer one
const k = { };
vm.createContext(k);
vm.runInContext("var DB = { settings: {} };" + grab(S, 'settingsKeepNewer'), k);
// form filled while the device had the OLD copy; then the download brought newer values; the person changed only taxRate
vm.runInContext(`
  var formBase = { defaultNoMargin: true, officeGpsLat: null, taxRate: 7 };
  var before   = { defaultNoMargin: false, officeGpsLat: 35.662188, taxRate: 7 };          // newer, from the server
  DB.settings  = { defaultNoMargin: true, officeGpsLat: null, taxRate: 7.25 };             // what the savers wrote from the form
  var kept = settingsKeepNewer(before, formBase);`, k);
ok(vm.runInContext("DB.settings.defaultNoMargin === false && DB.settings.officeGpsLat === 35.662188", k), 'untouched boxes keep the newer server values (No Margin stays OFF, office point stays)');
ok(vm.runInContext("DB.settings.taxRate === 7.25 && kept.join() === 'defaultNoMargin,officeGpsLat'", k), 'the box the person changed is saved');
vm.runInContext(`formBase = { a: 1 }; before = { a: 1 }; DB.settings = { a: 2 }; kept = settingsKeepNewer(before, formBase);`, k);
ok(vm.runInContext("DB.settings.a === 2 && kept.length === 0", k), 'a normal change with nothing newer on the server saves as typed');

// 3) wiring
const sa = grab(S, 'saveAllSettings');
ok(/__settingsBaseline === 'undefined' \|\| window\.__settingsBaseline === null/.test(sa) && /still loading/.test(sa), '💾 Save Settings refuses until this session has downloaded the settings');
ok(sa.indexOf('settingsKeepNewer(_sgBefore, window.__settingsFormBase)') > -1 && sa.indexOf('settingsKeepNewer(') < sa.indexOf('ONE push with everything'), 'the keep-newer check runs before the one push');
ok(/window\.__settingsFormBase = JSON\.parse\(JSON\.stringify\(s\)\)/.test(grab(W, 'loadSettings')), 'filling the Settings form records what it was filled from');
ok(/settings_push_too_big/.test(grab(W, '_pushSettingsToSupabase')) && /NOT saved/.test(grab(W, '_pushSettingsToSupabase')), 'a server refusal is told to the person (reload, then change again)');

// 4) server (same file both DBs) — checked where the migration file exists; it was also tested live on staging
if (M) {
ok(/n_top > 40/.test(M) && (M.match(/settings_push_too_big/g) || []).length >= 2, 'server refuses a save touching more than 40 settings (both save functions)');
ok(/insert into public\.probid_audit[\s\S]*'setting_changed'/.test(M) && /old_s #> p\) is distinct from \(s #> p\)/.test(M), 'server records every changed setting: who, which, old → new');
ok(/length\(v::text\) > 2000/.test(M), 'big values (logos) are summarised in the audit, not copied');
} else console.log('  (server checks skipped: migration .sql not in this copy)');

console.log('\n' + pass + ' passed, ' + fail + ' failed'); if (fail) process.exit(1);
