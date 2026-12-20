// r608 — Leads structure (Joe 12/20): Save keeps the lead open, one-tap Trash (soft delete, Undo, List → Trash, Restore),
// Job description, site address in parts, "No next step" flag, Won/Lost columns = last 30 days, next-step prompt after a
// logged call, and "Lead follow-ups due" in Needs your attention.
const fs = require('fs'), vm = require('vm');
const R = (f) => fs.readFileSync(__dirname + '/../' + f, 'utf8');
const L = R('js/leads.js'), A = R('js/attention.js');
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
console.log('── r608 leads structure ──');

const body = (name) => { const i = L.indexOf(name); return i < 0 ? '' : L.slice(i, L.indexOf('\n}\n', i)); };
const save = body('async function ldSave(');
ok('Save never closes the window', save && !/ldClose\(\)/.test(save.replace(/if \(dup\.action === 'open'\) \{ ldClose\(\);/, '')));
ok('a new lead reopens as the saved lead', /_ldRedrawView\(\); ldOpen\(newId\);/.test(save));
ok('save writes description and the four site parts', ['description', 'site_street', 'site_city', 'site_state', 'site_zip'].every(k => save.includes(k + ':')));
ok('the one-line site_address is rebuilt from the parts', /row\.site_address = _ldJoinSite\(row\)/.test(save));
ok('form has Job description + street / city / state / zip', ['ld-f-desc', 'ld-f-street', 'ld-f-city', 'ld-f-state', 'ld-f-zip'].every(id => L.includes("'" + id + "'") || L.includes('id="' + id)));
ok('the old one-line site box is gone', !/'ld-f-site'/.test(L));

const tr = body('async function ldTrash(');
ok('Trash = soft delete, no lost reason asked', /update\(\{ deleted_at: new Date\(\)\.toISOString\(\) \}\)/.test(tr) && !/ldAskLost/.test(tr));
ok('Trash needs lead.delete (same as the database guard)', /_ldCan\('lead\.delete'\)/.test(tr));
ok('Trash offers Undo that restores', /_ldUndoBar\([^\n]*ldRestore\(id\)/.test(tr));
ok('Restore clears deleted_at and checks the database kept it', /update\(\{ deleted_at: null \}\)/.test(body('async function ldRestore(')) && /r\.data\[0\]\.deleted_at/.test(body('async function ldRestore(')));
ok('List filter has 🗑 Trash for people who may trash', /\['trash', '🗑 Trash'\]/.test(L) && /_ldCan\('lead\.delete'\) \? \[\['trash'/.test(L));
ok('board cards carry a trash button that does not open the lead', /event\.stopPropagation\(\);ldTrash\(/.test(L));
ok('lead window has a 🗑 Trash button; old bottom "Delete lead" removed', /id="ld-f-trash"/.test(L) && !/>Delete lead</.test(L));

ok('open lead with no next step is flagged', /!due && l\.status === 'open' \? [^\n]*No next step/.test(L));
ok('Won / Lost columns keep the last 30 days', /_LD_CLOSED_DAYS = 30/.test(L) && /s\.kind === 'open' \|\| _ldRecentClose\(l\)/.test(L));
ok('logging a call on an open lead offers the next step', /if \(l && l\.status === 'open'\) _ldAskNextStep\(leadId\)/.test(L) && /Next step\?/.test(L));
ok('work order request = the job description first', /l\.description && String\(l\.description\)\.trim\(\) \? String\(l\.description\)\.trim\(\)/.test(L));
ok('lead sheet prints the job description', /h2\('Job description'/.test(L));

ok('dashboard: Lead follow-ups due (mine, open, due today or overdue)', /key:'leaddue'/.test(A) && /\.eq\('assigned_to', _currentUser\.id\)\.eq\('status', 'open'\)\.is\('deleted_at', null\)\.lte\('next_action_date', today\)/.test(A));
ok('dashboard source follows the permission matrix', /key:'leaddue'[^\n]*_can\('page\.leads'\)/.test(A));

// behaviour: the address helpers
const ctx = { console, document: { getElementById: () => null }, window: {} };
vm.createContext(ctx);
vm.runInContext(['_ldSplitAddr', '_ldSite', '_ldJoinSite'].map(n => { const i = L.indexOf('function ' + n + '('); return L.slice(i, L.indexOf('\n}\n', i) + 2); }).join('\n'), ctx);
const j = ctx._ldJoinSite({ site_street: '40 Shop Ln', site_city: 'Asheboro', site_state: 'NC', site_zip: '27203' });
ok('parts join to one line', j === '40 Shop Ln, Asheboro, NC 27203');
const s1 = ctx._ldSite({ site_address: '40 Shop Ln, Asheboro, NC 27203' });
ok('an old one-line address splits for the form', s1.street === '40 Shop Ln' && s1.city === 'Asheboro' && s1.state === 'NC' && s1.zip === '27203');
const s2 = ctx._ldSite({ site_street: '9 Main', site_city: 'Cary', site_address: 'ignored' });
ok('saved parts win over the one-line copy', s2.street === '9 Main' && s2.city === 'Cary');
ok('nothing typed → empty one-line copy (null)', ctx._ldJoinSite({}) === null);

// database files
const mig = fs.existsSync(__dirname + '/../migrations/r608-leads-structure.sql') ? R('migrations/r608-leads-structure.sql') : '';
if (mig) {
  ok('migration adds the columns (additive only)', ['description', 'site_street', 'site_city', 'site_state', 'site_zip'].every(c => new RegExp('add column if not exists ' + c + ' text').test(mig)) && !/drop /i.test(mig));
  ok('overdue next steps repeat once a day at the reminder hour', /if r\.d < v_date and v_hour < s\.reminder_hour then continue; end if;/.test(mig) && /'@' \|\| v_date::text/.test(mig));
  ok('website message fills the job description', /left\(nullif\(trim\(coalesce\(p_message,''\)\),''\),4000\),   -- r608/.test(mig));
}
console.log('  ' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
