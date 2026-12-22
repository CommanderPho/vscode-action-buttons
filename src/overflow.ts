export function normalizeOverflowMaxVisible(value: unknown): number | null {
	if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
		return null;
	}
	return Math.floor(value);
}

export function splitOverflowItems<T>(
	items: T[],
	maxVisible: number | null
): { visible: T[]; overflow: T[] } {
	if (maxVisible === null) {
		return { visible: items.slice(), overflow: [] };
	}
	return {
		visible: items.slice(0, maxVisible),
		overflow: items.slice(maxVisible)
	};
}
