# Security

The checker treats skill text and file names as data. It must keep external links inert, avoid running scripts, and read only the root SKILL.md and the selected file inventory. The CLI is intended for a stable directory, without concurrent edits. A browser file picker can expose a different set of files from a command-line scan.

A passing check cannot certify instructions, scripts, credential handling, or the safety of installing a skill. Review those separately before granting any agent access to files, tools or services. Keep reports local until you have removed sensitive links, file names and descriptions.

For a sensitive issue, use GitHub's private vulnerability reporting option if available. Otherwise open an issue asking for a private reporting channel without sharing private data, exploit details, or the package itself. Include the affected version and interface. Use synthetic data for reproductions.
