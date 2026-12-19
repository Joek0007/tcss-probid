// r555 — lookups the app makes on its own use the US Census only (OpenStreetMap's policy forbids automatic/bulk use);
// a street with a city but no state or zip isn't sent; the person saving a job hears when its address can't be found.
const fs = require('fs'), path = require('path');
const S = fs.readFileSync(path.join(__dirname, '..', 'js/sites.js'), 'utf8');
const G = fs.readFileSync(path.join(__dirname, '..', 'supabase/functions/geocode/index.ts'), 'utf8');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } };
function grab(src, name, pre){ const i = src.indexOf((pre || 'function ') + name + '('); if (i < 0) return ''; let d = 0, j = src.indexOf('{', i);
  for (; j < src.length; j++){ if (src[j] === '{') d++; else if (src[j] === '}'){ d--; if (!d) break; } } return src.slice(i, j + 1); }
console.log('── r555 automatic lookups: Census only ──');
(async () => {
  ok(/const auto = b\.auto === true;/.test(G) && /\(auto \? null : await nominatim\(a\)/.test(G), 'server: an automatic lookup never asks OpenStreetMap');
  ok(/auto: !!\(opts && opts\.auto\)/.test(grab(S,'geocodeAddress','async function ')), 'the app tells the server when a lookup is automatic');
  ok(/geocodeAddress\(_geoAddrOf\(o, kind\), \{ auto:true \}\)/.test(grab(S,'geoAutoLocate','async function ')), 'after-save and "Locate all open jobs" lookups are marked automatic');
  ok(!/auto/.test(grab(S,'geoLocateFromAddress','async function ')), 'the office\'s own "Locate from address" button still uses both services');
  const env = {};
  const M = new Function(grab(S,'_geoAddrOf') + grab(S,'geoNeedsPoint') + '\nreturn geoNeedsPoint;')();
  ok(M({ siteAddr:'202 Dock Rd', siteCity:'Wilmington' }, 'wo') === false, 'street + city with no state or zip is not looked up (it would always fail)');
  ok(M({ siteAddr:'202 Dock Rd', siteCity:'Wilmington', siteState:'NC' }, 'wo') === true && M({ siteAddr:'202 Dock Rd', siteZip:'28401' }, 'wo') === true, 'street + city + state, or street + zip, is looked up');
  const toasts = [];
  const env2 = { _woCurrentId:'w9', showToast:(m)=>toasts.push(m), geoAutoLocate: async () => ({ ok:false, why:'notfound' }) };
  const W = new Function(...Object.keys(env2), grab(S,'geoAutoLocateWO') + '\nreturn geoAutoLocateWO;')(...Object.values(env2));
  await W({ id:'w9', woNumber:'WO-9' });
  ok(toasts.length === 1 && /WO-9: the address couldn't be found on the map/.test(toasts[0]), 'the person who saved the job is told its address wasn\'t found');
  await W({ id:'w8', woNumber:'WO-8' });
  ok(toasts.length === 1, 'a background save of another job shows nothing');
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
