import { randomUUID } from "node:crypto";
import { enqueueRuntimeEvent } from './automationRuntime';
import { runtimeTriggers } from '../../src/automations/runtimeContracts';
import {
  canAccessNavigation,
  hasPermission,
} from "../../src/security/accessControl";
import type { WorkspaceMember } from "../../src/types";
import {
  priorities,
  taskStatuses,
  type InboxThread,
  type OperationLink,
  type OperationalProject,
  type OperationalTask,
  type OperationsState,
  type RadarMonitor,
} from "../../src/operations/contracts";
import type { OperationsRepository } from "./repository";

export class OperationError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
export type OperationActor = {
  workspaceId: string;
  user: WorkspaceMember;
  accountType: "personal" | "company";
};
export type OperationDirectory = {
  clientOwned: (workspaceId: string, id: string) => boolean;
  members: (actor: OperationActor) => WorkspaceMember[];
};
const fail = (code: string, status: number, message: string): never => {
  throw new OperationError(code, status, message);
};
const scope = (
  user: WorkspaceMember,
  kind: "client" | "project" | "socialAccount",
  id: string,
) =>
  user.role === "master" ||
  Boolean(
    user.scope?.[
      kind === "client"
        ? "allClients"
        : kind === "project"
          ? "allProjects"
          : "allSocialAccounts"
    ] || user.scope?.[`${kind}Ids`]?.includes(id),
  );
const text = (value: unknown, max: number, required = false): string =>
  typeof value === "string" &&
  value.trim().length <= max &&
  (!required || Boolean(value.trim()))
    ? value.trim()
    : fail("INVALID_INPUT", 422, "Preencha os campos com valores válidos.");
const body = (input: unknown): Record<string, unknown> =>
  input && typeof input === "object" && !Array.isArray(input)
    ? (input as Record<string, unknown>)
    : fail("INVALID_INPUT", 422, "Dados inválidos.");
const oneOf = <T extends string>(value: unknown, values: readonly T[]): T =>
  values.includes(value as T)
    ? (value as T)
    : fail("INVALID_INPUT", 422, "Opção inválida.");
const day = (value: unknown): string | null => {
  if (value === null || value === undefined || value === "") return null;
  if (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
  )
    return value;
  return fail("INVALID_DATE", 422, "Informe uma data válida.");
};
function revision(row: { revision: number }, expected: unknown) {
  if (!Number.isInteger(expected) || row.revision !== expected)
    fail(
      "REVISION_CONFLICT",
      409,
      "Este item mudou. Atualize os dados antes de salvar novamente.",
    );
}
function permit(actor: OperationActor, write = false) {
  if (!hasPermission(actor.user, write ? "content.edit" : "clients.read"))
    fail(
      "PERMISSION_DENIED",
      403,
      "Você não tem permissão para esta operação.",
    );
}
function audit(
  state: OperationsState,
  actor: OperationActor,
  id: string,
  action: string,
) {
  const event = {
    id: randomUUID(),
    resourceId: id,
    action,
    actorId: actor.user.id,
    createdAt: new Date().toISOString(),
  };
  state.events.unshift(event);
  if (runtimeTriggers.includes(action as any)) {
    const resource = state.tasks.find(row => row.id === id) || state.projects.find(row => row.id === id);
    enqueueRuntimeEvent(state, { id: event.id, type: action as any, resourceId: id, clientId: resource?.clientId || null, createdAt: event.createdAt });
  }
  state.events = state.events.slice(0, 500);
}
export class OperationsService {
  constructor(
    readonly repository: OperationsRepository,
    readonly directory: OperationDirectory,
  ) {}
  async events(actor: OperationActor) {
    if (!hasPermission(actor.user, "audit.read"))
      fail(
        "PERMISSION_DENIED",
        403,
        "Sem permissão para consultar registros de auditoria.",
      );
    const state = await this.repository.read(actor.workspaceId);
    const projects = state.projects.filter((row) =>
      this.projectVisible(actor, row),
    );
    const projectIds = new Set(projects.map((row) => row.id));
    const allowed = new Set([
      ...projectIds,
      ...state.tasks
        .filter((row) => projectIds.has(row.projectId))
        .map((row) => row.id),
      ...state.inbox
        .filter((row) => this.inboxVisible(actor, row))
        .flatMap((row) => [row.id, row.connectionId]),
      ...state.monitors
        .filter(
          (row) =>
            row.createdBy === actor.user.id &&
            (!row.clientId || scope(actor.user, "client", row.clientId)),
        )
        .map((row) => row.id),
    ]);
    return state.events.filter(
      (row) => actor.user.role === "master" || allowed.has(row.resourceId),
    );
  }
  private client(actor: OperationActor, value: unknown): string | null {
    if (value === null || value === "" || value === undefined) return null;
    const id = text(value, 160, true);
    if (
      !this.directory.clientOwned(actor.workspaceId, id) ||
      !scope(actor.user, "client", id)
    )
      fail(
        "CLIENT_SCOPE_DENIED",
        403,
        "Cliente indisponível neste workspace ou fora do seu acesso.",
      );
    return id;
  }
  projectVisible(actor: OperationActor, project: OperationalProject) {
    return (
      project.workspaceId === actor.workspaceId &&
      (!project.clientId || scope(actor.user, "client", project.clientId)) &&
      (scope(actor.user, "project", project.id) ||
        project.createdBy === actor.user.id)
    );
  }
  private project(
    state: OperationsState,
    actor: OperationActor,
    id: string,
  ): OperationalProject {
    const row = state.projects.find(
      (item) => item.id === id && this.projectVisible(actor, item),
    );
    return row || fail("PROJECT_NOT_FOUND", 404, "Projeto não encontrado.");
  }
  private corporate(actor: OperationActor) {
    if (actor.accountType !== "company")
      fail(
        "CORPORATE_REQUIRED",
        403,
        "Projetos e tarefas pertencem ao ambiente Corporativo.",
      );
  }
  private assignee(
    actor: OperationActor,
    id: unknown,
    project?: OperationalProject,
  ): string | null {
    if (id === null || id === undefined || id === "") return null;
    const selected = this.directory
      .members(actor)
      .find(
        (user) =>
          user.id === id &&
          user.workspaceId === actor.workspaceId &&
          user.status === "active",
      );
    if (
      !selected ||
      (project &&
        (!canAccessNavigation(selected, "projects", actor.accountType) ||
          (!scope(selected, "project", project.id) &&
            selected.id !== project.createdBy) ||
          (project.clientId && !scope(selected, "client", project.clientId))))
    )
      fail(
        "ASSIGNEE_SCOPE_DENIED",
        422,
        "O responsável precisa ser um membro ativo com acesso a este projeto e cliente.",
      );
    return selected.id;
  }
  async projects(actor: OperationActor) {
    this.corporate(actor);
    permit(actor);
    const state = await this.repository.read(actor.workspaceId);
    const projects = state.projects.filter((project) =>
      this.projectVisible(actor, project),
    );
    const ids = new Set(projects.map((project) => project.id));
    return {
      projects,
      tasks: state.tasks.filter((task) => ids.has(task.projectId)),
      storage: this.repository.mode,
    };
  }
  async createProject(actor: OperationActor, input: unknown) {
    this.corporate(actor);
    permit(actor);
    if (!hasPermission(actor.user, "content.create"))
      fail("PERMISSION_DENIED", 403, "Sem permissão para criar projetos.");
    const value = body(input);
    const clientId = this.client(actor, value.clientId);
    const now = new Date().toISOString();
    const row: OperationalProject = {
      id: randomUUID(),
      workspaceId: actor.workspaceId,
      clientId,
      name: text(value.name, 160, true),
      description: text(value.description ?? "", 4000),
      dueDate: day(value.dueDate),
      status: "active",
      createdBy: actor.user.id,
      revision: 1,
      createdAt: now,
      updatedAt: now,
    };
    return this.repository.change(actor.workspaceId, (state) => {
      if (state.projects.length >= 500)
        fail("PROJECT_LIMIT", 409, "Limite de projetos atingido.");
      state.projects.push(row);
      audit(state, actor, row.id, "project.created");
      return row;
    });
  }
  async updateProject(actor: OperationActor, id: string, input: unknown) {
    this.corporate(actor);
    permit(actor, true);
    const value = body(input);
    return this.repository.change(actor.workspaceId, (state) => {
      const row = this.project(state, actor, id);
      revision(row, value.expectedRevision);
      if ("name" in value) row.name = text(value.name, 160, true);
      if ("description" in value)
        row.description = text(value.description, 4000);
      if ("dueDate" in value) row.dueDate = day(value.dueDate);
      if ("status" in value)
        row.status = oneOf(value.status, ["active", "completed", "archived"]);
      row.revision++;
      row.updatedAt = new Date().toISOString();
      audit(state, actor, id, "project.updated");
      return row;
    });
  }
  async createTask(actor: OperationActor, projectId: string, input: unknown) {
    this.corporate(actor);
    permit(actor);
    if (!hasPermission(actor.user, "content.create"))
      fail("PERMISSION_DENIED", 403, "Sem permissão para criar tarefas.");
    const value = body(input);
    return this.repository.change(actor.workspaceId, (state) => {
      const project = this.project(state, actor, projectId);
      if (project.status !== "active")
        fail(
          "PROJECT_CLOSED",
          409,
          "Reabra o projeto antes de adicionar tarefas.",
        );
      if (state.tasks.length >= 5000)
        fail("TASK_LIMIT", 409, "Limite de tarefas atingido.");
      const now = new Date().toISOString();
      const row: OperationalTask = {
        id: randomUUID(),
        workspaceId: actor.workspaceId,
        projectId,
        clientId: project.clientId,
        title: text(value.title, 180, true),
        description: text(value.description ?? "", 8000),
        status: "todo",
        priority: oneOf(value.priority ?? "normal", priorities),
        assigneeId: this.assignee(actor, value.assigneeId, project),
        dueDate: day(value.dueDate),
        links: [],
        comments: [],
        revision: 1,
        createdAt: now,
        updatedAt: now,
      };
      state.tasks.push(row);
      audit(state, actor, row.id, "task.created");
      return row;
    });
  }
  async updateTask(actor: OperationActor, id: string, input: unknown) {
    this.corporate(actor);
    permit(actor, true);
    const value = body(input);
    return this.repository.change(actor.workspaceId, (state) => {
      const row =
        state.tasks.find((task) => task.id === id) ||
        fail("TASK_NOT_FOUND", 404, "Tarefa não encontrada.");
      const project = this.project(state, actor, row.projectId);
      revision(row, value.expectedRevision);
      if ("title" in value) row.title = text(value.title, 180, true);
      if ("description" in value)
        row.description = text(value.description, 8000);
      if ("status" in value) row.status = oneOf(value.status, taskStatuses);
      if ("priority" in value) row.priority = oneOf(value.priority, priorities);
      if ("dueDate" in value) row.dueDate = day(value.dueDate);
      if ("assigneeId" in value)
        row.assigneeId = this.assignee(actor, value.assigneeId, project);
      if ("comment" in value) {
        if (row.comments.length >= 200)
          fail("COMMENT_LIMIT", 409, "Limite de comentários atingido.");
        row.comments.push({
          id: randomUUID(),
          authorId: actor.user.id,
          authorName: actor.user.name,
          body: text(value.comment, 4000, true),
          createdAt: new Date().toISOString(),
        });
      }
      if ("links" in value) {
        if (!Array.isArray(value.links) || value.links.length > 20)
          fail("LINK_LIMIT", 422, "Vincule no máximo 20 recursos.");
        row.links = (value.links as unknown[]).map((item) => {
          const link = body(item);
          return {
            kind: oneOf(link.kind, [
              "calendar",
              "approvals",
              "library",
              "automations",
            ]),
            id: text(link.id, 160, true),
            label: text(link.label, 180, true),
          } as OperationLink;
        });
      }
      row.revision++;
      row.updatedAt = new Date().toISOString();
      audit(state, actor, id, "task.updated");
      return row;
    });
  }
  inboxVisible(actor: OperationActor, row: InboxThread) {
    return (
      row.workspaceId === actor.workspaceId &&
      scope(actor.user, "socialAccount", row.connectionId) &&
      (!row.clientId || scope(actor.user, "client", row.clientId))
    );
  }
  async inbox(actor: OperationActor) {
    if (!hasPermission(actor.user, "connections.read"))
      fail("PERMISSION_DENIED", 403, "Sem acesso às interações sociais.");
    return (await this.repository.read(actor.workspaceId)).inbox.filter((row) =>
      this.inboxVisible(actor, row),
    );
  }
  async ingestInbox(
    actor: OperationActor,
    connection: {
      id: string;
      clientId?: string;
      provider: InboxThread["provider"];
    },
    rows: Array<
      Omit<
        InboxThread,
        | "id"
        | "workspaceId"
        | "connectionId"
        | "clientId"
        | "provider"
        | "revision"
        | "status"
        | "category"
        | "assigneeId"
      >
    >,
  ) {
    if (
      !hasPermission(actor.user, "connections.read") ||
      !scope(actor.user, "socialAccount", connection.id)
    )
      fail("PERMISSION_DENIED", 403, "Conta fora do seu acesso.");
    const clientId = this.client(actor, connection.clientId);
    return this.repository.change(actor.workspaceId, (state) => {
      for (const item of rows) {
        const old = state.inbox.find(
          (row) =>
            row.connectionId === connection.id &&
            row.providerThreadId === item.providerThreadId,
        );
        if (old) {
          // Preserve triage and ownership; duplicate observations do not manufacture new activity.
          if (JSON.stringify(old.messages) !== JSON.stringify(item.messages)) {
            old.messages = item.messages;
            old.updatedAt = item.updatedAt;
            old.revision++;
          }
        } else {
          if (state.inbox.length >= 5000)
            fail(
              "INBOX_LIMIT",
              409,
              "Limite de interações armazenadas atingido.",
            );
          state.inbox.push({
            ...item,
            id: randomUUID(),
            workspaceId: actor.workspaceId,
            connectionId: connection.id,
            clientId,
            provider: connection.provider,
            status: "open",
            category: "general",
            assigneeId: null,
            revision: 1,
          });
        }
      }
      audit(state, actor, connection.id, "inbox.synced");
      return rows.length;
    });
  }
  async updateInbox(actor: OperationActor, id: string, input: unknown) {
    if (
      !hasPermission(actor.user, "content.edit") ||
      !hasPermission(actor.user, "connections.read")
    )
      fail(
        "PERMISSION_DENIED",
        403,
        "Sem permissão para organizar interações.",
      );
    const value = body(input);
    return this.repository.change(actor.workspaceId, (state) => {
      const row =
        state.inbox.find(
          (item) => item.id === id && this.inboxVisible(actor, item),
        ) || fail("THREAD_NOT_FOUND", 404, "Conversa não encontrada.");
      revision(row, value.expectedRevision);
      if ("status" in value)
        row.status = oneOf(value.status, ["open", "pending", "resolved"]);
      if ("category" in value)
        row.category = oneOf(value.category, [
          "general",
          "sales",
          "support",
          "feedback",
        ]);
      if ("assigneeId" in value) {
        row.assigneeId = this.assignee(actor, value.assigneeId);
        const member = row.assigneeId
          ? this.directory
              .members(actor)
              .find((user) => user.id === row.assigneeId)!
          : null;
        if (
          member &&
          (!canAccessNavigation(member, "inbox", actor.accountType) ||
            !scope(member, "socialAccount", row.connectionId) ||
            (row.clientId && !scope(member, "client", row.clientId)))
        )
          fail(
            "ASSIGNEE_SCOPE_DENIED",
            422,
            "Responsável sem acesso à conta social ou ao cliente.",
          );
      }
      row.revision++;
      row.updatedAt = new Date().toISOString();
      audit(state, actor, id, "inbox.triaged");
      return row;
    });
  }
  async monitors(actor: OperationActor) {
    return (await this.repository.read(actor.workspaceId)).monitors.filter(
      (row) =>
        row.createdBy === actor.user.id &&
        (!row.clientId || scope(actor.user, "client", row.clientId)),
    );
  }
  async createMonitor(actor: OperationActor, input: unknown) {
    if (!hasPermission(actor.user, "content.create"))
      fail(
        "PERMISSION_DENIED",
        403,
        "Sem permissão para salvar monitoramentos.",
      );
    const value = body(input);
    const clientId = this.client(actor, value.clientId);
    let url: string | null = null;
    if (value.url) {
      try {
        const parsed = new URL(text(value.url, 1000));
        if (parsed.protocol !== "https:" || parsed.username || parsed.password)
          throw new Error();
        url = parsed.href;
      } catch {
        fail(
          "INVALID_URL",
          422,
          "Use uma referência HTTPS válida, sem credenciais.",
        );
      }
    }
    const now = new Date().toISOString();
    const row: RadarMonitor = {
      id: randomUUID(),
      workspaceId: actor.workspaceId,
      clientId,
      name: text(value.name, 140, true),
      term: text(value.term, 160, true),
      kind: oneOf(value.kind, ["keyword", "competitor"]),
      region: oneOf(value.region ?? "BR", ["BR", "GLOBAL"]),
      url,
      revision: 1,
      createdBy: actor.user.id,
      createdAt: now,
      updatedAt: now,
    };
    return this.repository.change(actor.workspaceId, (state) => {
      if (
        state.monitors.filter((item) => item.createdBy === actor.user.id)
          .length >= 100
      )
        fail("MONITOR_LIMIT", 409, "Limite de referências atingido.");
      state.monitors.push(row);
      audit(state, actor, row.id, "radar.monitor.created");
      return row;
    });
  }
  async removeMonitor(actor: OperationActor, id: string, expected: unknown) {
    if (!hasPermission(actor.user, "content.create"))
      fail(
        "PERMISSION_DENIED",
        403,
        "Sem permissão para alterar monitoramentos.",
      );
    return this.repository.change(actor.workspaceId, (state) => {
      const index = state.monitors.findIndex(
        (row) =>
          row.id === id &&
          row.createdBy === actor.user.id &&
          (!row.clientId || scope(actor.user, "client", row.clientId)),
      );
      if (index < 0)
        fail("MONITOR_NOT_FOUND", 404, "Referência não encontrada.");
      revision(state.monitors[index], expected);
      state.monitors.splice(index, 1);
      audit(state, actor, id, "radar.monitor.removed");
      return { removed: true };
    });
  }
}
