// r601: long work orders stay short in the clock-in job list; "more" opens the rest without picking the job
const assert=require('assert'),fs=require('fs');
const F=fs.readFileSync(__dirname+'/../js/field.js','utf8'), H=fs.readFileSync(__dirname+'/../index.html','utf8');
let n=0; const ok=(c,m)=>{assert.ok(c,m); n++;};
ok(/class="cj-title"/.test(F) && /class="cj-sub"/.test(F), 'title + customer lines carry their classes');
ok(/\.clock-jobcard \.cj-title,\.fj-row \.cj-title\{display:-webkit-box;-webkit-line-clamp:2;/.test(H) && /\.clock-jobcard \.cj-sub,\.fj-row \.cj-sub\{display:-webkit-box;-webkit-line-clamp:1;/.test(H), 'title 2 lines, customer/address 1 line');
ok(/onclick="event\.stopPropagation\(\);_clockCardMore\(this\)"/.test(F), '"more" does not pick the job');
ok(/function _clockCardMore\(el\)\{[\s\S]{0,200}classList\.toggle\('cj-open'\)[\s\S]{0,80}'less' : 'more'/.test(F) && /\.clock-jobcard\.cj-open \.cj-title/.test(H), '"more" opens the whole text, "less" closes it');
ok(/> 90\s*\n?\s*\? '<span class="cj-more"/.test(F), '"more" only shows on long cards');
ok(/class="fj-row"/.test(F) && /\.fj-row \.cj-title/.test(H) && /closest\('\.clock-jobcard, \.fj-row'\)/.test(F), 'r602: My Assigned Jobs rows get the same short look + more');
console.log('r601 clock job cards short: '+n+' passed');
