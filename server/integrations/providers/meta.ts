import { profileAnalytics } from '../analytics';
import { providerJson } from '../http';
import { SocialIntegrationError } from '../errors';
import type { ProviderAccount, ProviderRequestContext, ProviderTokenSet, SocialProvider } from '../types';
import { awaitMediaContainer, capabilities, configured, expiresAt, hasAny, requireToken, scopeList } from './shared';

type MetaPage = {
  id?: string;
  name?: string;
  username?: string;
  access_token?: string;
  tasks?: string[];
  picture?: { data?: { url?: string } };
  instagram_business_account?: { id?: string; username?: string; name?: string; profile_picture_url?: string };
};

const graphVersion = () => process.env.META_GRAPH_VERSION || 'v23.0';
const graph = () => `https://graph.facebook.com/${graphVersion()}`;
const credentials = () => configured(
  process.env.META_APP_ID || process.env.META_CLIENT_ID,
  process.env.META_APP_SECRET || process.env.META_CLIENT_SECRET,
  process.env.META_REDIRECT_URI,
);

async function permissions(fetcher: typeof fetch, accessToken: string, signal: AbortSignal) {
  const data = await providerJson<{ data?: Array<{ permission?: string; status?: string }> }>(fetcher, `${graph()}/me/permissions`, {
    headers: { Authorization: `Bearer ${accessToken}` }, signal,
  });
  return (data.data || []).filter(item => item.status === 'granted' && item.permission).map(item => item.permission!);
}

const connectionScopes = {
  facebook: ['pages_show_list', 'pages_read_engagement'],
  instagram: ['pages_show_list', 'pages_read_engagement', 'instagram_basic'],
};

type MetaGrant = {
  app_id: string;
  is_valid: boolean;
  type: string;
  scopes?: string[];
  expires_at?: number;
  data_access_expires_at?: number;
  granular_scopes?: Array<{ scope: string; target_ids?: string[] }>;
};

async function inspectGrant({ credentials, fetch, signal }: ProviderRequestContext, accessToken: string) {
  const debug = new URL(`${graph()}/debug_token`);
  debug.searchParams.set('input_token', accessToken);
  const { data } = await providerJson<{ data?: MetaGrant }>(fetch, debug.href, {
    headers: { Authorization: `Bearer ${credentials.clientId}|${credentials.clientSecret}` }, signal, redirect: 'error',
  });
  return data?.is_valid && data.app_id === credentials.clientId ? data : null;
}

// An existing Page grant may include Instagram even when a later Business
// Login returns no Page targets. Never infer access from a stored name or ID.
export async function linkedInstagramProfile(context: ProviderRequestContext, accessToken: string, pageId: string) {
  const { fetch, signal } = context;
  const data = await inspectGrant(context, accessToken);
  if (data?.type !== 'PAGE' || !data.scopes?.includes('instagram_basic')) return null;
  const expiry = [data.expires_at, data.data_access_expires_at].filter((v): v is number => typeof v === 'number' && v > 0);
  if (expiry.some(t => t * 1000 <= Date.now())) return null;
  const page = await providerJson<MetaPage>(fetch, `${graph()}/me?fields=id,instagram_business_account{id,username,name,profile_picture_url}`, {
    headers: { Authorization: `Bearer ${accessToken}` }, signal, redirect: 'error',
  });
  const profile = page.instagram_business_account;
  if (page.id !== pageId || !profile?.id || !profile.username) return null;
  return { providerAccountId: profile.id, username: profile.username, displayName: profile.name || profile.username,
    avatarUrl: profile.profile_picture_url, expiresAt: expiry.length ? new Date(Math.min(...expiry) * 1000).toISOString() : undefined };
}

function grantTargets(data: MetaGrant, scope: string) {
  return [...new Set((data.granular_scopes || []).filter(grant => grant.scope === scope)
    .flatMap(grant => grant.target_ids || []).filter(id => typeof id === 'string' && /^\d{1,24}$/.test(id)))];
}

// Instagram targets are not Facebook Page IDs. Resolve only those explicitly
// granted to this app, with the current Facebook user token, never a browser ID.
async function grantedInstagramProfiles(context: ProviderRequestContext, token: ProviderTokenSet, grant: MetaGrant) {
  const ids = grantTargets(grant, 'instagram_basic');
  if (!ids.length || !token.scopes.includes('pages_read_engagement')) return [];
  if (ids.length > 100) throw new SocialIntegrationError('META_LIST_INCOMPLETE', 422, 'Selecione até 100 perfis por vez.');
  const profiles: ProviderAccount[] = [];
  const headers = { Authorization: `Bearer ${token.accessToken}` };
  type Profile = { id?: string; username?: string; name?: string; profile_picture_url?: string; media_count?: number };
  for (let offset = 0; offset < ids.length; offset += 25) {
    const batch = ids.slice(offset, offset + 25);
    const url = new URL(`${graph()}/`);
    url.searchParams.set('ids', batch.join(','));
    url.searchParams.set('fields', 'id,username,name,profile_picture_url,media_count');
    let result: Record<string, Profile>;
    try {
      result = await providerJson<Record<string, Profile>>(context.fetch, url.href, { headers, signal: context.signal, redirect: 'error' });
    } catch (error) {
      if (error instanceof SocialIntegrationError && ['SOCIAL_CONTENT_REJECTED', 'SOCIAL_PERMISSION_INSUFFICIENT'].includes(error.code)) continue;
      throw error;
    }
    for (const id of batch) {
      const profile = result[id];
      if (profile?.id !== id || !profile.username || typeof profile.media_count !== 'number') continue;
      profiles.push({ id, username: profile.username, displayName: profile.name || profile.username,
        avatarUrl: profile.profile_picture_url, accountType: 'professional', metadata: { login: 'facebook-instagram-target' } });
    }
  }
  return profiles;
}

// A Page ID is only a lookup hint. Require a Page credential issued to this
// app via this fresh login and resolve the identity again with that credential.
async function resolvePageHint(context: ProviderRequestContext, userToken: string, fields: string) {
  const { metaPageHint, fetch, signal } = context;
  const denied = () => new SocialIntegrationError('META_PAGE_ACCESS_MISSING', 403, 'A Meta não confirmou o acesso à Página informada.');
  if (!metaPageHint || !/^[1-9]\d{4,23}$/.test(metaPageHint)) throw denied();
  try {
    const user = await inspectGrant(context, userToken);
    if (user?.type !== 'USER') throw denied();
    const allowed = grantTargets(user, 'pages_show_list');
    if (allowed.length && !allowed.includes(metaPageHint)) throw denied();
    const page = await providerJson<MetaPage>(fetch, `${graph()}/${metaPageHint}?fields=id,access_token`, {
      headers: { Authorization: `Bearer ${userToken}` }, signal, redirect: 'error',
    });
    if (page.id !== metaPageHint || !page.access_token || page.access_token === userToken) throw denied();
    const data = await inspectGrant(context, page.access_token);
    if (data?.type !== 'PAGE') throw denied();
    if (fields.includes('instagram_business_account') && !data.scopes?.includes('instagram_basic')) {
      throw new SocialIntegrationError('META_INSTAGRAM_NOT_GRANTED', 403, 'A Meta não autorizou o perfil profissional.');
    }
    const verified = await providerJson<MetaPage>(fetch, `${graph()}/me?fields=${fields.replace(',access_token', '')}`, {
      headers: { Authorization: `Bearer ${page.access_token}` }, signal, redirect: 'error',
    });
    if (verified.id !== metaPageHint || !verified.name) throw denied();
    return { ...verified, access_token: page.access_token };
  } catch (error) {
    if (error instanceof SocialIntegrationError && ['SOCIAL_CONTENT_REJECTED', 'SOCIAL_PERMISSION_INSUFFICIENT'].includes(error.code)) throw denied();
    throw error;
  }
}

async function authorizedAssets(context: ProviderRequestContext, token: ProviderTokenSet, instagram: boolean): Promise<{pages: MetaPage[]; profiles?: ProviderAccount[]}> {
  const { fetch, signal } = context;
  if (!token.scopes.includes('pages_show_list')) throw new SocialIntegrationError('META_PAGES_NOT_GRANTED', 403, 'A Meta não autorizou a listagem de Páginas.');
  if (instagram && !token.scopes.includes('instagram_basic')) throw new SocialIntegrationError('META_INSTAGRAM_NOT_GRANTED', 403, 'A Meta não autorizou o perfil profissional.');
  const headers = { Authorization: `Bearer ${token.accessToken}` };
  const fields = instagram ? 'id,name,access_token,instagram_business_account{id,username,name,profile_picture_url}' : 'id,name,username,picture,access_token';
  if (context.metaPageHint) return { pages: [await resolvePageHint(context, token.accessToken, fields)] };
  const pages = new Map<string, MetaPage>();
  const listed = new Set<string>();
  async function listPages(requestedFields: string) {
    const list = new URL(`${graph()}/me/accounts`);
    list.searchParams.set('fields', requestedFields);
    list.searchParams.set('limit', '100');
    const cursors = new Set<string>();
    for (;;) {
      const result = await providerJson<{ data?: MetaPage[]; paging?: { next?: string; cursors?: { after?: string } } }>(fetch, list.href, { headers, signal, redirect: 'error' });
      for (const page of result.data || []) {
        if (page.id && /^\d{1,24}$/.test(page.id)) listed.add(page.id);
        if (page.id && page.access_token) pages.set(page.id, page);
      }
      if (!result.paging?.next) break;
      const after = result.paging.cursors?.after;
      if (!after || cursors.has(after) || cursors.size >= 9) throw new SocialIntegrationError('META_LIST_INCOMPLETE', 422, 'Selecione menos Páginas por vez.');
      cursors.add(after);
      list.searchParams.set('after', after);
    }
  }
  await listPages(instagram ? fields : fields + ',tasks');
  if (pages.size && (!instagram || [...pages.values()].some(page => page.instagram_business_account?.id))) return { pages: [...pages.values()] };

  // Business Login can grant individual Pages without listing them on /me/accounts.
  // Automatic discovery uses only IDs from this grant and the Graph API.
  const data = await inspectGrant(context, token.accessToken);
  if (data?.type !== 'USER') {
    throw new SocialIntegrationError('SOCIAL_AUTHORIZATION_REVOKED', 401, 'A autorização da Meta não é válida para este aplicativo.');
  }
  const grantedPages = grantTargets(data, 'pages_show_list');
  if (instagram && (!grantedPages.length || pages.size)) {
    const profiles = await grantedInstagramProfiles(context, token, data);
    if (profiles.length) return { profiles, pages: [] };
  }
  // A granular grant may omit targets. Resolve the Page separately when
  // the expanded list is incomplete. A target is never a credential.
  if (!grantedPages.length && !listed.size) await listPages('id');
  const ids = grantedPages.length ? grantedPages : [...new Set([
    ...listed, ...(token.scopes.includes('pages_read_engagement') ? grantTargets(data, 'pages_read_engagement') : []),
  ])];
  if (!ids.length) {
    if (instagram && grantTargets(data, 'instagram_basic').length && token.scopes.includes('pages_read_engagement')) {
      throw new SocialIntegrationError('META_INSTAGRAM_UNREADABLE', 403, 'A Meta indicou o Instagram, mas não liberou a leitura do perfil.');
    }
    throw new SocialIntegrationError('META_NO_PAGE_TARGET', 403, 'Nenhuma Página foi compartilhada com a Clicko.');
  }
  if (ids.length === 1) {
    const page = await providerJson<MetaPage>(fetch, `${graph()}/${ids[0]}?fields=${fields}`, { headers, signal });
    if (page.id !== ids[0] || !page.access_token) throw new SocialIntegrationError('META_PAGE_ACCESS_MISSING', 403, 'A Meta não liberou acesso à Página selecionada.');
    return { pages: [page] };
  }
  if (ids.length > 100) throw new SocialIntegrationError('META_LIST_INCOMPLETE', 422, 'Selecione até 100 Páginas por vez.');
  for (let offset = 0; offset < ids.length; offset += 25) {
    const batch = ids.slice(offset, offset + 25);
    const url = new URL(`${graph()}/`);
    url.searchParams.set('ids', batch.join(','));
    url.searchParams.set('fields', fields);
    const result = await providerJson<Record<string, MetaPage>>(fetch, url.href, { headers, signal });
    for (const id of batch) {
      const page = result[id];
      if (page?.id === id && page.access_token) pages.set(id, page);
    }
  }
  if (!pages.size) throw new SocialIntegrationError('META_PAGE_ACCESS_MISSING', 403, 'A Meta não liberou acesso à Página selecionada.');
  return { pages: [...pages.values()] };
}

const base = (id: 'instagram' | 'facebook', label: string, additionalScopes: string[]): Omit<SocialProvider, 'accounts' | 'capabilities'> => ({
  id,
  label,
  requiredEnvironment: ['META_APP_ID', 'META_APP_SECRET', 'META_REDIRECT_URI'],
  credentials,
  usesPkce: false,
  authorizationUrl: ({ credentials: auth, redirectUri, state, connectionOnly }) => {
    const scopes = connectionOnly ? connectionScopes[id] : [...connectionScopes[id], ...additionalScopes];
    const url = new URL(`https://www.facebook.com/${graphVersion()}/dialog/oauth`);
    url.searchParams.set('client_id', auth.clientId);
    url.searchParams.set('redirect_uri', redirectUri);
    url.searchParams.set('response_type', 'code');
    // A Business Login configuration replaces the inline scopes, never reuse a paid configuration for a free account.
    const configId = process.env[`META_${id.toUpperCase()}_${connectionOnly ? 'FREE_' : ''}CONFIG_ID`]?.trim();
    if (configId && !/^\d+$/.test(configId)) throw new SocialIntegrationError('SOCIAL_CONFIGURATION_REQUIRED', 503, 'Configuração de login da Meta inválida.');
    if (configId) url.searchParams.set('config_id', configId);
    else url.searchParams.set('scope', scopes.join(','));
    url.searchParams.set('state', state);
    return url.toString();
  },
  exchangeCode: async ({ credentials: auth, fetch, signal }, input) => {
    const exchangeUrl = new URL(`${graph()}/oauth/access_token`);
    exchangeUrl.searchParams.set('client_id', auth.clientId);
    exchangeUrl.searchParams.set('client_secret', auth.clientSecret);
    exchangeUrl.searchParams.set('redirect_uri', input.redirectUri);
    exchangeUrl.searchParams.set('code', input.code);
    const short = await providerJson<Record<string, unknown>>(fetch, exchangeUrl.toString(), { signal });
    if (typeof short.access_token !== 'string') throw new Error('SOCIAL_TOKEN_MISSING');

    // Page and Instagram tokens should be derived from a long-lived user token.
    // This is still server-side: the app secret and both token forms never cross
    // the public API boundary or enter application logs.
    const longLivedUrl = new URL(`${graph()}/oauth/access_token`);
    longLivedUrl.searchParams.set('grant_type', 'fb_exchange_token');
    longLivedUrl.searchParams.set('client_id', auth.clientId);
    longLivedUrl.searchParams.set('client_secret', auth.clientSecret);
    longLivedUrl.searchParams.set('fb_exchange_token', short.access_token);
    const long = await providerJson<Record<string, unknown>>(fetch, longLivedUrl.toString(), { signal });
    if (typeof long.access_token !== 'string') throw new Error('SOCIAL_TOKEN_MISSING');
    return { accessToken: long.access_token, expiresAt: expiresAt(long.expires_in), scopes: scopeList(long.scope || short.scope) };
  },
  grantedScopes: ({ fetch, signal }, token) => permissions(fetch, token.accessToken, signal),
  refresh: undefined,
  // A Page token cannot revoke the user's app-wide grant. Facebook and Instagram
  // can share it; disconnect only the selected stored connection in Clicko.
});

const accountStatistics: NonNullable<SocialProvider['analytics']> = async ({ fetch, signal }, token, account, range) => {
  const direct = account.provider === 'instagram' && account.providerMetadata.login === 'instagram';
  const fields = account.provider === 'facebook' ? 'id,followers_count,fan_count'
    : direct ? 'id,user_id,followers_count,media_count' : 'id,followers_count,media_count';
  const endpoint = direct ? instagramGraph() + '/me' : graph() + '/' + encodeURIComponent(account.providerAccountId);
  const data = await providerJson<Record<string, unknown>>(fetch, endpoint + '?fields=' + fields,
    { headers: { Authorization: `Bearer ${token.accessToken}` }, signal, redirect: 'error' });
  return profileAnalytics(range, account.providerAccountId, direct ? data.user_id || data.id : data.id,
    data, 'followers_count', ['fan_count', 'media_count']);
};

export const facebookProvider: SocialProvider = {
  ...base('facebook', 'Facebook', ['pages_manage_posts', 'pages_manage_engagement']),
  accounts: async (context, token) => {
    const { pages } = await authorizedAssets(context, token, false);
    return pages.filter(page => page.id && page.name).map<ProviderAccount>(page => ({
      id: page.id!, username: page.username, displayName: page.name!, avatarUrl: page.picture?.data?.url,
      accessToken: page.access_token, accountType: 'page', metadata: { tasks: page.tasks || [] },
    }));
  },
  account: async ({ fetch, signal }, token, providerAccountId) => {
    const page = await providerJson<MetaPage>(fetch, `${graph()}/${encodeURIComponent(providerAccountId)}?fields=id,name,username,picture`, {
      headers: { Authorization: `Bearer ${token.accessToken}` }, signal,
    });
    return page.id && page.name ? { id: page.id, username: page.username, displayName: page.name, avatarUrl: page.picture?.data?.url, accountType: 'page' } : null;
  },
  analytics: accountStatistics,
  publish: async ({ fetch, signal }, token, account, request) => {
    const mediaUrl = request.mediaUrls?.[0];
    let endpoint = `${graph()}/${encodeURIComponent(account.providerAccountId)}/feed`;
    const payload: Record<string, string> = {};
    if (request.kind === 'text') payload.message = request.text || '';
    else if (request.kind === 'image' && mediaUrl) {
      endpoint = `${graph()}/${encodeURIComponent(account.providerAccountId)}/photos`;
      payload.url = mediaUrl;
      if (request.text) payload.caption = request.text;
    } else if (request.kind === 'video' && mediaUrl) {
      endpoint = `${graph()}/${encodeURIComponent(account.providerAccountId)}/videos`;
      payload.file_url = mediaUrl;
      if (request.text) payload.description = request.text;
    } else {
      throw new SocialIntegrationError('SOCIAL_FORMAT_UNSUPPORTED', 422, 'Este formato exige um fluxo de mídia ainda não habilitado para esta Página.');
    }
    const data = await providerJson<{ id?: string; post_id?: string }>(fetch, endpoint, {
      method: 'POST', headers: { Authorization: `Bearer ${token.accessToken}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(payload), signal,
    });
    const id = data.post_id || data.id;
    if (!id) throw new SocialIntegrationError('SOCIAL_PROVIDER_REJECTED', 502, 'O Facebook não confirmou a publicação.');
    return { providerPostId: id, status: 'published' };
  },
  capabilities: scopes => capabilities({
    canReadProfile: hasAny(scopes, ['pages_show_list', 'pages_read_engagement']),
    canReadAnalytics: scopes.includes('pages_read_engagement'),
    canPublishText: scopes.includes('pages_manage_posts'),
    canPublishImage: scopes.includes('pages_manage_posts'),
    canPublishCarousel: false,
    canPublishVideo: scopes.includes('pages_manage_posts'),
    canPublishShortVideo: false,
    canReadPosts: scopes.includes('pages_read_engagement'),
    canReadComments: scopes.includes('pages_read_engagement'),
    canReplyComments: scopes.includes('pages_manage_engagement'),
  }),
};

export const instagramProvider: SocialProvider = {
  ...base('instagram', 'Instagram', ['instagram_content_publish', 'instagram_manage_insights', 'instagram_manage_comments']),
  analytics: accountStatistics,
  accounts: async (context, token) => {
    const { pages, profiles } = await authorizedAssets(context, token, true);
    if (profiles) return profiles;
    return pages.filter(page => page.instagram_business_account?.id).map<ProviderAccount>(page => ({
      id: page.instagram_business_account!.id!,
      username: page.instagram_business_account!.username,
      displayName: page.instagram_business_account!.name || page.instagram_business_account!.username || page.name || 'Conta profissional do Instagram',
      avatarUrl: page.instagram_business_account!.profile_picture_url,
      accessToken: page.access_token,
      accountType: 'professional',
      metadata: { pageId: page.id || '' },
    }));
  },
  account: async ({ fetch, signal }, token, providerAccountId) => {
    const account = await providerJson<{ id?: string; username?: string; name?: string; profile_picture_url?: string }>(fetch, `${graph()}/${encodeURIComponent(providerAccountId)}?fields=id,username,name,profile_picture_url`, {
      headers: { Authorization: `Bearer ${token.accessToken}` }, signal,
    });
    return account.id ? { id: account.id, username: account.username, displayName: account.name || account.username || 'Conta profissional do Instagram', avatarUrl: account.profile_picture_url, accountType: 'professional' } : null;
  },
  publish: async ({ fetch, signal }, token, account, request) => {
    const media = request.mediaUrls || [];
    const endpoint = account.providerMetadata.login === 'instagram' ? instagramGraph() : graph();
    const createContainer = async (values: Record<string, string>) => {
      const data = await providerJson<{ id?: string }>(fetch, `${endpoint}/${encodeURIComponent(account.providerAccountId)}/media`, {
        method: 'POST', headers: { Authorization: `Bearer ${token.accessToken}`, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(values), signal,
      });
      if (!data.id) throw new SocialIntegrationError('SOCIAL_PROVIDER_REJECTED', 502, 'O Instagram não criou o contêiner de mídia.');
      return data.id;
    };
    let creationId: string;
    if (request.kind === 'carousel') {
      if (media.length < 2 || media.length > 10) throw new SocialIntegrationError('SOCIAL_MEDIA_REQUIRED', 422, 'O carrossel do Instagram precisa ter entre 2 e 10 mídias.');
      const children = [];
      for (const url of media) children.push(await createContainer({ image_url: url, is_carousel_item: 'true' }));
      creationId = await createContainer({ media_type: 'CAROUSEL', children: children.join(','), caption: request.text || '' });
    } else {
      const mediaUrl = media[0];
      if (!mediaUrl) throw new SocialIntegrationError('SOCIAL_MEDIA_REQUIRED', 422, 'Informe uma mídia acessível para publicar no Instagram.');
      const values: Record<string, string> = { caption: request.text || '' };
      if (request.kind === 'image') values.image_url = mediaUrl;
      else if (request.kind === 'video' || request.kind === 'short_video') { values.video_url = mediaUrl; values.media_type = 'REELS'; }
      else if (request.kind === 'story') {
        values.media_type = 'STORIES';
        if (/\.(?:jpe?g|png|webp)(?:$|[?#])/i.test(mediaUrl)) values.image_url = mediaUrl;
        else values.video_url = mediaUrl;
      }
      else throw new SocialIntegrationError('SOCIAL_FORMAT_UNSUPPORTED', 422, 'Este formato não é aceito pelo Instagram nesta conexão.');
      creationId = await createContainer(values);
      if (values.video_url) await awaitMediaContainer({ fetch, signal }, endpoint, creationId, token.accessToken, 'status_code');
    }
    const published = await providerJson<{ id?: string }>(fetch, `${endpoint}/${encodeURIComponent(account.providerAccountId)}/media_publish`, {
      method: 'POST', headers: { Authorization: `Bearer ${token.accessToken}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ creation_id: creationId }), signal,
    });
    if (!published.id) throw new SocialIntegrationError('SOCIAL_PROVIDER_REJECTED', 502, 'O Instagram não confirmou a publicação.');
    return { providerPostId: published.id, status: 'published' };
  },
  capabilities: scopes => capabilities({
    canReadProfile: scopes.includes('instagram_basic'),
    canReadAnalytics: hasAny(scopes, ['instagram_basic', 'instagram_manage_insights']),
    canPublishImage: scopes.includes('instagram_content_publish'),
    canPublishCarousel: scopes.includes('instagram_content_publish'),
    canPublishVideo: scopes.includes('instagram_content_publish'),
    canPublishShortVideo: scopes.includes('instagram_content_publish'),
    canPublishStory: scopes.includes('instagram_content_publish'),
    canReadPosts: scopes.includes('instagram_basic'),
    canReadComments: scopes.includes('instagram_manage_comments'),
    canReplyComments: scopes.includes('instagram_manage_comments'),
  }),
};

const instagramGraph = () => `https://graph.instagram.com/${graphVersion()}`;

async function instagramMe({ fetch, signal }: ProviderRequestContext, token: ProviderTokenSet): Promise<ProviderAccount> {
  const profile = await providerJson<{ id?: string; user_id?: string; username?: string; name?: string; profile_picture_url?: string }>(
    fetch, `${instagramGraph()}/me?fields=id,user_id,username,name,profile_picture_url`,
    { headers: { Authorization: `Bearer ${token.accessToken}` }, signal, redirect: 'error' });
  const id = profile.user_id || profile.id;
  if (typeof id !== 'string' || !/^\d+$/.test(id) || !profile.username) {
    throw new SocialIntegrationError('INSTAGRAM_PROFILE_MISSING', 403, 'Nenhum perfil profissional do Instagram disponível.');
  }
  return { id, username: profile.username, displayName: profile.name || profile.username,
    avatarUrl: profile.profile_picture_url, accountType: 'professional', metadata: { login: 'instagram' } };
}

async function longInstagramToken(context: ProviderRequestContext, accessToken: string, refresh: boolean) {
  const url = new URL(refresh ? 'https://graph.instagram.com/refresh_access_token' : 'https://graph.instagram.com/access_token');
  url.searchParams.set('grant_type', refresh ? 'ig_refresh_token' : 'ig_exchange_token');
  if (!refresh) url.searchParams.set('client_secret', context.credentials.clientSecret);
  url.searchParams.set('access_token', accessToken);
  const token = requireToken(await providerJson<Record<string, unknown>>(context.fetch, url.href, { signal: context.signal, redirect: 'error' }));
  if (!token.expiresAt) throw new SocialIntegrationError('SOCIAL_AUTHORIZATION_EXPIRED', 401, 'Validade da autorização indisponível.');
  // Instagram renews the still-valid long-lived token itself.
  return { ...token, refreshToken: token.accessToken, refreshTokenExpiresAt: token.expiresAt };
}

export const instagramLoginProvider: SocialProvider = {
  id: 'instagram', label: 'Instagram', usesPkce: false,
  requiredEnvironment: ['INSTAGRAM_APP_ID', 'INSTAGRAM_APP_SECRET', 'INSTAGRAM_REDIRECT_URI'],
  credentials: () => configured(process.env.INSTAGRAM_APP_ID?.trim(), process.env.INSTAGRAM_APP_SECRET?.trim(), process.env.INSTAGRAM_REDIRECT_URI?.trim()),
  authorizationUrl: ({ credentials, redirectUri, state, connectionOnly }) => {
    const scopes = ['instagram_business_basic'];
    if (!connectionOnly) scopes.push('instagram_business_content_publish', 'instagram_business_manage_comments');
    const url = new URL('https://www.instagram.com/oauth/authorize');
    url.search = new URLSearchParams({ client_id: credentials.clientId, redirect_uri: redirectUri, response_type: 'code',
      state, scope: scopes.join(','), enable_fb_login: 'false', force_reauth: 'true' }).toString();
    return url.href;
  },
  exchangeCode: async (context, { code, redirectUri }) => {
    const body = new FormData();
    for (const [key, value] of Object.entries({ client_id: context.credentials.clientId, client_secret: context.credentials.clientSecret,
      grant_type: 'authorization_code', redirect_uri: redirectUri, code })) body.set(key, value);
    const response = await providerJson<Record<string, unknown> & { data?: Record<string, unknown>[] }>(context.fetch, 'https://api.instagram.com/oauth/access_token',
      { method: 'POST', body, signal: context.signal, redirect: 'error' });
    const data = response.data?.[0] ?? response;
    const token = requireToken(data);
    const scopes = scopeList(data.permissions || data.scope);
    if (!scopes.includes('instagram_business_basic')) throw new SocialIntegrationError('META_INSTAGRAM_NOT_GRANTED', 403, 'Permita a leitura do perfil profissional.');
    return { ...await longInstagramToken(context, token.accessToken, false), scopes };
  },
  refresh: (context, token) => longInstagramToken(context, token, true),
  accounts: async (context, token) => [await instagramMe(context, token)],
  account: instagramMe,
  analytics: instagramProvider.analytics,
  publish: instagramProvider.publish,
  capabilities: scopes => instagramProvider.capabilities(scopes.map(scope => scope.replace(/^instagram_business_/, 'instagram_'))),
};
