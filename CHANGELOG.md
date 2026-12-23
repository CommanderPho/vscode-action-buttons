### 0.2.6

* Fixed VS Code command buttons so a string `args` value is passed as one argument instead of being spread character-by-character. `"args": "Launch TrayGroup"` now runs that task; the array form `"args": ["Launch TrayGroup"]` still works. A single object `args` value is also passed as one argument.

### 0.2.4

* Added opt-in `actionButtons.overflowMaxVisible`. When set, the first N action buttons/groups stay on the status bar and the rest move into a More overflow menu. Reload is not counted. Hidden group commands are flattened in the More QuickPick.

### 0.2.1

* `groupFolderCommands` now defaults to `true` and also scans top-level `*.code-workspace` files inside each workspace folder (skipping the currently open workspace file and parsing JSONC comments/trailing commas).
* Passed `null` resource scope when reading root `actionButtons` configuration to avoid the VS Code resource-scope warning.

### 0.2.0

Added `groupFolderCommands` setting for multi-root workspaces. When enabled, folder-scoped `actionButtons.commands` from each root's `.vscode/settings.json` appear as a status-bar group; clicking the group opens a QuickPick to run one command. `actionButtons` is now resource-scoped so folder settings apply.

### 0.1.1

Added `timeoutAfterCreate` option. Added logo.

### 0.1.0

Initial version