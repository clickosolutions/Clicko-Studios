import type { Flow } from "./automationModel";

export const runtimeTriggers = [
  "manual",
  "project.created",
  "project.updated",
  "task.created",
  "task.updated",
  "approval.approved",
] as const;
export type RuntimeTrigger = (typeof runtimeTriggers)[number];
export type RuntimeEvent = {
  id: string;
  type: RuntimeTrigger;
  resourceId: string;
  clientId: string | null;
  createdAt: string;
};
export type RuntimeDefinition = {
  id: string;
  workspaceId: string;
  ownerId: string;
  clientId: string | null;
  flow: Flow;
  trigger: RuntimeTrigger;
  recipientId: string;
  conditionStatus: string | null;
  active: boolean;
  revision: number;
  activatedAt: string;
  updatedAt: string;
};
export type RuntimeRun = {
  id: string;
  definitionId: string;
  definitionRevision: number;
  ownerId: string;
  event: RuntimeEvent;
  snapshot: RuntimeDefinition;
  step: number;
  attempts: number;
  status:
    | "pending"
    | "waiting"
    | "retrying"
    | "completed"
    | "blocked"
    | "failed"
    | "cancelled";
  dueAt: string;
  createdAt: string;
  updatedAt: string;
  history: Array<{ stepId: string; status: string; at: string; code: string }>;
};
export type RuntimeNotification = {
  id: string;
  runId: string;
  recipientId: string;
  clientId: string | null;
  title: string;
  body: string;
  createdAt: string;
  readAt: string | null;
};
export type AutomationRuntimeState = {
  definitions: RuntimeDefinition[];
  runs: RuntimeRun[];
  notifications: RuntimeNotification[];
};
export const emptyRuntime = (): AutomationRuntimeState => ({
  definitions: [],
  runs: [],
  notifications: [],
});
