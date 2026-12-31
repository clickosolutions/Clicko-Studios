import { providerJson } from '../http';
import { mediaOrigin, readBinaryMedia } from './binaryMedia';
import { libraryOrigin } from '../libraryMedia';
import { SocialIntegrationError } from '../errors';
import { normalizeSocialAnalytics } from '../analytics';
import type { SocialProvider } from '../types';
import { capabilities, configured, postForm, requireToken } from './shared';

const credentials = () => configured(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET, process.env.GOOGLE_REDIRECT_URI);
const readonly = 'https://www.googleapis.com/auth/youtube.readonly';
const upload = 'https://www.googleapis.com/auth/youtube.upload';
const uploadEnabled = () => !!(mediaOrigin() || libraryOrigin()) && process.env.YOUTUBE_UPLOAD_ENABLED === 'true' && process.env.CLICKO_YOUTUBE_TRIAL !== 'true';

export const youtubeProvider: SocialProvider = {
  id: 'youtube',
  label: 'YouTube',
  requiredEnvironment: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REDIRECT_URI'],
  credentials,
  usesPkce: true,
  authorizationUrl: ({ credentials: auth, redirectUri, state, codeChallenge, connectionOnly }) => {
    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    url.searchParams.set('client_id', auth.clientId);
    url.searchParams.set('redirect_uri', redirectUri);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', !connectionOnly && uploadEnabled() ? readonly + ' ' + upload : readonly);
    url.searchParams.set('access_type', 'offline');
    url.searchParams.set('prompt', 'select_account consent');
    url.searchParams.set('state', state);
    if (codeChallenge) {
      url.searchParams.set('code_challenge', codeChallenge);
      url.searchParams.set('code_challenge_method', 'S256');
    }
    return url.toString();
  },
  exchangeCode: async ({ credentials: auth, fetch, signal }, input) => requireToken(await postForm(fetch, 'https://oauth2.googleapis.com/token', {
    client_id: auth.clientId,
    client_secret: auth.clientSecret,
    code: input.code,
    grant_type: 'authorization_code',
    redirect_uri: input.redirectUri,
    ...(input.codeVerifier ? { code_verifier: input.codeVerifier } : {}),
  }, signal)),
  accounts: async ({ fetch, signal }, token) => {
    if (!token.scopes.includes(readonly)) throw new SocialIntegrationError('SOCIAL_PERMISSION_INSUFFICIENT', 403, 'Permita a leitura do canal no Google.');
    const data = await providerJson<{ items?: Array<{ id?: string; snippet?: { title?: string; customUrl?: string; thumbnails?: { default?: { url?: string } } } }> }>(fetch, 'https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true&maxResults=50', {
      headers: { Authorization: `Bearer ${token.accessToken}` }, signal,
    });
    return (data.items || []).filter(item => item.id).map(item => ({
      id: item.id!, username: item.snippet?.customUrl, displayName: item.snippet?.title || 'Canal do YouTube', avatarUrl: item.snippet?.thumbnails?.default?.url,
      accountType: 'channel',
    }));
  },
  refresh: async ({ credentials: auth, fetch, signal }, refreshToken) => requireToken(await postForm(fetch, 'https://oauth2.googleapis.com/token', {
    client_id: auth.clientId,
    client_secret: auth.clientSecret,
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
  }, signal)),
  revoke: async ({ fetch, signal }, accessToken) => {
    await postForm(fetch, 'https://oauth2.googleapis.com/revoke', { token: accessToken }, signal);
  },
  publish: async (context, token, account, request) => {
    if (!uploadEnabled() || !token.scopes.includes(upload) || !token.scopes.includes(readonly) ||
        !['video', 'short_video'].includes(request.kind) || !['private', 'unlisted', 'public'].includes(request.privacyLevel || '')) {
      throw new SocialIntegrationError('SOCIAL_PERMISSION_INSUFFICIENT', 403, 'Confirme o envio e a visibilidade do vídeo no YouTube.');
    }
    const channels = await youtubeProvider.accounts(context, token);
    if (channels.length !== 1 || channels[0].id !== account.providerAccountId) {
      throw new SocialIntegrationError('SOCIAL_RESOURCE_INVALID', 403, 'Reautorize apenas o canal selecionado.');
    }
    const { bytes, type } = await readBinaryMedia(context, account, request);
    const headers = { Authorization: 'Bearer ' + token.accessToken };
    const session = await context.fetch('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status&notifySubscribers=false', {
      method: 'POST', signal: context.signal, redirect: 'error',
      headers: { ...headers, 'Content-Type': 'application/json', 'X-Upload-Content-Type': type, 'X-Upload-Content-Length': String(bytes.length) },
      body: JSON.stringify({ snippet: { title: request.title, description: request.text || '' }, status: { privacyStatus: request.privacyLevel } }),
    });
    const location = session.headers.get('location');
    if (!session.ok || !location || !location.startsWith('https://www.googleapis.com/upload/youtube/v3/videos?')) {
      throw new SocialIntegrationError('YOUTUBE_UPLOAD_UNAVAILABLE', 502, 'O YouTube não abriu a sessão de envio.');
    }
    const video = await providerJson<{ id?: string; snippet?: { channelId?: string }; status?: { uploadStatus?: string; privacyStatus?: string } }>(
      context.fetch, location, { method: 'PUT', signal: context.signal, redirect: 'error', headers: { ...headers, 'Content-Type': type }, body: bytes });
    if (!video.id || video.snippet?.channelId !== account.providerAccountId || video.status?.privacyStatus !== request.privacyLevel) {
      throw new SocialIntegrationError('YOUTUBE_UPLOAD_UNCONFIRMED', 502, 'Confira o envio e a visibilidade no YouTube Studio antes de tentar novamente.');
    }
    return { providerPostId: video.id, status: video.status.uploadStatus === 'processed' ? 'published' : 'processing' };
  },
  publicationStatus: async ({ fetch, signal }, token, id) => {
    const data = await providerJson<{ items?: { id: string; status?: { uploadStatus?: string } }[] }>(fetch,
      'https://www.googleapis.com/youtube/v3/videos?part=status&id=' + encodeURIComponent(id),
      { headers: { Authorization: 'Bearer ' + token.accessToken }, signal, redirect: 'error' });
    const state = data.items?.find(video => video.id === id)?.status?.uploadStatus;
    if (state === 'processed') return 'published';
    return ['failed', 'deleted', 'rejected'].includes(state || '') ? 'failed' : 'processing';
  },
  analytics: async ({ fetch, signal }, token, account, range) => {
    const url = new URL('https://www.googleapis.com/youtube/v3/channels');
    url.searchParams.set('part', 'statistics');
    url.searchParams.set('id', account.providerAccountId);
    const data = await providerJson<{ items?: Array<{ statistics?: Record<string, unknown> }> }>(fetch, url.toString(), {
      headers: { Authorization: `Bearer ${token.accessToken}` }, signal,
    });
    const statistics = data.items?.[0]?.statistics;
    if (!statistics) throw new SocialIntegrationError('YOUTUBE_STATS_UNAVAILABLE', 502, 'O YouTube não retornou estatísticas deste canal.');
    const providerMetrics = Object.fromEntries(Object.entries(statistics)
      .filter(([key, value]) => !(key === 'subscriberCount' && statistics.hiddenSubscriberCount === true) &&
        (typeof value === 'number' || (typeof value === 'string' && value.trim() !== '')))
      .map(([key, value]) => [key, Number(value)] as const)
      .filter(([, value]) => Number.isFinite(value)));
    return normalizeSocialAnalytics({
      ...range,
      providerMetrics,
      mapping: { followers: 'subscriberCount', views: 'viewCount' },
      rawMetadata: { aggregation: 'channel_lifetime',
        ...(typeof statistics.hiddenSubscriberCount === 'boolean' ? { hiddenSubscriberCount: statistics.hiddenSubscriberCount } : {}) },
    });
  },
  capabilities: scopes => capabilities({
    canReadProfile: scopes.includes(readonly),
    // The implemented collector is a channel statistics snapshot from the
    // YouTube Data API, so youtube.readonly is the permission it actually uses.
    canReadAnalytics: scopes.includes(readonly),
    canPublishImage: false,
    canPublishVideo: uploadEnabled() && scopes.includes(readonly) && scopes.includes(upload),
    canPublishShortVideo: uploadEnabled() && scopes.includes(readonly) && scopes.includes(upload),
    canReadPosts: scopes.includes(readonly),
    canReadComments: scopes.includes(readonly),
    canReplyComments: scopes.includes('https://www.googleapis.com/auth/youtube.force-ssl'),
  }),
};
