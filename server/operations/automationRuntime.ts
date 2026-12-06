import { createHash, randomUUID } from "node:crypto";
import type { Flow } from "../../src/automations/automationModel";
import {
  emptyRuntime,
  runtimeTriggers,
  type RuntimeDefinition,
  type RuntimeEvent,
} from "../../src/automations/runtimeContracts";
import type {
  OperationsState,
  OperationalProject,
} from "../../src/operations/contracts";
import { canAccessNavigation } from "../../src/security/accessControl";
import type { OperationsRepository } from "./repository";
import type { OperationActor } from "./service";

type Resource = {
  clientId: string | null;
  status: string;
  project?: OperationalProject;
};
export type RuntimeDirectory = {
  actor(workspaceId: string, userId: string): OperationActor | undefined;
  clientOwned(workspaceId: string, id: string): boolean;
  approval(actor: OperationActor, id: string): Resource | undefined;
  approved(actor: OperationActor): RuntimeEvent[];
  authorize?(actor: OperationActor, clientId: string | null): void;
};
export class RuntimeError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
const error = (code: string, message: string, status = 422): never => {
  throw new RuntimeError(code, status, message);
};
const object = (v: unknown): Record<string, any> =>
  v && typeof v === "object" && !Array.isArray(v)
    ? v
    : error("AUTOMATION_INPUT_INVALID", "Configuração inválida.");
const text = (v: unknown, max: number) =>
  typeof v === "string" && v.trim() && v.length <= max
    ? v.trim()
    : error(
        "AUTOMATION_INPUT_INVALID",
        "Preencha os campos com valores válidos.",
      );
const scoped = (actor: OperationActor, clientId: string | null) =>
  !clientId ||
  actor.user.role === "master" ||
  Boolean(
    actor.user.scope?.allClients ||
    actor.user.scope?.clientIds.includes(clientId),
  );
const manage = (actor: OperationActor) => {
  if (
    actor.user.status !== "active" ||
    !canAccessNavigation(actor.user, "automations", actor.accountType)
  )
    error(
      "AUTOMATION_ACCESS_DENIED",
      "Sem acesso às automações neste perfil.",
      403,
    );
};
const visible = (actor: OperationActor, definition: RuntimeDefinition) =>
  definition.workspaceId === actor.workspaceId &&
  scoped(actor, definition.clientId) &&
  (actor.user.role === "master" || definition.ownerId === actor.user.id);
function sanitizeFlow(input: unknown): Flow {
  const row = object(input);
  if (
    !Array.isArray(row.nodes) ||
    row.nodes.length < 2 ||
    row.nodes.length > 20
  )
    error("AUTOMATION_INPUT_INVALID", "Use de 2 a 20 etapas.");
  const nodes = row.nodes.map((raw: unknown, i: number) => {
    const node = object(raw);
    if (!["trigger", "notify", "wait", "condition"].includes(node.type))
      error(
        "AUTOMATION_HANDLER_UNAVAILABLE",
        "Somente gatilho, condição, espera e notificação interna possuem execução habilitada. IA, Studios, agendamento e publicação não serão simulados.",
      );
    if ((i === 0) !== (node.type === "trigger"))
      error(
        "AUTOMATION_INPUT_INVALID",
        "Mantenha um único gatilho na primeira posição.",
      );
    if (
      node.type === "wait" &&
      (!Number.isInteger(node.minutes) ||
        node.minutes < 1 ||
        node.minutes > 43200)
    )
      error(
        "AUTOMATION_WAIT_INVALID",
        "A espera deve ser de 1 minuto a 30 dias.",
      );
    return {
      id: text(node.id, 160),
      type: node.type,
      label: text(node.label, 100),
      details: text(node.details, 2000),
      ...(node.type === "wait" ? { minutes: node.minutes } : {}),
    };
  });
  if (
    !nodes.some((node) => node.type === "notify") ||
    new Set(nodes.map((node) => node.id)).size !== nodes.length
  )
    error(
      "AUTOMATION_INPUT_INVALID",
      "Inclua uma notificação interna e identificadores de etapa únicos.",
    );
  return {
    id: text(row.id, 160),
    title: text(row.title, 100),
    trigger: text(row.trigger, 2000),
    nodes,
    isActive: false,
    executionsCount: 0,
    updatedAt: new Date().toISOString(),
  };
}

// All effects in this executor are local transactional writes. No generic callback,
// network request, arbitrary model command, billing or publishing handler exists.
export function enqueueRuntimeEvent(
  state: OperationsState,
  event: RuntimeEvent,
) {
  if (!state.automationRuntime) return;
  const runtime = state.automationRuntime;
  for (const definition of runtime.definitions) {
    if (event.type === "manual" && event.resourceId !== definition.id) continue;
    if (
      !definition.active ||
      definition.trigger !== event.type ||
      definition.activatedAt > event.createdAt ||
      definition.clientId !== event.clientId
    )
      continue;
    const id = createHash("sha256")
      .update(`${definition.id}:${definition.revision}:${event.id}`)
      .digest("hex");
    if (runtime.runs.some((run) => run.id === id)) continue;
    if (runtime.runs.length >= 2000)
      error(
        "AUTOMATION_RUN_LIMIT",
        "Histórico de execuções cheio; revise a retenção antes de continuar.",
        409,
      );
    runtime.runs.push({
      id,
      definitionId: definition.id,
      definitionRevision: definition.revision,
      ownerId: definition.ownerId,
      event,
      snapshot: structuredClone(definition),
      step: 1,
      attempts: 0,
      status: "pending",
      dueAt: event.createdAt,
      createdAt: event.createdAt,
      updatedAt: event.createdAt,
      history: [],
    });
  }
}

export class AutomationRuntime {
  constructor(
    readonly repository: OperationsRepository,
    readonly directory: RuntimeDirectory,
    readonly clock: () => number = Date.now,
  ) {}
  async view(actor: OperationActor) {
    manage(actor);
    const runtime =
      (await this.repository.read(actor.workspaceId)).automationRuntime ||
      emptyRuntime();
    const definitions = runtime.definitions.filter((row) =>
      visible(actor, row),
    );
    const ids = new Set(definitions.map((row) => row.id));
    return {
      definitions,
      runs: runtime.runs
        .filter((row) => ids.has(row.definitionId))
        .slice(-200)
        .reverse(),
      notifications: await this.notifications(actor),
      storage: this.repository.mode,
      workerEnabled: process.env.CLICKO_AUTOMATION_WORKER_ENABLED === "true",
      supportedSteps: ["trigger", "condition", "wait", "notify"],
    };
  }
  async save(actor: OperationActor, input: unknown) {
    manage(actor);
    const value = object(input),
      flow = sanitizeFlow(value.flow);
    if (!runtimeTriggers.includes(value.trigger))
      error(
        "AUTOMATION_TRIGGER_INVALID",
        "Escolha um evento estruturado disponível.",
      );
    const clientId =
      value.clientId == null || value.clientId === ""
        ? null
        : text(value.clientId, 160);
    if (
      !scoped(actor, clientId) ||
      (clientId && !this.directory.clientOwned(actor.workspaceId, clientId))
    )
      error("AUTOMATION_CLIENT_DENIED", "Cliente fora do seu acesso.", 403);
    this.directory.authorize?.(actor, clientId);
    const recipientId = text(value.recipientId, 160);
    const recipient = this.directory.actor(actor.workspaceId, recipientId);
    if (!recipient || !scoped(recipient, clientId))
      error(
        "AUTOMATION_RECIPIENT_DENIED",
        "O destinatário precisa ser um membro ativo autorizado.",
        403,
      );
    const conditionStatus = value.conditionStatus
      ? text(value.conditionStatus, 40)
      : null;
    if (
      conditionStatus &&
      ![
        "todo",
        "in_progress",
        "review",
        "done",
        "active",
        "completed",
        "archived",
        "approved",
      ].includes(conditionStatus)
    )
      error("AUTOMATION_CONDITION_INVALID", "Condição não suportada.");
    if (
      flow.nodes.some((node) => node.type === "condition") &&
      !conditionStatus
    )
      error(
        "AUTOMATION_CONDITION_INVALID",
        "Defina a condição estruturada de status; descrições livres não são executadas.",
      );
    return this.repository.change(actor.workspaceId, (state) => {
      const runtime = (state.automationRuntime ||= emptyRuntime());
      const old = runtime.definitions.find((row) => row.id === value.id);
      if (value.id && (!old || !visible(actor, old)))
        error("AUTOMATION_NOT_FOUND", "Configuração não encontrada.", 404);
      if (old && old.revision !== value.expectedRevision)
        error(
          "REVISION_CONFLICT",
          "A configuração mudou. Recarregue antes de salvar.",
          409,
        );
      if (!old && runtime.definitions.length >= 100)
        error("AUTOMATION_LIMIT", "Limite de configurações atingido.", 409);
      const at = new Date(this.clock()).toISOString();
      const row: RuntimeDefinition = {
        id: old?.id || randomUUID(),
        workspaceId: actor.workspaceId,
        ownerId: old?.ownerId || actor.user.id,
        clientId,
        flow,
        trigger: value.trigger,
        recipientId,
        conditionStatus,
        active: value.active === true,
        revision: (old?.revision || 0) + 1,
        activatedAt: at,
        updatedAt: at,
      };
      if (old) runtime.definitions[runtime.definitions.indexOf(old)] = row;
      else runtime.definitions.push(row);
      return row;
    });
  }
  async manual(
    actor: OperationActor,
    definitionId: string,
    requestKey: unknown,
  ) {
    manage(actor);
    if (
      typeof requestKey !== "string" ||
      !/^[A-Za-z0-9_-]{8,120}$/.test(requestKey)
    )
      error("AUTOMATION_KEY_INVALID", "Informe uma chave idempotente válida.");
    return this.repository.change(actor.workspaceId, (state) => {
      const definition = state.automationRuntime?.definitions.find(
        (row) => row.id === definitionId && visible(actor, row),
      );
      if (!definition?.active || definition.trigger !== "manual")
        error(
          "AUTOMATION_MANUAL_DENIED",
          "Ative um fluxo de gatilho manual para executá-lo.",
          409,
        );
      enqueueRuntimeEvent(state, {
        id: `${definition.id}:${requestKey}`,
        type: "manual",
        resourceId: definition.id,
        clientId: definition.clientId,
        createdAt: new Date(this.clock()).toISOString(),
      });
      return { accepted: true };
    });
  }
  resource(
    state: OperationsState,
    actor: OperationActor,
    event: RuntimeEvent,
  ): Resource | undefined {
    if (!scoped(actor, event.clientId)) return;
    if (event.type === "manual")
      return { clientId: event.clientId, status: "manual" };
    if (event.type === "approval.approved")
      return this.directory.approval(actor, event.resourceId);
    if (!canAccessNavigation(actor.user, "projects", actor.accountType)) return;
    const task = event.type.startsWith("task.")
      ? state.tasks.find((row) => row.id === event.resourceId)
      : undefined;
    const project = state.projects.find(
      (row) => row.id === (task?.projectId || event.resourceId),
    );
    if (
      !project ||
      project.clientId !== event.clientId ||
      !(
        actor.user.role === "master" ||
        actor.user.scope?.allProjects ||
        actor.user.scope?.projectIds.includes(project.id) ||
        project.createdBy === actor.user.id
      )
    )
      return;
    return {
      clientId: project.clientId,
      status: task?.status || project.status,
      project,
    };
  }
  async tick(workspaceId: string) {
    const initial = await this.repository.read(workspaceId);
    if (!initial.automationRuntime) return { processed: 0 };
    return this.repository.change(workspaceId, (state) => {
      const runtime = state.automationRuntime!;
      const at = new Date(this.clock()).toISOString();
      // Reconcile authoritative approval records after restart; never accept a
      // browser assertion that approval or publication actually happened.
      for (const ownerId of new Set(
        runtime.definitions
          .filter((row) => row.active && row.trigger === "approval.approved")
          .map((row) => row.ownerId),
      )) {
        const owner = this.directory.actor(workspaceId, ownerId);
        if (owner)
          for (const event of this.directory.approved(owner))
            enqueueRuntimeEvent(state, event);
      }
      let processed = 0;
      for (const run of runtime.runs
        .filter(
          (row) =>
            ["pending", "waiting", "retrying"].includes(row.status) &&
            row.dueAt <= at,
        )
        .slice(0, 100)) {
        const definition = runtime.definitions.find(
          (row) => row.id === run.definitionId,
        );
        if (
          !definition?.active ||
          definition.revision !== run.definitionRevision
        ) {
          run.status = "cancelled";
          run.updatedAt = at;
          continue;
        }
        const owner = this.directory.actor(workspaceId, run.ownerId);
        const recipient = this.directory.actor(
          workspaceId,
          run.snapshot.recipientId,
        );
        try {
          if (!owner)
            error("AUTOMATION_OWNER_REVOKED", "Acesso revogado.", 403);
          manage(owner);
          this.directory.authorize?.(owner, run.event.clientId);
          const resource = this.resource(state, owner, run.event);
          if (
            !resource ||
            !recipient ||
            !this.resource(state, recipient, run.event)
          )
            error(
              "AUTOMATION_RESOURCE_DENIED",
              "Recurso fora do escopo atual.",
              403,
            );
          const node = run.snapshot.flow.nodes[run.step];
          if (!node) {
            run.status = "completed";
            continue;
          }
          if (!["condition", "wait", "notify"].includes(node.type))
            error(
              "AUTOMATION_HANDLER_UNAVAILABLE",
              "Etapa sem executor autorizado.",
              403,
            );
          if (
            node.type === "condition" &&
            resource.status !== run.snapshot.conditionStatus
          ) {
            run.status = "blocked";
            run.history.push({
              stepId: node.id,
              status: "blocked",
              at,
              code: "CONDITION_NOT_MET",
            });
          } else {
            if (node.type === "notify") {
              const notificationId = `${run.id}:${node.id}`;
              if (
                !runtime.notifications.some((row) => row.id === notificationId)
              ) {
                if (runtime.notifications.length >= 5000)
                  error(
                    "AUTOMATION_NOTIFICATION_CAPACITY",
                    "Capacidade atingida.",
                    503,
                  );
                runtime.notifications.push({
                  id: notificationId,
                  runId: run.id,
                  recipientId: recipient.user.id,
                  clientId: run.event.clientId,
                  title: node.label,
                  body: node.details,
                  createdAt: at,
                  readAt: null,
                });
              }
            }
            run.step++;
            run.attempts = 0;
            run.history.push({
              stepId: node.id,
              status: "completed",
              at,
              code:
                node.type === "notify"
                  ? "IN_APP_NOTIFICATION_STORED"
                  : node.type === "wait"
                    ? "WAIT_SCHEDULED"
                    : "CONDITION_MET",
            });
            run.dueAt =
              node.type === "wait"
                ? new Date(this.clock() + node.minutes! * 60_000).toISOString()
                : at;
            run.status =
              node.type === "wait"
                ? "waiting"
                : run.step >= run.snapshot.flow.nodes.length
                  ? "completed"
                  : "pending";
          }
        } catch (failure) {
          const code =
            failure instanceof RuntimeError
              ? failure.code
              : "AUTOMATION_STEP_FAILED";
          if (
            typeof (failure as { status?: unknown })?.status === "number" &&
            (failure as { status: number }).status < 500
          )
            run.status = "blocked";
          else {
            run.attempts++;
            run.status = run.attempts >= 3 ? "failed" : "retrying";
            run.dueAt = new Date(
              this.clock() + 1000 * 2 ** run.attempts,
            ).toISOString();
          }
          run.history.push({
            stepId: run.snapshot.flow.nodes[run.step]?.id || "access",
            status: run.status,
            at,
            code,
          });
        }
        run.history = run.history.slice(-100);
        run.updatedAt = at;
        processed++;
      }
      return { processed };
    });
  }
  async readNotification(actor: OperationActor, id: string) {
    return this.repository.change(actor.workspaceId, (state) => {
      const row = state.automationRuntime?.notifications.find(
        (item) =>
          item.id === id &&
          item.recipientId === actor.user.id &&
          scoped(actor, item.clientId),
      );
      if (!row)
        error("NOTIFICATION_NOT_FOUND", "Notificação não encontrada.", 404);
      row.readAt ||= new Date(this.clock()).toISOString();
      return { read: true };
    });
  }
  async retry(actor: OperationActor, id: string, expectedUpdatedAt: unknown) {
    manage(actor);
    return this.repository.change(actor.workspaceId, (state) => {
      const run = state.automationRuntime?.runs.find((row) => row.id === id);
      const definition = state.automationRuntime?.definitions.find(
        (row) => row.id === run?.definitionId,
      );
      if (!run || !definition || !visible(actor, definition))
        error("AUTOMATION_NOT_FOUND", "Execução não encontrada.", 404);
      if (
        run.updatedAt !== expectedUpdatedAt ||
        !["failed", "blocked"].includes(run.status) ||
        !definition.active ||
        definition.revision !== run.definitionRevision
      )
        error(
          "REVISION_CONFLICT",
          "Esta execução mudou ou sua configuração foi pausada. Recarregue os dados.",
          409,
        );
      run.status = "pending";
      run.attempts = 0;
      run.dueAt = new Date(this.clock()).toISOString();
      run.updatedAt = run.dueAt;
      run.history.push({
        stepId: run.snapshot.flow.nodes[run.step]?.id || "access",
        status: "pending",
        at: run.dueAt,
        code: "HUMAN_RETRY_REQUESTED",
      });
      run.history = run.history.slice(-100);
      return { accepted: true };
    });
  }
  async notifications(actor: OperationActor) {
    const state = await this.repository.read(actor.workspaceId);
    return (state.automationRuntime?.notifications || [])
      .filter((row) => {
        const run = state.automationRuntime!.runs.find(
          (item) => item.id === row.runId,
        );
        return (
          row.recipientId === actor.user.id &&
          scoped(actor, row.clientId) &&
          run &&
          this.resource(state, actor, run.event)
        );
      })
      .slice(-100)
      .reverse();
  }
}

export function validRuntime(value: unknown, workspaceId?: string): boolean {
  if (value === undefined) return true; // Backward-compatible: no destructive migration.
  try {
    const row = object(value);
    if (
      !Array.isArray(row.definitions) ||
      row.definitions.length > 100 ||
      !Array.isArray(row.runs) ||
      row.runs.length > 2000 ||
      !Array.isArray(row.notifications) ||
      row.notifications.length > 5000
    )
      return false;
    const definitionValid = (def: RuntimeDefinition) => {
      if (
        !def ||
        !text(def.id, 160) ||
        !text(def.workspaceId, 160) ||
        (workspaceId && def.workspaceId !== workspaceId) ||
        !text(def.ownerId, 160) ||
        !text(def.recipientId, 160) ||
        typeof def.active !== "boolean" ||
        !Number.isInteger(def.revision) ||
        def.revision < 1 ||
        !runtimeTriggers.includes(def.trigger) ||
        !Number.isFinite(Date.parse(def.activatedAt)) ||
        !Number.isFinite(Date.parse(def.updatedAt)) ||
        !(def.clientId === null || typeof def.clientId === "string") ||
        !(
          def.conditionStatus === null ||
          typeof def.conditionStatus === "string"
        )
      )
        return false;
      sanitizeFlow(def.flow);
      return true;
    };
    if (!row.definitions.every(definitionValid)) return false;
    for (const run of row.runs)
      if (
        !text(run.id, 160) ||
        !run.definitionId ||
        !Number.isInteger(run.step) ||
        run.step < 1 ||
        !Number.isInteger(run.attempts) ||
        run.attempts < 0 ||
        run.attempts > 3 ||
        ![
          "pending",
          "waiting",
          "retrying",
          "completed",
          "blocked",
          "failed",
          "cancelled",
        ].includes(run.status) ||
        !Number.isFinite(Date.parse(run.dueAt)) ||
        !Array.isArray(run.history) ||
        run.history.length > 100 ||
        !runtimeTriggers.includes(run.event?.type) ||
        !Number.isFinite(Date.parse(run.event?.createdAt)) ||
        !definitionValid(run.snapshot) ||
        run.ownerId !== run.snapshot.ownerId ||
        run.definitionId !== run.snapshot.id ||
        run.definitionRevision !== run.snapshot.revision ||
        run.event.clientId !== run.snapshot.clientId ||
        run.step > run.snapshot.flow.nodes.length ||
        !run.history.every(
          (entry) =>
            typeof entry.stepId === "string" &&
            typeof entry.code === "string" &&
            typeof entry.status === "string" &&
            Number.isFinite(Date.parse(entry.at)),
        )
      )
        return false;
    for (const notice of row.notifications)
      if (
        !text(notice.id, 400) ||
        !text(notice.recipientId, 160) ||
        typeof notice.title !== "string" ||
        notice.title.length > 100 ||
        typeof notice.body !== "string" ||
        notice.body.length > 2000 ||
        !Number.isFinite(Date.parse(notice.createdAt))
      )
        return false;
    return (
      new Set(row.definitions.map((item) => item.id)).size ===
        row.definitions.length &&
      new Set(row.runs.map((item) => item.id)).size === row.runs.length &&
      new Set(row.notifications.map((item) => item.id)).size ===
        row.notifications.length
    );
  } catch {
    return false;
  }
}
