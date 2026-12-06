import type { SocialPlatform } from "../types";
import type { AutomationRuntimeState } from '../automations/runtimeContracts';

export const taskStatuses = ["todo", "in_progress", "review", "done"] as const;
export type TaskStatus = (typeof taskStatuses)[number];
export const taskStatusLabels: Record<TaskStatus, string> = {
  todo: "A fazer",
  in_progress: "Em andamento",
  review: "Em revisão",
  done: "Concluído",
};
export const priorities = ["low", "normal", "high", "urgent"] as const;
export type Priority = (typeof priorities)[number];
export const priorityLabels: Record<Priority, string> = {
  low: "Baixa",
  normal: "Normal",
  high: "Alta",
  urgent: "Urgente",
};
export type OperationLink = {
  kind: "calendar" | "approvals" | "library" | "automations";
  id: string;
  label: string;
};
export type OperationalProject = {
  id: string;
  workspaceId: string;
  clientId: string | null;
  name: string;
  description: string;
  dueDate: string | null;
  status: "active" | "completed" | "archived";
  createdBy: string;
  revision: number;
  createdAt: string;
  updatedAt: string;
};
export type TaskComment = {
  id: string;
  authorId: string;
  authorName: string;
  body: string;
  createdAt: string;
};
export type OperationalTask = {
  id: string;
  workspaceId: string;
  projectId: string;
  clientId: string | null;
  title: string;
  description: string;
  status: TaskStatus;
  priority: Priority;
  assigneeId: string | null;
  dueDate: string | null;
  links: OperationLink[];
  comments: TaskComment[];
  revision: number;
  createdAt: string;
  updatedAt: string;
};
export type InboxMessage = {
  id: string;
  author: string;
  body: string;
  createdAt: string;
  direction: "inbound" | "outbound";
};
export type InboxThread = {
  id: string;
  workspaceId: string;
  clientId: string | null;
  connectionId: string;
  provider: SocialPlatform;
  providerThreadId: string;
  kind: "comment" | "direct";
  title: string;
  author: string;
  sourceUrl?: string;
  messages: InboxMessage[];
  status: "open" | "pending" | "resolved";
  category: "general" | "sales" | "support" | "feedback";
  assigneeId: string | null;
  revision: number;
  createdAt: string;
  updatedAt: string;
};
export type InboxCapability = {
  provider: SocialPlatform;
  connectionId: string;
  name: string;
  clientId: string | null;
  read: boolean;
  reply: boolean;
  directMessages: boolean;
  reason: string;
};
export type RadarMonitor = {
  id: string;
  workspaceId: string;
  clientId: string | null;
  name: string;
  kind: "keyword" | "competitor";
  term: string;
  url: string | null;
  region: "BR" | "GLOBAL";
  revision: number;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
};
export type OperationEvent = {
  id: string;
  resourceId: string;
  action: string;
  actorId: string;
  createdAt: string;
};
export type OperationsState = {
  workspaceId: string;
  projects: OperationalProject[];
  tasks: OperationalTask[];
  inbox: InboxThread[];
  monitors: RadarMonitor[];
  events: OperationEvent[];
  automationRuntime?: AutomationRuntimeState;
};
export const emptyOperations = (workspaceId: string): OperationsState => ({
  workspaceId,
  projects: [],
  tasks: [],
  inbox: [],
  monitors: [],
  events: [],
});
