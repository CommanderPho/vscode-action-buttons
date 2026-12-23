import * as assert from 'assert';
import { normalizeCommandArgs } from '../commandArgs';

suite('Command Args Tests', () => {
	test('returns an empty list for undefined and null', () => {
		assert.deepStrictEqual(normalizeCommandArgs(undefined), []);
		assert.deepStrictEqual(normalizeCommandArgs(null), []);
	});

	test('wraps a string as one argument instead of spreading characters', () => {
		assert.deepStrictEqual(normalizeCommandArgs('Launch TrayGroup'), ['Launch TrayGroup']);
		assert.notDeepStrictEqual(
			normalizeCommandArgs('Launch TrayGroup'),
			['L', 'a', 'u', 'n', 'c', 'h', ' ', 'T', 'r', 'a', 'y', 'G', 'r', 'o', 'u', 'p']
		);
	});

	test('keeps array arguments as-is', () => {
		assert.deepStrictEqual(normalizeCommandArgs(['Launch TrayGroup']), ['Launch TrayGroup']);
		assert.deepStrictEqual(normalizeCommandArgs(['a', 'b']), ['a', 'b']);
	});

	test('wraps a plain object as one argument', () => {
		const args = { task: 'Launch TrayGroup' };
		assert.deepStrictEqual(normalizeCommandArgs(args), [args]);
	});
});
