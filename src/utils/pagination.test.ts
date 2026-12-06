import test from 'node:test';
import assert from 'node:assert/strict';
import { pageWindow } from './pagination';

test('pagination exposes every item exactly once across bounded pages', () => {
  const source = Array.from({ length: 103 }, (_, i) => i);
  const pages = [1, 2, 3].map(page => pageWindow(source, page, 40));
  assert.deepEqual(pages.flatMap(page => page.items), source);
  assert.ok(pages.every(page => page.items.length <= 40));
  assert.deepEqual([pages[2].first, pages[2].last, pages[2].total], [81, 103, 103]);
});
test('empty, invalid and stale page selections remain bounded after filtering', () => {
  assert.deepEqual(pageWindow([], 8, 40), { items: [], page: 1, pages: 1, total: 0, first: 0, last: 0 });
  assert.equal(pageWindow([1, 2], 99, 1).page, 2);
  for (const input of [-1, NaN, Infinity]) assert.equal(pageWindow([1, 2], input, 1).page, 1);
  assert.throws(() => pageWindow([], 1, 0), /PAGE_SIZE_INVALID/);
});
