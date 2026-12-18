// ============================================================
// collections_db.js (build ii) — GENERIC per-row store for small blob collections
// ------------------------------------------------------------
// The last whole-array blobs — all currently empty / low-churn — moved off the
// clobber-prone app_state blob onto ONE generic per-row table (app_collections),
// keyed by (collection, item_id). Each item is its own row, so concurrent adds
// and edits to different items never collide.
//
// Covered collections: invTransfers, checkoutLog, toolLoans, absences,
// lunchFlags, timeCorrections, payrollLog, leaveForfeiture.
//
// Wired entirely at the sync layer (auth.js load + push) via a per-collection
// baseline, so deletes propagate without the concurrent-delete trap and NO
// individual write sites need editing.
//
// GATED by _collectionsPerRow(): dormant until cutover. Emergency off: ?colperrow=0
// ============================================================
(function(){
  'use strict';

  window._collectionsPerRow = function _collectionsPerRow(){
    try {
      if (/[?&]colperrow=0\b/.test(location.search)) return false;
      if (localStorage.getItem('collections_perrow') === '0') return false;
      if (/[?&]colperrow=1\b/.test(location.search)) return true;
      if (localStorage.getItem('collections_perrow') === '1') return true;
    } catch(e){}
    return true;   // (cutover) the generic per-row store is now the default for everyone
  };

  var _now = function(){ return new Date().toISOString(); };
  var _skipped = [];   // r505: items held back because the cloud has a different (newer) copy — for tests / the console
  // r357: CHANGED-ONLY (rule 38). Before r357 every save re-upserted EVERY item of every collection
  // (measured staging 2026-12-04: ~45 app_collections writes per unchanged save; prod ~30k/day). Baseline =
  // a stable hash of the item the cloud last confirmed (on load, or after a successful upsert). No baseline → send.
  var _hashes = {};
  function _stable(v){
    if (v === null || typeof v !== 'object') return JSON.stringify(v === undefined ? null : v);
    if (Array.isArray(v)) return '[' + v.map(_stable).join(',') + ']';
    return '{' + Object.keys(v).filter(function(k){ return v[k] !== undefined; }).sort().map(function(k){ return JSON.stringify(k) + ':' + _stable(v[k]); }).join(',') + '}';
  }
  // r505 (Joe's Edge, 12/16 11:04 PM: after a build reload it re-sent all 23 items it held, old copies included): the
  // "cloud confirmed this version" memory was in page memory only, so after any reload every cached item looked new and was
  // upserted — an old copy could undo someone else's newer change (a resolved lunch flag back to pending). Now the memory
  // is a short fingerprint per item kept in this browser (per environment), and an item with no fingerprint is compared
  // with the cloud first: missing there → it's new, send it; there and different → the cloud copy wins, nothing is sent.
  function _fp(str){ var h=5381; for (var i=0;i<str.length;i++){ h=((h<<5)+h+str.charCodeAt(i))|0; } return 'f'+(h>>>0).toString(36)+'.'+str.length; }
  function _storeKey(){ try { return (typeof _envKey==='function') ? _envKey('probid_collFp') : 'probid_collFp'; } catch(e){ return 'probid_collFp'; } }
  var _restored=false, _saveT=null;
  function _restore(){
    if (_restored) return; _restored=true;
    try { var o=JSON.parse(localStorage.getItem(_storeKey())||'{}'); Object.keys(o||{}).forEach(function(c){ var h=_hashOf(c); Object.keys(o[c]||{}).forEach(function(k){ if (h[k]===undefined) h[k]=o[c][k]; }); }); } catch(e){}
  }
  function _persist(){ clearTimeout(_saveT); _saveT=setTimeout(function(){ try { localStorage.setItem(_storeKey(), JSON.stringify(_hashes)); } catch(e){} }, 400); }
  function _hashOf(collection){ return _hashes[collection] || (_hashes[collection] = {}); }
  function _genId(){ return (window.crypto&&crypto.randomUUID) ? ('gen-'+crypto.randomUUID()) : ('gen-'+Date.now()+Math.random()); }

  // Load one collection's active items (as the app's objects).
  async function load(collection){
    var sb = window._sb; if(!sb) return [];
    var r = await sb.from('app_collections').select('item_id,data').eq('collection', collection).eq('is_active', true);
    if (r.error) throw r.error;
    _restore();
    var h = _hashes[collection] = {};   // the cloud's active set is the whole truth for this collection now
    var out = (r.data||[]).map(function(row){ var d = row.data || {}; if (d.id==null) d.id = row.item_id; h[String(d.id)] = _fp(_stable(d)); return d; });
    _persist();
    return out;
  }

  // Upsert every item currently present; retire only ids this session loaded
  // (baselineIds) and has since removed. Items added by OTHER sessions are never
  // touched (not in baselineIds, not in arr) — so no concurrent-delete clobber.
  // Returns {ok, ids:[current ids]} | {error}.
  async function syncArray(collection, arr, baselineIds){
    var sb = window._sb; if(!sb) return {error:'offline'};
    arr = arr || []; baselineIds = baselineIds || [];
    _restore();
    var curIds = {}, hs = _hashOf(collection), unknown = [], send = [];
    for (var i=0;i<arr.length;i++){
      var it = arr[i]; if (!it || typeof it!=='object') continue;
      if (it.id==null) it.id = _genId();
      var iid = String(it.id); curIds[iid] = 1;
      var hh = _fp(_stable(it));
      if (hs[iid] === hh) continue;                 // r357: unchanged since the cloud confirmed it → skip
      if (hs[iid] === undefined) unknown.push({ it:it, iid:iid, hh:hh }); else send.push({ it:it, iid:iid, hh:hh });
    }
    if (unknown.length){                            // r505: never confirmed here → ask the cloud before sending
      var ids = unknown.map(function(u){ return u.iid; }), cloud = {};
      for (var c0=0; c0<ids.length; c0+=100){
        var q = await sb.from('app_collections').select('item_id,data,is_active').eq('collection', collection).in('item_id', ids.slice(c0, c0+100));
        if (q.error) return {error:q.error.message};
        (q.data||[]).forEach(function(row){ cloud[String(row.item_id)] = row; });
      }
      unknown.forEach(function(u){
        var cr = cloud[u.iid];
        if (!cr) { send.push(u); return; }                       // new → send
        hs[u.iid] = _fp(_stable(cr.data||{}));                   // known to the cloud: its copy is the confirmed one
        if (hs[u.iid] !== u.hh) _skipped.push(collection+':'+u.iid);   // ours differs → old copy, not sent (the next download replaces it)
      });
    }
    for (var s1=0; s1<send.length; s1++){
      var u1 = send[s1];
      var up = await sb.from('app_collections')
        .upsert({ collection:collection, item_id:u1.iid, data:u1.it, is_active:true, updated_at:_now() }, { onConflict:'collection,item_id' });
      if (up.error) { _persist(); return {error:up.error.message}; }
      hs[u1.iid] = u1.hh;
    }
    _persist();
    for (var j=0;j<baselineIds.length;j++){
      var bid = String(baselineIds[j]);
      if (!curIds[bid]){
        var rt = await sb.from('app_collections').update({is_active:false, updated_at:_now()}).eq('collection',collection).eq('item_id',bid);
        if (rt && rt.error) return {error:rt.error.message};   // r357: a refused retire is reported, not swallowed
        delete _hashOf(collection)[bid];
      }
    }
    _persist();
    return {ok:true, ids:Object.keys(curIds)};
  }

  // r505: download + keep this device's never-sent new items. The download used to REPLACE the list, so an item made here and
  // not yet sent (offline, or a reload before the save went out) was dropped. Only items the cloud has never had at all are
  // kept (a retired item is known to the cloud and is not brought back).
  // r536: an item this device CHANGED since the cloud last confirmed it (a decision, a resolve) keeps the device's copy —
  // a download that left before the change used to put the old copy back on screen (12/17: a denied clock request showed
  // "pending" with live Approve/Deny until the next download). The hash stays the old confirmed one, so the change is sent.
  async function loadKeepingNew(collection, localArr){
    _restore();
    var before = {}, hb = _hashOf(collection); Object.keys(hb).forEach(function(k){ before[k] = hb[k]; });
    var cloudItems = await load(collection);
    var mine = {};
    (localArr||[]).forEach(function(x){
      if (!x || typeof x!=='object' || x.id==null) return;
      var k = String(x.id);
      if (before[k] && _fp(_stable(x)) !== before[k]) mine[k] = x;     // changed here, not yet confirmed by the cloud
    });
    if (Object.keys(mine).length){
      var hn = _hashOf(collection);
      cloudItems = cloudItems.map(function(d){ var k = String(d.id); if (mine[k]){ hn[k] = before[k]; return mine[k]; } return d; });
      _persist();
    }
    var have = {}; cloudItems.forEach(function(d){ have[String(d.id)] = 1; });
    var cand = (localArr||[]).filter(function(x){ return x && typeof x==='object' && x.id!=null && !have[String(x.id)]; });
    if (!cand.length) return cloudItems;
    var sb = window._sb, seen = {};
    var ids = cand.map(function(x){ return String(x.id); });
    for (var c0=0; c0<ids.length; c0+=100){
      var q = await sb.from('app_collections').select('item_id').eq('collection', collection).in('item_id', ids.slice(c0, c0+100));
      if (q.error) return cloudItems;            // can't tell → the cloud list as before
      (q.data||[]).forEach(function(r){ seen[String(r.item_id)] = 1; });
    }
    return cloudItems.concat(cand.filter(function(x){ return !seen[String(x.id)]; }));
  }

  async function retire(collection, itemId){
    var sb = window._sb; if(!sb) return {error:'offline'};
    var r = await sb.from('app_collections').update({is_active:false, updated_at:_now()}).eq('collection',collection).eq('item_id',String(itemId));
    if (!r.error) { delete _hashOf(collection)[String(itemId)]; _persist(); }
    return r.error ? {error:r.error.message} : {ok:true};
  }

  window.CollectionsDB = { load:load, loadKeepingNew:loadKeepingNew, syncArray:syncArray, retire:retire, _hashes:_hashes, _stable:_stable, _fp:_fp, _skipped:_skipped, _restore:function(){ _restored=false; _restore(); } };
})();
