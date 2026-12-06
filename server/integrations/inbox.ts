import type {
  InboxCapability,
  InboxThread,
} from "../../src/operations/contracts";
import type {
  ProviderRequestContext,
  ProviderTokenSet,
  StoredSocialConnection,
} from "./types";
import { providerJson } from "./http";
import { SocialIntegrationError } from "./errors";

export type InboxObservation = Omit<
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
>;
/** Capabilities reflect implemented transports, not the existence of a vendor API. */
export function inboxCapability(
  connection: StoredSocialConnection,
  externalEnabled: boolean,
): InboxCapability {
  const supported = connection.provider === "youtube";
  // commentThreads.list requires force-ssl for the OAuth transport used here.
  // A channel/analytics readonly grant is not a comment-reading grant.
  const authorized = connection.scopes.includes(
    "https://www.googleapis.com/auth/youtube.force-ssl",
  );
  const read =
    supported &&
    authorized &&
    connection.status === "connected" &&
    externalEnabled;
  return {
    provider: connection.provider,
    connectionId: connection.id,
    name: connection.displayName,
    clientId: connection.clientId || null,
    read,
    reply: false,
    directMessages: false,
    reason: read
      ? "Comentários do canal via API oficial. Sincronização manual paginada; respostas externas ainda não habilitadas."
      : !externalEnabled
        ? "Integrações externas desabilitadas neste ambiente."
        : supported
          ? "A leitura de comentários via OAuth requer youtube.force-ssl. A autorização somente de leitura do canal não basta; a ampliação de consentimento precisa ser aprovada pelo titular em Contas Conectadas."
          : "Recepção e resposta dependem de adaptador, permissões específicas e homologação. Conectar a rede não habilita mensagens automaticamente.",
  };
}
type Comment = {
  id?: string;
  snippet?: {
    authorDisplayName?: string;
    authorChannelId?: { value?: string };
    textOriginal?: string;
    textDisplay?: string;
    publishedAt?: string;
    updatedAt?: string;
  };
};
type Thread = {
  id?: string;
  snippet?: {
    videoId?: string;
    topLevelComment?: Comment;
    totalReplyCount?: number;
  };
  replies?: { comments?: Comment[] };
};
export async function readYouTubeInbox(
  context: ProviderRequestContext,
  token: ProviderTokenSet,
  connection: StoredSocialConnection,
  cursor?: string,
): Promise<{
  observations: InboxObservation[];
  nextCursor?: string;
  partial: true;
}> {
  if (!inboxCapability(connection, true).read)
    throw new SocialIntegrationError(
      "SOCIAL_INBOX_UNAVAILABLE",
      409,
      "Leitura de comentários indisponível para esta conexão.",
    );
  if (cursor && !/^[A-Za-z0-9_=-]{1,1000}$/.test(cursor))
    throw new SocialIntegrationError(
      "SOCIAL_CURSOR_INVALID",
      400,
      "Cursor inválido.",
    );
  const url = new URL("https://www.googleapis.com/youtube/v3/commentThreads");
  url.searchParams.set("part", "snippet,replies");
  url.searchParams.set(
    "allThreadsRelatedToChannelId",
    connection.providerAccountId,
  );
  url.searchParams.set("maxResults", "50");
  url.searchParams.set("textFormat", "plainText");
  url.searchParams.set("order", "time");
  if (cursor) url.searchParams.set("pageToken", cursor);
  const response = await providerJson<{
    items?: Thread[];
    nextPageToken?: string;
  }>(context.fetch, url.href, {
    headers: { Authorization: `Bearer ${token.accessToken}` },
    signal: context.signal,
  });
  const observations: InboxObservation[] = [];
  for (const row of response.items || []) {
    const first = row.snippet?.topLevelComment;
    if (!row.id || !first?.id || !first.snippet?.publishedAt) continue;
    const messages = [first, ...(row.replies?.comments || [])]
      .filter((item) => item.id && item.snippet?.publishedAt)
      .slice(0, 12)
      .map((item) => ({
        id: item.id!.slice(0, 200),
        author: (item.snippet?.authorDisplayName || "Autor").slice(0, 180),
        body: (
          item.snippet?.textOriginal ||
          item.snippet?.textDisplay ||
          ""
        ).slice(0, 12000),
        createdAt: item.snippet!.publishedAt!,
        direction:
          item.snippet?.authorChannelId?.value === connection.providerAccountId
            ? ("outbound" as const)
            : ("inbound" as const),
      }));
    observations.push({
      providerThreadId: row.id.slice(0, 200),
      kind: "comment",
      title: (messages[0]?.body || "Comentário").slice(0, 140),
      author: messages[0]?.author || "Autor",
      sourceUrl: row.snippet?.videoId
        ? `https://www.youtube.com/watch?v=${encodeURIComponent(row.snippet.videoId)}&lc=${encodeURIComponent(first.id)}`
        : undefined,
      messages,
      createdAt: first.snippet.publishedAt,
      updatedAt: first.snippet.updatedAt || first.snippet.publishedAt,
    });
  }
  return { observations, nextCursor: response.nextPageToken, partial: true }; // Embedded replies are not a complete comment archive.
}
