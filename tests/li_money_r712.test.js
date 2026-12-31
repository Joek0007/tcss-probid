// r712 — Joe 12/30: Mat cost and Flat $ "is a dollar amount… dollars and cents". The money boxes on a quote line
// show $ and two decimals once you leave them; typing stays plain (the line redraws on blur only).
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
let pass = 0, fail = 0; const ok = (n, c) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } };
console.log('── r712 money boxes show dollars and cents ──');
const C = fs.readFileSync(path.join(__dirname, '..', 'js', 'core.js'), 'utf8');
const fn = (C.match(/function _liMoneyVal\(v\)\{[^\n]*\}/) || [''])[0];
const ctx = { parseFloat, isNaN }; vm.createContext(ctx); vm.runInContext(fn, ctx);
ok('670 → 670.00', ctx._liMoneyVal(670) === '670.00');
ok('"2020.84" → 2020.84', ctx._liMoneyVal('2020.84') === '2020.84');
ok('0 → 0.00', ctx._liMoneyVal(0) === '0.00');
ok('blank / null stay blank (fixed sell not entered)', ctx._liMoneyVal('') === '' && ctx._liMoneyVal(null) === '' && ctx._liMoneyVal(undefined) === '');
ok('junk → blank', ctx._liMoneyVal('abc') === '');
ok('Mat cost, Flat $ and fixed Unit sell use it, each with a $ sign', /<span class="li-cur">\$<\/span><input data-li="'\+item\._id\+'" data-field="mc" type="number" value="'\+_liMoneyVal\(item\.mc\)/.test(C) && /data-field="flatLabor" type="number" value="'\+_liMoneyVal\(/.test(C) && /<span class="li-cur">\$<\/span><input data-li="'\+item\._id\+'" data-field="fixedSell" type="number" value="'\+_liMoneyVal\(item\.fixedSell\)/.test(C));
ok('Flat $ accepts cents (step 0.01)', /data-field="flatLabor"[^>]*step="0\.01"/.test(C));
const W = fs.readFileSync(path.join(__dirname, '..', 'js', 'worktracking.js'), 'utf8');
ok('redraw happens on blur only for these fields (typing is not reformatted)', /field === 'mc' \|\| field === 'lh' \|\| field === 'flatLabor' \|\| field === 'laborRate' \|\| field === 'fixedSell'/.test(W) && /Pass false — don't re-render on every keystroke/.test(W));
ok('r713: clicking into a number box selects it, so typing replaces 0.00', /addEventListener\('focusin'/.test(C) && /el\.closest\('#li-tb'\)/.test(C) && /el\.select\(\)/.test(C));
ok('r713: a zero in Mat cost / Flat $ / Hrs empties on click', /\(f === 'mc' \|\| f === 'flatLabor' \|\| f === 'lh'\) && el\.value !== '' && parseFloat\(el\.value\) === 0\) \{ el\.value = ''; return; \}/.test(C));
ok('r713: left empty → back to 0 before the save', /if \(el\.value === '' && \(field === 'mc' \|\| field === 'flatLabor' \|\| field === 'lh'\)\) el\.value = '0';/.test(W));
ok('r713: after the redraw, focus goes back to the box you were moving to (read before the redraw)', /var nx = e\.relatedTarget[\s\S]{0,400}updateLI\(el\.getAttribute\('data-li'\), field, el\.value, true\)[\s\S]{0,500}back\.focus\(\)/.test(W));
ok('r714: an emptied box hints 0.00, not "$/unit" or "Sell $" (Joe: the $ sign then "$/unit" looked wrong)', /data-field="flatLabor"[^>]*placeholder="0\.00"/.test(C) && /data-field="fixedSell"[^>]*placeholder="0\.00"/.test(C) && !/placeholder="\$\/unit"/.test(C));
const IX = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
ok('$ sign styled, box shrinks to fit, dark mode', /#li-tb \.li-cur\{/.test(IX) && /#li-tb \.li-cur\+input\{max-width:calc\(100% - 10px\)\}/.test(IX) && /body\.dark-mode #li-tb \.li-cur\{/.test(IX));
ok('core.js token, APP_BUILD, SHELL_VERSION ≥ r712', /js\/core\.js\?v=r7(1[2-9]|[2-9]\d)/.test(IX) && /APP_BUILD = 'v9 · r7(1[2-9]|[2-9]\d)'/.test(IX) && /SHELL_VERSION = 'r7(1[2-9]|[2-9]\d)'/.test(fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8')));
console.log((fail ? '❌' : '✅') + ' r712: ' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
