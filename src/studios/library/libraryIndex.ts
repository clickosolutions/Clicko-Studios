export type SearchableLibraryItem = { id: string; source: string; title: string; caption?: string; createdAt: string; folderId: string | null };
export const libraryItemKey = (item: Pick<SearchableLibraryItem, 'source' | 'id'>) => `${item.source}:${item.id}`;
export const normalizeLibrarySearch = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('pt-BR');

/** Local to a mounted/authorized gallery; no shared or persisted search cache. */
export function buildLibraryIndex<T extends SearchableLibraryItem>(items: readonly T[]) {
  const entries = items.map(item => ({ item, key: libraryItemKey(item), time: Date.parse(item.createdAt),
    text: normalizeLibrarySearch(`${item.title} ${item.caption || ''}`) }))
    .sort((a, b) => b.time - a.time || a.key.localeCompare(b.key));
  return { entries, byKey: new Map(entries.map(entry => [entry.key, entry.item])) };
}

export function searchLibrary<T extends SearchableLibraryItem>(index: ReturnType<typeof buildLibraryIndex<T>>,
  folders: ReadonlySet<string>, activeFolder: string | null, query: string) {
  const needle = normalizeLibrarySearch(query.trim());
  return index.entries.filter(({ item, text }) => (activeFolder ? item.folderId === activeFolder
    : Boolean(needle || !item.folderId || !folders.has(item.folderId))) && (!needle || text.includes(needle)))
    .map(entry => entry.item);
}
