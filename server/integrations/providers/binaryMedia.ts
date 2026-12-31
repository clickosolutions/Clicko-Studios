import { setTimeout as wait } from 'node:timers/promises';
import { SocialIntegrationError } from '../errors';
import { providerJson } from '../http';
import type { ProviderRequestContext, SocialPublishRequest, StoredSocialConnection } from '../types';

const reject = () => new SocialIntegrationError('SOCIAL_MEDIA_URL_INVALID', 422, 'Use um arquivo de mídia do armazenamento autorizado deste ambiente.');
const unavailable = () => new SocialIntegrationError('SOCIAL_MEDIA_NOT_READY', 502, 'A rede não confirmou o processamento do arquivo.');

// The host must be an operator-owned, immutable media bucket, never a user-supplied host.
export function mediaOrigin() {
  try {
    const origin = new URL(process.env.SOCIAL_MEDIA_ORIGIN || '');
    if (origin.protocol === 'https:' && !origin.port && !origin.username && !origin.password &&
      origin.pathname === '/' && !origin.search && !origin.hash && /^[a-z0-9.-]+\.[a-z]{2,}$/.test(origin.hostname)) return origin.origin;
  } catch { /* missing configuration */ }
  return null;
}

export function validateBinaryMedia(account: StoredSocialConnection, request: SocialPublishRequest) {
  const origin = mediaOrigin();
  const url = request.mediaUrls?.[0];
  const folder = origin + '/social/' + account.ownerType + '/' + encodeURIComponent(account.ownerId) + '/';
  if (!origin || !url || request.mediaUrls?.length !== 1 || !url.startsWith(folder) ||
    !/^[a-zA-Z0-9_-]+\.(mp4|png|jpeg|jpg)$/i.test(url.slice(folder.length))) throw reject();
  if (request.kind === 'image' ? !/\.(png|jpe?g)$/i.test(url) : !/\.mp4$/i.test(url)) throw reject();
  return url;
}

export async function readBinaryMedia(context: ProviderRequestContext, account: StoredSocialConnection, request: SocialPublishRequest) {
  if (process.env.CLICKO_DEV_MODE === 'true' || process.env.CLICKO_YOUTUBE_TRIAL === 'true') throw reject();
  const url = request.libraryUploadId ? null : validateBinaryMedia(account, request);
  const response = url ? await context.fetch(url, { signal: context.signal, redirect: 'error', credentials: 'omit' })
    : await context.readLibraryUpload?.(context.signal);
  if (!response) throw reject();
  const length = Number(response.headers.get('content-length'));
  const type = response.headers.get('content-type')?.split(';')[0];
  const expected = url ? (/\.mp4$/i.test(url) ? 'video/mp4' : /\.png$/i.test(url) ? 'image/png' : 'image/jpeg')
    : request.kind === 'image' ? (type === 'image/png' ? 'image/png' : 'image/jpeg') : 'video/mp4';
  if (response.status !== 200 || !response.body || type !== expected || !Number.isSafeInteger(length) || length < 1 ||
    length > (type === 'video/mp4' ? 64 : 5) * 1024 * 1024) {
    await response.body?.cancel();
    throw reject();
  }
  const bytes = Buffer.alloc(length);
  let offset = 0;
  const reader = response.body.getReader();
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      if (chunk.value.length + offset > length) throw reject();
      bytes.set(chunk.value, offset);
      offset += chunk.value.length;
    }
  } finally { await reader.cancel(); }
  if (offset !== length) throw reject();
  return { bytes, type };
}

type MediaResult = { data?: { id?: string; processing_info?: { state?: string; check_after_secs?: number } } };
export async function uploadX(context: ProviderRequestContext, accessToken: string, account: StoredSocialConnection, request: SocialPublishRequest) {
  const { bytes, type } = await readBinaryMedia(context, account, request);
  const base = 'https://api.x.com/2/media/upload';
  const headers = { Authorization: 'Bearer ' + accessToken, 'Content-Type': 'application/json' };
  const post = (path: string, body: object) => providerJson<MediaResult>(context.fetch, base + path, {
    headers, method: 'POST', body: JSON.stringify(body), redirect: 'error', signal: context.signal,
  });
  const initialized = await post('/initialize', { total_bytes: bytes.length, media_type: type,
    media_category: type === 'video/mp4' ? 'tweet_video' : 'tweet_image' });
  const id = initialized.data?.id;
  if (!id || !/^\d+$/.test(id)) throw unavailable();
  const size = 3 * 1024 * 1024;
  for (let offset = 0; offset < bytes.length; offset += size) {
    await post('/' + id + '/append', { segment_index: offset / size, media: bytes.subarray(offset, offset + size).toString('base64') });
  }
  let result = await post('/' + id + '/finalize', {});
  for (let attempt = 0; attempt < 15; attempt++) {
    if (!result.data || result.data.id !== id) throw unavailable();
    const info = result.data.processing_info;
    if (!info || info.state === 'succeeded') return id;
    if (!['pending', 'in_progress'].includes(info.state || '')) throw unavailable();
    await wait(Math.max(1, info.check_after_secs || 2) * 1000, undefined, { signal: context.signal });
    result = await providerJson<MediaResult>(context.fetch, base + '?command=STATUS&media_id=' + id,
      { headers, signal: context.signal, redirect: 'error' });
  }
  throw unavailable();
}
