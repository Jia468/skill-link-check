// A read-only check over a supplied file list. No filesystem or network access.
const SkillCheck = (() => {
  'use strict';

  const boundary = /^---(?:[ \t]+(?:#.*)?)?$/;
  const field = /^(name|description):(?:[ \t]+(.*)|$)/;

  // Read the two top-level scalars only. This is deliberately a YAML subset.
  function scalar(raw, continuation) {
    let value = raw.trim();
    if (/^[>|][+-]?(?:\s+#.*)?$/.test(value)) {
      const body = continuation.map(line => line.trim());
      return body.join(value[0] === '>' ? ' ' : '\n').trim();
    }
    value = [value, ...continuation.map(s => s.trim())].filter(Boolean).join(' ');
    if (value.startsWith("'")) {
      const single = /^'((?:[^']|'')*)'(?:\s+#.*)?$/.exec(value);
      return single ? single[1].replace(/''/g, "'").trim() : null;
    }
    if (value.startsWith('"')) {
      const double = /^("(?:[^"\\]|\\.)*")(?:\s+#.*)?$/.exec(value);
      if (!double) return null;
      try {
        return JSON.parse(double[1]).trim();
      } catch {
        return null;
      }
    }
    value = value.replace(/(^|\s)#.*$/, '').trim();
    if (/^(?:null|~)$/i.test(value)) return '';
    if (/^(?:[>|{\[&*!]|-\s)|:\s/.test(value)) return null;
    return value;
  }

  function metadata(lines, result, report, folder) {
    if (!boundary.test(lines[0])) {
      report('header.missing', 1, '第一行应为 ---，用于标记 YAML 元数据的开始。');
      return 0;
    }
    const end = lines.findIndex((line, i) => i > 0 && boundary.test(line));
    if (end === -1) {
      report('header.unclosed', 1, 'YAML 元数据缺少结束行，请在正文前单独写一行 ---。');
      return 1;
    }

    const seen = new Set();
    for (let i = 1; i < end; i++) {
      const match = field.exec(lines[i]);
      if (!match) continue;
      const [, key, raw = ''] = match;
      const line = i + 1;
      if (seen.has(key)) {
        report('field.duplicate', line, '元数据中重复定义了 ' + key + '，请只保留一处。');
        continue;
      }
      seen.add(key);
      const continuation = [];
      while (i + 1 < end && /^(?:\s|$)/.test(lines[i + 1])) {
        const next = lines[++i];
        if (/^[>|]/.test(raw) || !/^\s*#/.test(next)) continuation.push(next);
      }
      const value = scalar(raw, continuation);
      if (value === null) {
        report('field.format', line, '无法识别 ' + key + '，请检查引号或改用普通文本。', 'warning');
      } else if (!value) {
        report('field.empty', line, key + ' 不能为空。');
      } else {
        result[key] = value;
        const length = Array.from(value).length;
        if (key === 'name' && (length > 64 || value !== value.toLowerCase() ||
            !/^[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*$/u.test(value))) {
          report('name.invalid', line, 'name 最多 64 个字符，只能用小写字母、数字和连字符，连字符不能连续或位于首尾。');
        } else if (key === 'name' && folder && value !== folder) {
          report('name.folder', line, 'name 与文件夹名称不一致。发布时请使用相同名称。', 'warning', folder);
        }
        if (key === 'description' && length > 1024) {
          report('description.long', line, 'description 超过 1024 个字符，请精简描述。');
        }
      }
    }
    for (const key of ['name', 'description']) {
      if (!seen.has(key)) report('field.missing', 1, '缺少顶层字段 ' + key + '。');
    }
    return end + 1;
  }

  // Keep files and inferred directories distinct, including names that differ
  // only in case. A directory ends in "/" in both lookup tables.
  function pathIndex(paths) {
    const exact = new Set();
    const folded = new Map();
    function add(path) {
      if (exact.has(path)) return false;
      exact.add(path);
      const key = path.toLowerCase();
      folded.set(key, folded.has(key) ? null : path);
      return true;
    }
    for (const path of paths) {
      add(path);
      for (let n = path.lastIndexOf('/'); n > 0; n = path.lastIndexOf('/', n - 1)) {
        if (!add(path.slice(0, n + 1))) break;
      }
    }
    return { exact, folded };
  }

  function resolve(target, index) {
    const link = (status, resolved = '') => ({ status, resolved });
    if (!target) return link('ambiguous');
    if (/^(?:[a-z]:[\\/]|file:|\\)/i.test(target)) return link('outside');
    if (/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(target)) return link('external');
    let path;
    try {
      // Split before decoding so a literal "%23" in a filename stays local.
      path = decodeURIComponent(target.split(/[?#]/, 1)[0]);
    } catch {
      return link('ambiguous');
    }
    path = path.replace(/\\/g, '/');
    if (/^(?:\/|[a-z]:|~(?:\/|$))/i.test(path)) return link('outside');
    const parts = [];
    for (const part of path.split('/')) {
      if (part === '..') {
        if (!parts.length) return link('outside');
        parts.pop();
      } else if (part && part !== '.') {
        parts.push(part);
      }
    }
    if (!parts.length) return link('ok', path ? './' : 'SKILL.md');
    const local = parts.join('/');
    const directory = /\/(?:\.{1,2})?$/.test(path);
    const choices = directory ? [local + '/'] : [local, local + '/'];
    for (const choice of choices) {
      if (index.exact.has(choice)) return link('ok', choice);
    }
    for (const choice of choices) {
      const actual = index.folded.get(choice.toLowerCase());
      if (actual === null) return link('ambiguous');
      if (actual) return link('case', actual);
    }
    return link('missing', choices[0]);
  }

  // Parse a single inline destination after "](". Respect escapes, nested
  // parentheses, angle brackets around filenames with spaces, and link titles.
  function destination(text, start) {
    let i = start;
    // Invalid input must also consume the scanned characters. Otherwise a long
    // run of unfinished links would rescan the rest of the line for every "](".
    const invalid = () => ({ target: null, end: i - 1 });
    while (/\s/.test(text[i])) i++;
    const angle = text[i] === '<';
    if (angle) i++;
    let target = '';
    let depth = 0;
    while (i < text.length) {
      const c = text[i];
      if (c === '\\' && /[()<>\[\] ]/.test(text[i + 1])) {
        target += text[i + 1];
        i += 2;
        continue;
      }
      if (angle) {
        if (c === '>') break;
      } else {
        if (/\s/.test(c) || (c === ')' && depth === 0)) break;
        if (c === '(') depth++;
        if (c === ')') depth--;
      }
      target += c;
      i++;
    }
    if (angle && text[i++] !== '>') return invalid();
    const end = i;
    while (/\s/.test(text[i])) i++;
    if (i > end && ['"', "'", '('].includes(text[i])) {
      const close = text[i] === '(' ? ')' : text[i];
      i++;
      while (i < text.length && text[i] !== close) i += text[i] === '\\' ? 2 : 1;
      if (text[i++] !== close) return invalid();
      while (/\s/.test(text[i])) i++;
    }
    return text[i] === ')' ? { target, end: i } : invalid();
  }

  function inline(text, visit) {
    // Index runs by width once, so unmatched backticks cost just one pass.
    const last = new Map();
    const closing = new Map();
    if (text.includes('`')) {
      for (const run of text.matchAll(/`+/g)) {
        const width = run[0].length;
        if (last.has(width)) closing.set(last.get(width), run.index + width - 1);
        last.set(width, run.index);
      }
    }
    let brackets = 0;
    for (let i = 0; i < text.length; i++) {
      if (text[i] === '\\') {
        i++;
      } else if (text[i] === '`') {
        if (closing.has(i)) i = closing.get(i);
        else while (text[i + 1] === '`') i++;
      } else if (text[i] === '[') {
        brackets++;
      } else if (text[i] === ']' && brackets) {
        brackets--;
        if (text[i + 1] !== '(') continue;
        const dest = destination(text, i + 2);
        if (dest.target !== null && !dest.target.startsWith('#')) visit(dest.target);
        i = dest.end;
      }
    }
  }

  function markdown(lines, start, visit) {
    let fence = '';
    for (let i = start; i < lines.length; i++) {
      const line = lines[i];
      const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
      if (fence) {
        if (marker && marker[1].startsWith(fence) && !marker[2].trim()) fence = '';
      } else if (marker && !(marker[1][0] === '`' && marker[2].includes('`'))) {
        fence = marker[1];
      } else {
        inline(line, target => visit(target, i + 1));
      }
    }
  }

  function check(files, folder = '') {
    const result = {
      name: '', description: '', issues: [], links: [], fileCount: files.length
    };
    function report(code, line, message, level = 'error', path = '') {
      result.issues.push({ code, level, line, message, path });
    }
    const paths = files.map(file => file.path.replace(/\\/g, '/').replace(/^(\.\/)+/, ''));
    const main = files[paths.indexOf('SKILL.md')];
    if (!main) {
      const wrongCase = paths.some(path => path.toLowerCase() === 'skill.md');
      report('root.missing', 0, wrongCase
        ? '根目录文件名大小写不正确，请改为 SKILL.md。'
        : '根目录没有 SKILL.md，请选择包含该文件的 Skill 目录。');
      return result;
    }
    if (typeof main.text !== 'string') {
      report('root.unreadable', 0, '未读到根目录 SKILL.md 的文本。');
      return result;
    }
    const lines = main.text.replace(/^\uFEFF/, '').split(/\r\n?|\n/);
    const start = metadata(lines, result, report, folder);
    const index = pathIndex(paths);
    markdown(lines, start, (target, line) => {
      const { status, resolved } = resolve(target, index);
      result.links.push({ line, target, status, resolved });
      if (status === 'missing') {
        report('link.missing', line, '目录中找不到对应文件或文件夹，请核对路径或补齐文件。', 'error', target);
      } else if (status === 'outside') {
        report('link.outside', line, '路径超出当前 Skill 目录，请将资源放入目录并使用相对路径。', 'error', target);
      } else if (status === 'case') {
        report('link.case', line, '路径大小写不一致，实际路径为 ' + resolved + '。', 'warning', target);
      } else if (status === 'ambiguous') {
        report('link.ambiguous', line, '无法确定唯一目标，请检查空链接、百分号编码或仅大小写不同的同名文件。', 'warning', target);
      }
    });
    return result;
  }

  return { check };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = SkillCheck;
