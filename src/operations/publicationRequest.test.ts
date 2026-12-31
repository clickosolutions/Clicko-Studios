import test from 'node:test';
import assert from 'node:assert/strict';
import { calendarPublishRequest } from './publicationRequest';
import type { ConnectedAccount, Post } from '../types';

test('selected media cannot disappear or cross workspaces and videos are not sent as photos', () => {
  const account = { platform: 'facebook', capabilities: { canPublishText: true, canPublishVideo: true } } as ConnectedAccount;
  const post = { workspaceId: 'one', format: 'post', copy: 'Vídeo', assetIds: ['clip'] } as Post;
  const clip = { id: 'clip', workspaceId: 'one', type: 'video', url: 'https://cdn.example.test/file' } as const;
  const asset = { ...clip, title: 'Clip', tags: [], createdAt: '', updatedAt: '' };
  assert.equal(calendarPublishRequest(post, account, [asset]).kind, 'video');
  assert.throws(() => calendarPublishRequest(post, account, []), /indisponível/);
  assert.throws(() => calendarPublishRequest(post, account, [{ ...asset, workspaceId: 'two' }]), /indisponível/);
  assert.throws(() => calendarPublishRequest(post, account, [{ ...asset, url: 'blob:local' }]), /HTTPS/);
});

test('calendar publication selects the real capability and never passes a blob URL to a provider', () => {
  const account = { id: 'social-one', platform: 'facebook', capabilities: { canPublishText: true, canPublishImage: true } } as ConnectedAccount;
  const post = { id: 'post-one', format: 'post', title: 'Título', copy: 'Texto válido', assetIds: [], imageUrl: 'blob:local' } as Post;
  assert.deepEqual(calendarPublishRequest(post, account, []), { kind: 'text', text: 'Texto válido', title: 'Título' });
  assert.throws(() => calendarPublishRequest({ ...post, format: 'carousel' }, account, []), /permissão/);
});
