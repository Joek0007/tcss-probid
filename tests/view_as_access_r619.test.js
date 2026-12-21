// r619 — real View As (own read-only tab, database answers as that person), Access report, and the audit gaps
// (RFQs by company, bells own only, settings writes by permission). Joe 2026-12-21.
const fs = require('fs');
const R = f => fs.readFileSync(__dirname + '/../' + f, 'utf8');
const html = R('index.html'), auth = R('js/auth.js'), ar = R('js/accessreport.js'), q = R('js/quotes.js'),
      rfq = R('js/rfq.js'), disp = R('js/dispatch.js'), py = R('js/payroll.js');
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
console.log('── r619 View As / Access report / gaps ──');

// View As tab
ok('page start reads ?viewas=<login id> into this tab only', /sessionStorage\.setItem\('probid_viewas', p\)/.test(html) && /window\.__PB_VIEW_AS = va/.test(html));
ok('View As tab keeps nothing on the device except the sign-in (sb- keys)', /var keep = function\(k\)\{ return \/\^sb-\/\.test/.test(html));
ok('View As tab turns IndexedDB off', /defineProperty\(window, 'indexedDB'/.test(html));
ok('database client sends x-probid-view-as', /_sbOpts\.global = \{ headers: \{ 'x-probid-view-as': window\.__PB_VIEW_AS \} \}/.test(auth));
ok('every write is blocked in a View As tab (no exemptions)', /window\._appWritesBlocked === true \|\| !!window\.__PB_VIEW_AS/.test(auth) && /_GATE_EXEMPT\[table\] && !window\.__PB_VIEW_AS/.test(auth) && /if \(window\.__PB_VIEW_AS\) \{ _viewAsWriteNote\(\); return _makeBlockedBuilder\(\); \}/.test(auth));
ok('save functions (rpc) blocked too', /window\.__PB_VIEW_AS && _WRITE_RPCS\[fn\]/.test(auth));
ok('sign-out, server functions and file uploads locked', /function _viewAsLockClient/.test(auth) && /sb\.auth\.signOut = function/.test(auth) && /sb\.functions\.invoke = function/.test(auth) && /\['upload','update','remove','move','copy'\]/.test(auth));
ok('profile loaded is the viewed person, never a made-up one', /var uid = window\.__PB_VIEW_AS \|\| session\.data\.session\.user\.id/.test(auth) && /never fall back to a made-up person in a View As tab/.test(auth));
ok('View As tab stops unless the database answers as the viewed person, read-only', /_sb\.rpc\('view_as_whoami'\)/.test(auth) && /String\(_vd\.uid\) !== String\(window\.__PB_VIEW_AS\) \|\| _vd\.read_only !== true/.test(auth));
ok('owner email never put on the viewed person', /!_currentUser\.email && !window\.__PB_VIEW_AS/.test(auth));
ok('banner shown in the View As tab', /_viewAsBanner\(\);   \/\/ r619/.test(auth) && /read-only, nothing is saved/.test(html));
ok('View As list = logins (not team names), opens a new tab', /coLoadPeople\(true\)/.test(auth) && /window\.open\(_viewAsUrl\(sel\.value\), '_blank'\)/.test(auth));
ok('old in-page View As no longer copies the team row', !/_realUser = _currentUser;[\s\S]{0,400}DB\.team/.test(auth.slice(auth.indexOf('function activateViewAs'), auth.indexOf('function _viewAsLockClient'))));

// Access report
ok('accessreport.js loaded after auth.js', html.search(/js\/accessreport\.js\?v=r6\d\d/) > html.search(/js\/auth\.js\?v=r6\d\d/));
ok('counts come from access_counts, as them (header) and as you', /rpc\/access_counts/.test(ar) && /h\['x-probid-view-as'\] = loginId/.test(ar) && /countsAs\(null\), countsAs\(loginId\)/.test(ar));
ok('permission answer = same rules as hasPermission (overrides win, owner all)', /role !== 'owner' && Object\.prototype\.hasOwnProperty\.call\(ov, key\)/.test(ar) && /getPermMatrix\(\)/.test(ar));
ok('report is owner-only and not inside a View As tab', /_currentUser\.role !== 'owner' \|\| window\.__PB_VIEW_AS/.test(ar));
ok('flags work/pay records readable in full', /⚠ Can read every one of/.test(ar));
ok('button on User Login Access rows', /openAccessReport\(\\''\+u\.id\+'\\'\)/.test(q));
ok('button on Team rows (login found by email)', /openAccessReportForEmail\(/.test(q) && /window\.openAccessReportForEmail = async function/.test(ar));

// RFQs by company
ok('new RFQ stamped with its company', /coStamp\('po', rfq\)/.test(rfq) && /_rfqRow\.owner_co = rfq\.ownerCo/.test(rfq));
ok('edited RFQ keeps its company', /rfq\.ownerCo=\(prior&&prior\.ownerCo\)\|\|null; rfq\._coExisting=true/.test(rfq));
ok('RFQ company loaded from the database', /ownerCo:r\.owner_co\|\|null/.test(rfq));

// Settings permissions
const defsSrc = disp.slice(disp.indexOf('var PERM_DEFS'), disp.indexOf('];', disp.indexOf('var PERM_DEFS')) + 2);
let DEFS = []; try { DEFS = new Function(defsSrc.replace(/^var PERM_DEFS\s*=/, 'return'))(); } catch(e) { console.log('  (could not read PERM_DEFS: ' + e.message + ')'); }
const D = k => (DEFS.filter(d => d.key === k)[0] || {});
ok('Company Settings: owner + manager, changeable', D('settings.company').fixed === false && D('settings.company').defaults.manager === 1 && D('settings.company').defaults.back_office === 0);
ok('Payroll Settings: owner + back office, not manager', D('settings.payroll').defaults && D('settings.payroll').defaults.back_office === 1 && D('settings.payroll').defaults.manager === 0);
ok('Roles & Permissions: owner only', D('settings.roles').fixed === true && D('settings.roles').defaults.manager === 0);
ok('back office can open Settings', D('page.settings').defaults && D('page.settings').defaults.back_office === 1);
const tabs = (html.match(/class="ms-tab[^"]*"[^>]*data-tab="([a-z]+)"/g) || []).map(t => t.match(/data-tab="([a-z]+)"/)[1]);
const tm = disp.match(/var _MS_TAB_PERM = (\{[\s\S]*?\});/); let TM = {}; try { TM = new Function('return ' + tm[1])(); } catch(e){}
ok('every Settings tab needs a permission (' + tabs.length + ' tabs)', tabs.length >= 10 && tabs.every(t => !!TM[t]));
ok('Time & Payroll tab = Payroll Settings; Roles = Roles & Permissions', TM.time === 'settings.payroll' && TM.roles === 'settings.roles');
ok('payroll settings save follows Payroll Settings permission', /return \(typeof hasPermission==='function'\) \? hasPermission\('settings\.payroll'\) : false;/.test(py));

// Database file
const p = __dirname + '/../migrations/r619-view-as-access-report-gaps.sql';
if (fs.existsSync(p)) {
  const sql = fs.readFileSync(p, 'utf8');
  ok('file says where to run it', /^-- RUN ON: PROD only — staging already applied by Claude/.test(sql));
  ok('View As only for owners, read-only', /View As is for owners only/.test(sql) && /set transaction read only/.test(sql));
  ok('switch turned on for the API', /pgrst\.db_pre_request = 'public\.fn_view_as_pre_request'/.test(sql) && /notify pgrst, 'reload config'/.test(sql));
  ok('View As check function shipped', /function public\.view_as_whoami\(\)/.test(sql));
  ok('access_counts runs as the caller', /function public\.access_counts\(\)[\s\S]{0,120}security invoker/.test(sql));
  ok('bells own only', /user_id::text = auth\.uid\(\)::text/.test(sql));
  ok('RFQs by company + page + own-only', /app_rfq_can/.test(sql) && /app_in_company/.test(sql) && /scope\.own_only/.test(sql));
  ok('settings guard by permission, server jobs untouched', /settings\.payroll/.test(sql) && /if auth\.uid\(\) is null then return new; end if;/.test(sql));
  ok('no DROP statements', !/\bdrop\s+(policy|function|table|trigger)/i.test(sql));
} else console.log('  (r619 SQL file not in this checkout — database checks skipped)');
console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exit(1);
