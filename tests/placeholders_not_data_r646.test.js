// r646 (Joe 12/23): a placeholder must never look like a filled-in value ("NC", "00000", "(336) 555-0100" read as data).
const fs=require('fs'); let pass=0,fail=0; function ok(n,c){ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} }
const files=['index.html'].concat(fs.readdirSync('js').filter(f=>f.endsWith('.js')).map(f=>'js/'+f));
const bad=[]; const re=/placeholder=\\?["']([^"'\\]*)\\?["']/g;
files.forEach(f=>{ const s=fs.readFileSync(f,'utf8'); let m; while((m=re.exec(s))){ const v=m[1].trim();
  if (/^[A-Z]{2}$/.test(v) || /^\d{5}(-\d{4})?$/.test(v) || /^\(\d{3}\)\s?\d{3}-\d{4}$/.test(v)) bad.push(f+': '+v); } });
ok('no state, zip or phone placeholder that looks like data'+(bad.length?' — '+bad.join(', '):''), bad.length===0);
const H=fs.readFileSync('index.html','utf8');
ok('customer window: State / Zip words', /id="m-cst[^>]*placeholder="State"/.test(H) && /id="m-czip[^>]*placeholder="Zip"/.test(H));
ok('placeholders never take a box\'s capitals (r647)', /input::placeholder, textarea::placeholder \{ text-transform: none; \}/.test(H));
console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exit(1);
