// r607: favorite stars always visible; empty stars faint on touch screens
const assert=require('assert'),fs=require('fs');
const H=fs.readFileSync(__dirname+'/../index.html','utf8');
assert.ok(/\.nav-item \.nav-star\.on\{opacity:1\}/.test(H), 'a favorite always shows its star');
assert.ok(/@media \(hover:none\)\{ \.nav-item \.nav-star\{opacity:\.35\} \.nav-item \.nav-star\.on\{opacity:1\} \}/.test(H), 'touch screens show empty stars faintly');
console.log('r607 nav stars visible: 2 passed');
