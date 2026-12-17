// r358 — Joe 2026-12-04: no address lookup on the proposal CC box; prod sent Q-2044 to lisal@tss.com (a real
// third-party domain) and an invoice to joek@tcss.clom. Runs the REAL helpers from js/core.js.
const fs = require('fs');
const core = fs.readFileSync(__dirname + '/../js/core.js', 'utf8');
const quotes = fs.readFileSync(__dirname + '/../js/quotes.js', 'utf8');
const po = fs.readFileSync(__dirname + '/../js/purchaseorders.js', 'utf8');
const html = fs.readFileSync(__dirname + '/../index.html', 'utf8');
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
function grab(name){ const i = core.indexOf('function ' + name + '('); if (i < 0) throw new Error('missing ' + name); let d = 0, j = core.indexOf('{', i); for (; j < core.length; j++){ if (core[j] === '{') d++; else if (core[j] === '}' && --d === 0) break; } return core.slice(i, j + 1); }
function grabVar(name){ const i = core.indexOf('var ' + name + ' ='); const j = core.indexOf('};', i); return core.slice(i, j + 2); }
console.log('── r358 email lookup + send-time typo check ──');
global.escHtml = s => String(s);
global.DB = {
  team: [ { name:'Lisa Lammonds', email:'lisal@tcss.com' }, { name:'Dawn Brown', email:'dawnb@tcss.com' }, { name:'Joe K', email:'joek@tcss.com' }, { name:'Old Tech', email:'old@tcss.com', active:false } ],
  customers: [ { id:'c1', name:'Alscan Inc.', email:'office@alscan.com', invoicingEmail:'ap@alscan.com' } ],
  contacts: [ { name:'Chris Johnson', email:'chrisj@alscan.com', customerId:'c1' }, { name:'Bad Row', email:'not-an-email' } ],
  vendors: [ { name:'Graybar', contact:'Mike Patterson', email:'mike.patterson@graybar.com' } ]
};
eval(grabVar('_EML_TLD_FIX') + grabVar('_EML_DOMAIN_FIX'));
['isValidEmail','_emailSuggestion','_emailBook','emailLookupMatches','_oneEditApart','recipientSuggestion'].forEach(n => eval('global.' + n + ' = ' + grab(n).replace(/^function \w+/, 'function')));
eval(core.slice(core.indexOf('var _ebCache'), core.indexOf('\n', core.indexOf('var _ebCache'))));
global._ebCache = { sig:'', list:[], domains:{} };

const book = _emailBook();
ok('book holds team, contacts, customers (incl. billing) and vendors; skips invalid rows and inactive team', book.list.length === 7 && !book.list.some(r => r.email === 'not-an-email' || r.email === 'old@tcss.com'));
let m = emailLookupMatches('lis');
ok('typing a first name finds the person (Lisa → lisal@tcss.com)', m[0] && m[0].email === 'lisal@tcss.com');
ok('typing a company finds its people (alscan → contacts + billing)', emailLookupMatches('alscan').map(r => r.email).sort().join() === 'ap@alscan.com,chrisj@alscan.com,office@alscan.com');
ok('typing part of an email finds it (patterson)', emailLookupMatches('patterson')[0].email === 'mike.patterson@graybar.com');
ok('one character does not open the list', emailLookupMatches('l').length === 0);

ok('THE Q-2044 CASE: lisal@tss.com → did you mean lisal@tcss.com', recipientSuggestion('lisal@tss.com') === 'lisal@tcss.com');
ok('THE 12/01 CASE: joek@tcss.clom → joek@tcss.com', recipientSuggestion('joek@tcss.clom') === 'joek@tcss.com');
ok('a swapped-letter customer domain (alscna.com → alscan.com)', recipientSuggestion('chris@alscna.com') === 'chris@alscan.com');
ok('a known domain is never questioned', recipientSuggestion('lisal@tcss.com') === null && recipientSuggestion('new.person@alscan.com') === null);
ok('an unrelated real domain is not questioned (acme-builders.com)', recipientSuggestion('bob@acme-builders.com') === null);
ok('big-provider typos still caught (gmial.com)', recipientSuggestion('x@gmial.com') === 'x@gmail.com');
ok('short domains are not judged (x.co)', recipientSuggestion('a@x.co') === null);

// confirmRecipients with a scripted choice
eval('global.confirmRecipients = async ' + grab('confirmRecipients').replace(/^function \w+/, 'function'));
(async () => {
  global.showChoice = async () => 'fix';
  let r = await confirmRecipients(['dawnb@tcss.com','lisal@tss.com'], ['joek@tcss.clom']);
  ok('"Use the corrections" fixes only the typo addresses', r && r.to.join() === 'dawnb@tcss.com,lisal@tcss.com' && r.cc.join() === 'joek@tcss.com');
  global.showChoice = async () => 'asis';
  r = await confirmRecipients(['lisal@tss.com'], []);
  ok('"Send as typed" keeps them unchanged', r && r.to[0] === 'lisal@tss.com');
  global.showChoice = async () => 'cancel';
  ok('"Cancel" sends nothing', (await confirmRecipients(['lisal@tss.com'], [])) === null);
  let asked = false; global.showChoice = async () => { asked = true; return 'fix'; };
  r = await confirmRecipients(['dawnb@tcss.com'], ['chrisj@alscan.com']);
  ok('clean addresses go straight through without a question', !asked && r.to[0] === 'dawnb@tcss.com');

  ok('proposal, invoice and PO send all run the check before sending', (quotes.match(/await confirmRecipients\(toList, ccList(, bccList)?\)/g) || []).length === 2 && /await confirmRecipients\(toList, ccList(, bccList)?\)/.test(po));
  ok('the four To/CC boxes + the PO boxes carry the lookup', ['eq-to','eq-cc','ei-to','ei-cc'].every(i => html.includes('id="' + i + '" type="text" data-email-lookup')) && /id==='pe-to'\|\|id==='pe-cc'\) \? ' data-email-lookup/.test(po));
  ok('the list lines up under the box at any Text Size (divides by the body zoom)', /left:'\+\(r\.left\/z\)\+'px;top:'\+\(\(r\.bottom\+2\)\/z\)/.test(core));
  ok('no native dialogs in the new module', !/[^.\w](confirm|alert|prompt)\(/.test(core.slice(core.indexOf('r358 — EMAIL ADDRESS BOOK'), core.indexOf('_wireEmailLookup);')).replace(/\/\/.*$/gm,'')));
  console.log('  ' + pass + ' passed, ' + fail + ' failed');
  if (fail) process.exit(1);
})();
