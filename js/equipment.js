// ── Equipment Ledger (Phase 7) ───────────────────────────────────────────────
// An APPEND-ONLY MAC log (Move / Add / Change) per customer, for tracking non-billable
// VOIP gear (phones, APs, switches) as it is added, removed, moved or changed. The DB
// table `equipment_ledger` is append-only (a hard guard trigger blocks UPDATE/DELETE), so
// writes go ONLY through the `equipment_ledger_add` RPC — never the bulk upsert path. The
// current-inventory table is DERIVED here (adds − removes), never edited directly.
// `DB` is a LEXICAL global (window.DB is undefined) — always read via (typeof DB!=='undefined').

var _eqClient = '';   // currently selected client label

function _eqAll(){ return (typeof DB!=='undefined' && DB.equipmentLedger) ? DB.equipmentLedger : []; }
function _eqEsc(s){ return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
function _eqMoney(n){ n=parseFloat(n||0); return '$'+n.toLocaleString('en-US',{minimumFractionDigits:(n%1?2:0),maximumFractionDigits:2}); }

// Distinct client labels: every customer plus any client that already appears in the ledger.
function _eqClientList(){
  var set = {};
  (typeof DB!=='undefined' && DB.customers ? DB.customers : []).forEach(function(c){
    var n = c.company||c.name||''; if(n) set[n]=1;
  });
  _eqAll().forEach(function(r){ if(r.client) set[r.client]=1; });
  return Object.keys(set).sort(function(a,b){ return a.localeCompare(b); });
}

function _eqRowsFor(client){
  return _eqAll().filter(function(r){ return (r.client||'')===client; })
    .slice().sort(function(a,b){
      var d=(b.entryDate||'').localeCompare(a.entryDate||''); if(d) return d;
      return (b.createdAt||'').localeCompare(a.createdAt||'');
    });
}

// Derived current inventory: net of adds − removes, keyed by item + identifier.
function _eqInventory(rows){
  var map = {};
  // oldest→newest so "latest location / cost" reflects the most recent entry
  rows.slice().reverse().forEach(function(r){
    var key = (r.itemDesc||'?')+'|'+(r.identifier||'');
    if(!map[key]) map[key] = {itemDesc:r.itemDesc||'', identifier:r.identifier||'', net:0, lastCost:0, location:'', last:''};
    var m = map[key];
    var q = parseFloat(r.qty||0)||0;
    if(r.action==='add'){ m.net+=q; if(r.unitCost) m.lastCost=parseFloat(r.unitCost)||m.lastCost; if(r.locationTo) m.location=r.locationTo; }
    else if(r.action==='remove'){ m.net-=q; }
    else if(r.action==='move'){ if(r.locationTo) m.location=r.locationTo; }
    // 'change' touches neither qty nor location
    if((r.entryDate||'') > m.last) m.last = r.entryDate||'';
  });
  return Object.keys(map).map(function(k){ return map[k]; })
    .filter(function(m){ return m.net!==0; })
    .sort(function(a,b){ return (a.itemDesc||'').localeCompare(b.itemDesc||''); });
}

function _eqActBadge(a){
  var m = {add:['Add','#16a34a','#e9f7ef'],remove:['Remove','#dc2626','#fdecec'],move:['Move','#2563eb','#eff4ff'],change:['Change','#d97706','#fef3e2']}[a]||['?','#546e7a','#eef2f6'];
  return '<span style="display:inline-block;padding:2px 8px;border-radius:7px;font-size:11px;font-weight:700;color:'+m[1]+';background:'+m[2]+'">'+m[0]+'</span>';
}

function renderEquipment(){
  var sel = document.getElementById('eq-client');
  if(sel){
    var list = _eqClientList();
    if(!_eqClient && list.length) _eqClient = list[0];
    sel.innerHTML = '<option value="">— pick a customer —</option>' + list.map(function(c){
      return '<option value="'+_eqEsc(c)+'"'+(c===_eqClient?' selected':'')+'>'+_eqEsc(c)+'</option>';
    }).join('');
  }
  var rows = _eqClient ? _eqRowsFor(_eqClient) : [];
  var inv  = _eqInventory(rows);

  // stat tiles
  var totalItems = inv.reduce(function(s,m){ return s+m.net; },0);
  var totalCost  = inv.reduce(function(s,m){ return s+m.net*m.lastCost; },0);
  var lastAct    = rows.length ? rows[0].entryDate : '—';
  var statsEl = document.getElementById('eq-stats');
  if(statsEl){
    statsEl.innerHTML = [
      ['Items on site', totalItems],
      ['Distinct models', inv.length],
      ['Equipment cost on site', _eqMoney(totalCost)],
      ['Last activity', lastAct||'—']
    ].map(function(s){
      return '<div style="background:#fff;border:1px solid #e5e7eb;border-radius:12px;padding:12px 14px"><div style="font-size:22px;font-weight:700;color:#0d1b2a">'+_eqEsc(String(s[1]))+'</div><div style="color:#6b7280;font-size:12px">'+s[0]+'</div></div>';
    }).join('');
  }

  // current inventory
  var invBody = document.getElementById('eq-inventory');
  if(invBody){
    invBody.innerHTML = inv.length ? inv.map(function(m){
      return '<tr>'+
        '<td>'+_eqEsc(m.itemDesc)+'</td>'+
        '<td style="font-family:ui-monospace,Menlo,monospace;font-size:12px;color:#475569">'+_eqEsc(m.identifier||'—')+'</td>'+
        '<td style="text-align:right">'+m.net+'</td>'+
        '<td style="text-align:right">'+_eqMoney(m.lastCost)+'</td>'+
        '<td style="text-align:right">'+_eqMoney(m.net*m.lastCost)+'</td>'+
        '<td>'+_eqEsc(m.location||'—')+'</td>'+
      '</tr>';
    }).join('') : '<tr><td colspan="6" style="color:#90a4ae;padding:18px;text-align:center">No equipment on site for this customer yet.</td></tr>';
  }

  // history (append-only)
  var histBody = document.getElementById('eq-history');
  if(histBody){
    histBody.innerHTML = rows.length ? rows.map(function(r){
      var detail = [];
      if(r.action==='move' && (r.locationFrom||r.locationTo)) detail.push(_eqEsc(r.locationFrom||'?')+' → '+_eqEsc(r.locationTo||'?'));
      else if(r.locationTo) detail.push(_eqEsc(r.locationTo));
      if(r.note) detail.push(_eqEsc(r.note));
      return '<tr>'+
        '<td style="white-space:nowrap">'+_eqEsc(r.entryDate||'')+'</td>'+
        '<td>'+_eqActBadge(r.action)+'</td>'+
        '<td>'+_eqEsc(r.itemDesc||'')+(r.identifier?' <span style="color:#90a4ae;font-size:11px">'+_eqEsc(r.identifier)+'</span>':'')+'</td>'+
        '<td style="text-align:right">'+(parseFloat(r.qty||0)||0)+'</td>'+
        '<td style="color:#475569">'+detail.join(' · ')+'</td>'+
        '<td style="color:#6b7280;font-size:12px">'+_eqEsc(r.actorName||'')+'</td>'+
      '</tr>';
    }).join('') : '<tr><td colspan="6" style="color:#90a4ae;padding:18px;text-align:center">No history yet. Use “+ Log a change” to record the first add.</td></tr>';
  }

  var title = document.getElementById('eq-title');
  if(title) title.textContent = _eqClient ? ('Equipment on Site — '+_eqClient) : 'Equipment on Site';
}

function eqSelectClient(v){ _eqClient = v||''; renderEquipment(); }

// ── Add-entry modal ──────────────────────────────────────────────────────────
var _eqAction = 'add';
function eqSetAction(a){
  _eqAction = a;
  ['add','remove','move','change'].forEach(function(k){
    var b=document.getElementById('eq-act-'+k);
    if(b){ var on=(k===a); b.style.background=on?'#2563eb':'#fff'; b.style.color=on?'#fff':'#1f2a37'; b.style.borderColor=on?'#2563eb':'#e0e7ef'; }
  });
  // move shows from→to; others show a single location
  var fromWrap=document.getElementById('eql-from-wrap');
  if(fromWrap) fromWrap.style.display = (a==='move') ? '' : 'none';
  var locLbl=document.getElementById('eql-to-label');
  if(locLbl) locLbl.textContent = (a==='move') ? 'Move to' : 'Location';
}

function openEqEntry(){
  if(!_eqClient){ if(typeof showToast==='function') showToast('Pick a customer first','warning',2500); return; }
  ['eq-item','eq-model','eq-id','eql-from','eql-to','eq-note'].forEach(function(id){ var e=document.getElementById(id); if(e) e.value=''; });
  var q=document.getElementById('eq-qty'); if(q) q.value='1';
  var c=document.getElementById('eq-cost'); if(c) c.value='';
  var d=document.getElementById('eq-date'); if(d) d.value = (typeof getTodayISO==='function')?getTodayISO():new Date().toISOString().slice(0,10);
  var who=document.getElementById('eq-entry-client'); if(who) who.textContent=_eqClient;
  eqSetAction('add');
  if(typeof openModal==='function') openModal('modal-eqled');
}

function _eqMapRow(r){
  return { id:r.id, customerId:r.customer_id||'', client:r.client||'', contractId:r.contract_id||'',
    action:r.action||'add', itemDesc:r.item_desc||'', makeModel:r.make_model||'', identifier:r.identifier||'',
    qty:r.qty, unitCost:r.unit_cost, locationFrom:r.location_from||'', locationTo:r.location_to||'',
    condition:r.condition||'', note:r.note||'', entryDate:r.entry_date||'', actorName:r.actor_name||'', createdAt:r.created_at };
}

async function saveEqEntry(){if (typeof _staleSaveStop==='function' && _staleSaveStop()) return;   /* r561: never "saved" on an out-of-date build */ 
  var item = (document.getElementById('eq-item')||{}).value || '';
  if(!item.trim()){ if(typeof showToast==='function') showToast('Item description is required','warning',2500); return; }
  var payload = {
    client: _eqClient,
    action: _eqAction,
    item_desc: item.trim(),
    make_model: (document.getElementById('eq-model')||{}).value||'',
    identifier: (document.getElementById('eq-id')||{}).value||'',
    qty: parseInt((document.getElementById('eq-qty')||{}).value,10)||1,
    unit_cost: parseFloat((document.getElementById('eq-cost')||{}).value)||0,
    location_from: (_eqAction==='move') ? ((document.getElementById('eql-from')||{}).value||'') : '',
    location_to: (document.getElementById('eql-to')||{}).value||'',
    note: (document.getElementById('eq-note')||{}).value||'',
    entry_date: (document.getElementById('eq-date')||{}).value || undefined
  };
  // link to the customer id when the label matches one
  var cust = (typeof DB!=='undefined' && DB.customers ? DB.customers : []).find(function(c){ return (c.company||c.name||'')===_eqClient; });
  if(cust) payload.customer_id = cust.id;

  if(typeof _sb==='undefined' || !_sb){ if(typeof showToast==='function') showToast('Not connected — try again when online','error',3000); return; }
  try{
    var res = await _sb.rpc('equipment_ledger_add', { p: payload });
    if(res.error){ if(typeof showToast==='function') showToast('Could not save: '+res.error.message,'error',4000); return; }
    var row = Array.isArray(res.data)?res.data[0]:res.data;
    if(row){
      if(typeof DB!=='undefined'){ if(!DB.equipmentLedger) DB.equipmentLedger=[]; DB.equipmentLedger.unshift(_eqMapRow(row)); if(typeof saveDB==='function') saveDB(); }
    }
    if(typeof closeModal==='function') closeModal('modal-eqled');
    renderEquipment();
    if(typeof showToast==='function') showToast('Logged ✓','success',2000);
  }catch(e){ if(typeof showToast==='function') showToast('Could not save: '+(e&&e.message||e),'error',4000); }
}

window.renderEquipment=renderEquipment; window.eqSelectClient=eqSelectClient;
window.openEqEntry=openEqEntry; window.eqSetAction=eqSetAction; window.saveEqEntry=saveEqEntry;
