# Changelog

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [SemVer](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-12-16

### Added

- `openkodo.jsonc`: OpenKodo as an OpenCode custom provider, with its chat models generated from OpenKodo's public catalog. Each entry carries the context limit, the maximum output, list prices and reasoning effort.
- `scripts/install.mjs`: adds, refreshes or removes the block in the global OpenCode config while keeping every other setting, comment and line break. Supports `--dry-run`, `--uninstall` and `--config`, and writes a backup before it changes a file.
- `scripts/gen-models.mjs`: rebuilds `openkodo.jsonc` and the model table in the README from the catalog. `--check` reports when the committed files are out of date.
- `scripts/validate.mjs`: validates `openkodo.jsonc` against OpenCode's published schema and scans the repo for anything that looks like an API key.
- npm 12 support: the install command passes `--allow-git=all`, because npm 12 no longer fetches packages from git repositories by default, and the installer accepts the `--` separator that older npm versions pass through.
- CI on Linux, macOS and Windows, and a GitHub Release with `openkodo.jsonc` and its SHA-256 sum for every `v*` tag.