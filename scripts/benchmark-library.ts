import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { buildLibraryIndex, searchLibrary, normalizeLibrarySearch, libraryItemKey } from '../src/studios/library/libraryIndex';

// Declared synthetic collection; identical filtering/sorting, no API or provider calls.
const items = Array.from({ length: 10000 }, (_, i) => ({
  id: String(i), source: 'upload', title: `Fixture QA05 — criação ${i}`,
  caption: i % 3 === 0 ? 'Promoção de verão' : '',
  folderId: i % 2 === 0 ? 'folder-a' : null,
  createdAt: new Date(Date.UTC(2026, 10, 1) + (i % 31) * 86400000).toISOString(),
}));
const folders = new Set(['folder-a']);
const queries = ['', 'promocao', 'criacao 99', 'ausente'];
function previous(query: string) {
  const needle = normalizeLibrarySearch(query.trim());
  return items.filter(item => Boolean(needle || !item.folderId || !folders.has(item.folderId)))
    .filter(item => !needle || normalizeLibrarySearch(`${item.title} ${item.caption || ''}`).includes(needle))
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || libraryItemKey(a).localeCompare(libraryItemKey(b)));
}
const started = performance.now();
const index = buildLibraryIndex(items);
const indexBuildMs = performance.now() - started;
for (const query of queries) assert.deepEqual(searchLibrary(index, folders, null, query), previous(query));
function measure(operation: (query: string) => unknown) {
  for (let i = 0; i < 5; i++) for (const query of queries) operation(query);
  const values = Array.from({ length: 25 }, () => {
    const start = performance.now();
    for (const query of queries) operation(query);
    return performance.now() - start;
  }).sort((a, b) => a - b);
  return { samples: values.length, p50Ms: values[12], p95Ms: values[23] };
}
console.log(JSON.stringify({ fixture: 'declared-synthetic', items: items.length, queriesPerSample: queries.length,
  scope: 'repeated library filtering only; index rebuild cost separately measured; not network/UI/SLA',
  node: process.version, indexBuildMs, before: measure(previous),
  after: measure(query => searchLibrary(index, folders, null, query)), rssMiB: process.memoryUsage().rss / 1024 ** 2 }, null, 2));
