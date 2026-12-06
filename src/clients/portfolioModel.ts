/** Legacy browser records are context, never proof of server registration or publishing. */
export function resourcesForClient<T extends { workspaceId: string; clientId?: string }>(
  rows: T[], workspaceId: string, clientId: string,
): T[] {
  return rows.filter(row => row.workspaceId === workspaceId && row.clientId === clientId);
}

const pendingStages = new Set(['pending_approval', 'in_review', 'changes_requested']);
export function needsClientReview(post: { status: string }, approval?: { stage: string }): boolean {
  return pendingStages.has(approval?.stage ?? post.status);
}

export function isUpcomingPlan(post: { status: string; scheduledAt?: string }, now = Date.now()): boolean {
  return post.status === 'scheduled' && Boolean(post.scheduledAt) && Date.parse(post.scheduledAt!) > now;
}
