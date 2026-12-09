// r453 — clock safeguards: "Forgot to clock?" requests, Timesheets → Exceptions, the new-day replay fix, the server
// reminder settings (time zone + observed holidays), the four alert rules, CI ends the tech's day, "+ Add note".
const fs = require('fs');
const R = p => fs.readFileSync(__dirname + '/../' + p, 'utf8');
const f = R('js/field.js'), wt = R('js/worktracking.js'), nr = R('js/notifrules.js'), py = R('js/payroll.js'),
      au = R('js/auth.js'), co = R('js/core.js'), ix = R('index.html'), pm = R('tests/perm_audit_map.js'),
      smoke = R('tests/wo_lifecycle_browser.staging.test.js'), sw = R('sw.js');
let pass = 0, fail = 0;
function ok(n, c, x){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (x ? ' — ' + x : '')); } }
console.log('── r453 clock safeguards ──');

// requests
ok('clockRequests syncs as a per-row collection', /_COLLECTION_KEYS = \[[^\]]*'clockRequests'/.test(au) && /'leaveForfeiture','clockRequests'\]/.test(au));
ok('DB.clockRequests exists on load', /if \(!DB\.clockRequests\)\s+DB\.clockRequests\s+= \[\]/.test(co));
ok('Time Clock (out) shows "Forgot to clock?" + my requests', /Start Day at Base<\/button>'\+\s*\(typeof clockReqMyListHtml==='function' \? clockReqMyListHtml\(\) : ''\)/.test(f));
ok('a request is always filed pending, by the signed-in person, with their login id', /techName:me, userId:_currentUser\.id\|\|'', date:date, kind:kind/.test(f) && /reason:reason, status:'pending'/.test(f));
ok('filing needs "Use Time Clock"', /hasPermission\('time\.clock'\)\)\{ showToast\('You don’t use the time clock/.test(f));
ok('a sealed / locked day can not be requested', /_dayEditBlockMsg\(me, date\)/.test(f));
ok('the same pending request is not sent twice', /You already sent this one/.test(f));
ok('cancel only while pending', /if \(!r \|\| r\.status!=='pending'\) return;\s+if \(!\(await showConfirm\('Cancel this request\?/.test(f));
ok('approve/deny need "Edit Time Corrections"', /function _crCanDecide\(\)\{ return typeof hasPermission==='function' && hasPermission\('time\.correct'\); \}/.test(f) &&
   /Approving needs "Edit Time Corrections"/.test(f) && /Denying needs "Edit Time Corrections"/.test(f));
ok('never approve your own (owner excepted)', /Someone else approves your own request/.test(f));
ok('approve opens the normal manual entry window filled in', /openAddTimeEntry\(r\.techName, r\.date, r\.woId\|\|null\);/.test(f) && /set\('te-start', r\.start\); set\('te-end', r\.end\);/.test(f));
ok('saving that entry marks the request approved (new entries only)', /if \(!editId && window\._crApproving && typeof _crMarkApproved==='function'\) _crMarkApproved\(/.test(f));
ok('opening the entry window any other way clears the approval link', (f.match(/window\._crApproving = null;/g) || []).length >= 2);
ok('deny asks the reason the person will see', /showPrompt\('Deny request', 'Tell '\+r\.techName\+' why \(they see this\):'/.test(f) && /r\.status='denied'; r\.denyReason=why;/.test(f));

// exceptions
ok('Flags tab renamed ⚠ Exceptions with a count', /switchTsTab\('flags'\)">⚠ Exceptions<span id="ts-exc-badge"><\/span>/.test(ix));
ok('exceptions render above the lunch flags', /<div id="ts-exceptions"><\/div>\s*<div class="card-title">⚠ Lunch flags<\/div>/.test(ix) && /renderClockExceptions\(\); \} catch\(e\)\{\}   \/\/ r453/.test(f));
ok('missing clock-ins skip non-workdays, holidays, time off and call-outs', /wd\.indexOf\(dow\)<0\) continue;/.test(f) && /isCompanyHoliday\(d\)\) continue;/.test(f) && /_crOffThatDay\(n, d\)/.test(f));
ok('only people who use the clock (a clock line in 14 days)', /_isClockEntry\(e\) && e\.techName\) set\[/.test(f));
ok('running clocks > 14 h and auto-stopped days are listed', /lt\('clock_in_at', new Date\(Date\.now\(\)-14\*3600e3\)/.test(f) && /w\.autoStopped && \(w\.date\|\|''\)>=since/.test(f));
ok('a tech sees only their own requests', /if \(!all\) return out;/.test(f));

// bells
ok('rules seeded at v13', /notifDefaultsSeededV\)>=13\)/.test(nr) && /notifDefaultsSeededV = 13;/.test(nr));
['Not clocked in yet → the person', 'Clock exceptions → Edit Time Corrections', 'Forgot-to-clock request → Edit Time Corrections', 'Forgot-to-clock decided → the person']
  .forEach(n => ok('default rule: ' + n, nr.indexOf("name:'" + n.replace(/'/g, "\\'") + "'") >= 0));
ok('office rules go to the permission, not job titles', /module:'clockoffice', event:'date'[\s\S]{0,200}cat:'perm', id:'time\.correct'/.test(nr));
ok('reminder: bell + text to the person', /module:'clock', event:'date'[\s\S]{0,200}id:'owner_rec', label:'The person', ch:\{ bell:1, sms:1 \}/.test(nr));
ok('both modules in the rule editor', /\{key:'clock', label:'Time clock — the person'/.test(nr) && /\{key:'clockoffice', label:'Time clock — the office'/.test(nr));
ok('bell taps: clock → Time Clock, clockoffice → Timesheets', /clock:\s+\{ page:'field',\s+opener:F\('clockReqOpenFromNotif'\)/.test(wt) && /clockoffice: \{ page:'timesheet',\s+opener:F\('clockExcOpenFromNotif'\)/.test(wt));

// server settings
ok('time zone setting (blank = this device, invalid ignored)', /timeZone: '',/.test(py) && /_mtsValidTZ\(z\) \? z :/.test(py) && /id="mts-tz"/.test(py));
ok('observed holidays (this year + 3) written on save for the server', /for \(var _yy=_y0; _yy<=_y0\+3; _yy\+\+\) companyHolidays\(_yy, _hc\)/.test(py));

// replay fix (behaviour)
const a = wt.indexOf('function _reconstructClockState(events){'), b = wt.indexOf("if (typeof module !== 'undefined'", a);
const rebuild = new Function(wt.slice(a, b) + '; return _reconstructClockState;')();
const ev = (t, ts) => ({ event_type: t, timestamp: ts });
let s = rebuild([ev('day_start','2026-12-08T07:00:00'), ev('travel_start','2026-12-08T07:20:00'), ev('clock_in','2026-12-08T08:00:00'), ev('day_start','2026-12-09T07:05:00')]);
ok('unended yesterday + today\'s Start Day = a new day at base', s.status === 'at_homebase' && new Date(s.dayStart).getDate() === 9 && s.onsiteStart === null && s.todayEvents.length === 1, s.status);
s = rebuild([ev('day_start','2026-12-09T07:00:00'), ev('travel_start','2026-12-09T07:20:00'), ev('clock_in','2026-12-09T08:00:00'), ev('day_start','2026-12-09T09:00:00')]);
ok('a stray Start Day the same day still does not reset the shift', s.status === 'onsite', s.status);
s = rebuild([ev('day_start','2026-12-08T07:00:00'), ev('day_start','2026-12-09T07:00:00')]);
ok('yesterday at base, never left → today starts fresh', s.status === 'at_homebase' && new Date(s.dayStart).getDate() === 9);

// CI + note + permissions + version
ok('CI smoke ends Test Tech\'s day (logged, never fails the smoke)', /doArriveOnSite\(\)[\s\S]{0,300}doLeaveOnSite\(\)[\s\S]{0,300}_doArriveBackActual\(\)/.test(smoke) && /tech day end skipped/.test(smoke));
ok('"+ Add note" keeps the editor focused on press', /id="wo-note-add-btn" class="btn btn-primary btn-sm" onmousedown="event\.preventDefault\(\)" onclick="woNoteAdd\(\)"/.test(ix));
ok('permission audit covers clockRequests', (pm.match(/coll: 'clockRequests'/g) || []).length === 6);
ok('build r453', /SHELL_VERSION = 'r453'/.test(sw) && /APP_BUILD = 'v9 · r453'/.test(ix) && /js\/field\.js\?v=r453/.test(ix));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
