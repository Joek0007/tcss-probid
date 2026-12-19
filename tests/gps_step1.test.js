// GPS step 1 (MAP-gps-honest-clock-2026-12-17): a job's location lives on the server (work order's own point, else its
// saved site's point); the device-only "first arrival = the job site" anchor is retired; Settings Off / Flag / Block +
// default distance; the auto-detect switch saves for the company; location fields are pushed omit-on-absent.
const fs = require('fs'), path = require('path');
const R = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const F = R('js/field.js'), S = R('js/sites.js'), W = R('js/workorders.js'), A = R('js/auth.js'), H = R('index.html'),
      C = R('js/core.js'), P = R('js/permissions.js'), SG = R('js/settingsave.js');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('  ✗ ' + m); } };

// ── run the field.js geofence block with a fake DB ──
let geo = null;
try {
  const a = F.indexOf('function geoDistanceFt('), b = F.indexOf('function showGeoAlert(');
  if (a < 0 || b < 0 || F.indexOf('function jobSiteAnchor(') < 0) throw new Error('jobSiteAnchor not in field.js');
  geo = new Function('DB', 'siteById', '_findJobOrWO', '_currentUser', 'saveDB', 'showToast',
    'var GEO_RADIUS_FT = 500;\n' + F.slice(a, b) + '; return { geoCfg, jobSiteAnchor, checkGeofence, geoBlocks, setJobAnchor, geoDistanceFt };');   // GPS step 5: geoCfg falls back to the one default constant
} catch (e) { console.log('  (could not load: ' + e.message + ')'); }
const OFFICE = { lat: 35.662188, lng: -79.821938 };
function run(settings, wo, site) {
  const DB = { settings: settings || {}, workOrders: [wo] };
  const g = geo(DB, id => (site && site.id === id ? site : null), id => (id === wo.id ? wo : null), { full_name: 'T' }, () => {}, () => {});
  return { g, DB };
}
if (geo) {
  // 1. WO's own point wins; in range / out of range by the company distance
  let { g } = run({}, { id: 'w1', siteLat: OFFICE.lat, siteLng: OFFICE.lng });
  ok(g.geoCfg().mode === 'flag' && g.geoCfg().radiusFt === 500, 'default = Flag, 500 ft');
  ok(g.checkGeofence(OFFICE.lat, OFFICE.lng, 'w1').reason === 'in_range', 'at the job → in range');
  const far = g.checkGeofence(35.70, -79.82, 'w1');
  ok(far.reason === 'out_of_range' && far.distanceFt > 10000 && far.anchor === 'wo', 'miles away → out of range, from the WO point');
  ok(!g.geoBlocks(far), 'Flag mode never blocks');
  // 2. older key geofenceEnforce:true = Block
  ({ g } = run({ geofenceEnforce: true }, { id: 'w1', siteLat: OFFICE.lat, siteLng: OFFICE.lng }));
  ok(g.geoCfg().mode === 'block' && g.geoBlocks(g.checkGeofence(35.70, -79.82, 'w1')), 'geofenceEnforce:true still means Block');
  // 3. new key wins; Off never checks
  ({ g } = run({ geoMode: 'off', geofenceEnforce: true }, { id: 'w1', siteLat: OFFICE.lat, siteLng: OFFICE.lng }));
  ok(g.checkGeofence(35.70, -79.82, 'w1').reason === 'off', 'Off → no check');
  // 4. saved site's point when the WO has none; per-site radius + Optional never blocks
  ({ g } = run({ geoMode: 'block' }, { id: 'w1', siteId: 's1' }, { id: 's1', lat: OFFICE.lat, lng: OFFICE.lng, radiusFt: 2000, geofence: 'optional' }));
  const near = g.checkGeofence(OFFICE.lat + 0.004, OFFICE.lng, 'w1');   // ~1,450 ft
  ok(near.reason === 'in_range' && near.radiusFt === 2000 && near.anchor === 'site', 'site point + site radius 2,000 ft');
  const out2 = g.checkGeofence(35.70, -79.82, 'w1');
  ok(out2.reason === 'out_of_range' && out2.optional && !g.geoBlocks(out2), 'Optional site: flagged, never blocked');
  // 5. company distance setting
  ({ g } = run({ geoRadiusFt: 1000 }, { id: 'w1', siteLat: OFFICE.lat, siteLng: OFFICE.lng }));
  ok(g.checkGeofence(OFFICE.lat + 0.0025, OFFICE.lng, 'w1').reason === 'in_range', 'company distance 1,000 ft used (≈910 ft away = in)');
  // 6. no location → never checked; the first arrival no longer creates one
  const wo = { id: 'w1' };
  ({ g } = run({ geoMode: 'block' }, wo));
  ok(g.checkGeofence(35.70, -79.82, 'w1').reason === 'no_anchor', 'job with no location → not checked');
  g.setJobAnchor('w1', 35.70, -79.82);
  ok(!wo.gpsAnchor, 'setJobAnchor no longer stores a first-arrival anchor');
} else { fail++; }

// ── arrival/departure prompts and the morning banner read the stored location + company distance ──
ok(/function _checkJobArrival[\s\S]*?jobSiteAnchor\(job\)[\s\S]*?function _checkJobDeparture[\s\S]*?jobSiteAnchor\(job\)/.test(F), 'arrival + departure prompts use jobSiteAnchor');
ok(!/job\.gpsAnchor\.lat/.test(F), 'no code reads job.gpsAnchor directly any more');
ok(/geoCfg\(\)\.radiusFt/.test(R('js/worktracking.js')), 'morning banner uses the company distance');
ok(/autoDetectArrivals = cb \? cb\.checked[\s\S]{0,200}_pushSettingsToSupabase/.test(F), 'auto-detect switch saves for the company');

// ── data: mappers both ways, omit-on-absent pushes, WO hash ──
ok(/\('site_lat' in w\)/.test(A) && /siteLat:/.test(A), 'WO row → object carries the location only when the DB has it');
ok(/\('siteLat' in wo\) \? \{ site_lat:/.test(W) && /\('siteGeofence' in wo\)/.test(W), 'WO push sends the location omit-on-absent');
ok(/'siteLat','siteLng','siteRadiusFt','siteGeofence'/.test(A), 'a location change alone is pushed (WO hash)');
ok(/\('lat' in r\)/.test(S) && /\('lat' in s\) \? \{ lat:/.test(S) && /radius_ft/.test(S), 'saved site mapper + push carry the location');
ok(/siteLat:\s+wo\.siteLat/.test(W), '_woToJob passes the location to the clock');

// ── screens ──
ok(/id="wo-geo-slot"/.test(H) && /function woGeoRender/.test(W), 'work order job-site box has the location block');
ok(/geoLocBlockHTML\('se', v\)/.test(S), 'saved-site editor has the location block');
ok(/Locate from address/.test(S) && /functions\.invoke\('geocode'/.test(S), 'Locate from address asks the server function (no key on the device)');
ok(/hasPermission\('wo\.edit'\)/.test(W.slice(W.indexOf('function woGeoRender'))), 'only the office (wo.edit) edits a job location');
ok(/id="s-geo-mode"/.test(H) && /id="s-geo-radius"/.test(H) && /'s-geo-mode','s-geo-radius'/.test(SG), 'Settings: Location check + default distance, saved with Field Operations');
ok(/geoMode:mode/.test(P) && /geofenceEnforce:mode==='block'/.test(P), 'Settings save writes geoMode and keeps geofenceEnforce in step');
ok(/sd-fi-geomode/.test(C) && /geoMode:\s+_sdGv\('sd-fi-geomode'\)/.test(C), 'settings drawer uses the same key');
ok(fs.existsSync(path.join(__dirname, '..', 'supabase', 'functions', 'geocode', 'index.ts')), 'geocode server function source is in the repo');
ok(!/['"]TCSS['"]|['"]DCC['"]|Asheboro/.test(F.slice(F.indexOf('function geoCfg'), F.indexOf('function showGeoAlert'))), 'no company names or places in the geofence code');

console.log((fail ? '✗' : '✓') + ' gps_step1: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
