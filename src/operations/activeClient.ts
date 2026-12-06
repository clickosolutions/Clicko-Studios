/** The workspace is the default. A strategic draft is not a selected client. */
export function selectedOperationClient<T extends { id: string; workspaceId: string }>(
  clients: T[], workspaceId: string, selectedId?: string,
): T | undefined {
  return selectedId ? clients.find(client => client.id === selectedId && client.workspaceId === workspaceId) : undefined;
}
