import * as assert from 'assert';
import { createExcludeMatcher } from '../exclude';

suite('Exclude Matcher Tests', () => {
	test('returns false when rules are empty or undefined', () => {
		assert.strictEqual(createExcludeMatcher(undefined)({ name: 'Build' }), false);
		assert.strictEqual(createExcludeMatcher([])({ name: 'Build' }), false);
		assert.strictEqual(createExcludeMatcher([{}, { caseSensitive: true }, { name: '' }])({ name: 'Build' }), false);
	});

	test('matches name, group, and command with * and ? globs (case-insensitive by default)', () => {
		const isExcluded = createExcludeMatcher([
			{ name: 'debug* Build' },
			{ group: 'Not?books' },
			{ command: 'npm run test:*' }
		]);

		assert.strictEqual(isExcluded({ name: 'debug Build' }), true);
		assert.strictEqual(isExcluded({ name: 'Debug App Build' }), true);
		assert.strictEqual(isExcluded({ name: 'debug-x64 Build' }), true);
		assert.strictEqual(isExcluded({ name: 'Release Build' }), false);
		assert.strictEqual(isExcluded({ name: 'debug Build extra' }), false);

		assert.strictEqual(isExcluded({ groups: ['Notebooks'] }), true);
		assert.strictEqual(isExcluded({ groups: ['Repo', 'notebooks'] }), true);
		assert.strictEqual(isExcluded({ groups: ['Notebooks2'] }), false);

		assert.strictEqual(isExcluded({ command: 'npm run test:unit' }), true);
		assert.strictEqual(isExcluded({ command: 'npm run build' }), false);
	});

	test('escapes regex metacharacters in text globs', () => {
		const isExcluded = createExcludeMatcher([
			{ name: 'Build (v1.0) [x64]+$?' }
		]);

		assert.strictEqual(isExcluded({ name: 'Build (v1.0) [x64]+$!' }), true);
		assert.strictEqual(isExcluded({ name: 'Build v1x0 x64$' }), false);
	});

	test('matches trailing-slash directory paths and Windows backslashes with segment boundaries', () => {
		const isExcluded = createExcludeMatcher([{ path: 'super_cool_repo/' }], true);

		assert.strictEqual(
			isExcluded({ sourcePaths: ['F:\\repos\\super_cool_repo\\.vscode\\settings.json'] }),
			true
		);
		assert.strictEqual(
			isExcluded({ sourcePaths: ['F:\\repos\\SUPER_COOL_REPO\\sub\\app.code-workspace'] }),
			true
		);
		assert.strictEqual(
			isExcluded({ sourcePaths: ['super_cool_repo/pkg/settings.json'] }),
			true
		);
		assert.strictEqual(
			isExcluded({ sourcePaths: ['F:\\repos\\my_super_cool_repo\\.vscode\\settings.json'] }),
			false
		);
		assert.strictEqual(
			isExcluded({ sourcePaths: ['F:\\repos\\other_repo\\.vscode\\settings.json'] }),
			false
		);
	});

	test('supports *, **, ?, and absolute patterns in path globs', () => {
		const isExcluded = createExcludeMatcher([
			{ path: 'packages/*/foo.code-workspace' },
			{ path: '**/legacy/**' },
			{ path: '/abs/only/*.code-workspace' }
		], false);

		assert.strictEqual(isExcluded({ sourcePaths: ['packages/app/foo.code-workspace'] }), true);
		assert.strictEqual(isExcluded({ sourcePaths: ['packages/a/b/foo.code-workspace'] }), false);
		assert.strictEqual(isExcluded({ sourcePaths: ['legacy/settings.json'] }), true);
		assert.strictEqual(isExcluded({ sourcePaths: ['a/b/legacy/c/d'] }), true);
		assert.strictEqual(isExcluded({ sourcePaths: ['/abs/only/x.code-workspace'] }), true);
		assert.strictEqual(isExcluded({ sourcePaths: ['/other/abs/only/x.code-workspace'] }), false);
	});

	test('enforces AND within a rule and OR across rules', () => {
		const isExcluded = createExcludeMatcher([
			{ name: 'Deploy*', path: 'legacy_app/' },
			{ name: 'Lint', group: 'CI' }
		], false);

		assert.strictEqual(
			isExcluded({ name: 'Deploy Prod', sourcePaths: ['legacy_app/.vscode/settings.json'] }),
			true
		);
		assert.strictEqual(
			isExcluded({ name: 'Deploy Prod', sourcePaths: ['new_app/.vscode/settings.json'] }),
			false
		);
		assert.strictEqual(
			isExcluded({ name: 'Build', sourcePaths: ['legacy_app/.vscode/settings.json'] }),
			false
		);
		assert.strictEqual(isExcluded({ name: 'Lint', groups: ['CI'] }), true);
		assert.strictEqual(isExcluded({ name: 'Lint', groups: ['Local'] }), false);
	});

	test('does not match when a required target field is absent', () => {
		const isExcluded = createExcludeMatcher([
			{ name: 'debug* Build', group: 'Notebooks' },
			{ path: 'super_cool_repo/' }
		], false);

		// Group header check (no name) should not match child-specific rule
		assert.strictEqual(isExcluded({ groups: ['Notebooks'] }), false);
		// Global user command (no sourcePaths) should not match path rule
		assert.strictEqual(isExcluded({ name: 'Global Cmd', sourcePaths: [] }), false);
		assert.strictEqual(isExcluded({ name: 'Global Cmd' }), false);
	});

	test('respects caseSensitive override and platform defaults for paths', () => {
		const posixDefault = createExcludeMatcher([{ path: 'Super_Cool/' }], false);
		assert.strictEqual(posixDefault({ sourcePaths: ['super_cool/a'] }), false);
		assert.strictEqual(posixDefault({ sourcePaths: ['Super_Cool/a'] }), true);

		const forcedInsensitive = createExcludeMatcher([{ path: 'Super_Cool/', caseSensitive: false }], false);
		assert.strictEqual(forcedInsensitive({ sourcePaths: ['super_cool/a'] }), true);

		const forcedSensitive = createExcludeMatcher([{ name: 'Debug*', caseSensitive: true }], true);
		assert.strictEqual(forcedSensitive({ name: 'debug Build' }), false);
		assert.strictEqual(forcedSensitive({ name: 'Debug Build' }), true);
	});
});
