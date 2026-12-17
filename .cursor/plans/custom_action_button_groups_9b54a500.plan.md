---
name: Custom action button groups
overview: Support user-defined custom button groups (`{ group, children, color?, tooltip? }`) directly inside `actionButtons.commands`, reusing the extension's existing status-bar group UI (button with `$(chevron-up)`, clickable Markdown hover tooltip, and QuickPick on click).
todos:
  - id: types
    content: Add CommandGroupOpts, CommandEntry, and isCommandGroup in src/types.ts
    status: completed
  - id: init
    content: Extract registerGroupButton helper and support custom groups in init and registerFolderGroups in src/init.ts
    status: completed
  - id: schema
    content: Update actionButtons.commands JSON schema with oneOf for command vs group objects in package.json
    status: completed
  - id: docs
    content: Document custom groups in README.md
    status: completed
  - id: verify
    content: Run npm run compile and npm run lint to verify
    status: completed
isProject: false
---

# Custom Action Button Groups

## Summary

Add support for custom groups inside `actionButtons.commands` matching the requested syntax:

```json
{
  "group": "Notebooks",
  "color": "orange",
  "tooltip": "Notebook utilities",
  "children": [
    {
      "name": "Toggle Cell Output Scrolling",
      "color": "orange",
      "useVsCodeApi": true,
      "command": "notebook.cell.toggleOutputScrolling"
    }
  ]
}
```

Each custom group will render in-place (preserving order alongside standalone buttons) using the same status-bar group UX already implemented for multi-root folder groups in [src/init.ts](f:\pho\repos\VSCode Extensions\vscode-action-buttons-1\src\init.ts): a `<group> $(chevron-up)` status-bar button, a trusted `MarkdownString` hover tooltip with clickable links to each child command, and a QuickPick on click. `color` and `tooltip` on the group object are optional.

> Note: VS Code status-bar `MarkdownString` tooltips and `QuickPickItem` entries do not support arbitrary per-item text colors, so child `color` values remain valid in config (useful for standalone buttons) but are not rendered inside the group's tooltip or QuickPick.

## Changes

- **Types** — [src/types.ts](f:\pho\repos\VSCode Extensions\vscode-action-buttons-1\src\types.ts)
  - Add `CommandGroupOpts` (`group: string`, `children: CommandOpts[]`, `color?: string`, `tooltip?: string`).
  - Add `CommandEntry = CommandOpts | CommandGroupOpts` and a `isCommandGroup` type guard checking `typeof entry.group === 'string' && Array.isArray(entry.children)`.

- **Shared group registration & init wiring** — [src/init.ts](f:\pho\repos\VSCode Extensions\vscode-action-buttons-1\src\init.ts)
  - Extract a reusable `registerGroupButton` helper from `registerFolderGroups` that registers per-item commands (`${idPrefix}.${idx}`), builds the trusted `MarkdownString` tooltip with clickable command links, registers the QuickPick command (`${idPrefix}`), and calls `loadButton`.
  - Accept optional `groupLabel` on each group item (displayed in QuickPick `detail` and tooltip if present) without mutating `cmd.name`, so terminal naming in `executeAction` stays unchanged.
  - Update `init` to read `commands` as `CommandEntry[]`. When iterating in order:
    - For `isCommandGroup(entry)`, filter `entry.children` to valid commands (`name` and `command` present); if non-empty, call `registerGroupButton` with `idPrefix = extension.actionButtons.customGroup.${groupIndex}`, `color = entry.color || defaultColor`, and `tooltip = entry.tooltip` (defaulting the header/placeholder to `Actions for ${entry.group}`). Using `groupIndex` avoids command ID collisions for duplicate group names and avoids colliding with folder groups (`extension.actionButtons.group.*`).
    - For single commands, keep the existing registration behavior.
  - Update `registerFolderGroups` and `readFolderWorkspaceFiles` to accept `CommandEntry[]` and flatten any custom group's valid `children` into the folder's group (preserving deduplication and attaching `groupLabel = entry.group`) instead of silently dropping group entries.

- **Configuration schema** — [package.json](f:\pho\repos\VSCode Extensions\vscode-action-buttons-1\package.json)
  - Update `contributes.configuration.properties.actionButtons.properties.commands.items` to use `oneOf` matching either the existing single-command object schema or a group object schema (`required: ["group", "children"]`, `additionalProperties: false`, optional `color` and `tooltip`, `children` typed as an array of the single-command schema).
  - Keep both schemas inline inside `oneOf` to stay compatible with `engines.vscode` `^1.63.0` and avoid JSON Schema `$ref` quirks in `package.json` configuration contributions.

- **Documentation** — [README.md](f:\pho\repos\VSCode Extensions\vscode-action-buttons-1\README.md)
  - Briefly document the custom group syntax and its optional `color` / `tooltip` properties (plus single-level nesting and QuickPick/tooltip behavior) under **Config Options** / **Command Options** with a short example.

## Verification

- Run `npm run compile` and `npm run lint` to verify TypeScript strict-mode compilation and ESLint compliance.
