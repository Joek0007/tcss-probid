// r369 — Work Tracking had 34 native confirm()/prompt() boxes (delete building/floor/room/item, edit names, imports,
// restore/clear data, remove logo…). Native dialogs freeze the page (Addendum 2 rules 16/32).
const fs = require('fs');
const wt = fs.readFileSync(__dirname + '/../js/worktracking.js', 'utf8');
const wo = fs.readFileSync(__dirname + '/../js/workorders.js', 'utf8');
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
console.log('── r369 no native dialogs in Work Tracking ──');
const natives = [];
wt.split('\n').forEach((l, i) => { const t = l.replace(/\/\/.*$/, ''); if (/(^|[^.\w$])(confirm|prompt|alert)\(/.test(t)) natives.push(i + 1 + ': ' + t.trim().slice(0, 60)); });
ok('only the 2 guarded fallbacks remain (time-off deny reason + unpaid-days confirm)', natives.length === 2 && natives.every(n => /_pyAskText|showConfirm/.test(n)));
// r662: Edit project's two prompts (name, customer) became one details window (wtEditProject → wtSaveProjectDetails), so 32 markers remain;
// the 'no native dialogs' check above is what guards the rule.
// r671 (Story 10): Edit room's two prompts became one window (wtRoomEditDialog) and the send-back prompt was reworded,
// so 26 markers remain (Remove tech's confirm was reworded; Add room uses the unit window too).
ok('34 call sites converted (26 left after r662 Edit project + r671 Edit/Add unit became windows)', (wt.match(/\/\/ r369: in-app dialog/g) || []).length === 26 && /function wtSaveProjectDetails\(/.test(wt) && /function wtRoomEditDialog\(/.test(wt));
ok('edit prompts keep the current value as the default', /await showPrompt\('Edit building', 'Building name:', \{ value: b\.name \}\)/.test(wt) && /value="'\+escHtml\(r\.name\|\|r\.room_number\|\|''\)\+'"/.test(wt));
// r671: Add room now uses the unit window — the building-template prompt is the example of a prompt with no default
ok('a prompt with no default gets an empty box', /await showPrompt\('Save building template', 'Template name \(e\.g\. "Smith Properties 2BR Standard Building"\):', \{\}\)/.test(wt));
ok('"Clear all data" still asks twice', (wt.slice(wt.indexOf('async function clearData'), wt.indexOf('async function clearData') + 900).match(/await showConfirm\(/g) || []).length === 2);
ok('file-import callbacks became async so they can await the dialog', /reader\.onload=async function\(/.test(wt) && /input\.onchange=async function\(/.test(wt));
ok('resume-draft question in the wizard is in-app', /if \(\(await showConfirm\('You have an unsaved project "'\+draft\.proj\.name/.test(wt));
ok('work-order callers wait for the wizard before pre-filling', (wo.match(/setTimeout\(async function\(\)\{\n    if \(typeof openNewProjectWizard !== 'function'\) return;\n    await openNewProjectWizard\(\);/g) || []).length === 2);
console.log('  ' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
