// r688 — dark mode on the Work Tracking pages (found re-clicking r687 on the real build): list rows were white behind
// light text, short pages showed a light band under them, and phase bars were white.
'use strict';
const fs = require('fs'), path = require('path');
const R = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } }
const idx = R('index.html'), wt = R('js/worktracking.js');
ok(/'<div class="wt-list" style="overflow-x:auto;border-radius:10px;[^"]*background:#fff">'/.test(wt), 'project list box carries class wt-list');
ok(/body\.dark-mode #wt-main \.wt-list\{background:#1e1e1e!important\}/.test(idx), 'dark: list box is dark');
ok(/body\.dark-mode #wt-main \.wt-list td\{color:#cfd8dc\}/.test(idx), 'dark: list cell text is light');
ok(/body\.dark-mode #wt-main \.wt-list tbody th:not\(#wt-rpt-preview \*\)\{background:transparent!important\}/.test(idx), 'dark: the name column matches the row (beats the header-cell rule)');
ok(/\.wt-list \[style\*="background:#edf0f4"\]\{background:#3a3f45!important\}/.test(idx), 'dark: list progress track is dark');
ok(/body\.dark-mode #wt-main \[style\*="background:#e0e0e0;border-radius:3px"\]\{background:#3a3f45!important\}/.test(idx), 'dark: project phase bars are dark');
ok(/@media screen\{body\.dark-mode\{background:#121212\}\}/.test(idx), 'dark: the page behind short screens is dark (screen only, print stays white)');
ok(/\[style\$="background:#fff"\]/.test(idx), 'dark: a style that ENDS in background:#fff is caught too');
console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
