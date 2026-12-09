// r447 — Joe 12/09: WO Internal Notes = a running log (who + when, nothing overwritten), protected by the database.
const fs = require('fs');
const R = p => fs.readFileSync(__dirname + '/../' + p, 'utf8');
const wo = R('js/workorders.js'), html = R('index.html');
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
console.log('── r447 work order notes log ──');
ok('screen: composer + "+ Add note" + list', /id="wo-note-add-btn"[^>]*onclick="woNoteAdd\(\)"/.test(html) && /id="wo-notes-list"/.test(html));
ok('notes are inserted into wo_notes (author/time come from the database)', /_sb\.from\('wo_notes'\)\.insert\(\{ wo_id: woId, body: body \}\)/.test(wo));
ok('each note shows name · date time; old box text shows read-only as Earlier notes', /escHtml\(n\.author_name\|\|'Unknown'\)\+' · '\+escHtml\(_woNoteWhen\(n\.created_at\)\)/.test(wo) && /Earlier notes \(before the log\)/.test(wo));
ok('the old field is never written from the screen and never pushed', /internalNotes:isNew \? '' : \(_existingWO\.internalNotes\|\|''\)/.test(wo) && !/internal_notes:wo\.internalNotes\|\|null/.test(wo));
ok('notes can be added on a closed WO (lock skips the notes section)', (wo.match(/closest\('#wo-internal-notes-section'\)\) return;/g) || []).length >= 3);
ok('typing a note is not an "unsaved change"; closing with a typed note asks to add it', /You typed a note but did not add it/.test(wo));
ok('a typed note goes in with Save', /woNoteAdd\(id, \{ quiet: true \}\)/.test(wo));
ok('office print shows the log only for people with Internal Notes access', /hasPermission\('wo\.internal_notes'\) && typeof _woNotesPrintHTML==='function'/.test(wo));
const a = fs.existsSync(__dirname + '/../migrations/r447a-wo-notes-log.sql') ? R('migrations/r447a-wo-notes-log.sql') : null;
const b = fs.existsSync(__dirname + '/../migrations/r447b-move-old-internal-notes.sql') ? R('migrations/r447b-move-old-internal-notes.sql') : null;
if (a && b) {
  ok('DB: read/add = wo.internal_notes (matrix defaults) + WO visible; no update policy; owner-only delete; anon denied', /app_perm_or_default\('wo\.internal_notes', array\['owner','manager','back_office','project_manager'\]\)/.test(a) && !/for update/.test(a) && /delete \(owner\)/.test(a) && /deny_anon_all on public\.wo_notes/.test(a));
  ok('DB: author + time stamped from the login, in the nightly backup', /new\.author_id := auth\.uid\(\)/.test(a) && /'wo_notes'\];/.test(a));
  ok('move: backup first, earlier notes moved, column cleared, later stale pushes become notes', /create table if not exists bak\.work_orders_internal_notes_20261209/.test(b) && /update public\.work_orders set internal_notes = null/.test(b) && /trg_wo_internal_notes_to_log/.test(b));
} else console.log('  (skip: .sql files do not ship)');
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
