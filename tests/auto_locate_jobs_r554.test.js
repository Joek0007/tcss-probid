// r554 — a job / saved site with an address and no point is located on its own (prod 12/19: 0 of 7 scheduled jobs had a
// point, so clock-ins were never checked against the job). Only the point columns are written, only while still empty.
const fs = require('fs'), path = require('path');
const S = fs.readFileSync(path.join(__dirname, '..', 'js/sites.js'), 'utf8');
const W = fs.readFileSync(path.join(__dirname, '..', 'js/workorders.js'), 'utf8');
const H = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } };
function grab(src, name, pre){ const i = src.indexOf((pre || 'function ') + name + '('); if (i < 0) return ''; let d = 0, j = src.indexOf('{', i);
  for (; j < src.length; j++){ if (src[j] === '{') d++; else if (src[j] === '}'){ d--; if (!d) break; } } return src.slice(i, j + 1); }
console.log('── r554 jobs located from their address on their own ──');
(async () => {
  const writes = []; let found = true, rowThere = true;
  const mkq = (t) => { const st = { t, upd:null, filters:[] }; const q = {
    update(v){ st.upd = v; return q; }, eq(c,v){ st.filters.push(c+'='+v); return q; }, is(c,v){ st.filters.push(c+' is '+v); return q; },
    select(){ writes.push(st); return Promise.resolve(rowThere ? { data:[{ id:'x', updated_at:'2026-12-19T20:00:00Z' }], error:null } : { data:[], error:null }); } }; return q; };
  const env = { _sb:{ from: mkq }, _currentUser:{ role:'owner' }, DB:{ workOrders:[], customerSites:[] }, document:{ getElementById:()=>null },
    hasPermission:(k)=> env.perms.indexOf(k)>=0, perms:['wo.edit','cust.edit'], saveDB(){}, showToast(){}, setTimeout,
    geocodeAddress: async (a) => { env.asked.push(a); if (!found) throw new Error('That address was not found — check it'); return { lat:36.0726312, lng:-79.791975 }; }, asked:[] };
  const code = 'var _geoAutoBusy={};' + grab(S,'_geoAddrOf') + grab(S,'woPinnedSite') + grab(S,'geoNeedsPoint') + grab(S,'_geoAutoAllowed') + grab(S,'_geoStreetKey') + grab(S,'geoKnownSpot') + grab(S,'geoAutoLocate','async function ') + grab(S,'geoAutoLocateWO') +
    '\nreturn { geoNeedsPoint, geoAutoLocate, geoAutoLocateWO };';
  const M = new Function(...Object.keys(env), code)(...Object.values(env));
  const wo = { id:'w1', siteAddr:'3203 US Hwy 220 Bus S', siteCity:'Asheboro', siteState:'NC', siteZip:'27205' };
  env.DB.workOrders.push(wo);
  const r = await M.geoAutoLocateWO(wo);
  const w0 = writes[0];
  ok(r.ok && wo.siteLat === 36.072631 && wo.siteGeoSource === 'address', 'a job with an address and no point gets one ('+wo.siteLat+', '+wo.siteLng+')');
  ok(w0 && w0.t === 'work_orders' && Object.keys(w0.upd).sort().join() === 'site_geo_at,site_geo_source,site_lat,site_lng', 'only the point columns are written');
  ok(w0 && w0.filters.includes('site_lat is null'), 'written only while the point is still empty (a hand-set point is never replaced)');
  ok(wo.updatedAt === '2026-12-19T20:00:00Z', 'the local copy takes the database\'s time (rule 124)');
  writes.length = 0; env.asked.length = 0;
  await M.geoAutoLocateWO(wo);
  ok(!writes.length && !env.asked.length, 'a job that already has a point is left alone');
  await M.geoAutoLocateWO({ id:'w2', siteAddr:'', siteCity:'Asheboro' });
  await M.geoAutoLocateWO({ id:'w3', siteAddr:'1 Main St', siteCity:'X', siteGeofence:'off' });
  ok(!writes.length && !env.asked.length, 'no street, or location check Off for that job → nothing looked up');
  env.perms = [];
  await M.geoAutoLocateWO({ id:'w4', siteAddr:'1 Main St', siteCity:'Asheboro', siteState:'NC' });
  ok(!writes.length, 'a person without Edit Work Orders never writes a point');
  env.perms = ['wo.edit']; found = false;
  const r2 = await M.geoAutoLocateWO({ id:'w5', siteAddr:'2 B Street', siteCity:'Nowhere', siteState:'NC' });
  ok(!r2.ok && r2.why === 'notfound' && !writes.length, 'an address that isn\'t found writes nothing and says so');
  found = true; rowThere = false;
  const r3 = await M.geoAutoLocateWO({ id:'w6', siteAddr:'1 Main St', siteCity:'Asheboro', siteState:'NC' });
  ok(!r3.ok && r3.why === 'changed', 'someone located it first → nothing changed here');
  ok(/try \{ if \(typeof geoAutoLocateWO==='function'\) geoAutoLocateWO\(cur\); \} catch\(e\)\{\}/.test(grab(W,'_pushWOToCloud')), 'runs after every work-order save reaches the server');
  ok(/geoAutoLocateSite\(saved\)/.test(grab(S,'sitesSave','async function ')), 'runs after a saved site is saved');
  ok(/_boxSrc!=='manual' && _existingWO && _existingWO\.siteLat!=null/.test(W), 'an untouched empty box on an open work order never wipes a point found meanwhile');
  ok(/data\.siteGeoSource==='address' && _boxSrc!=='manual' && \['siteAddr','siteCity','siteZip'\]/.test(W), 'a changed address drops a point that came from the old address (then it is located again)');
  ok(/onclick="geoLocateAllOpen\(this\)">📍 Locate all open jobs/.test(H), 'Settings → Field Operations has "Locate all open jobs"');
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
