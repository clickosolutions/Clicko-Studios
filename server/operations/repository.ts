import path from "node:path";
import { Pool } from "pg";
import { postgresTransport, monitorPostgresPool } from '../security/postgres';
import { validRuntime } from './automationRuntime';
import { AtomicJsonStore } from "../atomicJsonStore";
import {
  emptyOperations,
  type OperationsState,
} from "../../src/operations/contracts";

export interface OperationsRepository {
  mode: "memory-test" | "json-single-server" | "postgres";
  read(workspaceId: string): Promise<OperationsState>;
  change<T>(
    workspaceId: string,
    mutate: (state: OperationsState) => T,
  ): Promise<T>;
  close?(): Promise<void>;
  check?(): Promise<void>;
  workspaces?(): Promise<string[]>;
}
type Snapshot = { version: 1; workspaces: OperationsState[] };
export function validOperations(value: unknown): value is OperationsState {
  if (!value || typeof value !== "object") return false;
  const row = value as OperationsState;
  if (typeof row.workspaceId !== "string" || !row.workspaceId) return false;
  if (!validRuntime(row.automationRuntime, row.workspaceId)) return false;
  const object = (item: unknown) =>
    Boolean(item && typeof item === "object" && !Array.isArray(item));
  const string = (item: unknown) => typeof item === "string";
  const date = (item: unknown) =>
    string(item) && Number.isFinite(Date.parse(item as string));
  const nullable = (item: unknown) => item === null || string(item);
  const entity = (item: {
    id: string;
    workspaceId: string;
    revision: number;
    createdAt: string;
    updatedAt: string;
  }) =>
    object(item) &&
    string(item.id) &&
    Boolean(item.id) &&
    item.workspaceId === row.workspaceId &&
    Number.isInteger(item.revision) &&
    item.revision >= 1 &&
    date(item.createdAt) &&
    date(item.updatedAt);
  if (
    !["projects", "tasks", "inbox", "monitors", "events"].every(
      (key) =>
        Array.isArray(row[key]) &&
        row[key].length <= 10000 &&
        row[key].every(
          (item: unknown) =>
            object(item) && string((item as { id?: unknown }).id),
        ) &&
        new Set(row[key].map((item) => item.id)).size === row[key].length,
    )
  )
    return false;
  if (
    !row.projects.every(
      (item) =>
        entity(item) &&
        nullable(item.clientId) &&
        string(item.name) &&
        string(item.description) &&
        string(item.createdBy) &&
        nullable(item.dueDate) &&
        ["active", "completed", "archived"].includes(item.status),
    )
  )
    return false;
  const projects = new Map(row.projects.map((item) => [item.id, item]));
  if (
    !row.tasks.every(
      (item) =>
        entity(item) &&
        projects.has(item.projectId) &&
        projects.get(item.projectId)!.clientId === item.clientId &&
        string(item.title) &&
        string(item.description) &&
        nullable(item.assigneeId) &&
        nullable(item.dueDate) &&
        ["todo", "in_progress", "review", "done"].includes(item.status) &&
        ["low", "normal", "high", "urgent"].includes(item.priority) &&
        Array.isArray(item.links) &&
        item.links.length <= 20 &&
        item.links.every(
          (link) =>
            object(link) &&
            ["calendar", "approvals", "library", "automations"].includes(
              link.kind,
            ) &&
            string(link.id) &&
            string(link.label),
        ) &&
        Array.isArray(item.comments) &&
        item.comments.length <= 200 &&
        item.comments.every(
          (comment) =>
            object(comment) &&
            string(comment.id) &&
            string(comment.authorId) &&
            string(comment.authorName) &&
            string(comment.body) &&
            date(comment.createdAt),
        ),
    )
  )
    return false;
  if (
    !row.inbox.every(
      (item) =>
        entity(item) &&
        nullable(item.clientId) &&
        string(item.connectionId) &&
        string(item.providerThreadId) &&
        string(item.title) &&
        string(item.author) &&
        nullable(item.assigneeId) &&
        [
          "instagram",
          "facebook",
          "youtube",
          "tiktok",
          "linkedin",
          "threads",
          "pinterest",
          "x",
        ].includes(item.provider) &&
        ["comment", "direct"].includes(item.kind) &&
        ["open", "pending", "resolved"].includes(item.status) &&
        ["general", "sales", "support", "feedback"].includes(item.category) &&
        Array.isArray(item.messages) &&
        item.messages.length <= 200 &&
        item.messages.every(
          (message) =>
            object(message) &&
            string(message.id) &&
            string(message.author) &&
            string(message.body) &&
            date(message.createdAt) &&
            ["inbound", "outbound"].includes(message.direction),
        ),
    )
  )
    return false;
  if (
    !row.monitors.every(
      (item) =>
        entity(item) &&
        nullable(item.clientId) &&
        string(item.createdBy) &&
        string(item.name) &&
        string(item.term) &&
        ["keyword", "competitor"].includes(item.kind) &&
        ["BR", "GLOBAL"].includes(item.region) &&
        nullable(item.url),
    )
  )
    return false;
  return row.events.every(
    (item) =>
      string(item.id) &&
      string(item.resourceId) &&
      string(item.action) &&
      string(item.actorId) &&
      date(item.createdAt),
  );
}
const validSnapshot = (value: unknown): value is Snapshot =>
  Boolean(
    value &&
    (value as Snapshot).version === 1 &&
    Array.isArray((value as Snapshot).workspaces) &&
    (value as Snapshot).workspaces.every(validOperations) &&
    new Set((value as Snapshot).workspaces.map((row) => row.workspaceId))
      .size === (value as Snapshot).workspaces.length,
  );

/** Same crash-safe persistence used by governance; no seeded operational data. */
export class LocalOperationsRepository implements OperationsRepository {
  readonly mode: OperationsRepository["mode"];
  private state: Snapshot = { version: 1, workspaces: [] };
  private disk?: AtomicJsonStore<Snapshot>;
  constructor(filename: string | null) {
    this.mode = filename ? "json-single-server" : "memory-test";
    if (filename) {
      const resolved = path.resolve(filename);
      for (const directory of ["public", "dist"]) {
        const relative = path.relative(path.resolve(directory), resolved);
        if (
          !relative ||
          (!relative.startsWith(".." + path.sep) &&
            relative !== ".." &&
            !path.isAbsolute(relative))
        )
          throw new Error("OPERATIONS_PRIVATE_STORAGE_REQUIRED");
      }
      this.disk = new AtomicJsonStore(resolved, validSnapshot);
      this.state = this.disk.load(this.state);
    }
  }
  async read(workspaceId: string) {
    return structuredClone(
      this.state.workspaces.find((row) => row.workspaceId === workspaceId) ||
        emptyOperations(workspaceId),
    );
  }
  async workspaces() { return this.state.workspaces.map(row => row.workspaceId); }
  async change<T>(
    workspaceId: string,
    mutate: (state: OperationsState) => T,
  ): Promise<T> {
    const next = structuredClone(this.state);
    let row = next.workspaces.find((item) => item.workspaceId === workspaceId);
    if (!row) {
      row = emptyOperations(workspaceId);
      next.workspaces.push(row);
    }
    const result = mutate(row);
    this.disk?.save(next); // On failure neither in-memory state nor a success response is committed.
    this.state = next;
    return structuredClone(result);
  }
}

export class PostgresOperationsRepository implements OperationsRepository {
  readonly mode = "postgres" as const;
  private pool: Pool;
  private ready: Promise<unknown>;
  constructor(connectionString: string) {
    this.pool = new Pool({
      ...postgresTransport(connectionString,process.env.NODE_ENV==='production' || process.env.SOCIAL_DATABASE_SSL!=='disable'),
      max: 3,
      connectionTimeoutMillis: 10000,
      statement_timeout:10000,
    });
    this.ready = this.pool.query(
      "CREATE TABLE IF NOT EXISTS clicko_operations (workspace_id text PRIMARY KEY, data jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now())",
    );
    monitorPostgresPool(this.pool,'operations');void this.ready.catch(()=>undefined);
  }
  async check(){await this.ready;await this.pool.query('SELECT 1');}
  async read(workspaceId: string) {
    await this.ready;
    const result = await this.pool.query(
      "SELECT data FROM clicko_operations WHERE workspace_id=$1",
      [workspaceId],
    );
    const row = result.rows[0]?.data ?? emptyOperations(workspaceId);
    if (!validOperations(row) || row.workspaceId !== workspaceId)
      throw new Error("OPERATIONS_STORE_INVALID");
    return row;
  }
  async workspaces() {
    await this.ready;
    return (await this.pool.query('SELECT workspace_id FROM clicko_operations ORDER BY workspace_id LIMIT 10000')).rows.map(row => String(row.workspace_id));
  }
  async change<T>(
    workspaceId: string,
    mutate: (state: OperationsState) => T,
  ): Promise<T> {
    await this.ready;
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        "INSERT INTO clicko_operations(workspace_id,data) VALUES($1,$2) ON CONFLICT DO NOTHING",
        [workspaceId, JSON.stringify(emptyOperations(workspaceId))],
      );
      const result = await client.query(
        "SELECT data FROM clicko_operations WHERE workspace_id=$1 FOR UPDATE",
        [workspaceId],
      );
      const row = result.rows[0].data;
      if (!validOperations(row) || row.workspaceId !== workspaceId)
        throw new Error("OPERATIONS_STORE_INVALID");
      const value = mutate(row);
      if (
        !validOperations(row) ||
        Buffer.byteLength(JSON.stringify(row)) > 8_000_000
      )
        throw new Error("OPERATIONS_STORE_LIMIT");
      await client.query(
        "UPDATE clicko_operations SET data=$2,updated_at=now() WHERE workspace_id=$1",
        [workspaceId, JSON.stringify(row)],
      );
      await client.query("COMMIT");
      return value;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
  async close() {
    await this.pool.end();
  }
}

let active: OperationsRepository | undefined;
export async function closeOperationsRepository() {
  const repository = active;
  active = undefined;
  await repository?.close?.();
}
export function operationsRepository(): OperationsRepository {
  if (active) return active;
  const database =
    process.env.CLICKO_OPERATIONS_DATABASE_URL ||
    process.env.SOCIAL_DATABASE_URL;
  if (process.env.NODE_ENV === "production") {
    if (!database) throw new Error("OPERATIONS_DATABASE_REQUIRED");
    return (active = new PostgresOperationsRepository(database));
  }
  const directory =
    process.env.CLICKO_LOCAL_DATA_DIR ||
    (process.env.CLICKO_GOVERNANCE_DATA_FILE
      ? path.dirname(process.env.CLICKO_GOVERNANCE_DATA_FILE)
      : ".clicko-data");
  return (active = new LocalOperationsRepository(
    process.env.NODE_ENV === "test"
      ? null
      : process.env.CLICKO_OPERATIONS_DATA_FILE ||
          path.join(directory, "operations.json"),
  ));
}
