import * as assert from 'assert';
import { normalizeOverflowMaxVisible, splitOverflowItems } from '../overflow';

suite('Overflow Helper Tests', () => {
	test('disables overflow for null, omitted, negative, and non-finite values', () => {
		assert.strictEqual(normalizeOverflowMaxVisible(undefined), null);
		assert.strictEqual(normalizeOverflowMaxVisible(null), null);
		assert.strictEqual(normalizeOverflowMaxVisible(-1), null);
		assert.strictEqual(normalizeOverflowMaxVisible(Number.NaN), null);
		assert.strictEqual(normalizeOverflowMaxVisible(Number.POSITIVE_INFINITY), null);
		assert.strictEqual(normalizeOverflowMaxVisible('8'), null);
	});

	test('accepts zero and floors positive numbers', () => {
		assert.strictEqual(normalizeOverflowMaxVisible(0), 0);
		assert.strictEqual(normalizeOverflowMaxVisible(8), 8);
		assert.strictEqual(normalizeOverflowMaxVisible(8.9), 8);
	});

	test('shows every item when overflow is disabled', () => {
		const items = ['a', 'b', 'c'];
		assert.deepStrictEqual(splitOverflowItems(items, null), {
			visible: ['a', 'b', 'c'],
			overflow: []
		});
	});

	test('splits when N is smaller than the list', () => {
		const items = ['a', 'b', 'c', 'd', 'e'];
		assert.deepStrictEqual(splitOverflowItems(items, 2), {
			visible: ['a', 'b'],
			overflow: ['c', 'd', 'e']
		});
	});

	test('shows every item when N is equal to or larger than the list', () => {
		const items = ['a', 'b', 'c'];
		assert.deepStrictEqual(splitOverflowItems(items, 3), {
			visible: ['a', 'b', 'c'],
			overflow: []
		});
		assert.deepStrictEqual(splitOverflowItems(items, 10), {
			visible: ['a', 'b', 'c'],
			overflow: []
		});
	});

	test('overflows every item when N is 0', () => {
		const items = ['a', 'b'];
		assert.deepStrictEqual(splitOverflowItems(items, 0), {
			visible: [],
			overflow: ['a', 'b']
		});
	});
});
