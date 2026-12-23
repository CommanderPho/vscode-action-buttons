import { buildConfigFromPackageJson } from './packageJson';
import { normalizeCommandArgs } from './commandArgs';
import { createExcludeMatcher } from './exclude';
import { normalizeOverflowMaxVisible, splitOverflowItems } from './overflow';
import * as vscode from 'vscode';
import { ButtonOpts, CollectedBarItem, CommandEntry, CommandOpts, ExcludeRule, ExcludeTarget, OverflowAction, Vars, isCommandGroup } from './types';
import * as fs from 'fs';
import * as path from 'path';

const registerCommand = vscode.commands.registerCommand;

const disposables: vscode.Disposable[] = [];

const terminals: { [name: string]: vscode.Terminal } = {};

const init = async (context: vscode.ExtensionContext) => {
	disposables.forEach(btn => btn.dispose());
	Object.keys(terminals).forEach(key => delete terminals[key]);

	const config = vscode.workspace.getConfiguration('actionButtons', null);
	const defaultColor = config.get<string>('defaultColor') || 'white';
	const reloadButton = config.get<string>('reloadButton');
	const loadNpmCommands = config.get<boolean>('loadNpmCommands') !== false;
	const groupFolderCommands = config.get<boolean>('groupFolderCommands') !== false;
	const cmds = config.get<CommandEntry[]>('commands');
	const customVars = config.get<Vars>('customVars') || {};
	const excludeRules = config.get<ExcludeRule[]>('exclude') || [];
	const overflowMaxVisible = normalizeOverflowMaxVisible(config.get('overflowMaxVisible'));
	const isExcluded = createExcludeMatcher(excludeRules);
	const commands: Array<{ entry: CommandEntry; sourcePaths: string[] }> = [];
	const barItems: CollectedBarItem[] = [];

	const activeWorkspaceFile =
		vscode.workspace.workspaceFile && vscode.workspace.workspaceFile.scheme === 'file'
			? vscode.workspace.workspaceFile.fsPath
			: undefined;
	const activeWorkspaceDir = activeWorkspaceFile ? path.dirname(activeWorkspaceFile) : undefined;

	if (reloadButton !== null) {
		loadButton({
			command: 'extension.refreshButtons',
			name: reloadButton || '↻',
			tooltip: 'Refreshes the action buttons',
			color: defaultColor
		});
	}
	else {
		const onCfgChange: vscode.Disposable = vscode.workspace.onDidChangeConfiguration(e => {
			if (e.affectsConfiguration('actionButtons')) {
				vscode.commands.executeCommand('extension.refreshButtons');
			}
		});
		context.subscriptions.push(onCfgChange);
		disposables.push(onCfgChange);
	}

	if (cmds && cmds.length) {
		const inspectedCmds = config.inspect<CommandEntry[]>('commands');
		let topLevelSourcePaths: string[] = [];
		if (inspectedCmds?.workspaceValue !== undefined) {
			if (activeWorkspaceFile) {
				topLevelSourcePaths = collectSourcePaths(
					[activeWorkspaceFile, path.basename(activeWorkspaceFile)],
					activeWorkspaceDir
				);
			} else {
				const singleFolder = vscode.workspace.workspaceFolders?.[0];
				if (singleFolder && singleFolder.uri.scheme === 'file') {
					topLevelSourcePaths = collectSourcePaths([
						singleFolder.name,
						singleFolder.uri.fsPath,
						path.join(singleFolder.uri.fsPath, '.vscode', 'settings.json')
					]);
				}
			}
		}
		cmds.forEach(entry => commands.push({ entry, sourcePaths: topLevelSourcePaths }));
	}

	if (loadNpmCommands !== false) {
		const rootPath = vscode.workspace.rootPath;
		const npmSourcePaths = rootPath
			? collectSourcePaths([rootPath, path.join(rootPath, 'package.json')], activeWorkspaceDir)
			: [];
		const npmCmds = await buildConfigFromPackageJson(defaultColor);
		npmCmds.forEach(entry => commands.push({ entry, sourcePaths: npmSourcePaths }));
	}

	let registeredCount = 0;
	let customGroupIndex = 0;
	if (commands.length) {
		commands.forEach(({ entry, sourcePaths }) => {
			if (isCommandGroup(entry)) {
				if (isExcluded({ groups: [entry.group], sourcePaths })) {
					return;
				}
				const validChildren = entry.children.filter(child =>
					child &&
					child.name &&
					child.command &&
					!isExcluded({
						name: child.name,
						command: child.command,
						groups: [entry.group],
						sourcePaths
					})
				);
				if (!validChildren.length) {
					return;
				}
				const header = entry.tooltip || `Actions for ${entry.group}`;
				barItems.push(registerGroupButton({
					context,
					idPrefix: `extension.actionButtons.customGroup.${customGroupIndex}`,
					title: entry.group,
					header,
					placeHolder: header,
					items: validChildren.map(cmd => ({ cmd })),
					color: entry.color || defaultColor,
					customVars
				}));
				customGroupIndex += 1;
				registeredCount += 1;
				return;
			}

			const cmd = entry;
			if (!cmd || !cmd.name) {
				return;
			}
			if (isExcluded({ name: cmd.name, command: cmd.command, sourcePaths })) {
				return;
			}
			const vsCommand = `extension.${cmd.name.replace(' ', '')}`;

			const disposable = registerCommand(vsCommand, async () => {
				await executeAction(cmd, customVars);
			});

			context.subscriptions.push(disposable);
			disposables.push(disposable);

			barItems.push({
				button: {
					command: vsCommand,
					name: cmd.name,
					tooltip: cmd.tooltip || cmd.command,
					color: cmd.color || defaultColor,
				},
				overflowActions: [{
					label: cmd.name,
					description: cmd.tooltip || cmd.command,
					command: vsCommand
				}]
			});
			registeredCount += 1;
		});
	}

	let folderGroupCount = 0;
	if (groupFolderCommands) {
		const folderItems = registerFolderGroups(context, defaultColor, isExcluded, activeWorkspaceFile, activeWorkspaceDir);
		barItems.push(...folderItems);
		folderGroupCount = folderItems.length;
	}

	const { visible, overflow } = splitOverflowItems(barItems, overflowMaxVisible);
	visible.forEach(item => loadButton(item.button));
	if (overflow.length) {
		registerOverflowMenu(context, overflow, defaultColor);
	}

	if (registeredCount === 0 && folderGroupCount === 0) {
		vscode.window.setStatusBarMessage(
			'VSCode Action Buttons: There are no commands to run.',
			4000
		);
	}
};

interface GroupItem {
	cmd: CommandOpts;
	groupLabel?: string;
}

interface GroupButtonOpts {
	context: vscode.ExtensionContext;
	idPrefix: string;
	title: string;
	header: string;
	placeHolder: string;
	items: GroupItem[];
	color: string;
	customVars: Vars;
	folder?: vscode.WorkspaceFolder;
}

function overflowDetail(title: string, groupLabel: string | undefined, folder?: vscode.WorkspaceFolder): string {
	if (folder) {
		return groupLabel ? `${title} / ${groupLabel}` : title;
	}
	return title;
}

function registerGroupButton({
	context,
	idPrefix,
	title,
	header,
	placeHolder,
	items,
	color,
	customVars,
	folder
}: GroupButtonOpts): CollectedBarItem {
	const overflowActions: OverflowAction[] = [];
	const enabledCommands: string[] = [];
	const tooltip = new vscode.MarkdownString(undefined, true);
	tooltip.appendMarkdown(`**${escapeMarkdown(header)}**\n\n`);

	items.forEach((item, cmdIndex) => {
		const { cmd, groupLabel } = item;
		const itemCommand = `${idPrefix}.${cmdIndex}`;
		enabledCommands.push(itemCommand);

		const itemDisposable = registerCommand(itemCommand, async () => {
			await executeAction(cmd, customVars, folder);
		});
		context.subscriptions.push(itemDisposable);
		disposables.push(itemDisposable);

		const label = escapeMarkdown(cmd.name);
		const desc = cmd.tooltip || cmd.command;
		tooltip.appendMarkdown(`- [${label}](command:${itemCommand})`);
		if (groupLabel) {
			tooltip.appendMarkdown(` _(${escapeMarkdown(groupLabel)})_`);
		}
		if (desc) {
			tooltip.appendMarkdown(` — ${escapeMarkdown(desc)}`);
		}
		tooltip.appendMarkdown('\n');

		overflowActions.push({
			label: cmd.name,
			description: desc,
			detail: overflowDetail(title, groupLabel, folder),
			command: itemCommand
		});
	});

	tooltip.appendMarkdown('\n_Click button to open QuickPick_');
	tooltip.isTrusted = { enabledCommands };

	const disposable = registerCommand(idPrefix, async () => {
		const picked = await vscode.window.showQuickPick(
			items.map(item => ({
				label: item.cmd.name,
				description: item.cmd.tooltip || item.cmd.command,
				detail: item.groupLabel,
				cmd: item.cmd
			})),
			{
				placeHolder,
				matchOnDescription: true,
				matchOnDetail: true
			}
		);

		if (picked) {
			await executeAction(picked.cmd, customVars, folder);
		}
	});

	context.subscriptions.push(disposable);
	disposables.push(disposable);

	return {
		button: {
			command: idPrefix,
			name: `${title} $(chevron-up)`,
			tooltip,
			color,
		},
		overflowActions
	};
}

function registerOverflowMenu(
	context: vscode.ExtensionContext,
	overflowItems: CollectedBarItem[],
	defaultColor: string
) {
	const actions = overflowItems.reduce<OverflowAction[]>(
		(all, item) => all.concat(item.overflowActions),
		[]
	);
	const commandId = 'extension.actionButtons.overflow';
	const enabledCommands = actions.map(action => action.command);
	const tooltip = new vscode.MarkdownString(undefined, true);
	tooltip.appendMarkdown('**More action buttons**\n\n');

	actions.forEach(action => {
		tooltip.appendMarkdown(`- [${escapeMarkdown(action.label)}](command:${action.command})`);
		if (action.detail) {
			tooltip.appendMarkdown(` _(${escapeMarkdown(action.detail)})_`);
		}
		if (action.description) {
			tooltip.appendMarkdown(` — ${escapeMarkdown(action.description)}`);
		}
		tooltip.appendMarkdown('\n');
	});

	tooltip.appendMarkdown('\n_Click button to open QuickPick_');
	tooltip.isTrusted = { enabledCommands };

	const disposable = registerCommand(commandId, async () => {
		const picked = await vscode.window.showQuickPick(
			actions.map(action => ({
				label: action.label,
				description: action.description,
				detail: action.detail,
				command: action.command
			})),
			{
				placeHolder: 'More action buttons',
				matchOnDescription: true,
				matchOnDetail: true
			}
		);

		if (picked) {
			await vscode.commands.executeCommand(picked.command);
		}
	});

	context.subscriptions.push(disposable);
	disposables.push(disposable);

	loadButton({
		command: commandId,
		name: '$(ellipsis)',
		tooltip,
		color: defaultColor
	});
}

function registerFolderGroups(
	context: vscode.ExtensionContext,
	defaultColor: string,
	isExcluded: (target: ExcludeTarget) => boolean,
	activeWorkspaceFile: string | undefined,
	activeWorkspaceDir: string | undefined
): CollectedBarItem[] {
	const folders = vscode.workspace.workspaceFolders || [];
	if (folders.length <= 1 && !vscode.workspace.workspaceFile) {
		return [];
	}

	const activeWorkspacePath = activeWorkspaceFile ? normalizeFsPath(activeWorkspaceFile) : undefined;

	const collected: CollectedBarItem[] = [];

	folders.forEach((folder, folderIndex) => {
		const isFileFolder = folder.uri.scheme === 'file';
		const folderBasePaths = collectSourcePaths(
			isFileFolder ? [folder.name, folder.uri.fsPath] : [folder.name],
			activeWorkspaceDir
		);
		if (isExcluded({ groups: [folder.name], sourcePaths: folderBasePaths })) {
			return;
		}

		const folderConfig = vscode.workspace.getConfiguration('actionButtons', folder.uri);
		const inspected = folderConfig.inspect<CommandEntry[]>('commands');
		const wsFileData = isFileFolder
			? readFolderWorkspaceFiles(folder.uri.fsPath, activeWorkspacePath)
			: { entries: [], customVars: {} };

		const settingsSourcePaths = isFileFolder
			? collectSourcePaths(
				[...folderBasePaths, path.join(folder.uri.fsPath, '.vscode', 'settings.json')],
				activeWorkspaceDir
			)
			: folderBasePaths;

		const seen = new Set<string>();
		const folderItems: GroupItem[] = [];
		const addCommand = (cmd: CommandOpts, sourcePaths: string[], groupLabel?: string) => {
			if (!cmd || !cmd.name || !cmd.command) {
				return;
			}
			const groups = groupLabel ? [folder.name, groupLabel] : [folder.name];
			if (isExcluded({ name: cmd.name, command: cmd.command, groups, sourcePaths })) {
				return;
			}
			const key = `${cmd.name}\0${cmd.command}`;
			if (!seen.has(key)) {
				seen.add(key);
				folderItems.push({ cmd, groupLabel });
			}
		};
		const addEntry = (entry: CommandEntry, sourcePaths: string[]) => {
			if (isCommandGroup(entry)) {
				if (isExcluded({ groups: [folder.name, entry.group], sourcePaths })) {
					return;
				}
				entry.children.forEach(child => addCommand(child, sourcePaths, entry.group));
			} else {
				addCommand(entry, sourcePaths);
			}
		};

		(inspected?.workspaceFolderValue || []).forEach(entry => addEntry(entry, settingsSourcePaths));
		wsFileData.entries.forEach(({ entry, sourcePath }) => {
			const wsSourcePaths = collectSourcePaths(
				[...folderBasePaths, sourcePath, path.basename(sourcePath)],
				activeWorkspaceDir
			);
			addEntry(entry, wsSourcePaths);
		});

		if (!folderItems.length) {
			return;
		}

		const folderCustomVars: Vars = {
			...wsFileData.customVars,
			...(folderConfig.get<Vars>('customVars') || {})
		};
		collected.push(registerGroupButton({
			context,
			idPrefix: `extension.actionButtons.group.${folderIndex}`,
			title: folder.name,
			header: `Actions for ${folder.name}`,
			placeHolder: `Actions for ${folder.name}`,
			items: folderItems,
			color: defaultColor,
			customVars: folderCustomVars,
			folder
		}));
	});

	return collected;
}

async function executeAction(
	opts: CommandOpts,
	customVars: Vars,
	folder?: vscode.WorkspaceFolder
) {
	const {
		cwd,
		command,
		name,
		singleInstance,
		focus,
		useVsCodeApi,
		args,
		ignoreCwd,
		ignoreClear,
		extraCommands,
		terminalName,
		timeoutAfterCreate
	} = opts;

	const workspaceFolderPath =
		(folder && folder.uri.fsPath) ||
		vscode.workspace.rootPath ||
		'';

	const vars: Vars = {
		// - the path of the folder opened in VS Code
		workspaceFolder: workspaceFolderPath,

		// - the name of the folder opened in VS Code without any slashes (/)
		workspaceFolderBasename: workspaceFolderPath ? path.basename(workspaceFolderPath) : '',

		// - the current opened file
		file: (vscode.window.activeTextEditor) ? vscode.window.activeTextEditor.document.fileName : '',

		// - the current opened file relative to workspaceFolder
		relativeFile: (vscode.window.activeTextEditor && workspaceFolderPath) ? path.relative(
			workspaceFolderPath,
			vscode.window.activeTextEditor.document.fileName
		) : '',

		// - the current opened file's basename
		fileBasename: (vscode.window.activeTextEditor) ? path.basename(vscode.window.activeTextEditor.document.fileName) : '',

		// - the current opened file's basename with no file extension
		fileBasenameNoExtension: (vscode.window.activeTextEditor) ? path.parse(path.basename(vscode.window.activeTextEditor.document.fileName)).name : '',

		// - the current opened file's dirname
		fileDirname: (vscode.window.activeTextEditor) ? path.dirname(vscode.window.activeTextEditor.document.fileName) : '',

		// - the current opened file's extension
		fileExtname: (vscode.window.activeTextEditor) ? path.parse(path.basename(vscode.window.activeTextEditor.document.fileName)).ext : '',

		// - the task runner's current working directory on startup
		cwd: cwd || workspaceFolderPath || require('os').homedir() || '',

		//- the current selected line number in the active file
		lineNumber: (vscode.window.activeTextEditor) ? String(vscode.window.activeTextEditor.selection.active.line + 1) : '0',

		// - the current selected text in the active file
		selectedText: (vscode.window.activeTextEditor) ? vscode.window.activeTextEditor.document.getText(vscode.window.activeTextEditor.selection) : '',

		// - the path to the running VS Code executable
		execPath: process.execPath
	};

	if (!command) {
		vscode.window.showErrorMessage('No command to execute for this action');
		return;
	}

	if (useVsCodeApi) {
		vscode.commands.executeCommand(command, ...normalizeCommandArgs(args));
		return;
	}

	// find terminal or create new one
	let justCreated = false;
	let doClear = true;
	let assocTerminal: vscode.Terminal | undefined;
	const vsCommand = `extension.${name.replace(' ', '')}`;

	if (terminalName) {
		// extended features
		assocTerminal = vscode.window.terminals.find(x => x.name === terminalName);
		if (!assocTerminal) {
			assocTerminal = vscode.window.createTerminal(ignoreCwd ? { name: terminalName } : { name: terminalName, cwd: vars.cwd });
			justCreated = true;
		}
	} else {
		// basic features — include folder path in key so same-named buttons in different folders stay distinct
		const terminalKey = folder ? `${vsCommand}:${folder.uri.fsPath}` : vsCommand;
		assocTerminal = terminals[terminalKey];
		if (!assocTerminal) {
			assocTerminal = vscode.window.createTerminal(ignoreCwd ? { name } : { name, cwd: vars.cwd });
			justCreated = true;
			terminals[terminalKey] = assocTerminal;
		} else {
			if (singleInstance) {
				delete terminals[terminalKey];
				assocTerminal.dispose();
				assocTerminal = vscode.window.createTerminal({ name, cwd: vars.cwd });
				justCreated = true;
				terminals[terminalKey] = assocTerminal;
				doClear = false;
			} else {
				doClear = true;
			}
		}
	}

	if (assocTerminal) {
		if (justCreated) {
			let timeout = timeoutAfterCreate || 0;
			if (timeout < 0) {
				timeout = 0;
			}
			if (timeout > 30000) {
				timeout = 30000;
			}
			if (timeout) {
				await new Promise(resolve => setTimeout(resolve, timeout));
			}
		}
		if (doClear && !ignoreClear) {
			assocTerminal.sendText('clear');
		}
		assocTerminal.show(!focus);
		assocTerminal.sendText(interpolateString(command, vars, customVars));
		if (extraCommands) {
			const curTerminal = assocTerminal;
			extraCommands.forEach(cmd => {
				curTerminal.sendText(interpolateString(cmd, vars, customVars));
			});
		}
	} else {
		console.error('Failed to find/create terminal');
	}
}

function loadButton({
	command,
	name,
	tooltip,
	color,
}: ButtonOpts) {
	const runButton = vscode.window.createStatusBarItem(1, 0);
	runButton.text = name;
	runButton.color = color;
	runButton.tooltip = tooltip;

	runButton.command = command;
	runButton.show();
	disposables.push(runButton);
}

function interpolateString(tpl: string, vars: Vars, customVars: Vars): string {

	let re = /\$\{([^\}]+)\}/g, match;
	let result = tpl;
	while (match = re.exec(tpl)) {
		let path = match[1].split('.').reverse();
		if (path.length) {
			let arg = path.pop() || '';
			if (arg.length) {
				let value = vars[arg] || '';
				if (!value.length) {
					value = customVars[arg] || ''; // vars have precedence over customVars
				}
				result = result.replace(match[0], value);
			}
		}
	}
	return result;
}

function escapeMarkdown(text: string): string {
	return text
		.replace(/\r?\n/g, ' ')
		.replace(/([\\`*_{}[\]#+\-.!|>~<])/g, '\\$1');
}

function collectSourcePaths(paths: Array<string | undefined>, baseDir?: string): string[] {
	const result = new Set<string>();
	for (const p of paths) {
		if (!p) {
			continue;
		}
		result.add(p);
		if (baseDir && path.isAbsolute(p)) {
			const rel = path.relative(baseDir, p);
			if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) {
				result.add(rel);
			}
		}
	}
	return Array.from(result);
}

function normalizeFsPath(filePath: string): string {
	const resolved = path.resolve(filePath);
	return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function stripJsonComments(text: string): string {
	let result = '';
	let inString = false;
	let i = 0;

	while (i < text.length) {
		const ch = text[i];
		const next = text[i + 1];

		if (inString) {
			result += ch;
			if (ch === '\\' && next !== undefined) {
				result += next;
				i += 2;
				continue;
			}
			if (ch === '"') {
				inString = false;
			}
			i += 1;
			continue;
		}

		if (ch === '"') {
			inString = true;
			result += ch;
			i += 1;
		} else if (ch === '/' && next === '/') {
			i += 2;
			while (i < text.length && text[i] !== '\n') {
				i += 1;
			}
		} else if (ch === '/' && next === '*') {
			i += 2;
			while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) {
				i += 1;
			}
			i += 2;
		} else {
			result += ch;
			i += 1;
		}
	}

	return result;
}

function stripTrailingCommas(text: string): string {
	let result = '';
	let inString = false;

	for (let i = 0; i < text.length; i += 1) {
		const ch = text[i];
		const next = text[i + 1];

		if (inString) {
			result += ch;
			if (ch === '\\' && next !== undefined) {
				result += next;
				i += 1;
				continue;
			}
			if (ch === '"') {
				inString = false;
			}
			continue;
		}

		if (ch === '"') {
			inString = true;
			result += ch;
		} else if (ch === ',') {
			let j = i + 1;
			while (j < text.length && /\s/.test(text[j])) {
				j += 1;
			}
			if (text[j] !== '}' && text[j] !== ']') {
				result += ch;
			}
		} else {
			result += ch;
		}
	}

	return result;
}

export function parseJsonc(text: string): unknown {
	const withoutBom = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
	return JSON.parse(stripTrailingCommas(stripJsonComments(withoutBom)));
}

function readFolderWorkspaceFiles(
	folderPath: string,
	activeWorkspacePath: string | undefined
): { entries: Array<{ entry: CommandEntry; sourcePath: string }>; customVars: Vars } {
	const sourcedEntries: Array<{ entry: CommandEntry; sourcePath: string }> = [];
	const customVars: Vars = {};

	let entries: fs.Dirent[];
	try {
		entries = fs.readdirSync(folderPath, { withFileTypes: true });
	} catch {
		return { entries: sourcedEntries, customVars };
	}

	const workspaceFiles = entries
		.filter(entry => (entry.isFile() || entry.isSymbolicLink()) && entry.name.endsWith('.code-workspace'))
		.map(entry => entry.name)
		.sort((a, b) => a.localeCompare(b));

	for (const fileName of workspaceFiles) {
		const fullPath = path.join(folderPath, fileName);
		if (activeWorkspacePath && normalizeFsPath(fullPath) === activeWorkspacePath) {
			continue;
		}

		try {
			const raw = fs.readFileSync(fullPath, 'utf8');
			const parsed = parseJsonc(raw) as {
				settings?: {
					actionButtons?: {
						commands?: CommandEntry[];
						customVars?: Vars;
					};
				};
			};
			const actionButtons = parsed?.settings?.actionButtons;
			if (!actionButtons || typeof actionButtons !== 'object') {
				continue;
			}
			if (Array.isArray(actionButtons.commands)) {
				actionButtons.commands.forEach(entry => sourcedEntries.push({ entry, sourcePath: fullPath }));
			}
			if (
				actionButtons.customVars &&
				typeof actionButtons.customVars === 'object' &&
				!Array.isArray(actionButtons.customVars)
			) {
				Object.assign(customVars, actionButtons.customVars);
			}
		} catch (err) {
			console.warn(`VSCode Action Buttons: Failed to parse ${fullPath}:`, err);
		}
	}

	return { entries: sourcedEntries, customVars };
}

export default init;
