// ============================================================
// TCSS ProBid V9 — Calendar, Comms Log, Photo Log, Payments
// ============================================================

// ---- CALENDAR ----
var _calYear  = new Date().getFullYear();
var _calMonth = new Date().getMonth(); // 0-indexed
var _calDragJobId = null;

function calGoToday() {
  _calYear  = new Date().getFullYear();
  _calMonth = new Date().getMonth();
  renderCalendar();
}

function calNav(dir) {
  _calMonth += dir;
  if (_calMonth > 11) { _calMonth = 0; _calYear++; }
  if (_calMonth < 0)  { _calMonth = 11; _calYear--; }
  renderCalendar();
}

function renderCalendar() {
  var grid = document.getElementById('cal-grid');
  var label = document.getElementById('cal-month-label');
  if (!grid) return;

  var showJobs     = (document.getElementById('cal-show-jobs')||{}).checked !== false;
  var showFollowups= (document.getElementById('cal-show-followups')||{}).checked !== false;

  var monthNames = ['January','February','March','April','May','June','July','August','September','October','November','December'];
  if (label) label.textContent = monthNames[_calMonth] + ' ' + _calYear;

  var firstDay  = new Date(_calYear, _calMonth, 1).getDay(); // 0=Sun
  var daysInMonth = new Date(_calYear, _calMonth + 1, 0).getDate();
  var today = new Date(); today.setHours(0,0,0,0);
  var todayStr = today.getFullYear() + '-' + String(today.getMonth()+1).padStart(2,'0') + '-' + String(today.getDate()).padStart(2,'0');

  // Build event map by date string
  var events = {};
  function addEvent(dateStr, item) {
    if (!dateStr) return;
    if (!events[dateStr]) events[dateStr] = [];
    events[dateStr].push(item);
  }

  if (showJobs) {
    var myName = (typeof wtCurrentUserName === 'function') ? wtCurrentUserName().toLowerCase() : '';
    var isTech = (typeof wtIsFieldTech === 'function') && wtIsFieldTech();
    ((typeof _getActiveWOsAsJobs==="function"?_getActiveWOsAsJobs():(DB.jobs||[]))).forEach(function(j) {
      if (!j.scheduledDate) return;
      // Field techs only see jobs they're assigned to
      if (isTech && myName) {
        var techs = j.assignedTechs || j.techs || [];
        var onJob = techs.some(function(t){
          return (typeof t==='string'?t:t.name||'').toLowerCase() === myName;
        });
        if (!onJob) return;
      }
      addEvent(j.scheduledDate, { type:'job', id:j.id, label:j.name||'Job', customer:j.customer||'', status:j.status||'' });
    });
  }
  if (showFollowups && !(typeof wtIsFieldTech==='function' && wtIsFieldTech())) {
    (DB.quotes||[]).forEach(function(q) {
      if (q.followupDate) addEvent(q.followupDate, { type:'followup', id:q.id, label:(q.num||'')+(q.cn?' — '+q.cn:''), status:q.status||'' });
    });
  }

  // r535: approved time off (what this device may see — the server sends a tech only his own) and company holidays (Story 5)
  var showTimeOff = (document.getElementById('cal-show-timeoff')||{}).checked !== false;
  if (showTimeOff) {
    var _mFrom = _calYear+'-'+String(_calMonth+1).padStart(2,'0')+'-01', _mTo = _calYear+'-'+String(_calMonth+1).padStart(2,'0')+'-'+String(daysInMonth).padStart(2,'0');
    var _pc = (typeof payrollCfg==='function') ? payrollCfg() : { workdays:[1,2,3,4,5] };
    var _hols = (typeof companyHolidaysInRange==='function') ? (companyHolidaysInRange(_mFrom, _mTo, _pc)||[]) : [];
    var _holSet = {}; _hols.forEach(function(h){ _holSet[h.date]=1; addEvent(h.date, { type:'holiday', label:h.name||'Holiday' }); });
    var _toLbl = { vacation:'Vacation', pto:'PTO', unpaid:'Unpaid', sick:'Sick' };
    (DB.timeOffRequests||[]).forEach(function(t){
      if (!t || t.status!=='approved' || !t.startDate) return;
      var s = t.startDate, e = t.endDate || t.startDate;
      if (e < _mFrom || s > _mTo) return;
      for (var dd = new Date(s+'T12:00:00'); ; dd.setDate(dd.getDate()+1)){
        var ds = dd.getFullYear()+'-'+String(dd.getMonth()+1).padStart(2,'0')+'-'+String(dd.getDate()).padStart(2,'0');
        if (ds > e) break;
        if (ds < _mFrom || ds > _mTo || _holSet[ds] || (_pc.workdays||[1,2,3,4,5]).indexOf(dd.getDay())<0) continue;   // only the scheduled workdays it covers
        addEvent(ds, { type:'timeoff', label:(t.techName||'')+' · '+(_toLbl[t.type]||t.type||'Off'), note:t.note||'' });
      }
    });
  }

  // Day headers
  var headerHtml = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(function(d){
    return '<div style="background:#1565c0;color:#fff;padding:8px;text-align:center;font-size:11px;font-weight:700;letter-spacing:.5px">'+d+'</div>';
  }).join('');

  // Empty cells before first day
  var cells = headerHtml;
  for (var i = 0; i < firstDay; i++) {
    cells += '<div style="background:#fff;min-height:90px;padding:6px;opacity:.3"></div>';
  }

  for (var d = 1; d <= daysInMonth; d++) {
    var dateStr = _calYear + '-' + String(_calMonth+1).padStart(2,'0') + '-' + String(d).padStart(2,'0');
    var isToday = dateStr === todayStr;
    var dayEvents = events[dateStr] || [];
    var isWeekend = (new Date(_calYear, _calMonth, d).getDay() === 0 || new Date(_calYear, _calMonth, d).getDay() === 6);

    var evHtml = dayEvents.map(function(ev) {
      if (ev.type === 'job') {
        return '<div class="cal-event cal-job" draggable="true" ' +
          'ondragstart="calDragStart(event,\''+ev.id+'\')" ' +
          'onclick="openDispatchDetail(\''+ev.id+'\');goPage(\'dispatch\')" ' +
          'title="'+escHtml(ev.customer)+'" ' +
          'style="background:#1565c0;color:#fff;border-radius:4px;padding:2px 5px;font-size:10px;font-weight:600;margin-bottom:2px;cursor:grab;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">'+
          '🔧 '+escHtml(ev.label.substring(0,22))+
          '</div>';
      } else if (ev.type === 'holiday' || ev.type === 'timeoff') {
        return '<div class="cal-event cal-'+ev.type+'" title="'+escHtml(ev.label+(ev.note?' — '+ev.note:''))+'" ' +
          'style="background:'+(ev.type==='holiday'?'#6a1b9a':'#2e7d32')+';color:#fff;border-radius:4px;padding:2px 5px;font-size:10px;font-weight:600;margin-bottom:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">'+
          (ev.type==='holiday'?'🎉 ':'🏖 ')+escHtml(ev.label.substring(0,24))+
          '</div>';
      } else {
        return '<div class="cal-event cal-followup" ' +
          'onclick="editQuote(\''+ev.id+'\');goPage(\'qq\')" ' +
          'title="Follow-up: '+escHtml(ev.label)+'" ' +
          'style="background:#e65100;color:#fff;border-radius:4px;padding:2px 5px;font-size:10px;font-weight:600;margin-bottom:2px;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">'+
          '📋 '+escHtml(ev.label.substring(0,22))+
          '</div>';
      }
    }).join('');

    cells += '<div ' +
      'ondragover="event.preventDefault()" ' +
      'ondrop="calDrop(event,\''+dateStr+'\')" ' +
      'style="background:'+(isToday?'#e3f2fd':isWeekend?'#fafafa':'#fff')+';min-height:90px;padding:6px;border:'+(isToday?'2px solid #1565c0':'1px solid transparent')+';transition:background .15s" ' +
      'onmouseover="this.style.background=\'#f0f7ff\'" ' +
      'onmouseout="this.style.background=\''+(isToday?'#e3f2fd':isWeekend?'#fafafa':'#fff')+'\'">'+
      '<div style="font-size:12px;font-weight:'+(isToday?'900':'600')+';color:'+(isToday?'#1565c0':'#546e7a')+';margin-bottom:4px">'+d+'</div>'+
      evHtml+
    '</div>';
  }

  // Fill remaining cells
  var totalCells = firstDay + daysInMonth;
  var remainder  = totalCells % 7;
  if (remainder > 0) {
    for (var r = 0; r < (7 - remainder); r++) {
      cells += '<div style="background:#fff;min-height:90px;padding:6px;opacity:.3"></div>';
    }
  }

  grid.innerHTML = cells;
}

function calDragStart(event, jobId) {
  _calDragJobId = jobId;
  event.dataTransfer.setData('text/plain', jobId);
  event.target.style.opacity = '0.5';
}

async function calDrop(event, dateStr) {
  event.preventDefault();
  var jobId = _calDragJobId || event.dataTransfer.getData('text/plain');
  if (!jobId || !dateStr) return;
  var job = ((typeof _getActiveWOsAsJobs==="function"?_getActiveWOsAsJobs():(DB.jobs||[]))).find(function(j){ return j.id === jobId; });
  if (!job) return;
  if (!(await showConfirm('Reschedule "' + (job.name||'this job') + '" to ' + dateStr + '?', { title:'Reschedule', okLabel:'Reschedule' }))) return;   // r370: in-app dialog
  job.scheduledDate = dateStr;
  job.scheduledStart = dateStr;
  saveDB();
  renderCalendar();
  showToast((job.name||'Job') + ' rescheduled to ' + dateStr, 'success');
  _calDragJobId = null;
}

// ---- COMMS LOG ----
function openCommsModal(customerId, jobId) {
  var cidEl = document.getElementById('cl-customer-id');
  var jidEl = document.getElementById('cl-job-id');
  var notesEl = document.getElementById('cl-notes');
  var subjectEl = document.getElementById('cl-subject');
  var followupEl = document.getElementById('cl-followup');
  if (cidEl) cidEl.value = customerId || '';
  if (jidEl) jidEl.value = jobId || '';
  if (notesEl) notesEl.value = '';
  if (subjectEl) subjectEl.value = '';
  if (followupEl) followupEl.value = '';
  var typeEl = document.getElementById('cl-type');
  if (typeEl) typeEl.value = 'call';
  var dirEl = document.getElementById('cl-direction');
  if (dirEl) dirEl.value = 'outbound';
  openModal('modal-comms-log');
}

function saveCommsEntry() {if (typeof _staleSaveStop==='function' && _staleSaveStop()) return;   /* r561: never "saved" on an out-of-date build */ 
  var notes = (document.getElementById('cl-notes')||{}).value || '';
  if (!notes.trim()) { showToast('Notes are required','error'); return; }
  if (!DB.commsLog) DB.commsLog = [];
  var entry = {
    id:          'cl-' + Date.now(),
    customerId:  (document.getElementById('cl-customer-id')||{}).value || null,
    jobId:       (document.getElementById('cl-job-id')||{}).value || null,
    type:        (document.getElementById('cl-type')||{}).value || 'note',
    direction:   (document.getElementById('cl-direction')||{}).value || 'outbound',
    subject:     (document.getElementById('cl-subject')||{}).value || '',
    notes:       notes,
    followUpDate:(document.getElementById('cl-followup')||{}).value || null,
    loggedBy:    (_currentUser && _currentUser.id) || null,
    loggerName:  (_currentUser && _currentUser.full_name) || 'Unknown',
    createdAt:   new Date().toISOString()
  };
  DB.commsLog.push(entry);
  // Push to Supabase
  if (_sb && _currentUser) {
    _sb.from('comms_log').insert({
      id:            entry.id,
      customer_id:   entry.customerId || null,
      job_id:        entry.jobId || null,
      logged_by:     entry.loggedBy,
      logger_name:   entry.loggerName,
      comm_type:     entry.type,
      direction:     entry.direction,
      subject:       entry.subject || null,
      notes:         entry.notes,
      follow_up_date:entry.followUpDate || null
    }).then(function(r){ if (r.error) console.warn('[Comms] Push error:', r.error.message); });
  }
  saveDB();
  closeModal('modal-comms-log');
  showToast('Communication logged ✓', 'success');
  // Refresh comms tab if open
  if (typeof switchCPTab === 'function' && document.getElementById('cpt-comms') && document.getElementById('cpt-comms').classList.contains('active')) {
    switchCPTab('comms');
  }
  // Refresh job detail comms if open
  if (entry.jobId) renderJobCommsSection(entry.jobId);
}

function renderCommsLog(customerId, jobId) {
  if (!DB.commsLog) DB.commsLog = [];
  var entries = DB.commsLog.filter(function(e) {
    if (customerId && jobId) return e.customerId === customerId || e.jobId === jobId;
    if (customerId) return e.customerId === customerId;
    if (jobId) return e.jobId === jobId;
    return false;
  }).sort(function(a,b){ return (b.createdAt||'').localeCompare(a.createdAt||''); });

  var typeIcons = { call:'📞', email:'✉️', text:'💬', meeting:'🤝', note:'📝', voicemail:'📳' };

  if (!entries.length) {
    return '<div style="text-align:center;padding:24px;color:#90a4ae;font-size:13px">No communications logged yet.<br><br>' +
      '<button class="btn btn-outline btn-sm" onclick="openCommsModal(\''+(customerId||'')+'\',\''+(jobId||'')+'\')">' +
      '+ Log First Communication</button></div>';
  }

  var addBtn = customerId ?
    '<button class="btn btn-outline btn-sm" onclick="openCommsModal(\''+customerId+'\',\'\')">+ Log Communication</button>' :
    '<button class="btn btn-outline btn-sm" onclick="openCommsModal(\'\',\''+jobId+'\')">+ Log Communication</button>';

  var html = '<div style="margin-bottom:12px">'+addBtn+'</div>';

  entries.forEach(function(e) {
    var icon = typeIcons[e.type] || '📝';
    var date = e.createdAt ? new Date(e.createdAt).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',hour:'2-digit',minute:'2-digit'}) : '';
    html += '<div style="border:1px solid #e0e7ef;border-radius:10px;padding:12px 16px;margin-bottom:8px;background:#fff">'+
      '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px">'+
        '<div style="display:flex;align-items:center;gap:8px">'+
          '<span style="font-size:16px">'+icon+'</span>'+
          '<span style="font-weight:700;font-size:13px;color:#1a2332">'+escHtml(e.subject||e.type)+'</span>'+
          '<span style="font-size:10px;background:#f0f4f8;color:#546e7a;padding:2px 8px;border-radius:10px;text-transform:uppercase">'+escHtml(e.direction)+'</span>'+
        '</div>'+
        '<div style="font-size:11px;color:#90a4ae">'+escHtml(date)+'</div>'+
      '</div>'+
      '<div style="font-size:13px;color:#37474f;line-height:1.5">'+(typeof rtfDisplayHTML==='function'?rtfDisplayHTML(e.notes):escHtml(e.notes))+'</div>'+
      (e.followUpDate?'<div style="margin-top:6px;font-size:11px;color:#e65100;font-weight:600">📅 Follow-up: '+escHtml(e.followUpDate)+'</div>':'')+
      '<div style="margin-top:4px;font-size:10px;color:#b0bec5">Logged by '+escHtml(e.loggerName||'Unknown')+'</div>'+
    '</div>';
  });

  return html;
}

function renderJobCommsSection(jobId) {
  var el = document.getElementById('job-comms-section-'+jobId);
  if (el) el.innerHTML = renderCommsLog(null, jobId);
}

// ---- PHOTO LOG ----
async function openPhotoUpload(jobId) {
  var input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.multiple = true;
  input.onchange = async function() {
    if (!input.files || !input.files.length) return;
    var caption = (await showPrompt('Photo caption', 'Add a caption for these photos (optional):', {})) || '';   // r370: in-app dialog
    Array.from(input.files).forEach(function(file) {
      uploadJobPhoto(jobId, file, caption);
    });
  };
  input.click();
}

async function uploadJobPhoto(jobId, file, caption) {
  if (!_sb || !_currentUser) { showToast('Must be logged in to upload photos','error'); return; }
  var _origSize = file.size;
  file = await compressImage(file);                       // shrink photos before upload
  var _cNote = (_origSize > file.size) ? ' (' + _fmtSize(_origSize) + ' → ' + _fmtSize(file.size) + ')' : '';
  var ext = file.name.split('.').pop();
  var path = jobId + '/' + Date.now() + '-' + Math.random().toString(36).slice(2,7) + '.' + ext;
  showToast('Uploading ' + file.name + _cNote + '...', 'info', 3000);
  try {
    var { data: uploadData, error: uploadErr } = await _sb.storage.from('job-photos').upload(path, file, { cacheControl: '3600', upsert: false });
    if (uploadErr) { showToast('Upload failed: ' + uploadErr.message, 'error'); return; }
    var { data: urlData } = _sb.storage.from('job-photos').getPublicUrl(path);
    var photoRecord = {
      id:           'ph-' + Date.now(),
      jobId:        jobId,
      uploadedBy:   _currentUser.id,
      uploaderName: _currentUser.full_name || 'Unknown',
      filePath:     path,
      fileName:     file.name,
      caption:      caption || '',
      photoType:    'general',
      createdAt:    new Date().toISOString(),
      url:          urlData ? urlData.publicUrl : null
    };
    if (!DB.jobPhotos) DB.jobPhotos = [];
    DB.jobPhotos.push(photoRecord);
    // Save to Supabase table
    await _sb.from('job_photos').insert({
      id:            photoRecord.id,
      job_id:        jobId,
      uploaded_by:   _currentUser.id,
      uploader_name: photoRecord.uploaderName,
      file_path:     path,
      file_name:     file.name,
      caption:       caption || null,
      photo_type:    'general'
    });
    saveDB();
    showToast('Photo uploaded ✓', 'success');
    renderJobPhotosSection(jobId);
  } catch(e) {
    console.error('[Photos] Upload error:', e);
    showToast('Upload error: ' + e.message, 'error');
  }
}

function renderJobPhotosSection(jobId) {
  var el = document.getElementById('job-photos-section-'+jobId);
  if (!el) return;
  var photos = (DB.jobPhotos||[]).filter(function(p){ return p.jobId === jobId && !p.deleted; })
    .sort(function(a,b){ return (b.createdAt||'').localeCompare(a.createdAt||''); });
  var _role = (_currentUser && _currentUser.role) || '';
  var _officePhoto = ['owner','manager','back_office'].indexOf(_role) >= 0;
  var html = '<div style="margin-bottom:10px">'+
    '<button class="btn btn-outline btn-sm" onclick="openPhotoUpload(\''+jobId+'\')">📷 Upload Photos</button>'+
  '</div>';
  if (!photos.length) {
    html += '<div style="color:#90a4ae;font-size:12px;padding:8px 0">No photos yet.</div>';
  } else {
    html += '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(100px,1fr));gap:8px">';
    photos.forEach(function(p) {
      if (!p.url) return;
      var canDel = _officePhoto || (p.uploadedBy && _currentUser && p.uploadedBy === _currentUser.id);
      var canEdit = canDel;
      html += '<div style="position:relative">'+
        '<img data-sp="'+escHtml(p.filePath||p.file_path||'')+'" src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==" onclick="if(this.getAttribute(\'src\').indexOf(\'/sign/\')>-1)window.open(this.src,\'_blank\')" '+
        'style="width:100%;aspect-ratio:1;object-fit:cover;border-radius:8px;cursor:pointer;border:1px solid #e0e7ef;background:#eef2f7" '+
        'title="'+escHtml(p.caption||p.fileName||'')+'" loading="lazy">'+
        '<div class="jp-act">'+
          '<button title="Download" onclick="downloadJobPhoto(\''+p.id+'\')">⬇</button>'+
          (canDel?'<button class="del" title="Delete photo (moves to Recycle Bin)" onclick="deleteJobPhoto(\''+p.id+'\')">×</button>':'')+
        '</div>'+
        (canEdit
          ? '<div class="jp-cap"><span class="txt'+(p.caption?'':' empty')+'">'+escHtml(p.caption||'Add caption…')+'</span><button class="ed" title="Edit caption" onclick="editJobPhotoCaption(\''+p.id+'\')">✎</button></div>'
          : (p.caption?'<div class="jp-cap"><span class="txt">'+escHtml(p.caption)+'</span></div>':''))+
      '</div>';
    });
    html += '</div>';
  }
  el.innerHTML = html;
  if (typeof hydrateSignedMedia==='function') hydrateSignedMedia(el);
}

// Edit a job photo's caption (what / where) — label it any time, not just at upload
async function editJobPhotoCaption(id) {
  var p = (DB.jobPhotos||[]).find(function(x){ return x.id===id; });
  if (!p) return;
  var entered = (await showPrompt('Photo caption', 'Caption — what / where is this photo?', { value: p.caption||'' }));   // r370: in-app dialog
  if (entered===null) return;
  entered = entered.trim();
  p.caption = entered;
  saveDB();
  if (_sb) _sb.from('job_photos').update({ caption: entered||null }).eq('id', id).then(function(r){ if(r&&r.error) console.warn('[Photo caption]', r.error.message); });
  renderJobPhotosSection(p.jobId);
  showToast(entered?'Caption saved ✓':'Caption cleared','success');
}

// Download a job photo with a sensible filename (caption + original extension, else original name)
async function downloadJobPhoto(id) {
  var p = (DB.jobPhotos||[]).find(function(x){ return x.id===id; });
  if (!p || typeof _sb==='undefined' || !_sb) return;
  var path = p.filePath || p.file_path; if (!path) return;
  var dlName = p.caption ? ((typeof _cpDocWithExt==='function')?_cpDocWithExt(p.caption, p.fileName||''):p.caption) : (p.fileName||'');
  try{ var r=await _sb.storage.from('job-photos').createSignedUrl(path,3600,{ download: dlName||true }); if(r.error) throw r.error;
    var u=r.data&&r.data.signedUrl; if(!u){ showToast('Could not download','error'); return; }
    var a=document.createElement('a'); a.href=u; a.download=dlName||''; a.rel='noopener'; document.body.appendChild(a); a.click(); a.remove();
  }catch(e){ showToast('Download failed: '+(e.message||e),'error'); }
}

// Soft-delete a job photo → Recycle Bin (restorable). Cloud row flagged deleted=true;
// pull filters it out and the tombstone stops it resurrecting before the flag lands.
async function deleteJobPhoto(id) {
  if (!(await showConfirm('Delete this photo? It will move to the Recycle Bin.', { title:'Delete', okLabel:'Delete', danger:true }))) return;   // r370: in-app dialog
  var p = (DB.jobPhotos||[]).find(function(x){ return x.id===id; });
  if (!p) return;
  p.deleted = true;
  if (!DB.deletedIds) DB.deletedIds = {};
  if (!DB.deletedIds.jobPhotos) DB.deletedIds.jobPhotos = [];
  if (DB.deletedIds.jobPhotos.indexOf(id) < 0) DB.deletedIds.jobPhotos.push(id);
  saveDB();
  if (_sb) _sb.from('job_photos').update({ deleted:true }).eq('id', id).then(function(r){ if(r&&r.error)console.warn('[Photo delete]', r.error.message); });
  renderJobPhotosSection(p.jobId);
  showToast('Photo moved to Recycle Bin','info');
}

// Restore a soft-deleted job photo from the Recycle Bin
function restoreJobPhoto(id) {
  if (_sb) _sb.from('job_photos').update({ deleted:false }).eq('id', id).then(function(r){
    if (r && r.error) { console.warn('[Photo restore]', r.error.message); showToast('Restore failed','error'); return; }
    var td = (DB.deletedIds && DB.deletedIds.jobPhotos) || [];
    var i = td.indexOf(id); if (i>=0) td.splice(i,1);
    var p = (DB.jobPhotos||[]).find(function(x){ return x.id===id; }); if (p) p.deleted=false;
    saveDB();
    if (typeof syncJobPhotos==='function') syncJobPhotos().then(function(){ if(typeof renderRecycleBin==='function') renderRecycleBin(); });
    showToast('Photo restored','success');
  });
}

// Pull job photos from Supabase on sync
async function syncJobPhotos() {
  if (!_sb || !_currentUser) return;
  try {
    var { data, error } = await _sb.from('job_photos').select('*').eq('deleted', false).order('created_at', { ascending: false });
    if (error) { console.warn('[Sync] job_photos:', error.message); return; }
    if (data) {
      var _jpDel = (DB.deletedIds && DB.deletedIds.jobPhotos) || [];
      data = data.filter(function(p){ return _jpDel.indexOf(String(p.id)) < 0; });
      // Get signed URLs for all photos
      DB.jobPhotos = await Promise.all(data.map(async function(p) {
        var urlData = _sb.storage.from('job-photos').getPublicUrl(p.file_path);
        return {
          id:           p.id,
          jobId:        p.job_id,
          uploadedBy:   p.uploaded_by,
          uploaderName: p.uploader_name,
          filePath:     p.file_path,
          fileName:     p.file_name,
          caption:      p.caption || '',
          photoType:    p.photo_type || 'general',
          createdAt:    p.created_at,
          deleted:      false,
          url:          urlData && urlData.data ? urlData.data.publicUrl : null
        };
      }));
    }
  } catch(e) { console.warn('[Sync] job_photos error:', e.message); }
}

// ---- PARTIAL INVOICE PAYMENTS ----
function openRecordPayment(invId) {
  if (typeof hasPermission==='function' && !hasPermission('invoice.edit')) { showToast('You do not have permission to record payments','error',4000); return; }   // r418
  var inv = (DB.invoices||[]).find(function(i){ return i.id===invId; });
  if (!inv) return;
  var payments = (DB.invoicePayments||[]).filter(function(p){ return p.invoiceId===invId; });
  var totalPaid = payments.reduce(function(s,p){ return s+parseFloat(p.amount||0); }, 0);
  var balance = (inv.total||0) - totalPaid;
  var summaryEl = document.getElementById('rp-invoice-summary');
  if (summaryEl) {
    summaryEl.innerHTML =
      '<div style="font-weight:700;font-size:14px;margin-bottom:6px">'+escHtml(inv.num||'Invoice')+'</div>'+
      '<div style="display:flex;gap:20px;font-size:12px">'+
        '<div><div style="color:#90a4ae;font-size:10px">TOTAL</div><div style="font-weight:700">$'+(inv.total||0).toLocaleString('en-US',{minimumFractionDigits:2})+'</div></div>'+
        '<div><div style="color:#90a4ae;font-size:10px">PAID</div><div style="font-weight:700;color:#2e7d32">$'+totalPaid.toLocaleString('en-US',{minimumFractionDigits:2})+'</div></div>'+
        '<div><div style="color:#90a4ae;font-size:10px">BALANCE</div><div style="font-weight:700;color:'+(balance>0?'#c62828':'#2e7d32')+'">$'+balance.toLocaleString('en-US',{minimumFractionDigits:2})+'</div></div>'+
      '</div>'+
      (payments.length?'<div style="margin-top:8px;font-size:11px;color:#546e7a">'+payments.length+' payment(s) recorded</div>':'');
  }
  var amtEl = document.getElementById('rp-amount');
  if (amtEl) amtEl.value = balance > 0 ? balance.toFixed(2) : '';
  var dateEl = document.getElementById('rp-date');
  if (dateEl) dateEl.value = getTodayISO();
  var methodEl = document.getElementById('rp-method');
  if (methodEl) methodEl.value = 'check';
  var refEl = document.getElementById('rp-ref');
  if (refEl) refEl.value = '';
  var notesEl = document.getElementById('rp-notes');
  if (notesEl) notesEl.value = '';
  var idEl = document.getElementById('rp-invoice-id');
  if (idEl) idEl.value = invId;
  openModal('modal-record-payment');
}

async function savePaymentRecord() {
  if (typeof hasPermission==='function' && !hasPermission('invoice.edit')) { showToast('You do not have permission to record payments','error',4000); return; }   // r418
  // AZ-2 → r418: who may record a payment is the "Edit Invoices" switch (central matrix), enforced in the database too.
  // r38 INV3: never record a payment on an OUT-OF-DATE build. The version-gate chokepoint suppresses
  // the write and returns a benign {error:null}, which this cloud-first path would read as success —
  // marking the invoice paid locally while the payment never reached the cloud, so it reverts to unpaid
  // on the next pull (a money revert). Make the user refresh first so the payment actually persists.
  if (typeof _writesBlocked === 'function' && _writesBlocked()) {
    showToast('App is updating — please refresh the page, then record the payment.', 'error', 6000);
    return;
  }
  var invId  = (document.getElementById('rp-invoice-id')||{}).value;
  var amount = parseFloat((document.getElementById('rp-amount')||{}).value)||0;
  var date   = (document.getElementById('rp-date')||{}).value;
  if (!invId || !amount || !date) { showToast('Amount and date are required','error'); return; }
  var inv = (DB.invoices||[]).find(function(i){ return i.id===invId; });
  if (!inv) return;
  // r501: a payment is recorded once, and payments never add up to more than the invoice (the database refuses both too —
  // prod: legacy 71255's $651.54 was entered on 10/6 and again on 10/20, showing $1,303.08 paid on a $651.54 invoice).
  var _refNew = String((document.getElementById('rp-ref')||{}).value||'').trim().toLowerCase();
  var _prior = (DB.invoicePayments||[]).filter(function(p){ return p.invoiceId===invId; });
  if (_prior.some(function(p){ return Math.abs(parseFloat(p.amount||0)-amount)<0.005 && (p.paymentDate||'')===date && String(p.reference||'').trim().toLowerCase()===_refNew; })) {
    showToast('Already recorded: a payment of $'+amount.toFixed(2)+' on '+date+(_refNew?' (ref '+_refNew+')':'')+' is already on this invoice.','error',8000); return;
  }
  var _paidSoFar = _prior.reduce(function(s,p){ return s+parseFloat(p.amount||0); },0);
  if (amount > 0 && (inv.total||0) > 0 && _paidSoFar + amount > (inv.total||0) + 0.01) {
    showToast('Too much: this invoice is $'+(inv.total||0).toFixed(2)+' and $'+_paidSoFar.toFixed(2)+' is already paid — the most you can record now is $'+Math.max(0,(inv.total||0)-_paidSoFar).toFixed(2)+'.','error',9000); return;
  }
  var payment = {
    id:            'pmt-' + Date.now(),
    invoiceId:     invId,
    amount:        amount,
    paymentMethod: (document.getElementById('rp-method')||{}).value || 'check',
    reference:     (document.getElementById('rp-ref')||{}).value || '',
    notes:         (document.getElementById('rp-notes')||{}).value || '',
    recordedBy:    (_currentUser && _currentUser.id) || null,
    recorderName:  (_currentUser && _currentUser.full_name) || 'Unknown',
    paymentDate:   date,
    createdAt:     new Date().toISOString()
  };
  // SF-2: persist to the cloud FIRST and confirm it. Previously the invoice was marked
  // paid and the "paid ✓" toast shown BEFORE this insert, so a failed/blocked write left
  // the balance still owing to everyone else while this user believed it was paid.
  if (_sb && _currentUser) {
    var r = await _sb.from('invoice_payments').insert({
      id:             payment.id,
      invoice_id:     invId,
      amount:         amount,
      payment_method: payment.paymentMethod,
      reference:      payment.reference || null,
      notes:          payment.notes || null,
      recorded_by:    payment.recordedBy,
      recorder_name:  payment.recorderName,
      payment_date:   date
    });
    if (r && r.error) {
      console.warn('[Payments] insert error:', r.error.message);
      showToast('Could not record payment: ' + r.error.message, 'error', 7000);
      return; // do NOT mark the invoice paid on a failed write
    }
  }
  // Confirmed in the cloud (or offline) — now update local state.
  // r41: the insert above is cloud-first (we returned on error), so a payment we keep locally is
  // already in the cloud — mark it synced so the full-replace payments pull preserves/drops correctly.
  if (_sb && _currentUser && (typeof _writesBlocked!=='function' || !_writesBlocked())) payment._synced = true;
  inv = (DB.invoices||[]).find(function(i){ return i.id===invId; }) || inv;   // r648: a download during the insert can replace DB.invoices — update the copy the page holds now
  if (!DB.invoicePayments) DB.invoicePayments = [];
  DB.invoicePayments.push(payment);
  var allPayments = DB.invoicePayments.filter(function(p){ return p.invoiceId===invId; });
  var totalPaid   = allPayments.reduce(function(s,p){ return s+parseFloat(p.amount||0); }, 0);
  if (totalPaid >= (inv.total||0)) {
    inv.status   = 'paid';
    inv.paidDate = date;
    // WS-1: paid in full → close the backing WO through the gate (configured 'BILLED').
    var _payWO=(DB.workOrders||[]).find(function(w){ return w.id===inv.woId || w.id===inv.jobId; });
    if (_payWO && typeof setWOStatus==='function') { setWOStatus(_payWO,'Closed'); }
    var job = ((typeof _getActiveWOsAsJobs==="function"?_getActiveWOsAsJobs():(DB.jobs||[]))).find(function(j){ return j.id===inv.jobId; });
    if (job) { job.status = _payWO ? _payWO.status : 'Closed'; job.invoicePaid=true; }
    showToast('Invoice fully paid and closed ✓', 'success', 4000);
  } else {
    inv.status = 'partial';
    var remaining = (inv.total||0) - totalPaid;
    showToast('Payment of $'+amount.toLocaleString('en-US',{minimumFractionDigits:2})+' recorded. Balance: $'+remaining.toLocaleString('en-US',{minimumFractionDigits:2}), 'success', 5000);
  }
  // r38: push the invoice's status change (unpaid→partial/paid) to the cloud immediately, rather than
  // waiting for the next changed-only sweep, so other devices and A/R reflect the payment at once.
  if (typeof _pushInvoiceToCloud === 'function') { try { _pushInvoiceToCloud(inv); } catch(e){} }
  saveDB();
  closeModal('modal-record-payment');
  renderInvoicesPage();
}

// ---- CUSTOMER PANEL COMMS TAB ----
// Hooked into switchCPTab in crm.js
function renderCPComms(customerId) {
  var html = '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">'+
    '<div style="font-weight:700;font-size:14px">Communications</div>'+
    '<button class="btn btn-outline btn-sm" onclick="openCommsModal(\''+escHtml(customerId)+'\',\'\')">+ Log</button>'+
  '</div>';
  html += renderCommsLog(customerId, null);
  return html;
}
