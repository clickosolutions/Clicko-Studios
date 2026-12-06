/** Missing attribution is unknown. Never assign it to the currently selected client. */
export function preserveClientAttribution<
  T extends { workspaceId?: string; clientId?: string },
>(items: T[], workspaceId: string): T[] {
  return items.filter(
    (row) => row && (!row.workspaceId || row.workspaceId === workspaceId),
  );
}
export function campaignForClient<T extends { id: string; clientId?: string }>(
  items: T[],
  clientId?: string,
) {
  return items.find((row) => row.clientId === clientId && Boolean(clientId))
    ?.id;
}
export function preserveLegacyCache(
  storage: Pick<Storage, "getItem" | "setItem">,
  key: string,
  raw: string,
) {
  const backupKey = key + ":pre-integration-audit-v1";
  if (storage.getItem(backupKey) === null) storage.setItem(backupKey, raw);
}
