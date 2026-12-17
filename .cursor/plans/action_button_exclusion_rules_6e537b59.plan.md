---
name: Action button exclusion rules
overview: Add an `actionButtons.exclude` array of rule objects (AND within a rule, OR across rules) using lightweight zero-dependency glob matching to hide matching buttons and groups across all sources (configured commands, npm scripts, and discovered folder/workspace items).
todos:
  - id: types
    content: Add ExcludeRule and ExcludeTarget interfaces in src/types.ts
    status: completed
  - id: matcher
    content: Implement zero-dependency glob-based createExcludeMatcher in src/exclude.ts
    status: completed
  - id: init
    content: Track source paths (including in readFolderWorkspaceFiles) and apply exclusion filtering in src/init.ts
    status: completed
  - id: schema
    content: Add actionButtons.exclude default and JSON schema in package.json
    status: completed
  - id: docs
    content: Document actionButtons.exclude in README.md
    status: completed
  - id: tests
    content: Add pure Mocha unit tests in src/test/exclude.test.ts
    status: completed
  - id: verify
    content: Run npm run compile, npm run lint, and npx mocha out/test/exclude.test.js
    status: completed
isProject: false
---

# Action Button Exclusion Rules

## Summary

Add workspace-configurable `actionButtons.exclude` rules so users can hide matching action buttons and groups across all sources (top-level `commands`, `loadNpmCommands`, and discovered folder `.vscode/settings.json` / `*.code-workspace` items).

Example configuration:

```json
"actionButtons": {
  "exclude": [
    { "name": "debug* Build" },
    { "path": "super_cool_repo/" },
    { "name": "Deploy*", "path": "legacy_app/" }
  ]
}
```

- Each entry in `exclude` is an **AND** rule across its specified fields (`name`, `group`, `command`, `path`); an item is excluded if it matches **any** rule (**OR**).
- Rules without at least one non-empty match field are ignored so an empty `{}` never hides everything.
- The reload button is never excluded (it remains controlled by `reloadButton: null`).
- Read `exclude` once from `vscode.workspace.getConfiguration('actionButtons', null)` so workspace-level rules govern the whole workspace without being overridden by an individual subfolder's `.vscode/settings.json`.

## Changes

- **Types** — [src/types.ts](f:\pho\repos\VSCode Extensions\vscode-action-buttons-1\src\types.ts)
  - Add `ExcludeRule` with optional `name`, `group`, `command`, `path` (`string`) and `caseSensitive` (`boolean`).
  - Add `ExcludeTarget` with optional `name`, `command`, `groups` (`string[]`), and `sourcePaths` (`string[]`).

- **Zero-dependency matcher** — [src/exclude.ts](f:\pho\repos\VSCode Extensions\vscode-action-buttons-1\src\exclude.ts) (new, no `vscode` import)
  - Export `createExcludeMatcher(rules: ExcludeRule[] | undefined, isWindows?: boolean): (target: ExcludeTarget) => boolean` (defaulting `isWindows` to `process.platform === 'win32'`).
  - Return `() => false` when no valid rules exist.
  - **Text globs** (`name`, `group`, `command`): support `*` (any characters) and `?` (single character), escaping all other regex metacharacters and anchoring `^...$`. Default to case-insensitive unless `caseSensitive` is `true`.
  - **Path globs** (`path`): normalize backslashes to `/` and strip leading `./`. Treat a trailing `/` (e.g. `super_cool_repo/`) as `/**` so it matches the folder and everything beneath it. Support `**` (zero or more path segments, including `**/` and `/**`), `*` (non-`/`), and `?` (single non-`/`). For relative patterns (not starting with `/` or a drive letter like `c:/`), allow matching either from the start or after a `/` boundary (`(^|/)...$`) so `super_cool_repo/` matches both workspace-relative and absolute paths containing `super_cool_repo/...` without matching `my_super_cool_repo/...`. Default to case-insensitive on Windows and case-sensitive elsewhere unless `caseSensitive` is explicitly set.
  - If a rule specifies a field that is absent/empty on `target` (e.g. a `name` rule checked against a group header, or a `path` rule checked against a global user command with no `sourcePaths`), that rule does not match.

- **Filtering and source-path tracking** — [src/init.ts](f:\pho\repos\VSCode Extensions\vscode-action-buttons-1\src\init.ts)
  - Build `isExcluded = createExcludeMatcher(config.get<ExcludeRule[]>('exclude'))` during `init`.
  - Compute `activeWorkspaceDir` (when `vscode.workspace.workspaceFile?.scheme === 'file'`) and collect `sourcePaths` per source:
    - **Top-level `commands`**: when `config.inspect('commands')?.workspaceValue` is defined, use the active `.code-workspace` path/basename (or in a single-folder workspace, the folder name, path, and `.vscode/settings.json`). When sourced only from global user settings, pass `sourcePaths: []`.
    - **`loadNpmCommands`**: use `workspace.rootPath` and `<rootPath>/package.json` (plus relative path from `activeWorkspaceDir` if applicable).
    - **Folder `.vscode/settings.json`**: include `folder.name`, `folder.uri.fsPath`, `<folder>/.vscode/settings.json`, and workspace-relative paths when `activeWorkspaceDir` is set.
    - **Folder `*.code-workspace`**: update `readFolderWorkspaceFiles` to return `entries: Array<{ entry: CommandEntry; sourcePath: string }>` (preserving each file's `fullPath`) instead of discarding it, and include `fullPath`, `fileName`, and its workspace-relative path alongside the folder paths.
  - Apply `isExcluded` consistently:
    - For standalone commands, skip if `isExcluded({ name: cmd.name, command: cmd.command, sourcePaths })`.
    - For top-level custom groups, skip the whole group if `isExcluded({ groups: [entry.group], sourcePaths })`; otherwise filter `entry.children` with `{ name: child.name, command: child.command, groups: [entry.group], sourcePaths }`. Groups with no remaining children are already omitted.
    - In `registerFolderGroups`, pass `isExcluded` and skip a folder early if `isExcluded({ groups: [folder.name], sourcePaths: folderBasePaths })`. For each entry in the folder, check custom-group headers with `groups: [folder.name, entry.group]` and check individual commands before deduplication (`seen`) with `groups: groupLabel ? [folder.name, groupLabel] : [folder.name]` and the item's `sourcePaths`. Folders with no remaining items are already omitted.

- **Configuration schema** — [package.json](f:\pho\repos\VSCode Extensions\vscode-action-buttons-1\package.json)
  - Add `"exclude": []` to `actionButtons.default`.
  - Add `actionButtons.properties.exclude` as an array of rule objects (`additionalProperties: false`, `anyOf` requiring at least one of `name`, `group`, `command`, `path`) documenting `name`, `group`, `command`, `path`, and `caseSensitive`.

- **Documentation** — [README.md](f:\pho\repos\VSCode Extensions\vscode-action-buttons-1\README.md)
  - Document `exclude` under **Config Options** with a short example covering name globs, trailing-slash folder/subfolder paths, combined AND rules, `caseSensitive`, and empty-group omission.

- **Unit tests** — [src/test/exclude.test.ts](f:\pho\repos\VSCode Extensions\vscode-action-buttons-1\src\test\exclude.test.ts) (new)
  - Add focused Mocha tests covering `name`/`group`/`command` globs, regex metacharacter escaping, `path` globs (`*`, `**`, trailing `/`, Windows backslashes, segment boundary safety), combined AND rules, OR across rules, empty rules, missing target fields (e.g. group headers vs. child rules, global commands vs. path rules), and `caseSensitive` overrides.

## Verification

- Run `npm run compile` and `npm run lint`.
- Run `npx mocha out/test/exclude.test.js` to verify the matcher unit tests pass against the compiled output.
