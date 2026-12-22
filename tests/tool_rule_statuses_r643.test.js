// r643 — the dead-rule checker knows the tool hand-off statuses the r532 trigger sends, so their rules aren't flagged.
const fs=require('fs'); let pass=0,fail=0;
function ok(n,c){ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} }
const N=fs.readFileSync('js/notifrules.js','utf8');
const m=N.match(/\{key:'tool',[^\n]*statuses:(\[[^\]]*\])\}/);
ok('tool module line found', !!m);
const st = m ? JSON.parse(m[1].replace(/'/g,'"')) : [];
['disputed','forced_to','forced_from','pending_verification'].forEach(s=>ok('tool status list has "'+s+'" (a live rule uses it)', st.indexOf(s)>=0));
ok('the checker still lints the tool module (only the list changed)', /var _VOCAB_AUTHORITATIVE = \{inv:1, ct:1, quote:1, po:1, tool:1\};/.test(N));
console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exit(1);
