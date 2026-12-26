// r677 — after a save that kept a newer server value in an untouched box, the page refills so it shows what is really
// saved, and says so (r676 live check: No Margin box still showed ON while the saved value was OFF).
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } };
(async function(){
  global.window = global;
  const toasts = []; let refills = 0, pushes = 0;
  global.DB = { settings: { defaultNoMargin: false, followupDays: 7 } };        // newer value already downloaded
  global.saveDB = () => {};
  window.__settingsBaseline = {};
  window.__settingsFormBase = { defaultNoMargin: true, followupDays: 7 };     // the form was filled from the OLD copy
  window.showToast = (m, t) => toasts.push({ m, t });
  window.loadSettings = () => { refills++; };
  window._pushSettingsToSupabase = () => { pushes++; };
  window.flashSavedBtn = () => {};
  // the main save writes every box from the form: No Margin box still checked (old), Follow-Up typed 9
  window._saveMainSettings = () => { DB.settings = Object.assign({}, DB.settings, { defaultNoMargin: true, followupDays: 9 }); window._pushSettingsToSupabase(); };
  const M = require('../js/settingsave.js');
  const r = await M.saveAllSettings();
  ok(r.ok && DB.settings.defaultNoMargin === false && DB.settings.followupDays === 9, 'saved: the typed box (9); kept: the newer value in the untouched box (No Margin OFF)');
  ok(refills === 1, 'the page refills once, so the No Margin box shows OFF — what is really saved');
  ok(pushes === 1, 'one push');
  const msg = (toasts[toasts.length - 1] || {}).m || '';
  ok(/changed on another device/.test(msg) && /page now shows it/.test(msg), 'the person is told a newer value from another device was kept');
  // plain save with nothing newer: no extra words, no forced refill
  toasts.length = 0; refills = 0;
  DB.settings = { defaultNoMargin: false, followupDays: 9 }; window.__settingsFormBase = { defaultNoMargin: false, followupDays: 9 };
  window._saveMainSettings = () => { DB.settings = Object.assign({}, DB.settings, { followupDays: 10 }); window._pushSettingsToSupabase(); };
  await M.saveAllSettings();
  ok(DB.settings.followupDays === 10 && refills === 0 && !/another device/.test((toasts[toasts.length - 1] || {}).m || ''), 'a normal save is unchanged (no refill, plain message)');
  console.log('\n' + pass + ' passed, ' + fail + ' failed'); if (fail) process.exit(1);
})();
