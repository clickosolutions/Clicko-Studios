import { Router, type Request } from "express";
import {
  assertGovernanceAccess,
  authenticate,
  operationClients,
  operationMembers,
  readGovernanceAccountType,
  workspaceOwnsClient,
  type AuthContext,
} from "../governance";
import { canAccessNavigation } from "../../src/security/accessControl";
import { operationsRepository, type OperationsRepository } from "./repository";
import {
  OperationsService,
  OperationError,
  type OperationActor,
} from "./service";
import { readSocialInbox, socialInboxCapabilities } from "../integrations";
import type { NavigationTab } from "../../src/types";
import { AutomationRuntime } from './automationRuntime';
import { runtimeDirectory } from './automationDirectory';

export function createOperationsRouter(
  options: { repository?: OperationsRepository } = {},
) {
  const router = Router();
  router.use(authenticate);
  router.use((req, res, next) => {
    res.setHeader("Cache-Control", "private, no-store");
    const origin = req.headers.origin;
    if (
      !["GET", "HEAD", "OPTIONS"].includes(req.method) &&
      (req.headers["sec-fetch-site"] === "cross-site" ||
        (origin &&
          origin !== `${req.protocol}://${req.get("host")}` &&
          origin !== process.env.PUBLIC_APP_URL))
    )
      return res
        .status(403)
        .json({ code: "ORIGIN_DENIED", error: "Origem da operação inválida." });
    next();
  });
  const rates = new Map<string, { until: number; count: number }>();
  router.get('/notifications', async (req: Request & {auth?: AuthContext}, res) => {
    try {
      assertGovernanceAccess(req.auth!, {});
      const actor = { ...req.auth!, accountType: readGovernanceAccountType(req.auth!) };
      const runtime = new AutomationRuntime(options.repository || operationsRepository(), runtimeDirectory);
      res.json({ workspaceId: actor.workspaceId, notifications: await runtime.notifications(actor) });
    } catch { res.status(403).json({ code: 'NOTIFICATION_ACCESS_DENIED', error: 'Notificações indisponíveis neste perfil.' }); }
  });
  const run =
    (
      module: NavigationTab,
      handler: (
        req: Request,
        actor: OperationActor,
        service: OperationsService,
      ) => unknown,
    ) =>
    async (req: Request & { auth?: AuthContext }, res) => {
      try {
        const auth = req.auth!;
        const accountType = readGovernanceAccountType(auth);
        if (!canAccessNavigation(auth.user, module, accountType))
          throw new OperationError(
            "MODULE_DENIED",
            403,
            "Área não liberada para este perfil.",
          );
        assertGovernanceAccess(
          auth,
          module === "projects"
            ? {
                permission: "clients.read",
                module: "workspace",
                capability: "clients",
              }
            : module === "inbox"
              ? {
                  permission: "connections.read",
                  module: "connected-accounts",
                  capability: "connected_accounts",
                }
              : module === "settings"
                ? { permission: "audit.read" }
                : module === 'automations'
                  ? { permission: 'automations.manage', module: 'automations', capability: 'automations' }
                : { module: "ai-chat", capability: "radar" },
        );
        const repository = options.repository || operationsRepository();
        const service = new OperationsService(repository, {
          clientOwned: workspaceOwnsClient,
          members: (actor) =>
            operationMembers({
              workspaceId: actor.workspaceId,
              user: actor.user,
            }),
        });
        res.json(await handler(req, { ...auth, accountType }, service));
      } catch (error) {
        const failure = error as Error & {
          status?: number;
          code?: string;
          publicMessage?: string;
        };
        const status =
          failure.status || (failure.message?.includes("CONFLICT") ? 409 : 503);
        res
          .status(status)
          .json({
            code: failure.code || "OPERATIONS_UNAVAILABLE",
            error:
              failure instanceof OperationError || failure.publicMessage
                ? failure.publicMessage || failure.message
                : status < 500
                  ? failure.message
                  : "Não foi possível concluir. Os dados salvos foram preservados. Verifique a configuração do serviço.",
          });
      }
    };
  router.get(
    '/automations', run('automations', async (_req, actor, service) => ({...await new AutomationRuntime(service.repository, runtimeDirectory).view(actor), members: operationMembers(actor).map(({id,name})=>({id,name}))})),
  );
  router.post(
    '/automations', run('automations', (req, actor, service) => new AutomationRuntime(service.repository, runtimeDirectory).save(actor, req.body)),
  );
  router.post(
    '/automations/:id/run', run('automations', (req, actor, service) => new AutomationRuntime(service.repository, runtimeDirectory).manual(actor, String(req.params.id), req.body?.requestKey)),
  );
  router.post(
    '/automations/process', run('automations', async (_req, actor, service) => {
      const runtime = new AutomationRuntime(service.repository, runtimeDirectory);
      // Processing is always re-authorized per owner; external actions have no handlers.
      return runtime.tick(actor.workspaceId);
    }),
  );
  router.post('/automations/runs/:id/retry',run('automations',(req,actor,service)=>new AutomationRuntime(service.repository,runtimeDirectory).retry(actor,String(req.params.id),req.body?.expectedUpdatedAt)));
  router.patch(
    '/automations/notifications/:id', run('automations', (req, actor, service) => new AutomationRuntime(service.repository, runtimeDirectory).readNotification(actor, String(req.params.id))),
  );
  router.get(
    "/events",
    run("settings", async (_req, actor, service) => {
      const names = new Map(
        operationMembers(actor).map((member) => [member.id, member.name]),
      );
      return {
        events: (await service.events(actor)).map((row) => ({
          id: row.id,
          workspaceId: actor.workspaceId,
          actorId: row.actorId,
          actorName: names.get(row.actorId) || "Membro autorizado",
          action: row.action,
          resource: `operation:${row.resourceId}`,
          detail: "Operação confirmada e persistida no serviço operacional.",
          createdAt: row.createdAt,
        })),
      };
    }),
  );
  router.get(
    "/projects",
    run("projects", async (_req, actor, service) => ({
      ...(await service.projects(actor)),
      clients: operationClients(actor),
      members: operationMembers(actor).map(({ id, name }) => ({ id, name })),
    })),
  );
  router.post(
    "/projects",
    run("projects", (req, actor, service) =>
      service.createProject(actor, req.body),
    ),
  );
  router.patch(
    "/projects/:id",
    run("projects", (req, actor, service) =>
      service.updateProject(actor, String(req.params.id), req.body),
    ),
  );
  router.post(
    "/projects/:id/tasks",
    run("projects", (req, actor, service) =>
      service.createTask(actor, String(req.params.id), req.body),
    ),
  );
  router.patch(
    "/tasks/:id",
    run("projects", (req, actor, service) =>
      service.updateTask(actor, String(req.params.id), req.body),
    ),
  );
  router.get(
    "/inbox",
    run("inbox", async (_req, actor, service) => ({
      threads: await service.inbox(actor),
      capabilities: await socialInboxCapabilities(actor),
      members: operationMembers(actor).map(({ id, name }) => ({ id, name })),
      storage: service.repository.mode,
    })),
  );
  router.post(
    "/inbox/sync",
    run("inbox", async (req, actor, service) => {
      if (
        typeof req.body?.connectionId !== "string" ||
        req.body.connectionId.length > 200 ||
        (req.body.cursor && typeof req.body.cursor !== "string")
      )
        throw new OperationError(
          "INVALID_INPUT",
          422,
          "Selecione uma conexão válida.",
        );
      for (const [id, rate] of rates)
        if (rate.until < Date.now()) rates.delete(id);
      const key = actor.workspaceId + ":" + actor.user.id;
      const rate = rates.get(key) || { until: Date.now() + 60_000, count: 0 };
      if (++rate.count > 10)
        throw new OperationError(
          "RATE_LIMITED",
          429,
          "Aguarde antes de sincronizar novamente.",
        );
      rates.set(key, rate);
      const result = await readSocialInbox(
        actor,
        req.body.connectionId,
        req.body.cursor,
      );
      const count = await service.ingestInbox(
        actor,
        result.connection,
        result.observations,
      );
      return { count, nextCursor: result.nextCursor, partial: result.partial };
    }),
  );
  router.patch(
    "/inbox/:id",
    run("inbox", (req, actor, service) =>
      service.updateInbox(actor, String(req.params.id), req.body),
    ),
  );
  router.get(
    "/radar/monitors",
    run("radar", async (_req, actor, service) => ({
      monitors: await service.monitors(actor),
      storage: service.repository.mode,
    })),
  );
  router.post(
    "/radar/monitors",
    run("radar", (req, actor, service) =>
      service.createMonitor(actor, req.body),
    ),
  );
  router.delete(
    "/radar/monitors/:id",
    run("radar", (req, actor, service) =>
      service.removeMonitor(
        actor,
        String(req.params.id),
        req.body?.expectedRevision,
      ),
    ),
  );
  return router;
}
