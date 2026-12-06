import test from 'node:test';
import assert from 'node:assert/strict';
import { buildLibraryIndex, searchLibrary } from './libraryIndex';
const rows = [
  { id: 'a', source: 'upload', title: 'Promoção', caption: 'Ação de verão', folderId: null, createdAt: '2026-12-02T00:00:00Z' },
  { id: 'b', source: 'generated', title: 'Marca', caption: 'Promoção interna', folderId: 'folder-a', createdAt: '2026-12-01T00:00:00Z' },
  { id: 'c', source: 'legacy', title: 'Recuperado', caption: '', folderId: 'missing-folder', createdAt: '2026-12-01T00:00:00Z' },
];
test('root, folder, orphan recovery and accent-insensitive search preserve gallery behavior', () => {
  const index = buildLibraryIndex(rows), folders = new Set(['folder-a']);
  assert.deepEqual(searchLibrary(index, folders, null, '').map(row => row.id), ['a', 'c']);
  assert.deepEqual(searchLibrary(index, folders, 'folder-a', '').map(row => row.id), ['b']);
  assert.deepEqual(searchLibrary(index, folders, null, ' PROMOCAO ').map(row => row.id), ['a', 'b']);
  assert.equal(searchLibrary(index, folders, null, 'ausente').length, 0);
});
test('indexing does not mutate records or mix independent scopes with equal IDs', () => {
  const frozen = Object.freeze(rows.map(row => Object.freeze({ ...row })));
  const first = buildLibraryIndex(frozen);
  const second = buildLibraryIndex([{ ...rows[0], title: 'Outro workspace' }]);
  assert.equal(first.byKey.get('upload:a')?.title, 'Promoção');
  assert.equal(second.byKey.get('upload:a')?.title, 'Outro workspace');
  assert.equal(first.entries.length, 3);
});
