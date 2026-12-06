// r403 (Joe 2026-12-06 2:33 PM "proceed with r403"): (1) a Settings change only counts on the OPEN tab — a box on a tab
// that was never opened still holds the page's blank defaults, and saving its group would write them over the real
// settings (found in the r402 live check); (2) the proposal email subject no longer hardwires TCSS — blank = default
// 'Your Proposal from {company} — {quote_num}', {company} = the quote's own company; the old stored TCSS default is
// read as the default.
const fs = require('fs');
const R = p => fs.readFileSync(__dirname + '/../' + p, 'utf8');
const html = R('index.html'), wt = R('js/worktracking.js'), qs = R('js/quotes.js'), sg = R('js/settingsave.js');
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
console.log('── r403 open-tab changes + company-neutral proposal subject ──');

// ---- 1) open-tab rule, run on the real _sgMark ----
global.window = global;
let active = 'ms-company';
global.document = { readyState: 'complete', getElementById: () => null, addEventListener(){},
  querySelector: s => (s === '#page-settings .ms-section.active' ? { id: active } : null) };
const M = require('../js/settingsave.js');
const el = (id, tab) => ({ id, closest: s => (s === '.ms-section' ? (tab ? { id: tab } : null) : null) });

M._sgMark(el('ms-notif-escalate-first', 'ms-notifications'));
ok('a change on a tab that is NOT open is ignored', M.settingsDirtyGroups().length === 0);
M._sgMark(el('ms-sec-quickmins', 'ms-security'));
ok('… on any hidden tab (Security)', M.settingsDirtyGroups().length === 0);
M._sgMark(el('s-ctag', 'ms-company'));
ok('a change on the open tab counts', M.settingsDirtyGroups().map(g => g.key).join() === 'main');
active = 'ms-notifications';
M._sgMark(el('ms-notif-escalate-first', 'ms-notifications'));
ok('once that tab is open, its change counts', M.settingsDirtyGroups().map(g => g.key).join() === 'main,notif');
ok('the rule is checked before anything is marked', /if \(_sgSaving \|\| !el\) return;\s*if \(!_sgOnOpenTab\(el\)\) return;/.test(sg));

// ---- 2) proposal subject ----
const fnSrc = qs.match(/var PROPOSAL_SUBJECT_DEFAULT = [^\n]+\nfunction proposalSubjectTpl\(saved\)\{[\s\S]*?\n\}/);
ok('proposalSubjectTpl exists in quotes.js', !!fnSrc);
const tpl = new Function(fnSrc[0] + '; return proposalSubjectTpl;')();
ok('blank → default with {company}', tpl('') === 'Your Proposal from {company} — {quote_num}' && tpl(null) === tpl(''));
ok('the old stored TCSS default → the company-neutral default', tpl('Your Proposal from TCSS — {quote_num}') === tpl(''));
ok('a subject the company typed is kept', tpl('Proposal {quote_num} for {customer}') === 'Proposal {quote_num} for {customer}');
const fill = (t, co) => t.split('{company}').join(co).replace('{quote_num}', 'Q-1');
ok('a DCC quote reads DCC, a TCSS quote reads TCSS', fill(tpl(''), 'Davis Coastal Cabling') === 'Your Proposal from Davis Coastal Cabling — Q-1' && fill(tpl(''), 'TCSS') === 'Your Proposal from TCSS — Q-1');
ok('the email dialog uses the template and fills {company} with the quote\'s company', /var subjectTpl = proposalSubjectTpl\(s\.sgSubject\);/.test(qs) && /subjectTpl\.split\('\{company\}'\)\.join\(_co\|\|'us'\)/.test(qs));
ok('Save stores the box as typed (blank allowed) — no hardwired fallback', /DB\.settings\.sgSubject  = gv\('s-sgsubject'\);/.test(wt));
ok('the box shows blank when the saved subject is the default', /sv\('s-sgsubject',\s+\(typeof proposalSubjectTpl==='function'\) \? \(proposalSubjectTpl\(s\.sgSubject\)===proposalSubjectTpl\(''\) \? '' : s\.sgSubject\)/.test(wt));
ok('the Settings box explains the tokens and shows the default', /id="s-sgsubject" placeholder="Your Proposal from \{company\} — \{quote_num\}"/.test(html) && /You can use \{company\}/.test(html));
const tcssLits = (wt + qs + html).match(/Your Proposal from TCSS/g) || [];
ok('"Your Proposal from TCSS" is left only as the old value to recognise', tcssLits.length === 1 && /t === 'Your Proposal from TCSS — \{quote_num\}'/.test(qs));

console.log(pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
