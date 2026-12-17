import { ExcludeRule, ExcludeTarget } from './types';

interface CompiledRule {
	name?: RegExp;
	group?: RegExp;
	command?: RegExp;
	path?: RegExp;
}

function escapeRegexChar(ch: string): string {
	return ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function compileTextGlob(pattern: string, caseSensitive: boolean): RegExp {
	let source = '^';
	for (let i = 0; i < pattern.length; i += 1) {
		const ch = pattern[i];
		if (ch === '*') {
			source += '.*';
		} else if (ch === '?') {
			source += '.';
		} else {
			source += escapeRegexChar(ch);
		}
	}
	source += '$';
	return new RegExp(source, caseSensitive ? '' : 'i');
}

export function normalizeMatchPath(value: string): string {
	let normalized = value.replace(/\\/g, '/');
	while (normalized.startsWith('./')) {
		normalized = normalized.slice(2);
	}
	return normalized;
}

function isAbsolutePattern(pattern: string): boolean {
	return pattern.startsWith('/') || /^[a-zA-Z]:\//.test(pattern);
}

function compilePathGlob(rawPattern: string, caseSensitive: boolean): RegExp {
	let pattern = normalizeMatchPath(rawPattern);
	if (pattern.endsWith('/')) {
		pattern += '**';
	}

	let body = '';
	let i = 0;
	while (i < pattern.length) {
		const ch = pattern[i];
		if (ch === '*' && pattern[i + 1] === '*') {
			while (pattern[i + 1] === '*') {
				i += 1;
			}
			const next = pattern[i + 1];
			if (next === '/') {
				body += '(?:.*/)?';
				i += 2;
				continue;
			}
			body += '.*';
			i += 1;
			continue;
		}
		if (ch === '*') {
			body += '[^/]*';
		} else if (ch === '?') {
			body += '[^/]';
		} else {
			body += escapeRegexChar(ch);
		}
		i += 1;
	}

	const prefix = isAbsolutePattern(pattern) ? '^' : '(?:^|/)';
	return new RegExp(`${prefix}${body}$`, caseSensitive ? '' : 'i');
}

function nonEmptyString(value: unknown): string | undefined {
	return typeof value === 'string' && value.length > 0 ? value : undefined;
}

export function createExcludeMatcher(
	rules: ExcludeRule[] | undefined,
	isWindows: boolean = process.platform === 'win32'
): (target: ExcludeTarget) => boolean {
	if (!Array.isArray(rules) || rules.length === 0) {
		return () => false;
	}

	const compiled: CompiledRule[] = [];
	for (const rule of rules) {
		if (!rule || typeof rule !== 'object') {
			continue;
		}

		const name = nonEmptyString(rule.name);
		const group = nonEmptyString(rule.group);
		const command = nonEmptyString(rule.command);
		const pathPattern = nonEmptyString(rule.path);

		if (!name && !group && !command && !pathPattern) {
			continue;
		}

		const textCaseSensitive = typeof rule.caseSensitive === 'boolean' ? rule.caseSensitive : false;
		const pathCaseSensitive = typeof rule.caseSensitive === 'boolean' ? rule.caseSensitive : !isWindows;

		const entry: CompiledRule = {};
		if (name) {
			entry.name = compileTextGlob(name, textCaseSensitive);
		}
		if (group) {
			entry.group = compileTextGlob(group, textCaseSensitive);
		}
		if (command) {
			entry.command = compileTextGlob(command, textCaseSensitive);
		}
		if (pathPattern) {
			entry.path = compilePathGlob(pathPattern, pathCaseSensitive);
		}
		compiled.push(entry);
	}

	if (compiled.length === 0) {
		return () => false;
	}

	return (target: ExcludeTarget): boolean => {
		const normalizedPaths = target.sourcePaths && target.sourcePaths.length > 0
			? target.sourcePaths.map(normalizeMatchPath).filter(p => p.length > 0)
			: [];

		for (const rule of compiled) {
			if (rule.name) {
				if (!target.name || !rule.name.test(target.name)) {
					continue;
				}
			}
			if (rule.group) {
				if (!target.groups || !target.groups.some(g => rule.group!.test(g))) {
					continue;
				}
			}
			if (rule.command) {
				if (!target.command || !rule.command.test(target.command)) {
					continue;
				}
			}
			if (rule.path) {
				if (normalizedPaths.length === 0 || !normalizedPaths.some(p => rule.path!.test(p))) {
					continue;
				}
			}
			return true;
		}

		return false;
	};
}
