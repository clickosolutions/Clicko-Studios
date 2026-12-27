import React from 'react';
import { LayoutGrid, List, SlidersHorizontal, Trash2, Copy, RotateCcw, FolderInput, Files, SearchX, Expand } from 'lucide-react';
import './LibraryGallery.css';
type OperationalProject = { id:string; name:string };
import { hasPermission } from '../../security/accessControl';
import { ancestors, emptyFilters, fileFormat, fileSize } from './libraryIndex';
import type { FileInfo } from './studioLibrary';
import { ArrowLeft, Check, Download, FileText, Film, Folder, FolderPlus, GripVertical, Image, LockKeyhole, PencilLine, Play, Search, Upload, X } from 'lucide-react';
import { useGovernance } from '../../context/GovernanceContext';
import { useOperations } from '../../context/OperationsContext';
import { klicPageScope, useKlicPageDetails } from '../../klic/pageContext';
import type { LibraryAsset } from '../../types';
import { creationContentUrl, creationEditorUrl, studioLibraryApi, uploadContentUrl, type LibraryDetails, type LibraryUpload, type StudioCreation, type StudioFolder } from './studioLibrary';
import { buildLibraryIndex, searchLibrary, normalizeLibrarySearch as normalize, libraryItemKey as itemKey } from './libraryIndex';
import { pageWindow } from '../../utils/pagination';
import { ListPagination } from '../../components/ListPagination';
import '../../components/ListPagination.css';

type Scope = { workspaceId: string; clientId?: string };
type LegacyItem = FileInfo & LibraryDetails & { id: string; createdAt: string; kind: 'image' | 'video' | 'file'; source: 'legacy'; url?: string };
type Item = StudioCreation | LibraryUpload | LegacyItem;
const accept = 'image/png,image/jpeg,image/webp,video/mp4,application/pdf,text/plain,audio/wav,audio/x-wav,audio/mpeg,audio/flac,font/woff2';
const isCreation = (item: Item): item is StudioCreation => item.source === 'export' || item.source === 'generated';
const rootDropTarget = 'library:root';
const origins = {upload:'Upload', generated:'Geração no Studio', export:'Exportação do Studio', legacy:'Acervo anterior'};

export function LibraryGallery({ onOpenStudio }: { onOpenStudio?: () => void }) {
  const { activeAccount, canAccess, currentUser } = useGovernance();
  const { activeClient, assets, updateAsset } = useOperations();
  const image = canAccess('create-image');
  const video = canAccess('create-video');
  return <Gallery key={JSON.stringify([currentUser?.id, activeAccount.workspaceId, activeClient?.id, image, video])}
    workspaceId={activeAccount.workspaceId} clientId={activeClient?.id} image={image} video={video}
    legacy={assets.filter(asset => asset.workspaceId===activeAccount.workspaceId && (!asset.clientId || asset.clientId === activeClient?.id))} updateAsset={updateAsset} onOpenStudio={onOpenStudio}/>;
}

function Gallery({ workspaceId, clientId, image, video, legacy, updateAsset, onOpenStudio }: Scope & {
  image: boolean; video: boolean; legacy: LibraryAsset[];
  updateAsset: (id: string, values: Partial<LibraryAsset>) => void; onOpenStudio?: () => void;
}) {
  const scope = React.useMemo(() => ({ workspaceId, clientId }), [workspaceId, clientId]);
  const {clients,campaigns} = useOperations();
  const { currentUser, canAccess } = useGovernance();
  const editable = hasPermission(currentUser,'content.edit');
  const canUpload = hasPermission(currentUser,'content.create');
  const [list,setList] = React.useState(false);
  const [filters,setFilters] = React.useState(emptyFilters);
  const [filterOpen,setFilterOpen] = React.useState(false);
  const [order,setOrder] = React.useState('new');
  const filtered = Object.values(filters).some(Boolean);
  const [trash,setTrash] = React.useState(false);
  const [editing,setEditing] = React.useState<StudioFolder>();
  const [parent,setParent] = React.useState('');
  const [confirmFolder,setConfirmFolder] = React.useState(false);
  const [picked,setPicked] = React.useState<string[]>([]);
  const [batch,setBatch] = React.useState<'trash'|'move'|'restore'|'purge'>();
  const [destination,setDestination] = React.useState('');
  const [progress,setProgress] = React.useState<{label:string;percent:number}>();
  const [retry,setRetry] = React.useState<{files:File[];folderId:string|null}>();
  const library = React.useMemo(() => studioLibraryApi(scope, 'library'), [scope]);
  const [remote, setRemote] = React.useState<(StudioCreation | LibraryUpload)[]>([]);
  // Only offer native projects already returned by the authorized catalog.
  const projects = React.useMemo<OperationalProject[]>(()=>{
    const names = new Map<string,string>();
    for (const item of remote) if (isCreation(item) && item.projectId && !item.privateReview)
      names.set(item.projectId, item.documentTitle || item.title);
    return Array.from(names, ([id,name])=>({id,name}));
  },[remote]);
  const [folders, setFolders] = React.useState<StudioFolder[]>([]);
  const [folder, setFolder] = React.useState<string | null>(null);
  const [query, setQuery] = React.useState('');
  const [page, setPage] = React.useState(1);
  const deferredQuery = React.useDeferredValue(query);
  const [selected, setSelected] = React.useState<string | undefined>();
  const [newFolder, setNewFolder] = React.useState(false);
  const [name, setName] = React.useState('');
  const [pending, setPending] = React.useState<string>();
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState('');
  const [notice, setNotice] = React.useState('');
  const [reload, setReload] = React.useState(0);
  const [dragging, setDragging] = React.useState<string>();
  const [dropTarget, setDropTarget] = React.useState<string>();
  const initialAsset = React.useRef(new URLSearchParams(window.location.search).get('asset'));
  const mutation = React.useRef<AbortController | null>(null);
  const dragged = React.useRef<{ key: string; pointer: number; x: number; y: number; moved: boolean } | undefined>(undefined);
  const suppressClick = React.useRef<string | undefined>(undefined);
  const fileInput = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => () => mutation.current?.abort(), []);

  React.useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), 3200);
    return () => window.clearTimeout(timer);
  }, [notice]);
  React.useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    setLoading(true); setError('');
    const empty: Promise<StudioCreation[]> = Promise.resolve([]);
    void Promise.allSettled([
      library.folders(signal), library.uploads(signal,trash),
      image ? studioLibraryApi(scope, 'create-image').list('image', signal,trash) : empty,
      video ? studioLibraryApi(scope, 'create-video').list('video', signal,trash) : empty,
    ] as const).then(([directories, uploads, images, videos]) => {
      if (signal.aborted) return;
      if (directories.status === 'fulfilled') setFolders(directories.value);
      const results = [uploads, images, videos];
      const loaded = results.flatMap<StudioCreation | LibraryUpload>(result => result.status === 'fulfilled' ? result.value : []);
      setRemote(loaded);
      const target = loaded.find(item => item.id === initialAsset.current);
      if (target) { setSelected(itemKey(target)); setFolder(target.folderId); initialAsset.current = null; }
      if ([directories, ...results].some(result => result.status === 'rejected')) setError('Não foi possível carregar todos os arquivos.');
      setLoading(false);
    });
    return () => controller.abort();
  }, [image, video, scope, library, reload, trash]);

  useKlicPageDetails('library', klicPageScope(workspaceId, clientId), { view: 'biblioteca',
    filters: { busca: query, pasta: folder || '' } });
  const activeFolder = React.useMemo(() => folders.find(item => item.id === folder), [folders, folder]);
  const needle = normalize(deferredQuery.trim());
  const folderIds = React.useMemo(() => new Set(folders.map(item => item.id)), [folders]);
  const items = React.useMemo<Item[]>(() => {
    const remoteIds = new Set(remote.map(item => item.id));
    return [...remote, ...legacy.filter(asset => !trash && !remoteIds.has(asset.id)).map((asset): LegacyItem => ({
      id: asset.id, title: asset.title, caption: asset.description || '', source: 'legacy', createdAt: asset.createdAt,
      kind: asset.type === 'image' || asset.type === 'video' ? asset.type : 'file',
      labels:asset.tags, linkedClient:asset.clientId, updatedAt:asset.updatedAt,
      url: asset.url, folderId: asset.libraryFolderId || null, mediaType:asset.mimeType, sizeBytes:asset.size,
    }))];
  }, [remote, legacy,trash]);
  const clientNames = React.useMemo(()=>new Map(clients.filter(c=>canAccess('workspace') && c.workspaceId===workspaceId && (!clientId||clientId===c.id)).map(c=>[c.id,c.name])),[clients,canAccess,workspaceId,clientId]);
  const campaignNames = React.useMemo(()=>new Map(campaigns.filter(c=>canAccess('strategy') && c.workspaceId===workspaceId && (!c.clientId||c.clientId===clientId)).map(c=>[c.id,c.name])),[campaigns,canAccess,workspaceId,clientId]);
  const index = React.useMemo(() => buildLibraryIndex(items,{
    clients:clientNames, campaigns:campaignNames, projects:new Map(projects.map(p=>[p.id,p.name]))
  }), [items,clientNames,campaignNames,projects]);
  const tags = React.useMemo(()=>Array.from(new Set(items.flatMap(i=>i.labels || []))).sort((a,b)=>a.localeCompare(b,'pt-BR')), [items]);
  const visible = React.useMemo(() => searchLibrary(index, folderIds, activeFolder?.id || null, deferredQuery,filters,order),
    [index, folderIds, activeFolder?.id, deferredQuery,filters,order]);
  const visibleFolders = React.useMemo(() => trash || filtered ? [] : folders.filter(item =>
    (needle || (item.parentId||null)===(activeFolder?.id||null)) && normalize(item.name).includes(needle))
    .sort((a,b)=>a.name.localeCompare(b.name,'pt-BR')*(order==='reverse'?-1:1)),[activeFolder, folders, needle,trash,filtered,order]);
  const labels = new Map(projects.map(p=>[p.id,p.name]));
  for(const item of remote) if(isCreation(item)&&item.documentId) labels.set(item.documentId,item.documentTitle||item.title);
  const folderPath = (id:string)=>ancestors(folders,id).map(f=>f.name).join(' / ');
  const selectable = (item:Item)=>item.source!=='legacy' && !(isCreation(item)&&item.privateReview);
  type GalleryEntry = { kind: 'folder'; folder: StudioFolder } | { kind: 'file'; item: Item };
  const entries = React.useMemo<GalleryEntry[]>(() => [...visibleFolders.map(folder => ({ kind: 'folder' as const, folder })),
    ...visible.map(item => ({ kind: 'file' as const, item }))], [visibleFolders, visible]);
  const windowed = pageWindow(entries, page, 40);
  const shownFolders = windowed.items.flatMap(entry => entry.kind === 'folder' ? [entry.folder] : []);
  const shownItems = windowed.items.flatMap(entry => entry.kind === 'file' ? [entry.item] : []);
  const active = selected ? index.byKey.get(selected) : undefined;
  function navigateFolder(id: string | null) { setFolder(id); setQuery(''); setPage(1); setFilters(emptyFilters); setPicked([]); }
  function manageFolder(target?:StudioFolder) {
    setEditing(target); setName(target?.name||''); setParent((target?target.parentId:folder)||'');
    setConfirmFolder(false); setError(''); setNewFolder(true);
  }

  async function mutate(label: string, operation: (signal: AbortSignal) => Promise<void>) {
    if (mutation.current) return;
    const controller = new AbortController(); mutation.current = controller;
    setPending(label); setError(''); setNotice('');
    try { await operation(controller.signal); }
    catch (cause) { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Não foi possível concluir.'); }
    finally { mutation.current = null; if (!controller.signal.aborted) setPending(undefined); }
  }

  async function uploadFiles(files: File[], folderId: string | null) {
    if (!files.length || !canUpload || trash || loading) return;
    await mutate('upload', async signal => {
      const failures: string[] = [];
      const interrupted:File[]=[];
      setRetry(undefined);
      let count = 0;
      for (const file of files) {
        if (signal.aborted) return;
        try {
          if (file.size > 20 * 1024 * 1024) throw new Error('excede 20 MB');
          if(!file.size || (file.type && !accept.split(',').includes(file.type))) throw new Error('arquivo vazio ou formato não aceito');
          const label = (count+failures.length+1)+'/'+files.length+' · '+file.name;
          setProgress({label,percent:0});
          const item = await library.upload(file, folderId, signal,percent=>setProgress({label,percent}));
          if (signal.aborted) return;
          setRemote(rows => [item, ...rows.filter(row => row.id !== item.id)]);
          count++;
        } catch (cause) {
          const message = cause instanceof Error ? cause.message : 'falha no envio';
          if(!/formato|vazio|20 MB|já enviado/i.test(message)) interrupted.push(file);
          failures.push(file.name+': '+message);
        }
      }
      if (signal.aborted) return;
      setProgress(undefined);
      if(interrupted.length) setRetry({files:interrupted,folderId});
      if (count) { navigateFolder(folderId); setOrder('new'); setNotice(count === 1 ? 'Arquivo adicionado.' : `${count} arquivos adicionados.`); }
      if (failures.length) setError(failures.join(' · '));
    });
  }

  const itemApi = (item: StudioCreation | LibraryUpload) => isCreation(item)
    ? studioLibraryApi(scope, item.kind === 'image' ? 'create-image' : 'create-video') : library;

  function performBatch() {
    if(!batch || !picked.length) return;
    void mutate('batch',async signal=>{
      const failures:string[]=[];
      const completed = new Set<string>();
      const modified = new Map<string,string>();
      for(const key of picked){
        if(signal.aborted) return;
        const item=index.byKey.get(key);
        if(!item || item.source==='legacy' || !selectable(item)) continue;
        try {
          if(batch==='move') modified.set(key,(await itemApi(item).move(item,destination||null,signal)).updatedAt);
          else if(batch==='purge') await itemApi(item).purge(item,signal);
          else await itemApi(item).trash(item,batch==='trash',signal);
          completed.add(key);
        } catch(cause){ failures.push(item.title+': '+(cause instanceof Error?cause.message:'falha')); }
      }
      if(signal.aborted) return;
      setRemote(rows=>batch==='move' ? rows.map(row=>completed.has(itemKey(row))?{...row,updatedAt:modified.get(itemKey(row)),folderId:destination||null}:row)
        :rows.filter(row=>!completed.has(itemKey(row))));
      setPicked(keys=>keys.filter(k=>!completed.has(k)));
      setBatch(undefined); setDestination('');
      if(completed.size) setNotice(completed.size+' arquivo(s) '+(batch==='move'?'movido(s).':batch==='restore'?'restaurado(s) na raiz.':batch==='purge'?'excluído(s) definitivamente.':'na lixeira.'));
      if(failures.length) setError(failures.slice(0,3).join(' · ')+(failures.length>3?' · Mais '+(failures.length-3)+' falhas.':''));
    });
  }
  function duplicate(item:LibraryUpload){
    void mutate('duplicate',async signal=>{
      const copy=await library.duplicate(item.id,signal);
      if(signal.aborted) return;
      setRemote(rows=>[copy,...rows]); setSelected(undefined); navigateFolder(copy.folderId);
      setOrder('new'); setNotice('Cópia criada.');
    });
  }

  function save(item: Item, details: LibraryDetails) {
    void mutate('details', async signal => {
      if (item.source === 'legacy') updateAsset(item.id, { title: details.title, description: details.caption, libraryFolderId: details.folderId || undefined });
      else {
        const updated = await itemApi(item).details(item, details, signal);
        if (signal.aborted) return;
        setRemote(rows => rows.map(row => row.id === item.id ? { ...row, ...updated } : row));
      }
      setSelected(undefined); setNotice('Alterações salvas.');
    });
  }

  function moveItem(item: Item, folderId: string | null) {
    if (item.folderId === folderId) return;
    void mutate('move', async signal => {
      if (item.source === 'legacy') updateAsset(item.id, { libraryFolderId: folderId || undefined });
      else {
        const position = await itemApi(item).move(item, folderId, signal);
        if (signal.aborted) return;
        setRemote(rows => rows.map(row => row.id === item.id ? { ...row, ...position } : row));
      }
      setNotice(folderId ? `Arquivo movido para ${folders.find(row => row.id === folderId)?.name || 'a pasta'}.` : 'Arquivo movido para a Biblioteca.');
    });
  }

  function allowDrop(event: React.DragEvent<HTMLElement>, folderId: string | null) {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault(); event.stopPropagation();
    if (pending || loading || !canUpload || trash) { event.dataTransfer.dropEffect = 'none'; return; }
    event.dataTransfer.dropEffect = 'copy';
    setDropTarget(folderId || rootDropTarget);
  }

  function leaveDrop(event: React.DragEvent<HTMLElement>, folderId: string | null) {
    if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
    setDropTarget(current => current === (folderId || rootDropTarget) ? undefined : current);
  }

  function drop(event: React.DragEvent<HTMLElement>, folderId: string | null) {
    const files = Array.from(event.dataTransfer.files);
    if (!files.length) return;
    event.preventDefault(); event.stopPropagation(); setDropTarget(undefined);
    if (!pending && !loading) void uploadFiles(files, folderId);
  }

  function startDrag(event: React.PointerEvent<HTMLElement>, item: Item) {
    if (pending || loading || trash || !editable || dragged.current || !event.isPrimary || event.button !== 0
      || !(event.target instanceof Element && event.target.closest('.lib-card-open'))) return;
    if (event.pointerType === 'touch' && !(event.target instanceof Element && event.target.closest('[data-library-grip]'))) return;
    suppressClick.current = undefined;
    dragged.current = { key: itemKey(item), pointer: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
    event.currentTarget.querySelector('button')?.setPointerCapture(event.pointerId);
  }

  function targetFor(event: React.PointerEvent<HTMLElement>, item: Item) {
    const target = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-library-destination]');
    const id = target?.dataset.libraryDestination;
    return id && (id === rootDropTarget ? item.folderId !== null : item.folderId !== id && folders.some(row => row.id === id)) ? id : undefined;
  }

  function moveDrag(event: React.PointerEvent<HTMLElement>, item: Item) {
    const current = dragged.current;
    if (!current || current.pointer !== event.pointerId || current.key !== itemKey(item)) return;
    if (!current.moved) {
      if (Math.hypot(event.clientX - current.x, event.clientY - current.y) < 6) return;
      current.moved = true;
      setDragging(current.key);
    }
    setDropTarget(targetFor(event, item));
  }

  function endDrag(event: React.PointerEvent<HTMLElement>, item: Item, commit: boolean) {
    const current = dragged.current;
    if (!current || current.pointer !== event.pointerId || current.key !== itemKey(item)) return;
    dragged.current = undefined; setDragging(undefined); setDropTarget(undefined);
    if (!current.moved) return;
    suppressClick.current = current.key;
    const target = commit && targetFor(event, item);
    if (!pending && target) moveItem(item, target === rootDropTarget ? null : target);
  }

  const pageKeys = shownItems.filter(selectable).map(itemKey);
  const pageChecked = pageKeys.length>0 && pageKeys.every(key=>picked.includes(key));
  const changeFilter = (key:keyof typeof filters,value:string)=>{
    setFilters(current=>({...current,[key]:value})); setPage(1); setPicked([]);
  };
  return <section className="clicko-library-gallery" aria-labelledby="library-title">
    <header className="lib-head">
      <div className="lib-identity"><h1 id="library-title">Biblioteca</h1>
        <p>{trash ? 'Recupere materiais excluídos.' : 'Organize suas criações e arquivos.'}</p>
      </div>
      <label className="lib-search"><Search size={17} aria-hidden="true"/><input type="search" aria-label="Pesquisar na biblioteca"
        placeholder="Buscar arquivos, pastas e etiquetas…" value={query} onChange={event => { setQuery(event.target.value); setPage(1); setPicked([]); }}/></label>
      <div className="lib-actions">
        {!trash && editable && <button className="lib-button" disabled={Boolean(pending)||loading} onClick={() => manageFolder()}><FolderPlus size={17}/>Criar pasta</button>}
        {!trash && canUpload && <button className="lib-button lib-primary" aria-busy={pending==='upload'} disabled={Boolean(pending)||loading} onClick={() => fileInput.current?.click()}><Upload size={17}/>{pending === 'upload' ? 'Enviando…' : 'Fazer upload'}</button>}
        <input ref={fileInput} type="file" hidden multiple disabled={loading||!!pending||!canUpload||trash} accept={accept} onChange={event => {
          const files = Array.from(event.currentTarget.files || []); event.currentTarget.value = '';
          void uploadFiles(files, activeFolder?.id || null);
        }}/>
      </div>
    </header>
    <div className="lib-tools">
      <div className="lib-switch">
        {['Arquivos','Lixeira'].map((label,i)=><button key={label} aria-pressed={trash===!!i} disabled={!!pending||loading} onClick={()=>{
          if(trash===!!i) return;
          navigateFolder(null); setRemote([]); setTrash(!!i); setLoading(true); setError(''); setNotice('');
        }}>{i ? <Trash2 size={15} aria-hidden/> : <Files size={15} aria-hidden/>}{label}</button>)}

      </div>
      <span className="lib-total" role="status">{loading?'…':entries.length+' '+(entries.length===1?'item':'itens')}</span>
      <button className="lib-button" aria-expanded={filterOpen} onClick={()=>setFilterOpen(!filterOpen)}><SlidersHorizontal size={15}/>Filtros{filtered?' · '+Object.values(filters).filter(Boolean).length:''}</button>
      <select aria-label="Ordenar por" value={order} onChange={e=>{setOrder(e.target.value);setPage(1);}}>
        <option value="new">Mais recentes</option><option value="old">Mais antigos</option>
        <option value="name">Nome A–Z</option><option value="reverse">Nome Z–A</option>
        <option value="big">Maior tamanho</option><option value="small">Menor tamanho</option>
      </select>
      <div className="lib-switch">
        <button aria-label="Grade" aria-pressed={!list} onClick={()=>setList(false)}><LayoutGrid size={17}/></button>
        <button aria-label="Lista" aria-pressed={list} onClick={()=>setList(true)}><List size={18}/></button>

      </div>
    </div>
    {filtered && !filterOpen && <div className="lib-applied" aria-label="Filtros aplicados">
      {Object.entries(filters).map(([key,value])=>{
        if (!value) return null;
        const field=key as keyof typeof filters;
        const label={type:'Tipo',category:'Categoria',project:'Projeto',campaign:'Campanha',client:'Cliente',label:'Etiqueta',source:'Origem',since:'De',until:'Até'}[field];
        const display=field==='project' ? labels.get(value) || 'Indisponível'
          : field==='client' ? clientNames.get(value) || 'Indisponível'
          : field==='campaign' ? campaignNames.get(value) || 'Indisponível'
          : field==='source' ? origins[value as Item['source']]
          : field==='type' ? ({image:'Imagens',video:'Vídeos',document:'Documentos',audio:'Áudios',file:'Outros'} as Record<string,string>)[value]
          : field==='since'||field==='until' ? value.split('-').reverse().join('/') : value;
        return <button key={key} aria-label={`Remover filtro ${label}: ${display}`} onClick={()=>changeFilter(field,'')}>{label}: {display}<X size={14}/></button>;
      })}
    </div>}
    {filterOpen && <div className="lib-filters lib-form">
      {campaignNames.size>0 && <label>Campanha<select value={filters.campaign} onChange={e=>changeFilter('campaign',e.target.value)}><option value="">Todas</option>
        {[...campaignNames].map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>}
      {clientNames.size>0 && <label>Cliente<select value={filters.client} onChange={e=>changeFilter('client',e.target.value)}><option value="">Todos</option>
        {[...clientNames].map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>}
      <label>Etiqueta<select value={filters.label} onChange={e=>changeFilter('label',e.target.value)}><option value="">Todas</option>
        {tags.map(tag=><option key={tag}>{tag}</option>)}</select></label>
      <label>Origem<select value={filters.source} onChange={e=>changeFilter('source',e.target.value)}><option value="">Todas</option>
        {Object.entries(origins).map(([key,name])=><option key={key} value={key}>{name}</option>)}</select></label>
      <label>Tipo<select value={filters.type} onChange={e=>changeFilter('type',e.target.value)}><option value="">Todos</option>
        <option value="image">Imagens</option><option value="video">Vídeos</option><option value="document">Documentos</option><option value="audio">Áudios</option><option value="file">Outros</option></select></label>
      <label>Categoria<select value={filters.category} onChange={e=>changeFilter('category',e.target.value)}><option value="">Todas</option>
        {[...new Set(items.map(i=>i.category).filter(Boolean))].sort().map(c=><option key={c}>{c}</option>)}</select></label>
      <label>Projeto<select value={filters.project} onChange={e=>changeFilter('project',e.target.value)}><option value="">Todos</option>
        {[...labels].map(([id,title])=><option key={id} value={id}>{title}</option>)}</select></label>
      <div className="lib-period" role="group" aria-label="Data de criação">
        <label>De<input type="date" max={filters.until} value={filters.since} onChange={e=>changeFilter('since',e.target.value)}/></label>
        <label>Até<input type="date" min={filters.since} value={filters.until} onChange={e=>changeFilter('until',e.target.value)}/></label>
      </div>
      <button className="lib-button" onClick={()=>{setFilters(emptyFilters);setPage(1);setPicked([]);}}>Limpar filtros</button>

    </div>}
    {editable && (pageKeys.length>0||picked.length>0) && <div className="lib-bulk">
      {pageKeys.length>0 && <label><input type="checkbox" checked={pageChecked} onChange={()=>setPicked(keys=>pageChecked?keys.filter(k=>!pageKeys.includes(k)):[...new Set([...keys,...pageKeys])])}/> Selecionar página</label>}
      {picked.length>0 && <><strong role="status">{picked.length} {picked.length===1?'selecionado':'selecionados'}</strong>
        {!trash && <button className="lib-button" disabled={!!pending} onClick={()=>setBatch('move')}><FolderInput size={15}/>Mover</button>}
        <button className="lib-button" disabled={!!pending} onClick={()=>setBatch(trash?'restore':'trash')}>{trash?<RotateCcw size={15}/>:<Trash2 size={15}/>}{trash?'Restaurar':'Excluir'}</button>
        {trash && <button className="lib-button" disabled={!!pending} onClick={()=>setBatch('purge')}><Trash2 size={15}/>Excluir definitivamente</button>}
        <button className="lib-icon-button" aria-label="Limpar seleção" onClick={()=>setPicked([])}><X size={16}/></button></>}
    </div>}
    {progress && <div className="lib-progress" role="status">{progress.label} · {progress.percent===100?'Salvando…':progress.percent+'%'}<progress max={100} value={progress.percent}/></div>}
    {retry && !trash && <button className="lib-button" disabled={!!pending} onClick={()=>void uploadFiles(retry.files,retry.folderId)}>Reenviar pendentes ({retry.files.length})</button>}
    {activeFolder && <div className="lib-location"><button className="lib-button lib-root-target" data-library-destination={rootDropTarget} data-drop-active={dropTarget === rootDropTarget}
      onDragOver={event => allowDrop(event, null)} onDragLeave={event => leaveDrop(event, null)} onDrop={event => drop(event, null)}
      onClick={() => navigateFolder(null)} title="Voltar para a Biblioteca ou soltar aqui para retirar da pasta"><ArrowLeft size={16}/>Biblioteca</button>
      {ancestors(folders,activeFolder.id).slice(0,-1).map(f=><button className="lib-button" key={f.id} data-library-destination={f.id} onClick={()=>navigateFolder(f.id)}>{f.name}</button>)}
      <span aria-hidden="true">/</span><strong>{activeFolder.name}</strong>{editable && <button className="lib-icon-button" aria-label="Editar pasta atual" onClick={()=>manageFolder(activeFolder)}><PencilLine size={15}/></button>}</div>}
    {error && !active && !newFolder && <p className="lib-message" role="alert">{error} {loading ? '' : <button className="lib-button" onClick={() => setReload(value => value + 1)}>Atualizar</button>}</p>}
    {notice && <p className="lib-notice" role="status"><Check size={16} aria-hidden="true"/>{notice}</p>}
    {loading && <p className="lib-message" role="status">Carregando a Biblioteca…</p>}
    {loading && !shownItems.length && <p role="status">Carregando arquivos…</p>}
    <div className="lib-grid-area" data-file-drop={dropTarget === (activeFolder?.id || rootDropTarget) && !dragging}
      onDragOver={event => allowDrop(event, activeFolder?.id || null)} onDragLeave={event => leaveDrop(event, activeFolder?.id || null)}
      onDrop={event => drop(event, activeFolder?.id || null)}>
    {shownFolders.length>0 && <><h2 className="lib-section">Pastas</h2>
    <ul className="lib-directories" aria-label="Pastas">
      {shownFolders.map(directory => <li key={directory.id} className="lib-card" data-library-destination={directory.id} data-drop-active={dropTarget === directory.id}
        onDragOver={event => allowDrop(event, directory.id)} onDragLeave={event => leaveDrop(event, directory.id)} onDrop={event => drop(event, directory.id)}>
        <button type="button" className="lib-card-open" onClick={() => navigateFolder(directory.id)} aria-label={`Abrir pasta ${directory.name}`}>
        <span className="lib-square lib-folder"><Folder size={38} strokeWidth={1.35}/></span><span className="lib-card-copy"><strong title={directory.name}>{directory.name}</strong><small>Pasta</small></span>
      </button>{editable && <button aria-label={'Gerenciar pasta '+directory.name} className="lib-folder-edit lib-icon-button" disabled={!!pending} onClick={()=>manageFolder(directory)}><PencilLine size={15}/></button>}</li>)}
    </ul></>}
    {shownItems.length>0 && <h2 className="lib-section">{trash?'Arquivos excluídos':needle||filtered?'Resultados':'Arquivos'}</h2>}
    <ul className={list?'lib-grid lib-list':'lib-grid'} aria-label="Arquivos" aria-busy={query !== deferredQuery || loading}>
      {shownItems.map(item => <li key={itemKey(item)} className="lib-card lib-file-card" data-dragging={dragging === itemKey(item)} data-movable={editable && !trash && !pending && !loading}
        onPointerDown={event => startDrag(event, item)} onPointerMove={event => moveDrag(event, item)}
        onPointerUp={event => endDrag(event, item, true)} onPointerCancel={event => endDrag(event, item, false)}
        onLostPointerCapture={event => endDrag(event, item, false)}>
        <button type="button" className="lib-card-open" onClick={event => {
          if (event.detail > 0 && suppressClick.current === itemKey(item)) { suppressClick.current = undefined; return; }
          setError(''); setSelected(itemKey(item));
        }} aria-label={`Abrir ${item.title}`}>
          <span className="lib-square"><Thumbnail item={item} scope={scope}/><span className="lib-card-edit" aria-hidden="true"><Expand size={14}/></span></span>
          <span className="lib-card-copy"><strong title={item.title}>{item.title}</strong>{item.caption && <small title={item.caption}>{item.caption}</small>}<span className="lib-card-grip" data-library-grip aria-hidden="true"><GripVertical size={15}/></span></span>
          <span className="lib-meta"><span>{fileFormat(item)}</span><span>{fileSize(item.sizeBytes)}</span><time>{new Date(item.createdAt).toLocaleDateString('pt-BR')}</time></span>
          {(item.category || !!item.labels?.length) && <span className="lib-category" title={[item.category,...(item.labels||[])].filter(Boolean).join(' · ')}>
            {[item.category,...(item.labels||[]).slice(0,2).map(tag=>'#'+tag)].filter(Boolean).join(' · ')}
            {item.labels && item.labels.length>2 && ' +'+(item.labels.length-2)}
          </span>}
        </button>
        {editable && selectable(item) && <input className="lib-check" type="checkbox" aria-label={'Selecionar '+item.title} checked={picked.includes(itemKey(item))}
          onChange={()=>setPicked(keys=>keys.includes(itemKey(item))?keys.filter(k=>k!==itemKey(item)):[...keys,itemKey(item)])}/>}
      </li>)}
    </ul>
    <ListPagination label="itens" {...windowed} onPage={setPage} disabled={Boolean(pending) || loading || query !== deferredQuery}/>
    {windowed.pages > 1 && folders.length > 40 && <p className="lib-pagination-hint">Abra um arquivo para escolher qualquer pasta, inclusive de outra página.</p>}
    {!loading && !entries.length && !error && <div className="lib-empty">
      <div className="lib-stack" aria-hidden="true">{needle||filtered ? <SearchX/> : trash ? <Trash2/> : <><Image/><Film/><Folder/></>}</div>
      <strong>{needle||filtered ? 'Nenhum resultado' : trash?'A lixeira está vazia':activeFolder ? 'Esta pasta está vazia' : 'Sua biblioteca está vazia'}</strong>
      <p>{needle||filtered ? 'Tente outro termo ou ajuste os filtros.' : trash?'Os arquivos excluídos podem ser restaurados aqui.':canUpload?'Arraste arquivos para cá ou use Fazer upload. Até 20 MB por arquivo.':'Nenhum arquivo disponível neste contexto.'}</p>
      {(needle||filtered) && <button className="lib-button" onClick={()=>{setQuery('');setFilters(emptyFilters);setPage(1);setPicked([]);}}>Limpar busca e filtros</button>}
    </div>}
    </div>
    {batch && <LibraryDialog title={batch==='purge'?'Excluir definitivamente?':batch==='move'?'Mover arquivos':batch==='trash'?'Enviar para a lixeira?':'Restaurar arquivos?'} close={()=>{if(!pending)setBatch(undefined);}}>
      <div className="lib-form"><p>{picked.length} arquivo(s). {batch==='trash'?'Os originais continuam disponíveis aos projetos vinculados.':batch==='restore'?'Os arquivos voltarão para a raiz.':''}</p>
      {batch==='purge' && <><p>Esta ação não pode ser desfeita. Materiais protegidos ou em uso permanecerão na lixeira.</p>
        <ul className="max-h-32 overflow-auto break-words">{picked.map(key=><li key={key}>{index.byKey.get(key)?.title}</li>)}</ul></>}
      {batch==='move' && <label>Destino<select value={destination} onChange={e=>setDestination(e.target.value)}><option value="">Biblioteca</option>
        {folders.map(f=><option key={f.id} value={f.id}>{folderPath(f.id)}</option>)}</select></label>}
      <footer>{batch==='purge' && <button className="lib-button" disabled={!!pending} onClick={()=>setBatch(undefined)}>Cancelar</button>}
        <button className="lib-button lib-primary" disabled={!!pending} onClick={performBatch}>{pending?'Processando…':batch==='purge'?'Excluir definitivamente':'Confirmar'}</button></footer></div>
    </LibraryDialog>}
    {newFolder && <LibraryDialog title={editing?'Gerenciar pasta':'Criar pasta'} close={() => { if (!pending) { setNewFolder(false); setName(''); setError(''); } }}>
      <form className="lib-form" onSubmit={event => { event.preventDefault(); void mutate('folder', async signal => {
        if(editing && confirmFolder) {
          if(legacy.some(asset=>asset.libraryFolderId===editing.id)) throw new Error('Mova os arquivos antigos antes de excluir a pasta.');
          await library.removeFolder(editing.id,signal);
          if(signal.aborted) return;
          setFolders(rows=>rows.filter(f=>f.id!==editing.id)); navigateFolder(editing.parentId||null);
          setNewFolder(false); setNotice('Pasta excluída.'); return;
        }
        const next = editing?await library.editFolder(editing.id,name.trim(),parent||null,signal):await library.create(name.trim(), signal,parent||null);
        if (signal.aborted) return;
        setFolders(rows => [...rows.filter(f=>f.id!==next.id),next]);
        setNewFolder(false); setName(''); navigateFolder(next.id); setNotice(editing?'Pasta atualizada.':'Pasta criada.');
      }); }}>
        {confirmFolder?<p>Excluir a pasta “{editing?.name}”? Só pastas vazias podem ser excluídas.</p>:<>
          <label>Nome da pasta<input autoFocus required maxLength={80} value={name} onChange={event => setName(event.target.value)}/></label>
          <label>Local<select value={parent} onChange={e=>setParent(e.target.value)}><option value="">Biblioteca</option>
            {folders.filter(f=>!editing||!ancestors(folders,f.id).some(a=>a.id===editing.id)).map(f=><option key={f.id} value={f.id}>{folderPath(f.id)}</option>)}</select></label>
        </>}
        {error && <p role="alert">{error}</p>}
        <footer>{editing && <button type="button" className="lib-button" disabled={!!pending} onClick={()=>{setError('');setConfirmFolder(!confirmFolder);}}>{confirmFolder?'Voltar':'Excluir pasta'}</button>}
        <button className="lib-button lib-primary" disabled={Boolean(pending) || (!confirmFolder && !name.trim())}>{confirmFolder?'Confirmar exclusão':editing?'Salvar pasta':'Criar pasta'}</button></footer>
      </form>
    </LibraryDialog>}
    {active && <ItemDialog key={itemKey(active)} item={active} scope={scope} folders={folders} busy={!!pending} error={error}
      projects={projects} editable={editable&&!trash} duplicate={canUpload&&!trash?duplicate:undefined}
      purge={editable&&trash&&selectable(active)?()=>{setSelected(undefined);setPicked([itemKey(active)]);setBatch('purge');}:undefined}
      remove={editable&&selectable(active)?()=>{setSelected(undefined);setPicked([itemKey(active)]);setBatch(trash?'restore':'trash');}:undefined}
      save={details => save(active, details)} close={() => { if (!pending) { setSelected(undefined); setError(''); } }} onOpenStudio={onOpenStudio}/>}
  </section>;
}

function media(item: Item, scope: Scope, download = false) {
  if (item.source === 'legacy') return item.url;
  return isCreation(item) ? (item.privateReview ? undefined : creationContentUrl(item, scope, download)) : uploadContentUrl(item.id, scope, download);
}

function Thumbnail({ item, scope }: { item: Item; scope: Scope }) {
  const url = media(item, scope);
  const icon = isCreation(item) && item.privateReview ? LockKeyhole : item.kind === 'video' ? Film : item.kind === 'image' ? Image : FileText;
  const Icon = icon;
  const host = React.useRef<HTMLSpanElement>(null);
  const [near, setNear] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  React.useEffect(() => {
    if (!host.current || item.kind !== 'video' || !url) return;
    if (!('IntersectionObserver' in window)) { setNear(true); return; }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { setNear(true); observer.disconnect(); }
    }, { rootMargin: '120px' });
    observer.observe(host.current);
    return () => observer.disconnect();
  }, [url, item.kind]);
  return <span className="lib-thumb" ref={host} aria-hidden="true">
    <Icon className="lib-file-icon" size={35} strokeWidth={1.35}/>
    {url && !failed && (item.kind === 'video' && near ? <video src={`${url}#t=0.25`} draggable={false} muted playsInline preload="metadata" onError={() => setFailed(true)}/>
      : item.kind === 'image' ? <img src={url} alt="" draggable={false} loading="lazy" decoding="async" onError={() => setFailed(true)}/> : null)}
    {url && item.kind === 'video' && <span className="lib-play"><Play size={15} fill="currentColor"/></span>}
  </span>;
}

function LibraryDialog({ title, close, children }: { title: string; close: () => void; children: React.ReactNode }) {
  const dialog = React.useRef<HTMLDialogElement>(null);
  const titleId = React.useId();
  React.useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  return <dialog className="lib-dialog" ref={dialog} aria-labelledby={titleId} onCancel={event => { event.preventDefault(); close(); }}>
    <div className="lib-dialog-body">
      <header><h2 id={titleId}>{title}</h2><button className="lib-icon-button" aria-label="Fechar" onClick={close}><X size={19}/></button></header>
      {children}
    </div>
  </dialog>;
}

function TextPreview({url}:{url:string}) {
  const [text,setText]=React.useState('Carregando texto…');
  React.useEffect(()=>{
    const controller=new AbortController();
    fetch(url,{signal:controller.signal,headers:{Range:'bytes=0-65535'}}).then(async response=>{
      if(!response.ok) throw new Error();
      const value=await response.text();
      if(!controller.signal.aborted) setText(value.slice(0,65536)+(value.length>=65536?'…':''));
    }).catch(()=>{if(!controller.signal.aborted)setText('Prévia indisponível.');});
    return ()=>controller.abort();
  },[url]);
  return <pre>{text}</pre>;
}

function ItemDialog({ item, scope, folders, busy, error, save, close, onOpenStudio, projects,editable,duplicate,remove,purge }: {
  purge?:()=>void;
  projects:OperationalProject[]; editable:boolean; duplicate?:(item:LibraryUpload)=>void; remove?:()=>void;
  item: Item; scope: Scope; folders: StudioFolder[]; busy: boolean; error: string;
  save: (details: LibraryDetails) => void; close: () => void; onOpenStudio?: () => void;
}) {
  const [title, setTitle] = React.useState(item.title);
  const [caption, setCaption] = React.useState((item.caption || '').slice(0, 300));
  const [folderId, setFolderId] = React.useState(item.folderId || '');
  const [category,setCategory]=React.useState(item.category||'');
  const [tagText,setTagText]=React.useState((item.labels||[]).join(', '));
  const labels=tagText.split(',').map(tag=>tag.trim().replace(/\s+/g,' ')).filter(Boolean);
  const invalidTags=item.source!=='legacy' && (labels.length>20 || labels.some(tag=>tag.length>40));
  const [linkedProject,setLinkedProject]=React.useState(item.linkedProject||'');
  const [linkedCampaign,setLinkedCampaign]=React.useState(item.linkedCampaign||'');
  const [linkedClient,setLinkedClient]=React.useState(item.linkedClient||'');
  const {campaigns,clients}=useOperations();
  const clientChoices=clients.filter(c=>c.workspaceId===scope.workspaceId && (!scope.clientId||c.id===scope.clientId));
  const campaignChoices=campaigns.filter(c=>c.workspaceId===scope.workspaceId && (!c.clientId || scope.clientId===c.clientId)
    && (!linkedClient || !c.clientId || linkedClient===c.clientId));
  const {canAccess}=useGovernance();
  const [previewError, setPreviewError] = React.useState(false);
  const project = isCreation(item) ? creationEditorUrl(item) : undefined;
  const review = isCreation(item) && (item.privateReview || (item.review && item.review !== 'passed'));
  const url = media(item, scope);
  const download = media(item, scope, true);
  const changed = title.trim() !== item.title || caption.trim() !== (item.caption || '') || folderId !== (item.folderId || '')
    || tagText !== (item.labels||[]).join(', ')
    || category.trim()!==(item.category||'') || linkedProject!==(item.linkedProject||'') || linkedCampaign!==(item.linkedCampaign||'') || linkedClient!==(item.linkedClient||'');
  return <LibraryDialog title={item.title} close={close}>
    <div className="lib-media-column">
    <div className="lib-detail-preview">{previewError ? <p role="alert">Não foi possível carregar a prévia.</p>
      : item.kind === 'video' && url ? <video src={url} controls playsInline preload="metadata" aria-label={item.title} onError={() => setPreviewError(true)}/>
      : item.kind === 'image' && url ? <img src={url} alt={item.title} onError={() => setPreviewError(true)}/>
      : item.source==='upload' && url && item.mediaType==='text/plain'?<TextPreview url={url}/>
      : item.source==='upload' && url && item.mediaType==='application/pdf'?<a className="lib-button" href={url} target="_blank" rel="noopener noreferrer">Visualizar PDF em nova aba</a>
      : item.source==='upload' && url && item.mediaType?.startsWith('audio/')?<audio controls src={url} onError={()=>setPreviewError(true)}/>
      : <p>{isCreation(item) && item.privateReview ? 'A prévia privada fica no projeto original.' : 'Este arquivo não tem prévia.'}</p>}</div>
    <dl className="lib-facts">
      <div><dt>Formato e tamanho</dt><dd>{fileFormat(item)} · {fileSize(item.sizeBytes)}</dd></div>
      <div><dt>Origem</dt><dd>{origins[item.source]}{item.documentTitle && ' · '+item.documentTitle}</dd></div>
      <div><dt>Criação</dt><dd>{new Date(item.createdAt).toLocaleString('pt-BR')}</dd></div>
      <div><dt>Modificação</dt><dd>{item.updatedAt ? new Date(item.updatedAt).toLocaleString('pt-BR') : 'Não registrada'}</dd></div>
      <div><dt>Responsável</dt><dd>{item.ownerName || 'Não registrado'}</dd></div>
      <div><dt>Pasta</dt><dd>{ancestors(folders,item.folderId).map(f=>f.name).join(' / ') || 'Biblioteca'}</dd></div>
      {item.linkedClient && canAccess('workspace') && <div><dt>Cliente</dt><dd>{clientChoices.find(c=>c.id===item.linkedClient)?.name || 'Indisponível'}</dd></div>}
      {item.linkedProject && <div><dt>Projeto</dt><dd>{projects.find(p=>p.id===item.linkedProject)?.name || 'Indisponível'}</dd></div>}
      {item.linkedCampaign && canAccess('strategy') && <div><dt>Campanha</dt><dd>{campaignChoices.find(c=>c.id===item.linkedCampaign)?.name || 'Indisponível'}</dd></div>}
      {!!item.adKits?.length && <div><dt>Kits de anúncios</dt><dd>{item.adKits.join(' · ')}</dd></div>}
    </dl>
    {!!item.labels?.length && <div className="lib-tags">{item.labels.map((tag,i)=><span key={i}>#{tag}</span>)}</div>}
    {(project || download || (item.source === 'legacy' && onOpenStudio)) && <div className="lib-detail-actions">
      {project ? <a className="lib-button" href={project}><PencilLine size={16}/>{review ? 'Abrir projeto para revisar' : 'Editar projeto'}</a>
        : item.source === 'legacy' && onOpenStudio ? <button className="lib-button" onClick={onOpenStudio}>Abrir Studios</button> : null}
      {download && <a className="lib-button" href={download} download><Download size={16}/>Baixar arquivo</a>}
      {duplicate && item.source==='upload' && !item.studioMaterial && <button className="lib-button" disabled={busy} onClick={()=>duplicate(item)}><Copy size={15}/>Duplicar</button>}
      {remove && <button className="lib-button" disabled={busy} onClick={remove}>{item.trashed?'Restaurar':'Excluir'}</button>}
      {purge && <button className="lib-button" disabled={busy} onClick={purge}><Trash2 size={15}/>Excluir definitivamente</button>}
    </div>}
    {!editable && item.caption && <p>{item.caption}</p>}
    </div>
    {editable && <form className="lib-form" onSubmit={event => { event.preventDefault(); save({ title: title.trim(), caption: caption.trim(), folderId: folderId || null,
      labels,category:category.trim(),linkedProject:linkedProject||null,linkedCampaign:linkedCampaign||null,linkedClient:linkedClient||null }); }}>
      <label>Título<input required maxLength={240} value={title} onChange={event => setTitle(event.target.value)}/></label>
      <label>Legenda <span>(opcional)</span><textarea maxLength={300} rows={2} placeholder="Sem legenda" value={caption} onChange={event => setCaption(event.target.value)}/></label>
      <label>Pasta<select value={folderId} onChange={event => setFolderId(event.target.value)}><option value="">Sem pasta</option>{folders.map(directory => <option key={directory.id} value={directory.id}>{ancestors(folders,directory.id).map(f=>f.name).join(' / ')}</option>)}</select></label>
      {item.source!=='legacy' && <label>Etiquetas<input aria-label="Etiquetas" aria-invalid={invalidTags} value={tagText} placeholder="Ex.: verão, campanha" onChange={e=>setTagText(e.target.value)}/>
        <small role={invalidTags?'alert':undefined}>Até 20 etiquetas de 40 caracteres, separadas por vírgulas.</small></label>}
      {item.source!=='legacy' && <div className="lib-related">
        <label>Categoria<input value={category} maxLength={60} placeholder="Opcional" onChange={e=>setCategory(e.target.value)}/></label>
        {projects.length>0 && <label>Projeto<select value={linkedProject} onChange={e=>setLinkedProject(e.target.value)}><option value="">Sem vínculo</option>
          {linkedProject&&!projects.some(p=>p.id===linkedProject)&&<option value={linkedProject}>Indisponível</option>}
          {projects.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
        {canAccess('workspace') && clientChoices.length>0 && <label>Cliente<select value={linkedClient} onChange={e=>{
          setLinkedClient(e.target.value);
          const linked=campaignChoices.find(c=>c.id===linkedCampaign);
          if(e.target.value && linked?.clientId && linked.clientId!==e.target.value) setLinkedCampaign('');
        }}><option value="">Sem vínculo</option>
          {linkedClient&&!clientChoices.some(c=>c.id===linkedClient)&&<option value={linkedClient}>Indisponível</option>}
          {clientChoices.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
        {canAccess('strategy') && campaignChoices.length>0 && <label>Campanha<select value={linkedCampaign} onChange={e=>setLinkedCampaign(e.target.value)}><option value="">Sem vínculo</option>
          {linkedCampaign&&!campaignChoices.some(c=>c.id===linkedCampaign)&&<option value={linkedCampaign}>Indisponível</option>}
          {campaignChoices.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
      </div>}
      {item.source!=='legacy' && <small>Vínculos organizam este material. Não alteram permissões nem compartilham o arquivo.</small>}
      {error && <p role="alert">{error}</p>}
      <footer><button type="submit" className="lib-button lib-primary" disabled={busy || invalidTags || !changed || !title.trim()}>{busy ? 'Salvando…' : 'Salvar alterações'}</button></footer>
    </form>}
  </LibraryDialog>;
}
