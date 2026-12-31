import test from 'node:test';
import assert from 'node:assert/strict';
import { youtubeProvider } from './providers/youtube';
import { xProvider } from './providers/x';
import { validateBinaryMedia, readBinaryMedia } from './providers/binaryMedia';
import { prepareLibraryUpload } from './libraryMedia';
import { createGovernanceRouter, assertScheduledPublisher } from '../governance';
import type { ProviderRequestContext, StoredSocialConnection, SocialPublishRequest } from './types';

const origin = 'https://cdn.example.test';
const asset = origin + '/social/personal/ws/video.mp4';
const account = { ownerType: 'personal', ownerId: 'ws', providerAccountId: 'channel' } as StoredSocialConnection;
const request: SocialPublishRequest = { kind: 'video', title: 'Clip', privacyLevel: 'private', mediaUrls: [asset] };
const token = { accessToken: 'test', scopes: ['https://www.googleapis.com/auth/youtube.readonly', 'https://www.googleapis.com/auth/youtube.upload'] };
const context = (fetch: typeof globalThis.fetch): ProviderRequestContext => ({
  fetch, credentials: { clientId: 'test', clientSecret: 'test', redirectUri: 'http://localhost/' }, signal: AbortSignal.timeout(3000),
});
const video = () => new Response('clip', { headers: { 'Content-Type': 'video/mp4', 'Content-Length': '4' } });

test('private library delivery rechecks the tenant, client, trash and actual streamed size', async t => {
  const previous = process.env;
  process.env = { ...previous, CLICKO_STUDIOS_ORIGIN: 'https://library.example.test',
    CLICKO_STUDIOS_BRIDGE_SECRET: 'test-only-bridge-secret-for-local-fixtures', CLICKO_DEV_MODE: 'false', CLICKO_YOUTUBE_TRIAL: 'false' };
  t.after(() => { process.env = previous; });
  createGovernanceRouter({ dataFile: null });
  const auth = assertScheduledPublisher('ws-1', 'usr-master', 'social-1');
  const destination = { ...account, provider: 'youtube' as const, id: 'social-1', ownerId: 'ws-1', ownerType: 'workspace' as const };
  const input = { ...request, mediaUrls: undefined, libraryUploadId: 'upload-1' };
  let item = { id: 'upload-1', mediaType: 'video/mp4', sizeBytes: 4, linkedClient: '', trashed: false };
  let bytes = 'clip';
  const transport: typeof fetch = async (url, init) => {
    assert.equal(init?.redirect, 'error');
    assert.match(new Headers(init?.headers).get('authorization') || '', /^Bearer /);
    if (String(url).endsWith('/uploads')) return Response.json([item]);
    assert.equal(String(url), 'https://library.example.test/api/v1/studios/v1/library/uploads/upload-1/content');
    return new Response(bytes, { headers: { 'Content-Type': item.mediaType } });
  };
  const resolve = () => prepareLibraryUpload(auth, destination, input, transport);
  const read = async () => readBinaryMedia({ ...context(transport), readLibraryUpload: await resolve() }, destination, input);
  assert.equal((await read()).bytes.toString(), 'clip');
  bytes = 'oversized';
  await assert.rejects(read(), /SOCIAL_MEDIA_URL_INVALID/);
  item.trashed = true;
  await assert.rejects(resolve(), /SOCIAL_LIBRARY_UNAVAILABLE/);
  item = { ...item, trashed: false, linkedClient: 'other-client' };
  await assert.rejects(resolve(), /SOCIAL_LIBRARY_UNAVAILABLE/);
  await assert.rejects(prepareLibraryUpload(auth, account, input, transport), /SOCIAL_LIBRARY_UNAVAILABLE/);
});

test('binary delivery enforces storage, channel identity, scoped consent and completion', async t => {
  const previous = process.env;
  process.env = { ...previous, SOCIAL_MEDIA_ORIGIN: origin, YOUTUBE_UPLOAD_ENABLED: 'true', CLICKO_YOUTUBE_TRIAL: 'false', CLICKO_DEV_MODE: 'false' };
  t.after(() => { process.env = previous; });
  for (const link of [asset + '?secret=1', asset.replace('/ws/', '/other/'), asset.replace('cdn.', 'bad.'), asset.replace('video', '../video')]) {
    assert.throws(() => validateBinaryMedia(account, { ...request, mediaUrls: [link] }));
  }
  assert.equal(youtubeProvider.capabilities(token.scopes).canPublishVideo, true);
  assert.equal(youtubeProvider.capabilities(token.scopes.slice(0, 1)).canPublishVideo, false);
  let channel = 'other';
  let uploads = 0;
  const ctx = context(async (input, init) => {
    const url = String(input);
    if (url.includes('/channels?')) return Response.json({ items: [{ id: channel }] });
    if (url === asset) {
      assert.equal(new Headers(init?.headers).has('authorization'), false);
      assert.equal(init?.redirect, 'error');
      return video();
    }
    if (url.includes('uploadType=resumable')) return new Response(null, { headers: { location: 'https://www.googleapis.com/upload/youtube/v3/videos?upload_id=test' } });
    if (url.endsWith('upload_id=test')) {
      assert.equal(init?.method, 'PUT');
      uploads++;
      return Response.json({ id: 'vid', snippet: { channelId: channel }, status: { privacyStatus: 'private', uploadStatus: 'uploaded' } });
    }
    assert.match(url, /videos\?part=status/);
    return Response.json({ items: [{ id: 'vid', status: { uploadStatus: 'processed' } }] });
  });
  await assert.rejects(youtubeProvider.publish!(ctx, token, account, request), /SOCIAL_RESOURCE_INVALID/);
  channel = 'channel';
  assert.equal((await youtubeProvider.publish!(ctx, token, account, request)).status, 'processing');
  assert.equal(await youtubeProvider.publicationStatus!(ctx, token, 'vid'), 'published');
  assert.equal(uploads, 1);
  const calls: string[] = [];
  const x = context(async (input, init) => {
    if (String(input) === asset) return video();
    const action = new URL(String(input)).pathname.split('/').at(-1)!;
    calls.push(action);
    if (action === 'append') assert.equal(JSON.parse(String(init?.body)).media, Buffer.from('clip').toString('base64'));
    if (action === 'tweets') assert.deepEqual(JSON.parse(String(init?.body)).media.media_ids, ['123']);
    return Response.json({ data: { id: '123' } });
  });
  await xProvider.publish!(x, { ...token, scopes: ['tweet.write','media.write'] }, account, request);
  assert.deepEqual(calls, ['initialize', 'append', 'finalize', 'tweets']);
});
