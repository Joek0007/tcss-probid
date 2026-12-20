const fs=require('fs'), assert=require('assert');
const H=fs.readFileSync(__dirname+'/../index.html','utf8');
const a=H.indexOf('id="modal-work-order"'), b=H.indexOf('<!-- Tabs -->',a), seg=H.slice(a,b);
['Job site','Work Requested','Work Performed','Schedule and team','Billing and office notes'].forEach(t=>assert.ok(seg.includes(t), t));
assert.ok(/class="wo-main-grid wo-cards"/.test(seg) && /#modal-work-order \.wo-cards \.wo-card\{/.test(H));
['wo-ref-num','wo-geo-slot','wo-bill-box','wo-description-wrap','wo-work-performed-wrap','wo-scheduled-date','wo-internal-notes','wo-expense-summary','wo-docs-summary','wo-status-history'].forEach(id=>assert.strictEqual((H.match(new RegExp('id="'+id+'"','g'))||[]).length,1,id));
const g=seg.slice(seg.indexOf('class="wo-main-grid')-5).replace(/<!--[\s\S]*?-->/g,'');
assert.strictEqual((g.match(/<div\b/g)||[]).length,(g.match(/<\/div>/g)||[]).length,'main grid balanced');
console.log('r576: 4 passed');
