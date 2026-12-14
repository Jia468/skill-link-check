# Contributing

For a broken or incorrectly flagged link, please include a minimal, invented example. A short file list, the relevant Markdown line, the actual status, the expected status, and your operating system are usually enough. Do not include private files, access tokens or customer names.

## Development

Use Node 24. There is no package installation step.

```sh
node --test
node build.cjs
node build.cjs --check
node bin/check.cjs examples/quick-notes --strict
```

- Edit `src/core.js` for the shared parser, `bin/check.cjs` for file collection and CLI behavior, and `src/page.html`, `src/app.css`, or `src/app.js` for the interface.
- Include a focused test for behavior changes. Preserve line numbers and avoid reading referenced files. Keep user-supplied text out of HTML and shell commands.
- Commit the rebuilt `index.html` alongside source changes. The build includes the sample manifest and a hash of the embedded script.
- For UI changes, open the built file offline. Check the three demo findings, jump to a line, switch to the corrected version, import `examples/quick-notes`, then export and inspect the JSON. Confirm nothing was written into the selected folder.
- Treat a passing package check as a narrow result. Review changes to scripts, instructions and dependencies separately.

欢迎提交中文问题报告。请使用虚构的小样本说明操作系统、触发问题的 Markdown 行、目录结构和预期结果。
