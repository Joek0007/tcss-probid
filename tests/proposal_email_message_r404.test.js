// r404 (Joe 2026-12-06 3:03 PM "yes"): the Settings "Default Email Body" box now drives the proposal email's opening sentence,
// and Review & Send has a Message box (pre-filled from that default) whose text — live in the preview — is exactly what is sent,
// in both the HTML and plain-text copies. Blank / the old never-used filler = the sentence the email has always used.
const fs = require('fs');
const R = p => fs.readFileSync(__dirname + '/../' + p, 'utf8');
const qs = R('js/quotes.js'), wt = R('js/worktracking.js'), html = R('index.html');
let pass = 0, fail = 0;
function ok(n, c, x){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (x ? ' — ' + x : '')); } }
console.log('── r404 proposal email message (Settings default + Review & Send) ──');

// pull the helpers out of quotes.js and run them
const block = qs.match(/var PROPOSAL_INTRO_DEFAULT = [\s\S]*?\nfunction proposalIntroText\(q, tpl\)\{[\s\S]*?\n\}/);
ok('the message helpers exist', !!block);
const env = { DB: { settings: {} }, brand: { _isDCC:false } };
const f = new Function('DB', '_brandFor', 'coLabel', block[0] + '; return { proposalIntroTpl, proposalIntroText, PROPOSAL_INTRO_DEFAULT };');
const H = f(env.DB, () => env.brand, () => 'TCSS');
const q = { cn: 'Acme Plant Inc.', contactName: 'Pat Jones', jn: 'Dock cameras', num: 'Q-7' };
ok('blank Settings = the sentence the email has always used', H.proposalIntroText(q) === 'Thank you for the opportunity to work with Acme Plant Inc. Your detailed proposal is attached as a PDF for your review — a summary is below.');
ok('the old filler text that was never used also means the default', H.proposalIntroTpl('Please find attached your proposal for {job_name}. We appreciate the opportunity to earn your business.') === H.PROPOSAL_INTRO_DEFAULT);
env.DB.settings.sgBody = 'Hi again {contact} — here is {quote_num} for {job_name} at {customer}, from {company}.';
ok('a sentence typed in Settings is used, with every token filled', H.proposalIntroText(q) === 'Hi again Pat — here is Q-7 for Dock cameras at Acme Plant Inc, from TCSS.');
env.brand = { _isDCC:true, cname:'Davis Coastal Cabling LLC.' };
ok('{company} on a DCC-letterhead quote is the DCC name', /from Davis Coastal Cabling LLC\.\.$/.test(H.proposalIntroText(q)));

// wiring
ok('the HTML email uses the message (escaped, line breaks kept) and drops the paragraph when it is empty', /function buildEmailBodyHTML\(q, intro\)\{\s*if \(intro == null\) intro = proposalIntroText\(q\);/.test(qs) && /\(String\(intro\)\.trim\(\) \? '<p [^']*'\+_emEsc\(String\(intro\)\.trim\(\)\)\.replace\(\/\\n\/g,'<br>'\)\+'<\/p>' : ''\)/.test(qs));
ok('the plain-text copy uses the same sentence', /function buildEmailBody\(q, intro\) \{\s*if \(intro == null\) intro = proposalIntroText\(q\);/.test(qs) && /if \(String\(intro\)\.trim\(\)\) \{ lines\.push\(String\(intro\)\.trim\(\)\); lines\.push\(''\); \}/.test(qs));
ok('no hardwired opening sentence is left in either copy', !/Attached to this email is our proposal for your review/.test(qs) && (qs.match(/Thank you for the opportunity to work with/g) || []).length === 1);
ok('Review & Send has a Message box under the subject', /<textarea id="eq-message"/.test(html) && html.indexOf('id="eq-subject"') < html.indexOf('id="eq-message"') && /\(this email only — the default is in Settings\)/.test(html));
ok('the box starts from the Settings default and the preview follows the typing', /msgEl\.value = proposalIntroText\(q\);/.test(qs) && /msgEl\.oninput = function\(\)\{ var f = document\.getElementById\('eq-preview'\); if \(f\) \{ try \{ f\.srcdoc = buildEmailBodyHTML\(q, msgEl\.value\);/.test(qs) && /buildEmailBodyHTML\(q, msgEl \? msgEl\.value : undefined\)/.test(qs));
ok('Send uses exactly what is in the box for both copies', /var _intro = _proposalIntroForSend\(q\);[^\n]*\n\s*var htmlBody = buildEmailBodyHTML\(q, _intro\);\s*var textBody = buildEmailBody\(q, _intro\);/.test(qs) && /if \(box && _emailQuoteData === q\) return box\.value;/.test(qs));
ok('subject and message share one company helper', /var _co = _proposalCompany\(q\) \|\| 'us';/.test(qs));
ok('Settings box: blank when it holds the default, explains the tokens', /sv\('s-sgbody',\s+\(typeof proposalIntroTpl==='function'\) \? \(proposalIntroTpl\(s\.sgBody\)===proposalIntroTpl\(''\) \? '' : s\.sgBody\)/.test(wt) && /You can use \{customer\}, \{contact\}, \{job_name\}, \{quote_num\}, \{company\}/.test(html));
['proposalIntroTpl', 'proposalIntroText', '_proposalCompany', '_proposalIntroForSend'].forEach(n => {
  const all = fs.readdirSync(__dirname + '/../js').map(x => R('js/' + x)).join('\n') + html;
  ok(n + ' declared once (rule 69)', (all.match(new RegExp('function ' + n + '\\(', 'g')) || []).length === 1);
});

console.log(pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
