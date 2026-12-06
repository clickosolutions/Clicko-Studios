import React from 'react';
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
type LegacyItem = LibraryDetails & { id: string; createdAt: string; kind: 'image' | 'video' | 'file'; source: 'legacy'; url?: string };
type Item = StudioCreation | LibraryUpload | LegacyItem;
const accept = 'image/png,image/jpeg,image/webp,video/mp4,application/pdf,text/plain,audio/wav,audio/mpeg,audio/flac';
const isCreation = (item: Item): item is StudioCreation => item.source === 'export' || item.source === 'generated';
const rootDropTarget = 'library:root';

export function LibraryGallery({ onOpenStudio }: { onOpenStudio?: () => void }) {
  const { activeAccount, canAccess, currentUser } = useGovernance();
  const { activeClient, assets, updateAsset } = useOperations();
  const image = canAccess('create-image');
  const video = canAccess('create-video');
  return <Gallery key={JSON.stringify([currentUser?.id, activeAccount.workspaceId, activeClient?.id, image, video])}
    workspaceId={activeAccount.workspaceId} clientId={activeClient?.id} image={image} video={video}
    legacy={assets.filter(asset => !asset.clientId || asset.clientId === activeClient?.id)} updateAsset={updateAsset} onOpenStudio={onOpenStudio}/>;
}

function Gallery({ workspaceId, clientId, image, video, legacy, updateAsset, onOpenStudio }: Scope & {
  image: boolean; video: boolean; legacy: LibraryAsset[];
  updateAsset: (id: string, values: Partial<LibraryAsset>) => void; onOpenStudio?: () => void;
}) {
  const scope = React.useMemo(() => ({ workspaceId, clientId }), [workspaceId, clientId]);
  const library = React.useMemo(() => studioLibraryApi(scope, 'library'), [scope]);
  const [remote, setRemote] = React.useState<(StudioCreation | LibraryUpload)[]>([]);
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
      library.folders(signal), library.uploads(signal),
      image ? studioLibraryApi(scope, 'create-image').list('image', signal) : empty,
      video ? studioLibraryApi(scope, 'create-video').list('video', signal) : empty,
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
  }, [image, video, scope, library, reload]);

  useKlicPageDetails('library', klicPageScope(workspaceId, clientId), { view: 'biblioteca',
    filters: { busca: query, pasta: folder || '' } });
  const activeFolder = React.useMemo(() => folders.find(item => item.id === folder), [folders, folder]);
  const needle = normalize(deferredQuery.trim());
  const folderIds = React.useMemo(() => new Set(folders.map(item => item.id)), [folders]);
  const items = React.useMemo<Item[]>(() => {
    const remoteIds = new Set(remote.map(item => item.id));
    return [...remote, ...legacy.filter(asset => !remoteIds.has(asset.id)).map((asset): LegacyItem => ({
      id: asset.id, title: asset.title, caption: asset.description || '', source: 'legacy', createdAt: asset.createdAt,
      kind: asset.type === 'image' || asset.type === 'video' ? asset.type : 'file',
      url: asset.url, folderId: asset.libraryFolderId || null,
    }))];
  }, [remote, legacy]);
  const index = React.useMemo(() => buildLibraryIndex(items), [items]);
  const visible = React.useMemo(() => searchLibrary(index, folderIds, activeFolder?.id || null, deferredQuery),
    [index, folderIds, activeFolder?.id, deferredQuery]);
  const visibleFolders = React.useMemo(() => activeFolder ? [] : folders.filter(item => !needle || normalize(item.name).includes(needle)),
    [activeFolder, folders, needle]);
  type GalleryEntry = { kind: 'folder'; folder: StudioFolder } | { kind: 'file'; item: Item };
  const entries = React.useMemo<GalleryEntry[]>(() => [...visibleFolders.map(folder => ({ kind: 'folder' as const, folder })),
    ...visible.map(item => ({ kind: 'file' as const, item }))], [visibleFolders, visible]);
  const windowed = pageWindow(entries, page, 40);
  const shownFolders = windowed.items.flatMap(entry => entry.kind === 'folder' ? [entry.folder] : []);
  const shownItems = windowed.items.flatMap(entry => entry.kind === 'file' ? [entry.item] : []);
  const active = selected ? index.byKey.get(selected) : undefined;
  function navigateFolder(id: string | null) { setFolder(id); setQuery(''); setPage(1); }

  async function mutate(label: string, operation: (signal: AbortSignal) => Promise<void>) {
    if (mutation.current) return;
    const controller = new AbortController(); mutation.current = controller;
    setPending(label); setError(''); setNotice('');
    try { await operation(controller.signal); }
    catch (cause) { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Não foi possível concluir.'); }
    finally { mutation.current = null; if (!controller.signal.aborted) setPending(undefined); }
  }

  async function uploadFiles(files: File[], folderId: string | null) {
    if (!files.length) return;
    await mutate('upload', async signal => {
      const failures: string[] = [];
      let count = 0;
      for (const file of files) {
        if (signal.aborted) return;
        try {
          if (file.size > 20 * 1024 * 1024) throw new Error('excede 20 MB');
          const item = await library.upload(file, folderId, signal);
          if (signal.aborted) return;
          setRemote(rows => [item, ...rows.filter(row => row.id !== item.id)]);
          count++;
        } catch (cause) { failures.push(`${file.name}: ${cause instanceof Error ? cause.message : 'falha no envio'}`); }
      }
      if (signal.aborted) return;
      if (count) { setQuery(''); setPage(1); setNotice(count === 1 ? 'Arquivo adicionado.' : `${count} arquivos adicionados.`); }
      if (failures.length) setError(failures.join(' · '));
    });
  }

  const itemApi = (item: StudioCreation | LibraryUpload) => isCreation(item)
    ? studioLibraryApi(scope, item.kind === 'image' ? 'create-image' : 'create-video') : library;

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
        setRemote(rows => rows.map(row => row.id === item.id ? { ...row, folderId: position.folderId } : row));
      }
      setNotice(folderId ? `Arquivo movido para ${folders.find(row => row.id === folderId)?.name || 'a pasta'}.` : 'Arquivo movido para a Biblioteca.');
    });
  }

  function allowDrop(event: React.DragEvent<HTMLElement>, folderId: string | null) {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault(); event.stopPropagation();
    if (pending || loading) { event.dataTransfer.dropEffect = 'none'; return; }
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
    if (pending || loading || dragged.current || !event.isPrimary || event.button !== 0) return;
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

  return <section className="clicko-library-gallery" aria-labelledby="library-title">
    <header className="lib-head">
      <h1 id="library-title">Biblioteca</h1>
      <label className="lib-search"><Search size={17} aria-hidden="true"/><input type="search" aria-label="Pesquisar na biblioteca"
        placeholder="Pesquisar arquivos e pastas…" value={query} onChange={event => { setQuery(event.target.value); setPage(1); }}/></label>
      <div className="lib-actions">
        <button className="lib-button" disabled={Boolean(pending)} onClick={() => { setError(''); setNewFolder(true); }}><FolderPlus size={17}/>Criar pasta</button>
        <button className="lib-button lib-primary" disabled={Boolean(pending)} onClick={() => fileInput.current?.click()}><Upload size={17}/>{pending === 'upload' ? 'Enviando…' : 'Fazer upload'}</button>
        <input ref={fileInput} type="file" hidden multiple accept={accept} onChange={event => {
          const files = Array.from(event.currentTarget.files || []); event.currentTarget.value = '';
          void uploadFiles(files, activeFolder?.id || null);
        }}/>
      </div>
    </header>
    {activeFolder && <div className="lib-location"><button className="lib-button lib-root-target" data-library-destination={rootDropTarget} data-drop-active={dropTarget === rootDropTarget}
      onDragOver={event => allowDrop(event, null)} onDragLeave={event => leaveDrop(event, null)} onDrop={event => drop(event, null)}
      onClick={() => navigateFolder(null)} title="Voltar para a Biblioteca ou soltar aqui para retirar da pasta"><ArrowLeft size={16}/>Biblioteca</button><span aria-hidden="true">/</span><strong>{activeFolder.name}</strong></div>}
    {error && !active && !newFolder && <p className="lib-message" role="alert">{error} {loading ? '' : <button className="lib-button" onClick={() => setReload(value => value + 1)}>Atualizar</button>}</p>}
    {notice && <p className="lib-notice" role="status"><Check size={16} aria-hidden="true"/>{notice}</p>}
    {loading && <p className="lib-message" role="status">Carregando a Biblioteca…</p>}
    <div className="lib-grid-area" data-file-drop={dropTarget === (activeFolder?.id || rootDropTarget) && !dragging}
      onDragOver={event => allowDrop(event, activeFolder?.id || null)} onDragLeave={event => leaveDrop(event, activeFolder?.id || null)}
      onDrop={event => drop(event, activeFolder?.id || null)}>
    <ul className="lib-grid" aria-label="Pastas e arquivos" aria-busy={query !== deferredQuery || loading}>
      {shownFolders.map(directory => <li key={directory.id} className="lib-card" data-library-destination={directory.id} data-drop-active={dropTarget === directory.id}
        onDragOver={event => allowDrop(event, directory.id)} onDragLeave={event => leaveDrop(event, directory.id)} onDrop={event => drop(event, directory.id)}>
        <button type="button" className="lib-card-open" onClick={() => navigateFolder(directory.id)} aria-label={`Abrir pasta ${directory.name}`}>
        <span className="lib-square lib-folder"><Folder size={38} strokeWidth={1.35}/></span><span className="lib-card-copy"><strong title={directory.name}>{directory.name}</strong></span>
      </button></li>)}
      {shownItems.map(item => <li key={itemKey(item)} className="lib-card lib-file-card" data-dragging={dragging === itemKey(item)} data-movable={!pending && !loading}
        onPointerDown={event => startDrag(event, item)} onPointerMove={event => moveDrag(event, item)}
        onPointerUp={event => endDrag(event, item, true)} onPointerCancel={event => endDrag(event, item, false)}
        onLostPointerCapture={event => endDrag(event, item, false)}>
        <button type="button" className="lib-card-open" onClick={event => {
          if (event.detail > 0 && suppressClick.current === itemKey(item)) { suppressClick.current = undefined; return; }
          setError(''); setSelected(itemKey(item));
        }} aria-label={`Abrir ${item.title}`}>
          <span className="lib-square"><Thumbnail item={item} scope={scope}/><span className="lib-card-edit" aria-hidden="true"><PencilLine size={14}/></span></span>
          <span className="lib-card-copy"><strong title={item.title}>{item.title}</strong>{item.caption && <small title={item.caption}>{item.caption}</small>}<span className="lib-card-grip" data-library-grip aria-hidden="true"><GripVertical size={15}/></span></span>
        </button>
      </li>)}
    </ul>
    <ListPagination label="itens" {...windowed} onPage={setPage} disabled={Boolean(pending) || loading || query !== deferredQuery}/>
    {windowed.pages > 1 && folders.length > 40 && <p className="lib-pagination-hint">Abra um arquivo para escolher qualquer pasta, inclusive de outra página.</p>}
    {!loading && !visible.length && !visibleFolders.length && <div className="lib-empty"><Folder size={30} strokeWidth={1.4}/><strong>{needle ? 'Nenhum resultado' : activeFolder ? 'Esta pasta está vazia' : 'Sua biblioteca está vazia'}</strong><p>{needle ? 'Tente outro nome, título ou legenda.' : 'Arraste arquivos para cá ou use Fazer upload.'}</p></div>}
    </div>
    {newFolder && <LibraryDialog title="Criar pasta" close={() => { if (!pending) { setNewFolder(false); setName(''); setError(''); } }}>
      <form className="lib-form" onSubmit={event => { event.preventDefault(); void mutate('folder', async signal => {
        const next = await library.create(name.trim(), signal);
        if (signal.aborted) return;
        setFolders(rows => [...rows, next].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')));
        setNewFolder(false); setName(''); navigateFolder(next.id); setNotice('Pasta criada.');
      }); }}>
        <label>Nome da pasta<input autoFocus required maxLength={80} value={name} onChange={event => setName(event.target.value)}/></label>
        {error && <p role="alert">{error}</p>}
        <footer><button className="lib-button lib-primary" disabled={Boolean(pending) || !name.trim()}>Criar pasta</button></footer>
      </form>
    </LibraryDialog>}
    {active && <ItemDialog key={itemKey(active)} item={active} scope={scope} folders={folders} busy={pending === 'details'} error={error}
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

function ItemDialog({ item, scope, folders, busy, error, save, close, onOpenStudio }: {
  item: Item; scope: Scope; folders: StudioFolder[]; busy: boolean; error: string;
  save: (details: LibraryDetails) => void; close: () => void; onOpenStudio?: () => void;
}) {
  const [title, setTitle] = React.useState(item.title);
  const [caption, setCaption] = React.useState((item.caption || '').slice(0, 300));
  const [folderId, setFolderId] = React.useState(item.folderId || '');
  const [previewError, setPreviewError] = React.useState(false);
  const project = isCreation(item) ? creationEditorUrl(item) : undefined;
  const review = isCreation(item) && (item.privateReview || (item.review && item.review !== 'passed'));
  const url = media(item, scope);
  const download = media(item, scope, true);
  const changed = title.trim() !== item.title || caption.trim() !== (item.caption || '') || folderId !== (item.folderId || '');
  return <LibraryDialog title={item.title} close={close}>
    <div className="lib-detail-preview">{previewError ? <p role="alert">Não foi possível carregar a prévia.</p>
      : item.kind === 'video' && url ? <video src={url} controls playsInline preload="metadata" aria-label={item.title} onError={() => setPreviewError(true)}/>
      : item.kind === 'image' && url ? <img src={url} alt={item.title} onError={() => setPreviewError(true)}/>
      : <p>{isCreation(item) && item.privateReview ? 'A prévia privada fica no projeto original.' : 'Este arquivo não tem prévia.'}</p>}</div>
    {(project || download || (item.source === 'legacy' && onOpenStudio)) && <div className="lib-detail-actions">
      {project ? <a className="lib-button" href={project}><PencilLine size={16}/>{review ? 'Abrir projeto para revisar' : 'Editar projeto'}</a>
        : item.source === 'legacy' && onOpenStudio ? <button className="lib-button" onClick={onOpenStudio}>Abrir Studios</button> : null}
      {download && <a className="lib-button" href={download} download><Download size={16}/>Baixar arquivo</a>}
    </div>}
    <form className="lib-form" onSubmit={event => { event.preventDefault(); save({ title: title.trim(), caption: caption.trim(), folderId: folderId || null }); }}>
      <label>Título<input required maxLength={240} value={title} onChange={event => setTitle(event.target.value)}/></label>
      <label>Legenda <span>(opcional)</span><textarea maxLength={300} rows={2} placeholder="Sem legenda" value={caption} onChange={event => setCaption(event.target.value)}/></label>
      <label>Pasta<select value={folderId} onChange={event => setFolderId(event.target.value)}><option value="">Sem pasta</option>{folders.map(directory => <option key={directory.id} value={directory.id}>{directory.name}</option>)}</select></label>
      {error && <p role="alert">{error}</p>}
      <footer><button type="submit" className="lib-button lib-primary" disabled={busy || !changed || !title.trim()}>{busy ? 'Salvando…' : 'Salvar alterações'}</button></footer>
    </form>
  </LibraryDialog>;
}
