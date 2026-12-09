// r443 — Joe 12/08: "Tech Mobile" label; New + Open – In Progress built in (rename, never delete; Work started column gone);
// renaming a status moves its work orders (choice A, DB function wo_rename_status); techs open on Field Log; resizable /
// full-screen Work Requested + Work Performed; Job Site picker locked without Edit WO Details.
const fs = require('fs');
const R = p => fs.readFileSync(__dirname + '/../' + p, 'utf8');
const wo = R('js/workorders.js'), disp = R('js/dispatch.js'), html = R('index.html'), sites = R('js/sites.js'), crm = R('js/crm.js');
let pass = 0, fail = 0;
function ok(n, c, x){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (x ? ' — ' + x : '')); } }
function fnSrc(src, name){ const a = src.indexOf('function ' + name + '('); let d = 0, i = src.indexOf('{', a); for (; i < src.length; i++){ if (src[i] === '{') d++; else if (src[i] === '}' && --d === 0) break; } return src.slice(a, i + 1); }
console.log('── r443 statuses built in / Tech Mobile / Field Log first / resizable boxes ──');

// --- built-in seed + helpers, run for real ---
const env = { DB: { woSettings: { statuses: [
  { id:'NEW', open:true, mobile:true, notStarted:true },
  { id:'Scheduled', open:true, mobile:true, notStarted:true },
  { id:'Open- "In Progress"', open:true, mobile:true, workStarted:true },
  { id:'Open -- Waiting On Customer', open:true, mobile:true },
  { id:'Void', open:false } ] } } };
const F = new Function('DB', fnSrc(wo, '_ensureWOBuiltInSeed') +
  'function _getWOStatuses(){ return DB.woSettings.statuses; }' + fnSrc(wo, '_woNewStatusId') + fnSrc(wo, '_woIsNewStatus') + fnSrc(wo, '_woWorkStartedId') +
  'return { seed:_ensureWOBuiltInSeed, newId:_woNewStatusId, isNew:_woIsNewStatus, started:_woWorkStartedId };');
const api = F(env.DB);
api.seed();
const L = env.DB.woSettings.statuses;
ok('seed marks NEW as built-in New and In Progress as built-in Started', L[0].builtIn === 'new' && L[2].builtIn === 'started' && !L[1].builtIn);
L[0].id = 'Brand New'; L[2].id = 'Working';
ok('after a rename the code follows the marker, not the name', api.newId() === 'Brand New' && api.isNew('brand new') && api.started() === 'Working');
L[3].workStarted = true; api.seed();
ok('only the built-in Started keeps Work started', L[2].workStarted === true && L[3].workStarted === false);
ok('the Started status is never "not started"; New always is', L[2].notStarted === false && L[0].notStarted === true);

// --- settings screen ---
ok('column header reads "Tech Mobile" (was Mobile)', />Tech Mobile<\/th>/.test(disp) && !/>Mobile<\/th>/.test(disp));
ok('"Work started" column removed', !/>Work started<\/th>/.test(disp) && !/'workStarted\\',this\.checked/.test(disp));
ok('built-in rows show a lock instead of ×, and delete refuses them', /s\.builtIn \? '<span title="Built in/.test(disp) && /is built in — it can be renamed, not deleted/.test(fnSrc(disp, 'deleteMsWOStatus')));
const rn = fnSrc(disp, 'updateWOStatusName');
ok('rename goes through the database first (wo_rename_status) and only then changes the list', /_sb\.rpc\('wo_rename_status', \{ p_old: oldId, p_new: newId \}\)/.test(rn) && rn.indexOf("rpc('wo_rename_status'") < rn.indexOf('s[idx].id = newId'));
ok('rename refused by the cloud → list unchanged', /if \(r\.error\) \{ showToast\('Not renamed/.test(rn));
ok('duplicate name refused', /There is already a status called/.test(rn));
ok('this device\'s copies follow the new name; untouched ones marked saved (no mass re-send)', /w\.status = newId;/.test(rn) && /_markConfirmed\('work_orders', w\)/.test(rn));

// --- database function (file) ---
const sql = fs.existsSync(__dirname + '/../migrations/r443-wo-rename-status.sql') ? R('migrations/r443-wo-rename-status.sql') : null;
if (sql) {
  ok('DB rename: owners/managers only, one audit line, no per-WO triggers', /app_perm_or_default\('page\.settings', array\['owner','manager'\]\)/.test(sql) && /session_replication_role = 'replica'/.test(sql) && /'wo_status_renamed'/.test(sql) && /grant execute on function public\.wo_rename_status\(text,text\) to authenticated/.test(sql));
} else console.log('  (skip: .sql files do not ship)');

// --- no hardwired NEW left on the paths a renamed New would break ---
ok('new WO / status fallback / crm conversion use the built-in New', !/statusSel\.value = 'NEW'/.test(wo) && !/gv\('wo-status'\) \|\| 'NEW'/.test(wo) && /_woNewStatusId/.test(crm));

// --- field log first ---
ok('techs + lead techs open on Field Log by permission (not role name)', (wo.match(/switchWOTab\(_woOpensOnFieldLog\(\)\?'fieldlog':'labor'\)/g) || []).length === 2 && /return hasPermission\('wo\.status_field'\) && !hasPermission\('wo\.change_status'\);/.test(wo));

// --- resizable + expand ---
ok('both boxes drag-resize and have ⤢ Expand', (html.match(/class="rtf-editable wo-rtf-resize"/g) || []).length === 2 && /resize:vertical;overflow:auto;/.test(html) && /woRtfExpand\('wo-description'\)/.test(html) && /woRtfExpand\('wo-work-performed'\)/.test(html));
ok('Expand has Done + Esc, and closing the work order puts it back', /function woRtfCollapse\(/.test(wo) && /e\.key === 'Escape' && window\._woRtfFullId/.test(wo) && /id === 'modal-work-order' && window\._woRtfFullId/.test(R('js/quotes.js')));

// --- job site picker ---
ok('Job Site picker locked without Edit WO Details (and on a closed WO)', /'wo-site-pick'\]\.forEach/.test(wo) && /var noEdit = \(typeof hasPermission==='function' && !hasPermission\('wo\.edit'\)\);/.test(sites) && /sel\.disabled = !cid \|\| locked;/.test(sites));

ok('r444: full-screen box keeps its toolbar in place (no pinned bar over the text) and hides the prev/next arrows', /contains\('wo-rtf-full'\)\) \{ _rtfUnfloat\(\); return; \}/.test(html) && /_dn\.style\.visibility = 'hidden'/.test(wo) && /_dn\.style\.visibility = '';/.test(wo));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
