import * as vscode from 'vscode';

export interface CommandOpts {
	cwd?: string;
	command: string;
	singleInstance?: boolean;
	name: string;
	tooltip: string;
	color: string;
	focus?: boolean;
	useVsCodeApi?: boolean;
	args?: string[];
	ignoreCwd?: boolean;
	ignoreClear?: boolean;
	extraCommands?: string[];
	terminalName: string;
	timeoutAfterCreate: number;
}

export interface CommandGroupOpts {
	group: string;
	children: CommandOpts[];
	color?: string;
	tooltip?: string;
}

export type CommandEntry = CommandOpts | CommandGroupOpts;

export function isCommandGroup(entry: CommandEntry | undefined | null): entry is CommandGroupOpts {
	return Boolean(
		entry &&
		typeof entry === 'object' &&
		typeof (entry as CommandGroupOpts).group === 'string' &&
		Array.isArray((entry as CommandGroupOpts).children)
	);
}

export interface ButtonOpts {
	command: string;
	tooltip: string | vscode.MarkdownString;
	name: string;
	color: string;
}

export interface Vars {
    [key: `${string}`]: string;
}
