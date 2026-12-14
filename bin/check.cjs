#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { check } = require('../src/core.js');

const MAX_BYTES = 1024 * 1024;
const MAX_FILES = 5000;
const HELP = `用法  node bin/check.cjs [目录] [--json] [--strict]

检查本地 Skill 的 SKILL.md 和文件清单，默认使用当前目录。
仅接受 UTF-8 编码的 SKILL.md（最多 1 MiB），最多 5000 个文件。
跳过 .git 和 node_modules。遇到符号链接时停止。

  --json       将检查结果或输入错误以 JSON 写入标准输出
  --strict     有警告时也返回失败
  -h, --help   显示此帮助
  --           将后续参数作为目录名处理

退出码  0 通过，1 有检查错误或严格模式下有警告，2 参数或输入错误`;

// Avoid interpreting control characters in untrusted filenames or diagnostics.
function visible(text) {
  return String(text).replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, c =>
    c.split('').map(unit => '\\u' + unit.charCodeAt(0).toString(16).padStart(4, '0')).join(''));
}

function options(args) {
  const end = args.indexOf('--');
  const flags = end < 0 ? args : args.slice(0, end);
  const paths = end < 0 ? [] : args.slice(end + 1);
  const opts = {json: flags.includes('--json'), strict: flags.includes('--strict')};
  for (const arg of flags) {
    if (arg === '-h' || arg === '--help') return {help: true};
    if (arg === '--strict' || arg === '--json') continue;
    if (arg.startsWith('-')) return {...opts, error: '未知参数 ' + arg};
    paths.push(arg);
  }
  if (paths.length > 1 || paths[0] === '') return {...opts, error: '请指定一个有效的 Skill 目录'};
  return {...opts, root: path.resolve(paths[0] ?? '.')};
}

function readSkill(filename) {
  // On platforms that support it, refuse symlinks again at open time.
  const fd = fs.openSync(filename, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
  try {
    if (!fs.fstatSync(fd).isFile()) throw new Error('SKILL.md 必须是普通文件');
    // Bound the read even if the document grows while it is open.
    const data = Buffer.alloc(MAX_BYTES + 1);
    let used = 0;
    while (used < data.length) {
      const n = fs.readSync(fd, data, used, data.length - used, null);
      if (!n) break;
      used += n;
    }
    if (used > MAX_BYTES) throw new Error('SKILL.md 超过 1 MiB');
    try {
      return new TextDecoder('utf-8', {fatal: true}).decode(data.subarray(0, used));
    } catch {
      throw new Error('SKILL.md 必须使用 UTF-8 编码');
    }
  } finally {
    fs.closeSync(fd);
  }
}

function collect(root) {
  const files = [];
  const pending = [''];
  while (pending.length) {
    const folder = pending.pop();
    const absolute = path.join(root, folder);
    const stat = fs.lstatSync(absolute);
    if (stat.isSymbolicLink()) throw new Error('不能检查符号链接 ' + (folder || root));
    if (!stat.isDirectory()) throw new Error('请选择包含 SKILL.md 的目录');
    const dir = fs.opendirSync(absolute);
    try {
      let entry;
      while ((entry = dir.readSync()) !== null) {
        if (entry.name === '.git' || entry.name === 'node_modules') continue;
        const rel = folder ? folder + '/' + entry.name : entry.name;
        if (entry.isSymbolicLink()) throw new Error('不能检查符号链接 ' + rel);
        if (entry.isDirectory()) pending.push(rel);
        if (!entry.isFile()) continue;
        if (files.length >= MAX_FILES) throw new Error('目录中的文件超过 5000 个');
        const file = {path: rel};
        if (rel === 'SKILL.md') file.text = readSkill(path.join(root, rel));
        files.push(file);
      }
    } finally {
      dir.closeSync();
    }
  }
  return files.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
}

function main(args) {
  const opts = options(args);
  if (opts.help) return console.log(HELP);
  try {
    if (opts.error) throw new Error(opts.error + '，用 --help 查看用法');
    const result = check(collect(opts.root), path.basename(opts.root));
    const errors = result.issues.filter(i => i.level === 'error').length;
    const warnings = result.issues.length - errors;
    if (opts.json) {
      // Preserve JSON syntax while escaping additional terminal control characters.
      console.log(JSON.stringify(result).replace(/[\u007f-\u009f\p{Cf}\u2028\u2029]/gu, visible));
    } else {
      console.log(visible(result.name || 'SKILL.md') + '  ·  ' + result.fileCount + ' 个文件，' +
        result.links.length + ' 条引用，' + errors + ' 个错误，' + warnings + ' 个警告');
      for (const issue of result.issues) {
        const pos = issue.line ? 'SKILL.md:' + issue.line : '目录';
        const label = issue.level === 'error' ? '错误' : '警告';
        const where = issue.path ? '  (' + issue.path + ')' : '';
        console.log(visible(pos + '  ' + label + ' [' + issue.code + '] ' + issue.message + where));
      }
    }
    process.exitCode = errors || (opts.strict && warnings) ? 1 : 0;
  } catch (err) {
    const reason = {ENOENT: '找不到目录或文件', EACCES: '没有读取权限', EPERM: '没有读取权限',
      ENOTDIR: '请指定目录', ELOOP: '不能读取符号链接'}[err.code];
    const message = visible(reason || err.message);
    if (opts.json) console.log(JSON.stringify({error: message}));
    else console.error('无法检查  ' + message);
    process.exitCode = 2;
  }
}

main(process.argv.slice(2));
