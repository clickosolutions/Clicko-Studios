import { assertGovernanceAccess, type AuthContext } from '../governance';
import { studioBridgeSecret, studioBridgeToken } from '../studios/proxy';
import { SocialIntegrationError } from './errors';
import type { SocialPublishRequest, StoredSocialConnection } from './types';

export function libraryOrigin() {
  if (process.env.CLICKO_DEV_MODE === 'true' || process.env.CLICKO_YOUTUBE_TRIAL === 'true' ||
    !process.env.CLICKO_STUDIOS_ORIGIN || !process.env.CLICKO_STUDIOS_BRIDGE_SECRET) return null;
  try {
    const url = new URL(process.env.CLICKO_STUDIOS_ORIGIN);
    if (url.protocol === 'https:' || (url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname))) return url.origin;
  } catch { /* unavailable */ }
  return null;
}

export async function prepareLibraryUpload(auth: AuthContext, connection: StoredSocialConnection, request: SocialPublishRequest, fetcher: typeof fetch) {
  const origin = libraryOrigin();
  const id = request.libraryUploadId;
  const clientId = connection.clientId || null;
  const invalid = () => new SocialIntegrationError('SOCIAL_LIBRARY_UNAVAILABLE', 422, 'Escolha uma imagem JPEG/PNG ou vídeo MP4 disponível na Biblioteca deste ambiente.');
  if (!origin || !id || typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(id) || auth.workspaceId !== connection.ownerId ||
      request.mediaUrls?.length || request.providerAssetIds?.length || request.destinationId ||
      !['youtube','x'].includes(connection.provider) || !['image','video','short_video'].includes(request.kind)) throw invalid();
  const base = origin + '/api/v1/studios/v1/library/uploads';
  const read = (path: string, signal: AbortSignal) => {
    assertGovernanceAccess(auth, { module: 'library', clientId, socialAccountId: connection.id });
    const token = studioBridgeToken(auth, clientId, 'library', studioBridgeSecret());
    return fetcher(base + path, { headers: { Authorization: 'Bearer ' + token }, redirect: 'error', signal });
  };
  const list = await read('', AbortSignal.timeout(15000));
  if (!list.ok) throw invalid();
  const items = await list.json();
  const item = Array.isArray(items) && items.find(row => row.id === id && !row.trashed);
  if (!item || (item.linkedClient && item.linkedClient !== clientId) ||
      (request.kind === 'image' ? !['image/png','image/jpeg'].includes(item.mediaType) : item.mediaType !== 'video/mp4')) throw invalid();
  const max = (request.kind === 'image' ? 5 : 64) * 1024 * 1024;
  if (!Number.isSafeInteger(item.sizeBytes) || item.sizeBytes < 1 || item.sizeBytes > max) throw invalid();
  return async (signal: AbortSignal) => {
    const response = await read('/' + id + '/content', signal);
    const size = response.headers.get('content-length');
    if (response.status !== 200 || !response.body || (size !== null && Number(size) !== item.sizeBytes) ||
        response.headers.get('content-type')?.split(';')[0] !== item.mediaType) {
      await response.body?.cancel();
      throw invalid();
    }
    // The S3 proxy streams without Content-Length. The binary reader checks actual bytes too.
    return new Response(response.body, { headers: { 'Content-Type': item.mediaType, 'Content-Length': String(item.sizeBytes) } });
  };
}
