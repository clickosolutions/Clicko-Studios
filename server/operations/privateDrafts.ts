import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { Pool } from 'pg';
import { AtomicJsonStore } from '../atomicJsonStore';
import { authenticate, assertGovernanceAccess, type AuthContext } from '../governance';
import { requireWriteOrigin } from '../security/http';
import { canonicalJson, draftCollections, type PrivateDraftData, type PrivateDraftDocument } from '../../src/operations/privateDrafts';
import { hasPermission } from '../../src/security/accessControl';
import { postgresTransport, monitorPostgresPool } from '../security/postgres';

type Owner = { workspaceId: string; userId: string };
type DraftState = { version: 1; owner: Owner; current: PrivateDraftDocument | null; history: PrivateDraftDocument[] };
export interface PrivateDraftRepository {
  mode: string; read(owner: Owner): Promise<DraftState>;
  change(owner: Owner, revision: number, data: PrivateDraftData): Promise<PrivateDraftDocument>;
  close?(): Promise<void>;
  check?(): Promise<void>;
}
const failure = (code: string, status = 422): never => { throw Object.assign(new Error(code), { status, code }); };
const empty = (owner: Owner): DraftState => ({ version: 1, owner: { ...owner }, current: null, history: [] });
export function validatePrivateDrafts(input: unknown, workspaceId: string): input is PrivateDraftData {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !draftCollections.includes(key as any))) return false;
  let nodes = 0;
  const walk = (value: unknown, depth = 0): boolean => {
    if (++nodes > 100000 || depth > 18) return false;
    if (typeof value === 'string') return value.length <= 256000;
    if (value === null || typeof value === 'boolean' || typeof value === 'number' && Number.isFinite(value)) return true;
    if (Array.isArray(value)) return value.length <= 5000 && value.every(row => walk(row, depth + 1));
    return !!value && typeof value === 'object' && Object.entries(value).every(([key, row]) =>
      !/^(?:__proto__|constructor|prototype|access[_-]?token|refresh[_-]?token|session[_-]?token|password|password[_-]?hash|api[_-]?key|private[_-]?key|client[_-]?secret|authorization|cookie|credentials)$/i.test(key)
      && (key !== 'workspaceId' || row === workspaceId) && walk(row, depth + 1));
  };
  return draftCollections.every(key => {
    const rows = (input as PrivateDraftData)[key];
    return Array.isArray(rows) && rows.length <= 2000 && rows.every(row => !!row && typeof row === 'object' && typeof row.id === 'string' && row.id.length > 0)
      && new Set(rows.map(row => row.id)).size === rows.length;
  }) && walk(input) && Buffer.byteLength(canonicalJson(input)) <= 2_000_000;
}
function validState(input: unknown): input is DraftState {
  const row = input as DraftState;
  if (!row || row.version !== 1 || !row.owner?.workspaceId || !row.owner.userId || !Array.isArray(row.history) || row.history.length > 9) return false;
  return [row.current, ...row.history].filter(Boolean).every(doc => Number.isInteger(doc!.revision) && doc!.revision > 0
    && Number.isFinite(Date.parse(doc!.updatedAt)) && validatePrivateDrafts(doc!.data, row.owner.workspaceId)
    && doc!.checksum === createHash('sha256').update(canonicalJson(doc!.data)).digest('hex'));
}
function advance(row: DraftState, revision: number, data: PrivateDraftData) {
  if ((row.current?.revision || 0) !== revision) failure('DRAFT_REVISION_CONFLICT', 409);
  if (!validatePrivateDrafts(data, row.owner.workspaceId)) failure('DRAFT_DATA_INVALID');
  if (row.current) row.history = [row.current, ...row.history].slice(0, 9);
  row.current = { revision: revision + 1, updatedAt: new Date().toISOString(), checksum: createHash('sha256').update(canonicalJson(data)).digest('hex'), data: structuredClone(data) };
  return row.current;
}
export class LocalPrivateDraftRepository implements PrivateDraftRepository {
  mode = 'json-single-server'; private memory = new Map<string, DraftState>();
  constructor(private root: string | null) {
    if (root) for (const publicRoot of ['public', 'dist']) {
      const relative = path.relative(path.resolve(publicRoot), path.resolve(root));
      if (!relative || !relative.startsWith('..') && !path.isAbsolute(relative)) throw new Error('PRIVATE_DRAFT_STORAGE_REQUIRED');
    }
    if (!root) this.mode = 'memory-test';
  }
  private filename(owner: Owner) { return path.join(this.root!, createHash('sha256').update(JSON.stringify([owner.workspaceId, owner.userId])).digest('hex') + '.json'); }
  async read(owner: Owner) {
    const row = this.root && existsSync(this.filename(owner)) ? new AtomicJsonStore(this.filename(owner), validState).load(empty(owner))
      : structuredClone(this.memory.get(JSON.stringify(owner)) || empty(owner));
    if (row.owner.workspaceId !== owner.workspaceId || row.owner.userId !== owner.userId) failure('DRAFT_SCOPE_INVALID', 403);
    return row;
  }
  async change(owner: Owner, revision: number, data: PrivateDraftData) {
    // No await between reading and saving this local single-process critical section.
    const key = JSON.stringify(owner), filename = this.root ? this.filename(owner) : null;
    const store = filename ? new AtomicJsonStore(filename, validState) : undefined;
    const row = store ? store.load(empty(owner)) : structuredClone(this.memory.get(key) || empty(owner));
    if (row.owner.workspaceId !== owner.workspaceId || row.owner.userId !== owner.userId) failure('DRAFT_SCOPE_INVALID', 403);
    const result = advance(row, revision, data);
    store?.save(row); this.memory.set(key, row); return structuredClone(result);
  }
}
export class PostgresPrivateDraftRepository implements PrivateDraftRepository {
  mode = 'postgres'; private pool: Pool; private ready: Promise<unknown>;
  constructor(connectionString: string) {
    this.pool = new Pool({ ...postgresTransport(connectionString,true), max: 3, connectionTimeoutMillis: 10000, statement_timeout: 10000 });
    monitorPostgresPool(this.pool,'private-drafts');
    this.ready = this.pool.query(`CREATE TABLE IF NOT EXISTS clicko_private_drafts (
      workspace_id text NOT NULL, user_id text NOT NULL, revision integer NOT NULL CHECK(revision>=0),
      data jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(workspace_id,user_id),
      CHECK(octet_length(data::text)<=22000000)
    )`);
    void this.ready.catch(()=>undefined);
  }
  async check() { await this.ready; await this.pool.query('SELECT 1'); }
  async read(owner: Owner) {
    await this.ready;
    const row = (await this.pool.query('SELECT data FROM clicko_private_drafts WHERE workspace_id=$1 AND user_id=$2', [owner.workspaceId, owner.userId])).rows[0]?.data || empty(owner);
    if (!validState(row) || row.owner.workspaceId !== owner.workspaceId || row.owner.userId !== owner.userId) failure('DRAFT_STORE_INVALID', 503);
    return row;
  }
  async change(owner: Owner, revision: number, data: PrivateDraftData) {
    await this.ready; const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('INSERT INTO clicko_private_drafts(workspace_id,user_id,revision,data) VALUES($1,$2,0,$3) ON CONFLICT DO NOTHING', [owner.workspaceId, owner.userId, JSON.stringify(empty(owner))]);
      const row = (await client.query('SELECT data FROM clicko_private_drafts WHERE workspace_id=$1 AND user_id=$2 FOR UPDATE', [owner.workspaceId, owner.userId])).rows[0].data;
      if (!validState(row) || row.owner.workspaceId !== owner.workspaceId || row.owner.userId !== owner.userId) failure('DRAFT_STORE_INVALID', 503);
      const result = advance(row, revision, data);
      await client.query('UPDATE clicko_private_drafts SET data=$3,revision=$4,updated_at=now() WHERE workspace_id=$1 AND user_id=$2', [owner.workspaceId, owner.userId, JSON.stringify(row), result.revision]);
      await client.query('COMMIT'); return result;
    } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
  }
  async close() { await this.pool.end(); }
}

function access(auth: AuthContext, data: PrivateDraftData) {
  const allowed = (clientId: string) => auth.user.role === 'master' || auth.user.scope?.allClients || auth.user.scope?.clientIds.includes(clientId);
  for (const key of draftCollections) for (const row of data[key]) {
    const clientId = key === 'clients' ? row.id : (row as {clientId?:string}).clientId;
    if (clientId && !allowed(clientId)) failure('DRAFT_CLIENT_ACCESS_DENIED', 403);
  }
}
export function createPrivateDraftRouter(repository: PrivateDraftRepository) {
  const router = Router(); router.use(authenticate, requireWriteOrigin);
  router.use((_req, res, next) => { res.setHeader('Cache-Control', 'private, no-store'); next(); });
  router.all(['/', '/restore'], async (req, res) => {
    try {
      const auth = (req as typeof req & {auth:AuthContext}).auth;
      assertGovernanceAccess(auth, {});
      if (req.header('x-workspace-id') !== auth.workspaceId) failure('DRAFT_SCOPE_CHANGED', 409);
      const owner = { workspaceId: auth.workspaceId, userId: auth.user.id };
      if (req.method === 'GET' && req.path === '/') {
        const row = await repository.read(owner); if (row.current) access(auth, row.current.data);
        return res.json({ document: row.current, history: row.history.map(({data:_data,...metadata}) => metadata), storage: repository.mode });
      }
      if (!(req.method === 'PUT' && req.path === '/' || req.method === 'POST' && req.path === '/restore')) return res.status(405).json({ code: 'METHOD_NOT_ALLOWED' });
      if (!hasPermission(auth.user, 'content.create')) failure('DRAFT_WRITE_DENIED', 403);
      if (req.path === '/restore') {
        if (!Number.isInteger(req.body?.expectedRevision) || req.body.expectedRevision < 1 || !Number.isInteger(req.body?.revision)) failure('DRAFT_DATA_INVALID');
        const row = await repository.read(owner);
        if (row.current?.revision !== req.body.expectedRevision) failure('DRAFT_REVISION_CONFLICT', 409);
        const previous = row.history.find(doc => doc.revision === req.body.revision);
        if (!previous) failure('DRAFT_VERSION_NOT_FOUND', 404);
        access(auth, previous.data);
        return res.json({ document: await repository.change(owner, req.body.expectedRevision, previous.data), storage:repository.mode });
      }
      if (!Number.isInteger(req.body?.expectedRevision) || req.body.expectedRevision < 0 || !validatePrivateDrafts(req.body?.data, owner.workspaceId)) failure('DRAFT_DATA_INVALID');
      access(auth, req.body.data);
      return res.json({ document: await repository.change(owner, req.body.expectedRevision, req.body.data), storage: repository.mode });
    } catch (error) {
      const failure = error as {status?:number;code?:string};
      res.status(failure.status || 503).json({ code: failure.code || 'DRAFT_SERVICE_UNAVAILABLE', error: failure.status === 409 ? 'Há outra versão no servidor. Seus dados locais foram preservados; escolha qual versão manter.' : 'Não foi possível acessar ou salvar os rascunhos deste perfil. Os dados locais foram preservados.' });
    }
  });
  return router;
}

export function privateDraftRepository(): PrivateDraftRepository {
  if (process.env.NODE_ENV === 'production') {
    const database = process.env.CLICKO_OPERATIONS_DATABASE_URL || process.env.SOCIAL_DATABASE_URL;
    if (!database) throw new Error('PRIVATE_DRAFT_DATABASE_REQUIRED');
    return new PostgresPrivateDraftRepository(database);
  }
  return new LocalPrivateDraftRepository(process.env.NODE_ENV === 'test' ? null : path.join(process.env.CLICKO_LOCAL_DATA_DIR || '.clicko-data', 'private-drafts'));
}
