# Skill Link Check

**Catch missing files in an Agent Skill before you publish it.** The browser app and Node.js CLI share a small offline checker. The interface and diagnostics are in Chinese. [中文使用指南](#中文使用指南)

A link to `references/Guide.md` can work on one computer and fail on another if the packaged file is `references/guide.md`. This tool compares inline Markdown destinations in the root `SKILL.md` with the file list in one skill folder and reports the line and actual spelling.

## Try it offline

1. [Download the source ZIP](https://github.com/Jia468/skill-link-check/archive/refs/heads/main.zip), extract it, and open **index.html** in desktop Chrome or Edge. Only that HTML file is needed to run the browser app.
2. The built-in exercise deliberately contains two errors and one warning. Click any finding to select its source line. Click **查看修正示例** to see a passing version.
3. Click **选择 Skill 文件夹** and choose the directory containing one `SKILL.md`. Edit the temporary copy and download the revised Markdown or a JSON report. Reselect the folder after changing files on disk.

No installation, sign-in, API key, or network access is needed for checks. The page reads only the root document and file names. The original document stays untouched. Reports can contain sensitive paths, URLs and descriptions. Check them before sharing.

## Command line

With a current Node.js runtime (tested with Node 24), from the repository root run

```sh
node bin/check.cjs examples/quick-notes --strict
node bin/check.cjs examples/quick-notes --json
```

The packaged example contains five files, four local links, and one external link. The browser exercise changes three paths in memory. For a local CI check, run the first command with the path to a single skill from a trusted copy of this checker.

| Exit | Meaning |
| --- | --- |
| 0 | Checks passed. Warnings are allowed by default. |
| 1 | Errors were found, or warnings were found with `--strict`. |
| 2 | Invalid arguments, unreadable input, unsupported symbolic link or size limit. |

`--json` writes one object with `name`, `description`, `fileCount`, `links` and `issues`, or an `error` for exit 2. Link statuses include `ok`, `case`, `missing`, `outside`, `ambiguous` and `external`.

## Scope and limits

- Checks common forms of the required `name` and `description` fields from the [Agent Skills specification](https://agentskills.io/specification). Warns when the folder name differs. Only a subset of YAML is supported.
- Checks single-line inline links and images. Skips common fenced and inline code, same-page anchors and external link validation. It does not follow references, read scripts, execute instructions, or validate the contents of linked files.
- Reference-style links, raw path mentions, HTML, empty directories and complex Markdown can be missed. Other URI schemes are listed as external. A passing result says nothing about whether an agent should trust a skill.
- Limit of 5,000 files and a UTF-8 root document up to 1 MiB. Both interfaces ignore `.git` and `node_modules`. The CLI rejects symbolic links encountered in the selected tree. The browser only sees the entries its directory picker returns. Check a stable, isolated copy of an unfamiliar package.
- The browser saves edited copies as UTF-8 with LF line endings. Editing the temporary document does not change the directory listing.

## 中文使用指南

将 [项目压缩包](https://github.com/Jia468/skill-link-check/archive/refs/heads/main.zip) 解压，双击 **index.html**。初次打开会看到一份故意写错三处路径的练习。点击问题定位行号，点击“查看修正示例”查看正确版本。

检查自己的 Skill 时，选择**直接包含 SKILL.md 的单个文件夹**。浏览器可能显示“上传”提示，本工具只在本地读取根文档与文件清单。点击文件名可复制相对路径。改好后下载副本，核对后再自行替换原文。修改或补充磁盘中的文件后需要重新选取目录。

命令行和网页共用检查逻辑，适合在打包前排查漏文件、大小写、目录外路径和常见元数据错误。工具不会打开外部链接或执行脚本，也无法鉴别恶意指令。分享 JSON 前请检查路径、描述和链接中是否含有敏感信息。

## Contribute

Read [CONTRIBUTING.md](CONTRIBUTING.md) for build instructions and a minimal bug report. For sensitive reports see [SECURITY.md](SECURITY.md). [MIT license](LICENSE).
