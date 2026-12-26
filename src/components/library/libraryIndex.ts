import type { FileInfo, StudioFolder } from './studioLibrary';
export type SearchableLibraryItem = FileInfo & { id: string; source: string; title: string; caption?: string; createdAt: string; folderId: string | null; kind?: string; documentId?: string | null };
export const emptyFilters = {type:'', category:'', project:'', campaign:'', client:'', label:'', source:'', since:'', until:''};
export type Filters = typeof emptyFilters;
export const fileType = (item: SearchableLibraryItem) => item.mediaType?.startsWith('audio/') ? 'audio' :
  ['application/pdf','text/plain'].includes(item.mediaType || '') ? 'document' : item.kind || 'file';
export const fileFormat = (item: SearchableLibraryItem) =>
  item.mediaType?.split('/')[1]?.toUpperCase().replace('PLAIN','TXT').replace('MPEG','MP3') ||
  (item.kind==='image'?'Imagem':item.kind==='video'?'Vídeo':'Arquivo');
export const fileSize = (size?: number | null) => size == null ? '—' : size < 1024 ? size+' B' :
  (size < 1048576 ? size/1024 : size/1048576).toLocaleString('pt-BR',{maximumFractionDigits:1}) + (size < 1048576?' KB':' MB');
export function ancestors(folders: StudioFolder[], id?: string | null) {
  const path: StudioFolder[] = [];
  const seen = new Set<string>();
  while (id && !seen.has(id)) {
    seen.add(id);
    const node = folders.find(row => row.id === id);
    if (!node) break;
    path.unshift(node);
    id = node.parentId;
  }
  return path;
}
export const libraryItemKey = (item: Pick<SearchableLibraryItem, 'source' | 'id'>) => `${item.source}:${item.id}`;
export const normalizeLibrarySearch = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('pt-BR');

/** Local to a mounted/authorized gallery; no shared or persisted search cache. */
export function buildLibraryIndex<T extends SearchableLibraryItem>(items: readonly T[], names?: {
  clients: ReadonlyMap<string,string>; projects: ReadonlyMap<string,string>; campaigns: ReadonlyMap<string,string>;
}) {
  const entries = items.map(item => ({ item, key: libraryItemKey(item), time: Date.parse(item.createdAt),
    text: normalizeLibrarySearch([item.title,item.caption,item.category,item.documentTitle,item.ownerName,
      names?.clients.get(item.linkedClient || ''), names?.projects.get(item.linkedProject || ''),
      names?.campaigns.get(item.linkedCampaign || ''), ...(item.adKits || []), ...(item.labels||[]),fileFormat(item)].join(' ')) }))
    .sort((a, b) => b.time - a.time || a.key.localeCompare(b.key));
  return { entries, byKey: new Map(entries.map(entry => [entry.key, entry.item])) };
}

export function searchLibrary<T extends SearchableLibraryItem>(index: ReturnType<typeof buildLibraryIndex<T>>,
  folders: ReadonlySet<string>, activeFolder: string | null, query: string, filters: Filters = emptyFilters, sort='new') {
  const words = normalizeLibrarySearch(query.trim()).split(/\s+/);
  const global = !!query.trim() || Object.values(filters).some(Boolean);
  const from = filters.since ? Date.parse(filters.since+'T00:00:00') : -Infinity;
  const to = filters.until ? Date.parse(filters.until+'T23:59:59.999') : Infinity;
  const result = index.entries.filter(({item,text,time}) =>
    (global || (activeFolder ? item.folderId === activeFolder : !item.folderId || !folders.has(item.folderId)))
    && (!filters.type || filters.type === fileType(item))
    && (!filters.category || filters.category === item.category)
    && (!filters.client || filters.client === item.linkedClient)
    && (!filters.campaign || filters.campaign === item.linkedCampaign)
    && (!filters.label || item.labels?.includes(filters.label))
    && (!filters.source || filters.source === item.source)
    && (!filters.project || filters.project === item.documentId || filters.project === item.linkedProject)
    && (!(filters.since || filters.until) || (time >= from && time <= to))
    && words.every(word=>text.includes(word)));
  if (sort==='old') result.reverse();
  if (sort==='name'||sort==='reverse') {
    const collator = new Intl.Collator('pt-BR',{numeric:true,sensitivity:'base'});
    result.sort((a,b)=>collator.compare(a.item.title,b.item.title)*(sort==='name'?1:-1));
  }
  if(sort==='big'||sort==='small') result.sort(({item:a},{item:b})=>a.sizeBytes==null ? Number(b.sizeBytes!=null) :
    b.sizeBytes==null ? -1 : (a.sizeBytes-b.sizeBytes)*(sort==='big'?-1:1));
  return result.map(entry=>entry.item);
}
