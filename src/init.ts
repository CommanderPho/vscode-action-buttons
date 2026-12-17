import { buildConfigFromPackageJson } from './packageJson';
import * as vscode from 'vscode';
import { ButtonOpts, CommandOpts, Vars } from './types';
import * as path from 'path';

const registerCommand = vscode.commands.registerCommand;

const disposables: vscode.Disposable[] = [];

const terminals: { [name: string]: vscode.Terminal } = {};

const init = async (context: vscode.ExtensionContext) => {
	disposables.forEach(btn => btn.dispose());
	Object.keys(terminals).forEach(key => delete terminals[key]);

	const config = vscode.workspace.getConfiguration('actionButtons');
	const defaultColor = config.get<string>('defaultColor') || 'white';
	const reloadButton = config.get<string>('reloadButton');
	const loadNpmCommands = config.get<boolean>('loadNpmCommands') !== false;
	const groupFolderCommands = config.get<boolean>('groupFolderCommands') === true;
	const cmds = config.get<CommandOpts[]>('commands');
	const customVars = config.get<Vars>('customVars') || {};
	const commands: CommandOpts[] = [];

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
		commands.push(...cmds);
	}

	if (loadNpmCommands !== false) {
		commands.push(...(await buildConfigFromPackageJson(defaultColor)));
	}

	if (commands.length) {
		commands.forEach((cmd: CommandOpts) => {
			const vsCommand = `extension.${cmd.name.replace(' ', '')}`;

			const disposable = registerCommand(vsCommand, async () => {
				await executeAction(cmd, customVars);
			});

			context.subscriptions.push(disposable);
			disposables.push(disposable);

			loadButton({
				command: vsCommand,
				name: cmd.name,
				tooltip: cmd.tooltip || cmd.command,
				color: cmd.color || defaultColor,
			});
		});
	}

	let folderGroupCount = 0;
	if (groupFolderCommands) {
		folderGroupCount = registerFolderGroups(context, defaultColor);
	}

	if (!commands.length && folderGroupCount === 0) {
		vscode.window.setStatusBarMessage(
			'VSCode Action Buttons: There are no commands to run.',
			4000
		);
	}
};

function registerFolderGroups(context: vscode.ExtensionContext, defaultColor: string): number {
	const folders = vscode.workspace.workspaceFolders || [];
	let groupCount = 0;

	folders.forEach((folder, folderIndex) => {
		const folderConfig = vscode.workspace.getConfiguration('actionButtons', folder.uri);
		const inspected = folderConfig.inspect<CommandOpts[]>('commands');
		const folderCommands = inspected?.workspaceFolderValue;

		if (!folderCommands || !folderCommands.length) {
			return;
		}

		const folderCustomVars = folderConfig.get<Vars>('customVars') || {};
		const vsCommand = `extension.actionButtons.group.${folderIndex}`;

		const disposable = registerCommand(vsCommand, async () => {
			const picked = await vscode.window.showQuickPick(
				folderCommands.map(cmd => ({
					label: cmd.name,
					description: cmd.tooltip || cmd.command,
					cmd
				})),
				{
					placeHolder: `Actions for ${folder.name}`,
					matchOnDescription: true
				}
			);

			if (picked) {
				await executeAction(picked.cmd, folderCustomVars, folder);
			}
		});

		context.subscriptions.push(disposable);
		disposables.push(disposable);

		loadButton({
			command: vsCommand,
			name: folder.name,
			tooltip: `Actions for ${folder.name}`,
			color: defaultColor,
		});
		groupCount += 1;
	});

	return groupCount;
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
		vscode.commands.executeCommand(command, ...(args || []));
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

export default init;
