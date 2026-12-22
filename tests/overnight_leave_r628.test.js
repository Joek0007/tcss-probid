// r628 — "Staying overnight" on Leave site (Dawn/Joe 12/21: the out-of-town switch only showed before Start Day, so a tech who
// decided late in the day to stay over had no way to say so) + the office alert when no hotel / per diem covers the night,
// + the clock's status line no longer prints a ~2,000-character job name (WO-904537).
const fs = require('fs');
const R = f => fs.readFileSync(__dirname + '/../' + f, 'utf8');
const F = R('js/field.js'), W = R('js/worktracking.js'), N = R('js/notifrules.js');
let pass = 0, fail = 0; const ok = (n, c) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } };
console.log('── r628 staying overnight + short job name ──');
ok('Leave site offers "Staying overnight" when not already out of town', /\(!_clockState\.outOfTown \? '<button class="clock-btn" id="clock-leave-overnight" onclick="clockLeaveOvernight\(\)"/.test(F));
ok('Staying overnight turns out-of-town on, then leaves the site with the overnight marker', /function clockLeaveOvernight\(\)\{\s*_clockSetOutOfTown\(true\);\s*_clockLeavePick=false;\s*doLeaveOnSite\(true\);/.test(F));
ok('the leave punch note starts with "Staying overnight" (what the server reads)', /if \(overnight\) _lvNote='Staying overnight'\+/.test(F) && /logTimeEvent\('clock_out',lat,lng,acc,_lvNote,/.test(F));
ok('Undo puts the out-of-town switch back', /outOfTown:!!c\.outOfTown \}/.test(F) && /if \(c\.outOfTown!==!!s\.outOfTown\) _clockSetOutOfTown\(!!s\.outOfTown\);/.test(F));
ok('status line shows a short job name, not the whole description', /Traveling to '\+\(_clockShortJob\(_clockState\.jobName,48\)/.test(F) && /On Site — '\+_clockShortJob\(_clockState\.jobName,48\)/.test(F));
ok('clock-in toasts use the short name', /'Clocked in to '\+_clockShortJob\(_clockState\.jobName,48\)/.test(F) && /'Clocked in at '\+_clockShortJob\(jobName,48\)/.test(F));
ok('engine module "overnight" listed on Notification Rules', /\{key:'overnight', label:'Tech staying overnight/.test(N));
ok('default rule: Manager + Back Office, bell + email; seed bumped to 20', /module:'overnight', event:'created'/.test(N) && /id:'back_office', label:'Back Office', ch:\{ bell:1, email:1 \}/.test(N) && /notifDefaultsSeededV\)>=20/.test(N));
ok('the bell opens that work order', /overnight: \{ page:'workorders',\s+opener:F\('openWorkOrder'\) \}/.test(W));
const sqlPath = __dirname + '/../migrations/r628-overnight-alert.sql';
if (fs.existsSync(sqlPath)) {
  const S = fs.readFileSync(sqlPath, 'utf8');
  ok('server: only a Staying overnight leave punch is looked at', /NEW\.event_type is distinct from 'clock_out' or coalesce\(NEW\.note,''\) not like 'Staying overnight%'/.test(S));
  ok('server: a per diem trip covering the night or a hotel/lodging expense on the WO that day = no alert', /pd\.start_date <= v_night and pd\.end_date > v_night/.test(S) && /\(hotel\|lodg\|motel\|per \?diem\|overnight\)/.test(S));
  ok('server: night = the company time zone day of the punch', /settings_json->'payroll'->>'timeZone'/.test(S));
} else console.log('  (SQL file not in this copy — database checks skipped)');
ok('r629: heading to the hotel says so on the top line', /_clockState\.outOfTown\?'🚗 Heading to the hotel':'🚗 Returning to Base'/.test(F));
ok('r629: "Drive to this job" only after a job is tapped (the hidden picker\'s "office" is not a pick)', /if \(_hpick==='office'\) _hpick='';/.test(F));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
