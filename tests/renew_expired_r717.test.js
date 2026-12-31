// r717 — Joe 12/31: reopening an expired quote was "kind of cumbersome". Click the orange expired bar → pick a new
// expiration: 3 / 7 / 14 / 30 days, 7 picked by default. Nothing is kept until Save. No renew on a signed/Won quote.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
let pass = 0, fail = 0; const ok = (n, c) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } };
console.log('── r717 renew an expired quote ──');
const Q = fs.readFileSync(path.join(__dirname, '..', 'js', 'quotes.js'), 'utf8');
const IX = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const core = fs.readFileSync(path.join(__dirname, '..', 'js', 'core.js'), 'utf8');
const calDate = (core.match(/function calDate\(v\)\{[\s\S]*?\n\}/) || [''])[0];
const rd = (Q.match(/function qqRenewDate\(days, todayISO\)\{[\s\S]*?\n\}/) || [''])[0];
const ctx = {}; vm.createContext(ctx); vm.runInContext(calDate + '\n' + rd, ctx);
ok('choices are 3, 7, 14, 30 with 7 picked', /var QQ_RENEW_DAYS = \[3, 7, 14, 30\], QQ_RENEW_DEFAULT = 7;/.test(Q));
ok('7 days from Dec 31 → Jan 7 (crosses the year)', ctx.qqRenewDate(7, '2026-12-31') === '2027-01-07');
ok('30 days from Feb 10 → Mar 12', ctx.qqRenewDate(30, '2026-02-10') === '2026-03-12');
ok('3 days from Mar 7 → Mar 10 (clock change week, calendar days)', ctx.qqRenewDate(3, '2026-03-07') === '2026-03-10');
ok('today is the company day (rule 148)', /coDayOf\(new Date\(\)\.toISOString\(\)\)/.test(rd));
ok('the bar opens the window when renewable; plain text otherwise', /expiryBanner\.onclick = _canRenew \? function\(\)\{ qqRenewPick\(\); \} : null;/.test(Q) && /Click here to renew it\./.test(Q));
ok('no renew on Approved/Won or a customer-signed quote', /st === 'approved' \|\| st === 'won'\) return false;/.test(Q) && /q\.approval && q\.approval\.status === 'approved'\) return false;/.test(Q));
ok('Renew sets Valid Until, marks unsaved, does not save', /vu\.value = qqRenewDate\(pick\)/.test(Q) && /setQQDirty\(true\)/.test(Q) && !/qqRenewPick[\s\S]{0,4000}saveQQ\(/.test(Q.slice(Q.indexOf('function qqRenewPick'), Q.indexOf('function qtPickSystem'))));
ok('Cancel / Esc change nothing', /if \(a === 'cancel'\)\{ close\(\); return; \}/.test(Q) && /e\.key === 'Escape'/.test(Q));
ok('Renew button on the bar, styles incl. dark mode', /id="quote-expiry-renew"[^>]*qqRenewPick\(\)/.test(IX) && /\.qq-renew-opt\.on\{/.test(IX) && /body\.dark-mode \.qq-renew-opt\{/.test(IX));
ok('quotes.js token, APP_BUILD, SHELL_VERSION ≥ r717', /js\/quotes\.js\?v=r7(1[7-9]|[2-9]\d)/.test(IX) && /APP_BUILD = 'v9 · r7(1[7-9]|[2-9]\d)'/.test(IX) && /SHELL_VERSION = 'r7(1[7-9]|[2-9]\d)'/.test(fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8')));
console.log((fail ? '❌' : '✅') + ' r717: ' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
