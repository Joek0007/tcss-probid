// r526 — only people who may approve quotes can be approver / backup (Joe 12/17); sign-in remembers the email.
const fs = require('fs'), path = require('path');
const R = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; } else { fail++; console.log('  ✗ ' + m); } };
const D = R('js/dispatch.js'), QA = R('js/quoteapproval.js'), Q = R('js/quotes.js'), A = R('js/auth.js'), I = R('index.html');
const defs = eval('(' + D.match(/var PERM_DEFS = (\[[\s\S]*?\n\]);/)[1] + ')');
const ap = defs.find(p => p.key === 'quote.approve');
ok(ap, 'matrix: quote.approve exists');
ok(ap && ap.defaults.owner === 1 && ap.defaults.manager === 1 && Object.keys(ap.defaults).filter(k => ap.defaults[k]).length === 2, 'matrix: quote.approve defaults owner + manager only');
ok(/function qaAccessSectionHTML\(uid, people, approvers\)/.test(QA), 'access: picker takes the approver list');
ok(/people = \(people \|\| \[\]\)\.filter\(function\(x\)\{ return _ok\[x\.id\]; \}\)/.test(QA), 'access: picker narrowed to people who may approve');
ok(/can\\'t approve quotes<\/option>/.test(QA) && /id="qa-bad-pick"/.test(QA), 'access: a saved non-approver is shown flagged');
ok(/_isBad\('qa-approver'\) \|\| _isBad\('qa-backup'\)/.test(QA), 'access: saving a non-approver is refused');
ok(/hasPermission\('quote\.approve'\) && hasPermission\('quote\.view'\)/.test(QA), 'decide (local): needs quote.approve + quote.view');
ok(/_sb\.rpc\('list_quote_approvers'\)/.test(Q), 'access: loads list_quote_approvers from the database');
ok(/function _authPrefillEmail\(\)/.test(A) && /_authPrefillEmail\(\); \} catch\(_\)\{\}   \/\/ r526/.test(A), 'sign-in: email prefilled from this browser');
ok(/_authRememberEmail\(email\)/.test(A) && !/setItem\([^)]*password/i.test(A.match(/function _authRememberEmail[\s\S]*?\n}/)[0]), 'sign-in: only the email is remembered');
ok(/id="auth-username-mirror"/.test(I) && /oninput="if\(typeof _authSyncUsername/.test(I), 'sign-in: hidden username box carries the email');
const sqlPath = path.join(__dirname, '..', 'migrations', 'r526-quote-approvers-need-approve-permission.sql');
if (fs.existsSync(sqlPath)) {
  const S = fs.readFileSync(sqlPath, 'utf8');
  ok(/function public\.app_perm_for\(p_uid uuid/.test(S), 'sql: app_perm_for(person)');
  ok(/app_perm_for\(p_uid, 'quote\.approve', array\['owner','manager'\]\)/.test(S), 'sql: quote.approve default owner + manager');
  ok(/if not public\.app_can_approve_quotes\(p_uid\) then return false; end if;/.test(S), 'sql: decide needs approve permission');
  ok((S.match(/not public\.app_can_approve_quotes\(v_bk\)/g) || []).length === 1 && /not public\.app_can_approve_quotes\(v_appr\)/.test(S), 'sql: request skips a non-approver approver / backup');
}
console.log((fail ? '✗' : '✓') + ' quote_approvers_r526: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
