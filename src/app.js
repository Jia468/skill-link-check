// All user-controlled strings are text. No link is opened, rendered as HTML or evaluated.
const $ = id => document.getElementById(id);
const editor = $('edit');
const limit = 1024 * 1024;
const labels = {
  'link.missing':'找不到文件', 'link.outside':'超出目录范围', 'link.case':'路径大小写不一致',
  'link.ambiguous':'需要确认路径', 'name.invalid':'名称格式有误',
  'name.folder':'名称和目录不符', 'description.long':'描述过长', 'field.duplicate':'字段重复', 'field.empty':'字段为空',
  'field.missing':'缺少必填字段', 'field.format':'请复查字段格式'
};
const states = {ok:'已找到',missing:'缺失',outside:'越界',case:'大小写',external:'外部',ambiguous:'待核对'};
let paths, original, result, showLinks = false, inputTimer, generation = 0;
function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}
function icon(name, cls='') {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns,'svg');
  const use = document.createElementNS(ns,'use');
  use.setAttribute('href','#i-'+name);
  svg.setAttribute('aria-hidden','true');
  svg.setAttribute('class',cls);
  svg.append(use);
  return svg;
}
function pressed(id, active) {
  $(id).setAttribute('aria-pressed',String(active));
}
function sourceMode(source) {
  $('tree').hidden = source;
  $('source').hidden = !source;
  pressed('sourceTab',source);
  pressed('listTab',!source);
  if(source) sync();
}
function sync() {
  const nums = $('nums');
  const first = Math.max(0,Math.floor(editor.scrollTop/25)-1);
  const count = Math.min(Number(nums.dataset.lines) || 1, first+Math.ceil(editor.clientHeight/25)+4);
  const signature = first+'-'+count;
  if (signature !== nums.dataset.range) {
    nums.dataset.range = signature;
    nums.replaceChildren();
    for(let i=first+1;i<=count;i++) nums.append(el('div',marks.get(i),i));
  }
  nums.firstElementChild?.style.setProperty('margin-top', (first*25-editor.scrollTop)+'px');
}
let marks = new Map();
function locate(line) {
  if(!line) return;
  sourceMode(true);
  const rows=editor.value.split('\n');
  let position=0;
  for(let i=0;i<line-1 && i<rows.length;i++) position+=rows[i].length+1;
  editor.focus({preventScroll:true});
  editor.setSelectionRange(position,position+(rows[line-1]||'').length);
  editor.scrollLeft=0;
  editor.scrollTop=Math.max(0,(line-1)*25-editor.clientHeight/2+24);
  $('source').scrollIntoView({block:'nearest'});
  sync();
}
function download(filename, content, mime) {
  const url=URL.createObjectURL(new Blob([content],{type:mime}));
  const link=el('a');
  link.href=url;
  link.download=filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}
function feedback(message) {
  $('feedback').hidden=!message;
  $('feedback').textContent=message;
}
function listFiles() {
  const list=$('tree');
  list.replaceChildren();
  for(const path of paths) {
    const button=el('button','row file');
    button.append(icon('doc'),el('span','path',path),icon('copy','tail'));
    button.title='复制相对路径';
    button.onclick=async()=>{
      try {
        await navigator.clipboard.writeText(path);
        button.lastChild.replaceWith(icon('check','tail'));
        setTimeout(()=>button.lastChild.replaceWith(icon('copy','tail')),1250);
      } catch { window.prompt('请复制这条路径',path); }
    };
    list.append(button);
  }
}
function details() {
  pressed('issueTab',!showLinks);
  pressed('linkTab',showLinks);
  const panel=$('findings');
  panel.replaceChildren();
  if (!result) {
    panel.append(el('div','clean','请先缩短文档。'));
    return;
  }
  const rows=showLinks ? result.links : result.issues;
  if (!rows.length) {
    const empty=el('div','clean');
    const symbol=el('i');
    symbol.append(icon(showLinks?'link':'check'));
    empty.append(symbol,el('strong','',showLinks?'未发现行内链接':'当前检查项均已通过'),
      el('p','',showLinks?'支持 [标题](相对路径) 和图片写法。':'请另行核对指令和脚本内容。'));
    panel.append(empty);
  }
  let offset=0;
  function more() {
    const end=Math.min(offset+100,rows.length);
    for (;offset<end;offset++) {
      const row=rows[offset], b=el('button','row');
      const content=el('span','content');
      const spot=el('span','spot','L'+row.line);
      if(showLinks) {
        b.append(el('span','lozenge '+row.status,states[row.status]));
        content.append(el('span','path',row.target||'（空路径）'));
        if(row.status==='case') content.append(el('span','why','实际路径为 '+row.resolved));
      } else {
        b.append(icon(row.level==='warning'?'warn':'error',row.level));
        content.append(el('strong','',labels[row.code]||'检查文档头部'),spot);
        if(row.path) content.append(el('span','path',row.path));
        content.append(el('span','why',row.message));
      }
      b.append(content);
      if(showLinks) b.append(spot);
      b.append(icon('arrow','tail'));
      b.title='定位到第 '+row.line+' 行';
      b.onclick=()=>locate(row.line);
      panel.append(b);
    }
    if (end < rows.length) {
      const next=el('button','row','继续显示（剩余 '+(rows.length-end)+' 条）');
      next.onclick=()=>{next.remove();more()};
      panel.append(next);
    }
  }
  more();
}
function refresh() {
  clearTimeout(inputTimer);
  const text=editor.value;
  const large=new Blob([text]).size>limit;
  $('report').disabled=$('save').disabled=large;
  $('editState').textContent=large?'超出 1 MiB':text!==original?'已修改 · 仅临时副本':'仅编辑临时副本';
  result=large?null:SkillCheck.check(paths.map(path=>path==='SKILL.md'?{path,text}:{path}),$('folder').textContent);
  const issues=result?.issues||[],links=result?.links||[];
  const errors=issues.filter(i=>i.level==='error').length;
  const warnings=issues.length-errors;
  $('status').textContent=large?'文档过大':issues.length?errors+' 个错误 · '+warnings+' 个警告':'通过检查';
  $('status').className=large||errors?'error':warnings?'warning':'ok';
  $('ni').textContent=issues.length;
  $('nl').textContent=links.length;
  const external=links.filter(l=>l.status==='external').length;
  $('summary').textContent=large?'暂停检查':(links.length-external)+' 条本地引用 · '+external+' 条外部链接';
  marks=new Map();
  for(const item of issues) if(marks.get(item.line)!=='error') marks.set(item.line,item.level);
  $('nums').dataset.lines=text.split('\n').length;
  $('nums').dataset.range='';
  sync();
  details();
}
function load(folder, names, source, demo, corrected=false) {
  feedback('');
  paths=names;
  $('folder').textContent=folder;
  $('count').textContent=paths.length+' 个文件';
  $('notice').hidden=!demo;
  $('hint').textContent=corrected?'已恢复完整示例。试着改动路径，查看检查结果。':'试着点击问题定位到原文，或查看修正后的示例。';
  $('fix').hidden=corrected;
  editor.value=source;
  original=editor.value;
  editor.scrollTop=editor.scrollLeft=0;
  $('findings').scrollTop=$('tree').scrollTop=0;
  showLinks=false;
  sourceMode(true);
  listFiles();
  refresh();
}
function replaceOK() {
  return editor.value===original || window.confirm('切换将丢弃尚未保存的临时修改。继续吗？');
}
function demo(corrected) {
  if(!replaceOK()) return;
  generation++;
  let text=sample.source;
  if(!corrected) text=text.replace('guide.md','Guide.md').replace('notes.md','note.md').replace('references/example.md','../example.md');
  load('quick-notes',sample.files,text,true,corrected);
}
async function select(event) {
  const files=Array.from(event.target.files);
  event.target.value='';
  if(!files.length) return;
  const token=++generation;
  try {
    const folder=files[0].webkitRelativePath.split('/')[0];
    const entries=[];
    let root;
    for(const file of files) {
      const parts=file.webkitRelativePath.split('/');
      if(parts.shift()!==folder||!parts.length) throw Error('请选择单个文件夹。');
      if(parts.some(x=>x==='.git'||x==='node_modules')) continue;
      if(parts.some(x=>!x||x==='..'||x==='.'||x.includes('\\'))) throw Error('存在无法识别的文件路径。');
      const path=parts.join('/');
      if(path==='SKILL.md') root=file;
      entries.push(path);
      if(entries.length>5000) throw Error('文件数超过 5,000，请选单个 Skill 文件夹。');
    }
    if(!root) throw Error('所选文件夹根目录中没有 SKILL.md，请检查文件名大小写和目录层级。');
    if(root.size>limit) throw Error('SKILL.md 超过 1 MiB。');
    let text;
    try { text=new TextDecoder('utf-8',{fatal:true}).decode(await root.arrayBuffer()); }
    catch { throw Error('无法读取 SKILL.md，请确认文件可读且为 UTF-8 编码。'); }
    if(token===generation && replaceOK()) load(folder,entries.sort(),text,false);
  } catch (err) {
    if(token===generation) feedback('未切换文件夹。'+err.message+' 下方仍是上一次的内容。');
  }
}
$('demo').onclick=()=>demo(false);
$('fix').onclick=()=>demo(true);
$('open').onclick=()=>$('picker').click();
$('picker').onchange=select;
$('sourceTab').onclick=()=>sourceMode(true);
$('listTab').onclick=()=>sourceMode(false);
$('issueTab').onclick=()=>{showLinks=false;details()};
$('linkTab').onclick=()=>{showLinks=true;details()};
$('report').onclick=()=>{
  refresh();
  if(result) download('skill-link-report.json',JSON.stringify(result,null,2)+'\n','application/json');
};
$('save').onclick=()=>{
  refresh();
  if(result) download('SKILL.md',editor.value,'text/markdown;charset=utf-8');
};
$('help').onclick=()=>$('guide').showModal();
$('close').onclick=()=>$('guide').close();
editor.oninput=()=>{clearTimeout(inputTimer);inputTimer=setTimeout(refresh,150)};
editor.onscroll=sync;
window.addEventListener('resize',sync);
original='';
demo(false);
