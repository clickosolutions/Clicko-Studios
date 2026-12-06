import {
  operationRuntimeActor,
  operationApprovalSnapshots,
  workspaceOwnsClient,
  assertGovernanceAccess,
  assertClientOperation,
} from "../governance";
import { AutomationRuntime, type RuntimeDirectory } from "./automationRuntime";
import { operationsRepository } from "./repository";

export const runtimeDirectory: RuntimeDirectory = {
  actor: operationRuntimeActor,
  clientOwned: workspaceOwnsClient,
  authorize(actor, clientId) {
    assertGovernanceAccess(actor, {
      permission: "automations.manage",
      module: "automations",
      capability: "automations",
      ...(clientId ? { clientId } : {}),
    });
    if (clientId) assertClientOperation(actor, clientId);
  },
  approval(actor, id) {
    try {
      return operationApprovalSnapshots(actor).find((row) => row.id === id);
    } catch {
      return undefined;
    }
  },
  approved(actor) {
    try {
      return operationApprovalSnapshots(actor)
        .filter((row) => row.status === "approved" && row.approvedAt)
        .map((row) => ({
          id: `approval:${row.id}:${row.approvedAt}`,
          type: "approval.approved" as const,
          resourceId: row.id,
          clientId: row.clientId,
          createdAt: row.approvedAt!,
        }));
    } catch {
      return [];
    }
  },
};
export function startAutomationWorker() {
  if (process.env.CLICKO_AUTOMATION_WORKER_ENABLED !== "true") return () => {};
  let busy = false,
    stopped = false;
  const poll = async () => {
    if (busy || stopped) return;
    busy = true;
    try {
      const repository = operationsRepository();
      const runtime = new AutomationRuntime(
        repository,
        runtimeDirectory,
      );
      for (const workspaceId of (await repository.workspaces?.()) || []) {
        if (stopped) break;
        try {
          await runtime.tick(workspaceId);
        } catch {
          console.warn("AUTOMATION_WORKER_EVENT", {
            code: "WORKSPACE_POLL_FAILED",
            effects: "internal-only",
          });
        }
      }
    } catch {
      console.warn("AUTOMATION_WORKER_EVENT", {
        code: "POLL_FAILED",
        effects: "internal-only",
      });
    } finally {
      busy = false;
    }
  };
  let pending:Promise<void>|undefined;
  const timer = setInterval(() => { if(!pending)pending=poll().finally(()=>{pending=undefined;}); }, 5000);
  timer.unref();
  return async () => {
    stopped = true;
    clearInterval(timer);
    await pending;
  };
}
