'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const cli = path.resolve(__dirname, '../bin/check.cjs');
const header = '---\nname: sample\ndescription: 本地检查样例\n---\n';

function setup(t, content) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'skill-check-'));
  const root = path.join(temp,'sample');
  fs.mkdirSync(root);
  t.after(() => fs.rmSync(temp, {recursive: true, force: true}));
  if (content !== undefined) fs.writeFileSync(path.join(root, 'SKILL.md'), content);
  return root;
}

function run(cwd, ...args) {
  const result = spawnSync(process.execPath, [cli, ...args], {cwd, encoding: 'utf8', timeout: 10000});
  if (result.error) throw result.error;
  return result;
}

test('checks the current directory and skips ignored trees and binary resource contents', t => {
  const root = setup(t, '\ufeff' + header + '[note](refs/file.txt)');
  for (const dir of ['.git', 'node_modules', 'refs']) {
    fs.mkdirSync(path.join(root, dir));
    fs.writeFileSync(path.join(root, dir, 'file.txt'), Buffer.of(0xff, 0xc0));
  }
  const result = run(root, '--json');
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.fileCount, 2);
  assert.equal(report.name, 'sample');
  assert.equal(report.links[0].status, 'ok');
  assert.deepEqual(report.issues, []);
});

test('strict mode rejects case warnings and the ordinary mode reports them', t => {
  const root = setup(t, header + '[note](File.txt)');
  fs.writeFileSync(path.join(root, 'file.txt'), '');
  const normal = run(root, root);
  assert.equal(normal.status, 0);
  assert.match(normal.stdout, /SKILL.md:5.*link\.case/);
  const strict = run(root, '--json', root, '--strict');
  assert.equal(strict.status, 1);
  assert.equal(JSON.parse(strict.stdout).issues[0].level, 'warning');
});

test('missing root file is a failed check rather than an input error', t => {
  const result = run(setup(t), '--json');
  assert.equal(result.status, 1);
  assert.equal(JSON.parse(result.stdout).issues[0].code, 'root.missing');
});

test('control characters in a link cannot change terminal output or invalidate JSON', t => {
  const link = 'missing\x1b[31m\u202e.txt';
  const root = setup(t, header + '[missing](' + link + ')');
  const plain = run(root);
  assert.equal(plain.status, 1);
  assert.doesNotMatch(plain.stdout, /[\x1b\u202e]/);
  const json = run(root, '--json');
  assert.doesNotMatch(json.stdout, /[\x1b\u202e]/);
  assert.equal(JSON.parse(json.stdout).links[0].target, link);
});

test('invalid UTF-8 and oversized input fail with exit code 2', t => {
  const root = setup(t, Buffer.of(0xff));
  const invalid = run(root, '--json');
  assert.equal(invalid.status, 2);
  assert.match(JSON.parse(invalid.stdout).error, /UTF-8/);
  fs.writeFileSync(path.join(root, 'SKILL.md'), Buffer.alloc(1024 * 1024 + 1, 32));
  const large = run(root);
  assert.equal(large.status, 2);
  assert.match(large.stderr, /1 MiB/);
});

test('does not follow linked directories, including the supplied root', t => {
  const root = setup(t, header);
  const other = setup(t, header);
  const alias = path.join(root, 'alias');
  try {
    fs.symlinkSync(other, alias, process.platform === 'win32' ? 'junction' : 'dir');
  } catch (error) {
    if (['EPERM', 'EACCES', 'ENOSYS'].includes(error.code)) return t.skip(error.code);
    throw error;
  }
  for (const name of [root, alias]) {
    const result = run(root, name);
    assert.equal(result.status, 2);
    assert.match(result.stderr, /符号链接/);
  }
});

test('reports command line errors, accepts --, and provides offline help', t => {
  const root = setup(t, header);
  for (const args of [['--unknown'], ['a', 'b'], ['missing'], ['SKILL.md']]) {
    const result = run(root, ...args, '--json');
    assert.equal(result.status, 2);
    assert.ok(JSON.parse(result.stdout).error);
  }
  const help = run(root, '--help');
  assert.equal(help.status, 0);
  assert.match(help.stdout, /--strict/);
  fs.mkdirSync(path.join(root, '--json'));
  fs.writeFileSync(path.join(root, '--json', 'SKILL.md'), header);
  const result = run(root, '--', '--json');
  assert.equal(result.status, 0);
  assert.match(result.stdout, /^sample/);
});
