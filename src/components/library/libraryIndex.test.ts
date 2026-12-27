import test from 'node:test';
import assert from 'node:assert/strict';
import { buildLibraryIndex, searchLibrary, ancestors, emptyFilters, fileSize } from './libraryIndex';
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

test('combined filters and search reach subfolders without mixing projects or changing original order',()=>{
  const files=rows.map((row,i)=>({...row,mediaType:'application/pdf',category:'Catálogo',
    sizeBytes:[null,300,10][i],documentId:'p'+i,linkedProject:'operational'+i}));
  const index=buildLibraryIndex(files), folders=new Set(['folder-a']);
  const filter={...emptyFilters,type:'document',project:'p1',since:'2026-11-30',until:'2026-12-03',category:'Catálogo'};
  assert.deepEqual(searchLibrary(index,folders,null,'pdf marca promocao',filter),[files[1]]);
  assert.deepEqual(searchLibrary(index,folders,null,'',{...filter,project:'operational1'}),[files[1]]);
  assert.deepEqual(searchLibrary(index,folders,null,'',{...filter,until:'2026-11-29'}),[]);
  assert.deepEqual(searchLibrary(index,folders,null,'pdf',emptyFilters,'small').map(i=>i.id),['c','b','a']);
  assert.deepEqual(searchLibrary(index,folders,null,'pdf',emptyFilters,'big').map(i=>i.id),['b','c','a']);
  assert.deepEqual(index.entries.map(e=>e.item.id),['a','b','c']);
  assert.equal(fileSize(0),'0 B');
  assert.equal(fileSize(null),'—');
});

test('client, source and tag intersect with accent-insensitive owner and tag search',()=>{
  const tagged=rows.map((row,i)=>({...row,linkedClient:'c'+i,labels:['Ação'],ownerName:'João'}));
  const index=buildLibraryIndex(tagged);
  const f={...emptyFilters,client:'c1',source:'generated',label:'Ação'};
  assert.deepEqual(searchLibrary(index,new Set(['folder-a']),null,'acao joao',f),[tagged[1]]);
  for(const exclude of [{client:'c2'},{source:'upload'},{label:'outro'}])
    assert.deepEqual(searchLibrary(index,new Set(),null,'',{...f,...exclude}),[]);
});

test('folder paths stop on missing parents or cycles',()=>{
  const tree=[{id:'a',name:'A',parentId:'b'},{id:'b',name:'B',parentId:'a'}];
  assert.deepEqual(ancestors(tree,'a').map(f=>f.id),['b','a']);
  assert.deepEqual(ancestors(tree,'missing'),[]);
});
test('global search includes only supplied association names and finds ad kits outside the current folder',()=>{
  const item={...rows[1],linkedCampaign:'ad',linkedProject:'p',linkedClient:'c',adKits:['Coleção Verão']};
  const names={clients:new Map([['c','São Luiz']]),projects:new Map([['p','Projeto Maio']]),campaigns:new Map([['ad','Promo Sul']])};
  const index=buildLibraryIndex([item],names);
  assert.deepEqual(searchLibrary(index,new Set(['folder-a']),'other','luiz maio sul colecao',{...emptyFilters,campaign:'ad'}),[item]);
  assert.deepEqual(searchLibrary(index,new Set(),null,'',{...emptyFilters,campaign:'other'}),[]);
  assert.deepEqual(searchLibrary(buildLibraryIndex([item]),new Set(),null,'luiz'),[]);
});
