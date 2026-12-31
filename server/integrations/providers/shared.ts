import { providerJson } from '../http';
import { setTimeout as delay } from 'node:timers/promises';
import { SocialIntegrationError } from '../errors';
import type { ProviderRequestContext } from '../types';

export async function awaitMediaContainer({ fetch, signal }: Pick<ProviderRequestContext, 'fetch' | 'signal'>,
  graph: string, id: string, accessToken: string, field: 'status' | 'status_code') {
  for (let attempt = 0; attempt < 20; attempt++) {
    if (attempt) await delay(5000, undefined, { signal });
    const data = await providerJson<Record<string, unknown>>(fetch, `${graph}/${encodeURIComponent(id)}?fields=${field}`,
      { headers: { Authorization: `Bearer ${accessToken}` }, signal, redirect: 'error' });
    if (data[field] === 'FINISHED') return;
    if (data[field] !== 'IN_PROGRESS') throw new SocialIntegrationError('SOCIAL_MEDIA_NOT_READY', 422, 'A rede não confirmou o processamento da mídia.');
  }
  throw new SocialIntegrationError('SOCIAL_MEDIA_NOT_READY', 504, 'A rede ainda está processando a mídia.');
}
import type { ProviderCredentials, ProviderTokenSet, SocialCapabilities } from '../types';

export const basic = (clientId: string, clientSecret: string) => `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`;

export const expiresAt = (seconds: unknown) => {
  const value = Number(seconds);
  return Number.isFinite(value) && value > 0 ? new Date(Date.now() + value * 1000).toISOString() : undefined;
};

export const scopeList = (value: unknown) => String(value || '').split(/[ ,]+/).map(item => item.trim()).filter(Boolean);

export function requireToken(data: Record<string, unknown>): ProviderTokenSet {
  const accessToken = typeof data.access_token === 'string' ? data.access_token : '';
  if (!accessToken) throw new Error('SOCIAL_TOKEN_MISSING');
  return {
    accessToken,
    refreshToken: typeof data.refresh_token === 'string' ? data.refresh_token : undefined,
    expiresAt: expiresAt(data.expires_in),
    refreshTokenExpiresAt: expiresAt(data.refresh_expires_in),
    scopes: scopeList(data.scope),
  };
}

export const hasAny = (scopes: string[], expected: string[]) => expected.some(scope => scopes.includes(scope));

export const capabilities = (values: Partial<SocialCapabilities>): SocialCapabilities => ({
  canReadProfile: false,
  canReadAnalytics: false,
  canPublishText: false,
  canPublishImage: false,
  canPublishCarousel: false,
  canPublishVideo: false,
  canPublishShortVideo: false,
  canPublishStory: false,
  canPublishDocument: false,
  canSchedule: false,
  canReadPosts: false,
  canReadComments: false,
  canReplyComments: false,
  ...values,
});

export async function postForm(fetcher: typeof fetch, url: string, values: Record<string, string>, signal: AbortSignal) {
  return providerJson<Record<string, unknown>>(fetcher, url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(values),
    signal,
  });
}

export function configured(clientId: string | undefined, clientSecret: string | undefined, redirectUri: string | undefined): ProviderCredentials | null {
  return clientId && clientSecret && redirectUri ? { clientId, clientSecret, redirectUri } : null;
}
