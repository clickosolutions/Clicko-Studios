import React from 'react';
import { canonicalJson, type PrivateDraftData, type PrivateDraftDocument } from './privateDrafts';

type Status = 'loading' | 'local' | 'synced' | 'saving' | 'conflict' | 'offline';
type DraftVersion = Pick<PrivateDraftDocument, 'revision' | 'updatedAt' | 'checksum'>;
export type PrivateDraftSync = { status: Status; storage: string; updatedAt?: string; history: DraftVersion[]; error: string; push(): Promise<void>; pull(): Promise<void>; restore(revision:number): Promise<void> };
export function usePrivateDraftSync({ workspaceId, userId, ready, data, hasLocal, apply }: {
  workspaceId: string; userId: string; ready: boolean; data: PrivateDraftData; hasLocal: boolean; apply(data: PrivateDraftData): void;
}): PrivateDraftSync {
  const identity = `${workspaceId}:${userId}`, latest = React.useRef(data), active = React.useRef(identity);
  latest.current = data; active.current = identity;
  const revision = React.useRef(0), enabled = React.useRef(false), baseline = React.useRef(''), busy = React.useRef(false);
  const epoch = React.useRef(0), applying = React.useRef('');
  const [status, setStatus] = React.useState<Status>('loading'), [error, setError] = React.useState(''), [storage, setStorage] = React.useState(''), [updatedAt,setUpdated] = React.useState<string>();
  const [tick, bump] = React.useReducer(n => n + 1, 0);
  const [history,setHistory] = React.useState<DraftVersion[]>([]);
  const marker = `clicko:private-drafts:${identity}:checksum`;
  async function request(method = 'GET', body?: unknown, suffix = '') {
    const response = await fetch('/api/operations/private-drafts'+suffix, { method, credentials: 'same-origin', headers: { 'Content-Type':'application/json', 'x-workspace-id':workspaceId }, ...(body ? {body:JSON.stringify(body)} : {}) });
    const value = await response.json().catch(() => ({}));
    if (!response.ok) throw Object.assign(new Error(value.error || 'A sincronização não foi confirmada. Os dados locais foram preservados.'), {status:response.status});
    return value as { document: PrivateDraftDocument | null; storage: string; history?: DraftVersion[] };
  }
  function accept(doc: PrivateDraftDocument, mode: string, restore: boolean) {
    const encoded = canonicalJson(doc.data);
    revision.current = doc.revision; baseline.current = encoded; enabled.current = true; applying.current = restore ? encoded : '';
    try { localStorage.setItem(marker, doc.checksum); } catch { /* The database remains authoritative once confirmed. */ }
    setStorage(mode); setUpdated(doc.updatedAt); setError(''); setStatus('synced');
    if (restore) apply(doc.data);
  }
  React.useEffect(() => {
    let live = true; enabled.current = false; busy.current = false; revision.current = 0; applying.current = '';
    setStatus('loading'); setError(''); setUpdated(undefined); setStorage('');setHistory([]);
    if (!ready || !userId) return;
    epoch.current++;
    const start = canonicalJson(latest.current);
    void (async () => {
      try {
        const remote = await request(); if (!live || active.current !== identity) return;
        setStorage(remote.storage);setHistory(remote.history || []);
        if (!remote.document) { setStatus('local'); return; }
        revision.current = remote.document.revision;
        const local = canonicalJson(latest.current), server = canonicalJson(remote.document.data);
        let unchangedSinceSync = false;
        try {
          const checksum = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(local));
          unchangedSinceSync = Array.from(new Uint8Array(checksum), v => v.toString(16).padStart(2,'0')).join('') === localStorage.getItem(marker);
        } catch { /* Without a verifiable base, require an explicit conflict choice. */ }
        if (!live || active.current !== identity) return;
        if (local === server || local === start && (!hasLocal || unchangedSinceSync)) accept(remote.document, remote.storage, local !== server);
        else { setStatus('conflict'); setError('Há dados locais e uma versão diferente no servidor. Nenhuma versão foi substituída.'); }
      } catch (failure) { if (live && active.current === identity) { setStatus('offline'); setError((failure as Error).message); } }
    })();
    return () => { live = false; enabled.current = false; epoch.current++; };
  }, [identity, ready]);

  async function save(force: boolean) {
    if (!ready || busy.current || !userId) return;
    const scope = identity, generation = epoch.current; busy.current = true; setStatus('saving');
    const value = latest.current;
    try {
      if (force) {
        // Backup BEFORE opting in to migrate local records; never clear legacy storage.
        localStorage.setItem(`clicko:private-drafts:${scope}:pre-migration:${crypto.randomUUID()}`, JSON.stringify(value));
        const remote = await request(); if (active.current !== scope || epoch.current !== generation) return;
        revision.current = remote.document?.revision || 0;
      }
      const remote = await request('PUT', { expectedRevision:revision.current, data:value });
      if (active.current !== scope || epoch.current !== generation) return;
      if (!remote.document) throw new Error('O servidor não confirmou a versão.');
      accept(remote.document, remote.storage, false);
      setHistory([]); // Refresh the version list on the next read, never offer stale revision choices.
    } catch (failure) {
      if (active.current === scope && epoch.current === generation) { enabled.current = false; setStatus((failure as {status?:number}).status === 409 ? 'conflict' : 'offline'); setError((failure as Error).message); }
    } finally { if (active.current === scope && epoch.current === generation) { busy.current = false; bump(); } }
  }
  async function pull() {
    if (!ready || busy.current) return;
    const scope = identity, generation = epoch.current; busy.current = true;
    try {
      const remote = await request(); if (active.current !== scope || epoch.current !== generation) return;
      setHistory(remote.history || []);
      if (!remote.document) throw new Error('Este perfil ainda não possui uma versão no servidor.');
      localStorage.setItem(`clicko:private-drafts:${scope}:pre-restore:${crypto.randomUUID()}`, JSON.stringify(latest.current));
      accept(remote.document, remote.storage, true);
    } catch (failure) { if (active.current === scope && epoch.current === generation) { setError((failure as Error).message); setStatus('offline'); } }
    finally { if (active.current === scope && epoch.current === generation) busy.current = false; }
  }
  async function restore(selectedRevision:number) {
    if (!ready || busy.current || !userId) return;
    const scope=identity,generation=epoch.current;busy.current=true;setStatus('saving');
    try {
      localStorage.setItem(`clicko:private-drafts:${scope}:pre-restore:${crypto.randomUUID()}`,JSON.stringify(latest.current));
      const remote=await request();if(active.current!==scope || epoch.current!==generation)return;
      if(!remote.document)throw new Error('Este perfil ainda não possui uma versão no servidor.');
      const restored=await request('POST',{expectedRevision:remote.document.revision,revision:selectedRevision},'/restore');
      if(active.current!==scope || epoch.current!==generation)return;
      if(!restored.document)throw new Error('O servidor não confirmou a recuperação.');
      accept(restored.document,restored.storage,true);setHistory([]);
    }catch(failure){if(active.current===scope && epoch.current===generation){enabled.current=false;setError((failure as Error).message);setStatus((failure as {status?:number}).status===409?'conflict':'offline');}}
    finally{if(active.current===scope && epoch.current===generation){busy.current=false;bump();}}
  }
  const encoded = React.useMemo(()=>canonicalJson(data),[data]);
  React.useEffect(() => {
    if (applying.current) { if (applying.current !== encoded) return; applying.current = ''; }
    if (!ready || !enabled.current || busy.current || encoded === baseline.current) return;
    const timer = setTimeout(() => void save(false), 800);
    return () => clearTimeout(timer);
  }, [encoded, identity, ready, tick]);
  return { status, storage, updatedAt, history, error, push: () => save(true), pull, restore };
}
