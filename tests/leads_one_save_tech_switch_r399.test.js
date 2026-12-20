// r399 (Joe 2026-12-06 11:52 AM): Leads settings save with the page's ONE 💾 Save Settings (top + a new bottom button), the
// Leads-only button is gone, leaving with unsaved Leads changes asks (Save / Discard / Keep editing), redraws keep unsaved
// choices, and tech referrals get an explicit "Turn tech referrals on" switch (lead_settings.tech_enabled) — turning off no
// longer means blanking the person. Plus the r398 live-check fixes (radio size, bell title).
const fs = require('fs');
const R = p => fs.readFileSync(__dirname + '/../' + p, 'utf8');
const leads = R('js/leads.js'), tl = R('js/techleads.js'), wt = R('js/worktracking.js'), disp = R('js/dispatch.js'), html = R('index.html');
const sqlPath = __dirname + '/../migrations/r399-tech-referrals-switch-PROD.sql';
const sql = fs.existsSync(sqlPath) ? fs.readFileSync(sqlPath, 'utf8') : null;
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
function fn(src, name){ const i = src.search(new RegExp('(async )?function ' + name + '\\(')); let d = 0;
  for (let k = src.indexOf('{', i); k < src.length; k++){ if (src[k] === '{') d++; else if (src[k] === '}'){ d--; if (!d) return src.slice(i, k + 1); } } }
console.log('── r399 one Save Settings + tech referrals switch ──');
ok('the Leads-only save button is gone', !/Save Leads settings<\/button>/.test(leads));
ok('the tab tells people to use 💾 Save Settings (top or bottom)', /Save the choices above with <b>💾 Save Settings<\/b> at the top or bottom/.test(leads));
ok('a second Save Settings at the bottom of the Settings page', /id="settings-save-bottom"[\s\S]{0,200}onclick="saveSettings\(\)"/.test(html));
const sgs = fs.existsSync(__dirname + '/../js/settingsave.js') ? R('js/settingsave.js') : '';
ok('Save Settings also saves the Leads tab when it changed (r401: through saveAllSettings)', /ldcSaveIfDirty\(\)/.test(fn(wt, 'saveSettings')) || (/saveAllSettings\(\)/.test(fn(wt, 'saveSettings')) && /await ldcSaveIfDirty\(\)/.test(sgs)));
ok('ldcSaveSettings reports success/failure (true/false)', /return true;\s*\}$/.test(fn(leads, 'ldcSaveSettings')) && !/return; \}/.test(fn(leads, 'ldcSaveSettings')));
ok('leaving the Leads tab asks first (r401: the shared guard, which includes Leads)', /ldcLeaveGuard\(function\(\)\{ switchMsTab\(tab\); \}\)/.test(fn(disp, 'switchMsTab')) || (/settingsLeaveGuard\(function\(\)\{ switchMsTab\(tab\); \}/.test(fn(disp, 'switchMsTab')) && /_ldcDirty\(\)\) out\.push\(\{ key:'leads'/.test(sgs)));
ok('switching company on the Leads tab asks first', /ldcLeaveGuard\(function\(\)\{ ldcPickCo\(co\); \}\)/.test(fn(leads, 'ldcPickCo')));
ok('the question has Save / Discard / Keep editing, and ✕ / Esc = keep editing', /data-ac="stay">Stay on Leads settings/.test(leads) && /data-ac="discard"[^>]*>Leave without saving/.test(leads) && /data-ac="save">Save and Close/.test(leads) && /aria-label="Close">&#x2715;<\/button>/.test(leads) && /'Escape'\) \{ e\.stopPropagation\(\); done\('stay'\)/.test(leads));
ok('a refused save keeps them on the tab', /if \(choice === 'save' && !\(await ldcSaveSettings\(\)\)\) return;/.test(leads));
ok('every redraw keeps unsaved choices', /_LDC_SETTING_IDS\.forEach/.test(fn(leads, '_ldcRedraw')) && /_ldcRedraw\(\)/.test(fn(leads, 'ldcToggleRetired')));
// the dirty check reads every field Save reads
const ids = (leads.match(/var _LDC_SETTING_IDS = \[([^\]]*)\]/) || [, ''])[1].replace(/'/g, '').split(',').map(s => s.trim());
const dirty = fn(leads, '_ldcDirty');
ok('the unsaved check covers every saved field (' + ids.length + ')', ids.length >= 12 && ids.every(id => dirty.indexOf("'" + id + "'") >= 0));
ok('every saved field is in the keep-list', (fn(leads, 'ldcSaveSettings').match(/g\('(ldc-[a-z-]+)'\)/g) || []).map(m => m.slice(3, -2)).every(id => ids.indexOf(id) >= 0));
// switch
ok('explicit "Turn tech referrals on" switch', /id="ldc-tech-on"'\+\(s\.tech_enabled\?' checked':''\)\+'> Turn tech referrals on/.test(leads));
ok('the person list no longer says "nobody (tech leads off)"', !/nobody \(tech leads off\)/.test(leads));
ok('Save sends tech_enabled and refuses on-without-a-person', /tech_enabled: g\('ldc-tech-on'\)\.checked/.test(leads) && /patch\.tech_enabled && !patch\.tech_assignee/.test(leads));
ok('My Leads menu + WO button follow the switch', /s\.module_enabled && s\.tech_enabled && s\.tech_assignee/.test(tl) && /select\('owner_co,module_enabled,tech_enabled,tech_assignee'\)/.test(tl));
ok('"How hot" round buttons sized like a normal radio', /name="tlk-heat"[^>]*width:16px!important;height:16px!important/.test(tl));
if (sql) {
  ok('prod SQL: header, column, keeps TCSS on, submit refuses when off', /^-- RUN ON: PROD only/.test(sql) && /add column if not exists tech_enabled boolean not null default false/.test(sql) &&
     /set tech_enabled = true where tech_assignee is not null/.test(sql) && /not st\.tech_enabled/.test(sql));
  ok('prod SQL: bell title is the name, not "Tech lead: …" twice', /'assigned', 'tech', v_id::text, coalesce\(c, ct, 'a new lead'\)/.test(sql));
} else console.log('  (SQL checks skipped — the hand-run file is not in the deploy zip)');
ok('the Leads tab header no longer says Save Settings is not needed', !/Save Settings button at the top is not needed/.test(html) && /tech-referral choices save with <b>💾 Save Settings<\/b>/.test(html));
ok('build r399', /APP_BUILD = 'v9 · r(399|[4-9]\d\d)'/.test(html) && ['leads','techleads','worktracking','dispatch'].every(f => new RegExp('js/' + f + '\\.js\\?v=r(399|[4-9]\\d\\d)').test(html)));
console.log(pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
