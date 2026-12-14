// Rebuild the offline app with Node.js. No third-party tools required.
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');

const read = p => fs.readFileSync(path.join(__dirname, p), 'utf8').replace(/\r\n?/g,'\n');
const example = 'examples/quick-notes';
const files = fs.readdirSync(path.join(__dirname,example), {recursive:true,withFileTypes:true})
  .filter(entry=>entry.isFile()).map(entry=>path.relative(path.join(__dirname,example),
    path.join(entry.parentPath || entry.path,entry.name)).split(path.sep).join('/')).sort();
const sample = {files, source:read(example+'/SKILL.md')};
const js = ['"use strict";', read('src/core.js'), 'const sample = '+JSON.stringify(sample)+';',read('src/app.js')].join('\n');
if (/<\/script/i.test(js)) throw new Error('Refusing to embed a script end tag.');
const hash = createHash('sha256').update(js).digest('base64');
const data = {HASH:hash,STYLE:read('src/app.css'),SCRIPT:js};
const html = read('src/page.html').replace(/@@(STYLE|SCRIPT|HASH)@@/g,(_,k)=>data[k]);
if (process.argv.includes('--check')) {
  if (html !== read('index.html')) throw new Error('Run node build.cjs to refresh index.html');
} else {
  fs.writeFileSync(path.join(__dirname,'index.html'),html);
}
