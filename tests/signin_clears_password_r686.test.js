// r686: after a successful sign-in the password box (hidden for the rest of the session) is emptied.
'use strict';
const fs = require('fs'), path = require('path');
const a = fs.readFileSync(path.join(__dirname, '..', 'js', 'auth.js'), 'utf8');
const i = a.indexOf('async function doSignIn'), body = a.slice(i, a.indexOf('\n}\n', i));
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } };
ok(/\} else \{[\s\S]*getElementById\('auth-password'\)[\s\S]*\.value = ''/.test(body), 'a successful sign-in empties the password box');
ok(/if \(result\.error\)[\s\S]*showAuthError\(msg\)/.test(body), 'a failed sign-in still shows the error (box kept for a retry)');
console.log(`\nsignin r686: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
