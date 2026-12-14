const test = require('node:test');
const assert = require('node:assert/strict');
const { check } = require('../src/core.js');

const header = '---\nname: check-list\ndescription: Check a list.\n---\n';
const document = text => check([{ path: 'SKILL.md', text }]);
const scan = (body, paths = []) => check([
  { path: 'SKILL.md', text: header + body },
  ...paths.map(path => ({ path }))
]);
const codes = result => result.issues.map(issue => issue.code);
const statuses = result => result.links.map(link => link.status);

test('reports folder mismatch only when a folder name is supplied', () => {
  const input = [{path:'SKILL.md',text:header}];
  assert.deepEqual(codes(check(input, 'check-list')), []);
  assert.deepEqual(codes(check(input, 'different')), ['name.folder']);
  assert.equal(check(input, 'different').issues[0].line, 2);
});

test('requires a readable root SKILL.md with exact case', () => {
  for (const files of [[], [{ path: 'skill.md' }], [{ path: 'other/SKILL.md' }]]) {
    const result = check(files);
    assert.deepEqual(codes(result), ['root.missing']);
    assert.equal(result.issues[0].line, 0);
    assert.equal(result.fileCount, files.length);
  }
  assert.deepEqual(codes(check([{ path: 'SKILL.md' }])), ['root.unreadable']);
});

test('only opens the main document and does not mutate the input', () => {
  const files = Object.freeze([
    Object.freeze({ path: './SKILL.md', text: header + '[guide](refs/help.md)' }),
    Object.freeze({ path: 'refs\\help.md', get text() { throw Error('Unexpected read'); } })
  ]);
  const report = check(files);
  assert.equal(report.name, 'check-list');
  assert.equal(report.description, 'Check a list.');
  assert.equal(report.fileCount, 2);
  assert.deepEqual(report.issues, []);
  assert.deepEqual(report.links, [
    { line: 5, target: 'refs/help.md', status: 'ok', resolved: 'refs/help.md' }
  ]);
});

test('recognizes BOM, CRLF, top-level keys, comments and quoted scalars', () => {
  const report = document([
    '\uFEFF---', 'metadata:', '  name: nested', 'name: "my-tool" # comment',
    "description: 'Check John''s #1 list: [example](fake.md)' # hidden", '---', '[x](x)'
  ].join('\r\n'));
  assert.equal(report.name, 'my-tool');
  assert.equal(report.description, "Check John's #1 list: [example](fake.md)");
  assert.deepEqual(codes(report), ['link.missing']);
  assert.equal(report.issues[0].line, 7);
});

test('folds descriptions and preserves newlines in literal blocks', () => {
  for (const style of ['>', '>-', '>+', '|', '|-', '|+']) {
    const report = document('---\ndescription: ' + style + ' # block\n  One\n  Two\nname: abc\n---');
    assert.equal(report.description, style.startsWith('>') ? 'One Two' : 'One\nTwo');
    assert.deepEqual(report.issues, []);
  }
  assert.equal(document('---\nname: abc\ndescription: A long\n  line\n---').description, 'A long line');
});

test('diagnoses missing boundaries, fields and invalid scalars', () => {
  assert.deepEqual(codes(document('')), ['header.missing']);
  assert.deepEqual(codes(document('---\nname: abc')), ['header.unclosed']);
  assert.deepEqual(codes(document('---\nmetadata:\n  name: def\n---')), ['field.missing', 'field.missing']);
  assert.deepEqual(codes(document('---\nname: # comment\ndescription: ""\n---')), ['field.empty', 'field.empty']);
  assert.deepEqual(codes(document('---\nname: a\nname: b\ndescription: "oops\n---')), ['field.duplicate', 'field.format']);
});

test('checks the length and format of names and descriptions', () => {
  for (const name of ['ABC', '-leading', 'trailing-', 'a--b', 'a_b', 'a b', 'x'.repeat(65)]) {
    const report = document(header.replace('check-list', name));
    assert.deepEqual(codes(report), ['name.invalid'], name);
    assert.equal(report.issues[0].line, 2);
  }
  const valid = header.replace('check-list', 'z'.repeat(64)).replace('Check a list.', '🌳'.repeat(1024));
  assert.deepEqual(codes(document(valid)), []);
  assert.deepEqual(codes(document(valid.replace('🌳', '🌳🌳'))), ['description.long']);
});

test('skips fenced examples, code spans, escaped labels and same-page anchors', () => {
  const body = [
    '```md', '[ignore](x)', '````', '  ~~~~', '~~~', '[ignore](y)', '~~~~',
    '`[ignore](one)` ``here ` [ignore](two)`` \\[ignore](three) [skip](#part) [keep](ok)'
  ].join('\n');
  const report = scan(body, ['ok']);
  assert.deepEqual(report.links, [{ line: 12, target: 'ok', status: 'ok', resolved: 'ok' }]);
  assert.deepEqual(report.issues, []);
});

test('normalizes slash paths, dot segments, encoded paths, queries and fragments', () => {
  const report = scan([
    '[x](./refs/../refs/%E4%B8%AD%20A%23B.md?v=3#intro)',
    '![x](<refs/中 A%23B.md> "view")',
    '[x](refs\\guide.md#fmt)',
    '[x](refs/) [y](refs) [z](./) [k](?raw=1)',
    '[x](refs/guide.md/)'
  ].join('\n'), ['refs/中 A#B.md', 'refs/guide.md']);
  assert.deepEqual(report.links.map(link => link.resolved), [
    'refs/中 A#B.md', 'refs/中 A#B.md', 'refs/guide.md', 'refs/', 'refs/', './', 'SKILL.md', 'refs/guide.md/'
  ]);
  assert.deepEqual(codes(report), ['link.missing']);
  assert.equal(report.issues[0].line, 9);
});

test('handles inline link titles, images, escaped parentheses and nested labels', () => {
  const report = scan([
    '[nested [label]](assets/foo(1).svg "Figure 1")',
    "![img](assets/foo\\(1\\).svg 'Figure 2')",
    '[![img](assets/foo(1).svg)](doc.md (text))'
  ].join('\n'), ['assets/foo(1).svg', 'doc.md']);
  assert.deepEqual(statuses(report), ['ok', 'ok', 'ok', 'ok']);
  assert.deepEqual(report.issues, []);
});

test('lists external destinations without requesting them', () => {
  const report = scan('[a](https://example.org/a?q=v#x) [b](//example.org/b) [c](mailto:hello@example.org)');
  assert.deepEqual(statuses(report), ['external', 'external', 'external']);
  assert.deepEqual(report.issues, []);
});

test('reports each absolute or escaping path, including encoded paths', () => {
  const targets = ['../x', '%2E%2E%2fx', '/x', 'dir/../../x', 'C:\\x', 'file:///tmp/x', '\\\\host\\x', '~/x'];
  const report = scan(targets.map(t => '[x](' + t + ')').join('\n'), ['x']);
  assert.deepEqual(statuses(report), targets.map(() => 'outside'));
  assert.deepEqual(report.issues.map(i => i.path), targets);
  report.issues.forEach((issue, i) => {
    assert.equal(issue.level, 'error');
    assert.equal(issue.line, 5 + i);
  });
});

test('suggests the actual path on case mismatch and avoids guessing on collisions', () => {
  const report = scan('[a](GUIDE.md) [b](foo) [c](FOO) [d](missing) [e](bad%ZZ) [f]()',
    ['Guide.md', 'foo', 'Foo']);
  assert.deepEqual(statuses(report), ['case', 'ok', 'ambiguous', 'missing', 'ambiguous', 'ambiguous']);
  assert.equal(report.links[0].resolved, 'Guide.md');
  assert.deepEqual(report.issues.map(issue => issue.level), ['warning', 'warning', 'error', 'warning', 'warning']);
  assert.deepEqual(report.issues.map(issue => issue.path), ['GUIDE.md', 'FOO', 'missing', 'bad%ZZ', '']);
});

test('recovers on the next line after a long malformed link or unmatched backticks', () => {
  const body = '[]('.repeat(25000) + '\n`open code\n[valid](info.md)';
  const report = scan(body, ['info.md']);
  assert.deepEqual(report.links, [{ line: 7, target: 'info.md', status: 'ok', resolved: 'info.md' }]);
});
