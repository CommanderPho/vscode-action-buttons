export function normalizeCommandArgs(args: unknown): unknown[] {
	if (args === undefined || args === null) {
		return [];
	}
	if (Array.isArray(args)) {
		return args;
	}
	return [args];
}
