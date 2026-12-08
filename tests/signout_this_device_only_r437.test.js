// r437 — signing out signs out THIS device only. supabase-js v2 signOut() defaults to scope 'global', which ended every
// session of that login (measured 12/8: owner@tcss.com signed out in Chrome profile 2 at 12:59:19Z → profile 1 dropped to
// the sign-in screen; prod 12/7 19:41Z joek@tcss.com logout ended all of Joe's devices). Every call must pass scope 'local'.
const fs = require('fs');
let pass = 0, fail = 0;
function ok(n, c, x){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (x ? ' — ' + x : '')); } }
console.log('── r437 sign-out is this device only ──');
const files = fs.readdirSync(__dirname + '/../js').filter(f => f.endsWith('.js')).map(f => ['js/' + f, fs.readFileSync(__dirname + '/../js/' + f, 'utf8')]);
files.push(['index.html', fs.readFileSync(__dirname + '/../index.html', 'utf8')]);
let calls = 0, bad = [];
for (const [name, src] of files) {
  const re = /auth\.signOut\(([^)]*)\)/g; let m;
  while ((m = re.exec(src))) { calls++; if (!/scope:\s*\\?'local\\?'/.test(m[1])) bad.push(name + ': ' + m[0]); }
}
ok('there are sign-out calls to check (' + calls + ')', calls >= 5);
ok('every sign-out passes scope local (no app-wide "sign out everywhere")', bad.length === 0, bad.join(' | '));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
