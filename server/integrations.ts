import { createHash, randomBytes, randomUUID } from 'node:crypto';
import path from 'node:path';
import { Router, type Request, type Response } from 'express';
import { cookieValue } from './security/cookies';
import { isDeepStrictEqual } from 'node:util';
import { validateBinaryMedia } from './integrations/providers/binaryMedia';
import { prepareLibraryUpload } from './integrations/libraryMedia';
import { collectPosts } from './integrations/postMetrics';
import { tiktokPrivacyOptions } from './integrations/providers/tiktok';
import { assertGovernanceAccess, assertScheduledPublisher, authenticate, isFreeSocialWorkspace, permissionOnly, publicationApprovalStage, readGovernanceAccountType, workspaceOwnsClient, type AuthContext } from './governance';
import { createTokenCipherFromEnvironment, type TokenCipher } from './integrations/crypto';
import { callbackReason, publicIntegrationError, SocialIntegrationError } from './integrations/errors';
import { validatePublishRequest } from './integrations/publishing';
import { supportsClickoScheduling, validateScheduledProviderRequest } from './integrations/scheduling';
import { socialProviderRegistry } from './integrations/providers/registry';
import { facebookProvider, instagramLoginProvider, instagramProvider, linkedInstagramProfile } from './integrations/providers/meta';
import { SocialIntegrationRepository, type SocialIntegrationRepositoryPort, type SocialOwner } from './integrations/repository';
import { PostgresSocialIntegrationRepository } from './integrations/postgresRepository';
import { type FetchLike, type PublicSocialConnection, type SocialProvider, type SocialProviderId, type SocialPublishRequest, type StoredOAuthSelectionAccount, type StoredSocialConnection, type StoredScheduledPublication } from './integrations/types';

type AuthenticatedRequest = Request & { auth?: AuthContext };
type RouterOptions = { dataFile?: string | null; fetch?: FetchLike; now?: () => number; repository?: SocialIntegrationRepositoryPort; schedulerIntervalMs?: number };

let readableRepository: SocialIntegrationRepositoryPort | undefined;
let scheduledRunner: (() => Promise<void>) | undefined;
let scheduledTimer: NodeJS.Timeout | undefined;

export async function runDueScheduledPublications() { await scheduledRunner?.(); }

export async function socialIntegrationReadiness() {
  if (!readableRepository) throw new Error('SOCIAL_REPOSITORY_NOT_INITIALIZED');
  return readableRepository.health();
}

function stopScheduledPublications() {
  if (scheduledTimer) clearInterval(scheduledTimer);
  scheduledTimer = undefined;
  scheduledRunner = undefined;
}

export async function closeSocialIntegrationRepository() {
  stopScheduledPublications();
  await readableRepository?.close?.();
  readableRepository = undefined;
}

const sha256 = (value: string) => createHash('sha256').update(value).digest('base64url');
function scheduleInstant(value:string) {
  // Do not infer a server timezone or normalize an impossible calendar date.
  if(!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(value))return NaN;
  const date=value.slice(0,10);
  const utc=Date.parse(date+'T00:00:00Z');
  return Number.isFinite(utc)&&new Date(utc).toISOString().startsWith(date)?Date.parse(value):NaN;
}
const OAUTH_BINDING_COOKIE = 'clicko_social_oauth';
const oauthBindingCookie = (value: string, maxAgeSeconds: number) => `${OAUTH_BINDING_COOKIE}=${value}; Path=/api/integrations/oauth/callback; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`;
const clearOauthBindingCookie = () => oauthBindingCookie('', 0);
// Login credentials can change without changing how an existing token must be used.
const forConnection = (provider: SocialProvider, connection: StoredSocialConnection) =>
  connection.provider === 'instagram' ? (connection.providerMetadata.login === 'instagram' ? instagramLoginProvider : instagramProvider) : provider;
const effectiveCapabilities = (connection: StoredSocialConnection) => ({ ...connection.capabilities,
  canReadAnalytics: Boolean(socialProviderRegistry().get(connection.provider)?.analytics &&
    forConnection(socialProviderRegistry().get(connection.provider)!, connection).capabilities(connection.scopes).canReadAnalytics),
  canSchedule: process.env.CLICKO_YOUTUBE_TRIAL !== 'true' && Boolean(socialProviderRegistry().get(connection.provider)?.publish && supportsClickoScheduling(connection)) });
const publicConnection = (connection: StoredSocialConnection, now = Date.now()): PublicSocialConnection => {
  const { accessTokenEncrypted: _accessToken, refreshTokenEncrypted: _refreshToken, providerMetadata: _metadata, ownerId: _ownerId, actorId: _actorId, ...safe } = connection;
  const expired = Boolean(connection.tokenExpiresAt && Date.parse(connection.tokenExpiresAt) <= now);
  const status = expired && connection.status === 'connected' ? 'expired' : connection.status;
  const canRefresh = Boolean(connection.refreshTokenEncrypted && forConnection(socialProviderRegistry().get(connection.provider)!, connection).refresh
    && (!connection.refreshTokenExpiresAt || Date.parse(connection.refreshTokenExpiresAt) > now));
  return { ...safe, status, canRefresh, capabilities: effectiveCapabilities(connection), tokenExpiring: status === 'connected' && Boolean(connection.tokenExpiresAt && Date.parse(connection.tokenExpiresAt) <= now + 24 * 60 * 60_000) };
};

function validateDataFile(filename: string | null) {
  if (!filename) return null;
  const resolved = path.resolve(filename);
  for (const root of [path.resolve('public'), path.resolve('dist')]) {
    const relative = path.relative(root, resolved);
    if (!relative || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative))) throw new Error('SOCIAL_STORE_PUBLIC_PATH');
  }
  return resolved;
}

function providerId(req: Request): SocialProviderId {
  const value = String(req.params.provider || '').toLowerCase();
  if (!socialProviderRegistry().has(value as SocialProviderId)) throw new SocialIntegrationError('SOCIAL_PROVIDER_UNKNOWN', 404, 'Plataforma não suportada.');
  return value as SocialProviderId;
}

function ownerFor(req: AuthenticatedRequest): SocialOwner {
  const auth = req.auth;
  if (!auth) throw new SocialIntegrationError('SOCIAL_SESSION_REQUIRED', 401, 'Sua sessão expirou. Entre novamente.');
  return { ownerType: readGovernanceAccountType(auth) === 'personal' ? 'personal' : 'workspace', ownerId: auth.workspaceId };
}

function assertSocialScope(req: AuthenticatedRequest, input: { clientId?: string | null; connectionId?: string | null }) {
  try { assertGovernanceAccess(req.auth!, { module: 'connected-accounts', clientId: input.clientId, socialAccountId: input.connectionId }); }
  catch (error) {
    const failure = error as Error & { status?: number; code?: string };
    throw new SocialIntegrationError(failure.code || 'SOCIAL_SCOPE_DENIED', failure.status || 403, failure.message || 'Recurso fora do seu escopo.');
  }
}

function applicationOrigin(req: Request) {
  return String(process.env.PUBLIC_APP_URL || process.env.APP_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
}

function trustedMutationOrigin(req: Request, origin: string) {
  if (origin === applicationOrigin(req)) return true;
  if (process.env.NODE_ENV === 'production') return false;
  try {
    const actual = new URL(`${req.protocol}://${req.get('host')}`);
    const supplied = new URL(origin);
    if (supplied.origin === actual.origin) return true;
    const localHosts = new Set(['localhost', '127.0.0.1', '::1']);
    return localHosts.has(supplied.hostname) && localHosts.has(actual.hostname) && supplied.port === actual.port && supplied.protocol === actual.protocol;
  } catch { return false; }
}

function safeReturnTo(value: unknown) {
  const candidate = String(value || '/connected-accounts');
  if (!candidate.startsWith('/') || candidate.startsWith('//') || /[\\\u0000-\u0020\u007f]/.test(candidate)) return '/connected-accounts';
  return candidate;
}

function isoDateTimestamp(value: string, endOfDay = false) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return Number.NaN;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const timestamp = Date.UTC(year, month - 1, day, endOfDay ? 23 : 0, endOfDay ? 59 : 0, endOfDay ? 59 : 0, endOfDay ? 999 : 0);
  const parsed = new Date(timestamp);
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day ? timestamp : Number.NaN;
}

function redirectUri(provider: SocialProvider, req: Request) {
  return provider.credentials()?.redirectUri || `${applicationOrigin(req)}/api/integrations/oauth/callback`;
}

function providerContext(provider: SocialProvider, fetcher: FetchLike) {
  const credentials = provider.credentials();
  if (!credentials || !validRedirectUri(credentials.redirectUri, false)) throw new SocialIntegrationError('SOCIAL_CONFIGURATION_REQUIRED', 503, 'A integração precisa ser configurada pelo administrador.');
  return { credentials, fetch: fetcher, signal: AbortSignal.timeout(20_000) };
}

function validRedirectUri(value: string, checkOrigin = true) {
  try {
    const url = new URL(value);
    if (url.pathname !== '/api/integrations/oauth/callback' || url.username || url.password || url.search || url.hash) return false;
    const app = checkOrigin && (process.env.PUBLIC_APP_URL || process.env.APP_URL);
    if (app && new URL(app).origin !== url.origin) return false;
    if (process.env.NODE_ENV === 'production') return url.protocol === 'https:';
    return url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname));
  } catch { return false; }
}

function statusFor(error: unknown): StoredSocialConnection['status'] {
  const failure = publicIntegrationError(error);
  if (failure.code === 'SOCIAL_AUTHORIZATION_EXPIRED') return 'expired';
  if (failure.code === 'SOCIAL_AUTHORIZATION_REVOKED') return 'authorization_revoked';
  if (failure.code === 'SOCIAL_PERMISSION_INSUFFICIENT') return 'permission_insufficient';
  return 'error';
}

function forLogin(provider: SocialProvider) {
  if (provider.id !== 'instagram') return provider;
  const credentials = instagramLoginProvider.credentials();
  return credentials && validRedirectUri(credentials.redirectUri) ? instagramLoginProvider : instagramProvider;
}

function providerSummary(provider: SocialProvider, cipher: TokenCipher | null) {
  provider = forLogin(provider);
  const credentials = provider.credentials();
  const missingConfiguration = [
    ...(!credentials ? provider.requiredEnvironment.filter(key => !process.env[key]?.trim()) : []),
    ...(!cipher ? ['SOCIAL_TOKEN_ENCRYPTION_KEY'] : []),
  ];
  if (credentials && !validRedirectUri(credentials.redirectUri)) missingConfiguration.push('HTTPS_REDIRECT_URI');
  const configured = Boolean(credentials && validRedirectUri(credentials.redirectUri) && cipher);
  return { id: provider.id, name: provider.label, configured, status: configured ? 'ready' : 'configuration_required', missingConfiguration,
    ...(provider.id === 'instagram' ? { instagramLogin: provider === instagramLoginProvider } : {}) };
}

export async function readKlicConnections(workspaceId: string, accountType: 'personal' | 'company', clientId: string | null = null,
  visible: (id: string, client?: string | null) => boolean = () => true) {
  const providers = socialProviderRegistry();
  const owner = { ownerType: accountType === 'personal' ? 'personal' as const : 'workspace' as const, ownerId: workspaceId };
  if (!readableRepository) throw new Error('SOCIAL_REPOSITORY_NOT_INITIALIZED');
  const connections = (await readableRepository.list(owner)).filter(row => visible(row.id, row.clientId));
  let cipher: TokenCipher | null = null;
  try { cipher = createTokenCipherFromEnvironment(); } catch { cipher = null; }
  return [...providers.keys()].flatMap(provider => {
    const accounts = connections.filter(connection => connection.provider === provider && (!clientId || connection.clientId === clientId));
    const configured = providerSummary(providers.get(provider)!, cipher).configured;
    if (!accounts.length) return clientId ? [] : [{ workspaceId, clientId: null, platform: provider, connected: false, configured }];
    return accounts.map(connection => ({
      workspaceId, clientId, id: connection.id, socialAccountId: connection.id, platform: provider,
      accountName: connection.displayName, accountHandle: connection.username || null,
      assignedClientId: connection.clientId || null, status: connection.status,
      connected: connection.status === 'connected' && (!connection.tokenExpiresAt || Date.parse(connection.tokenExpiresAt) > Date.now()),
      tokenExpiring: Boolean(connection.tokenExpiresAt && Date.parse(connection.tokenExpiresAt) <= Date.now() + 24 * 60 * 60_000), configured,
    }));
  });
}

export async function readKlicAnalytics(workspaceId: string, accountType: 'personal' | 'company', clientId: string | null = null,
  visible: (id: string, client?: string | null) => boolean = () => true) {
  if (!readableRepository) throw new Error('SOCIAL_REPOSITORY_NOT_INITIALIZED');
  const owner = { ownerType: accountType === 'personal' ? 'personal' as const : 'workspace' as const, ownerId: workspaceId };
  const snapshots = await readableRepository.listAnalyticsSnapshots(owner);
  const connections = await readableRepository.list(owner);
  const assigned = new Map(connections.filter(row => visible(row.id, row.clientId)).map(row => [row.id, row]));
  const latest = new Map<string, typeof snapshots[number]>();
  for (const snapshot of snapshots.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))) {
    const account = assigned.get(snapshot.connectionId);
    if (!account || account.provider !== snapshot.provider) continue;
    if ((!clientId || account.clientId === clientId) && !latest.has(snapshot.connectionId)) latest.set(snapshot.connectionId, snapshot);
  }
  const profiles = [...latest.values()].flatMap(snapshot => Object.entries(snapshot.metrics).map(([metric, current]) => ({
    accountName: assigned.get(snapshot.connectionId)?.displayName,
    workspaceId, clientId, id: `${snapshot.connectionId}:${metric}`, socialAccountId: snapshot.connectionId,
    platform: snapshot.provider, metric, current, start: snapshot.from, end: snapshot.to, dataStatus: 'available',
    updatedAt: snapshot.updatedAt,
  })));
  const publications = [...latest.values()].flatMap(snapshot => {
    const account = assigned.get(snapshot.connectionId)!;
    const sample = snapshot.postSample;
    if (!sample || account.status !== 'connected' || sample.accountId !== account.providerAccountId ||
        sample.clientId !== (account.clientId || null) || !Array.isArray(sample.posts)) return [];
    return sample.posts.map(post => ({
      workspaceId, clientId, assignedClientId: sample.clientId, accountName: account.displayName,
      socialAccountId: account.id, platform: account.provider, metric: 'publication', dataStatus: 'available',
      updatedAt: snapshot.updatedAt, current: undefined, postId: post.id, title: post.title, publishedAt: post.publishedAt,
      format: post.format, likes: post.likes, comments: post.comments, views: post.views, shares: post.shares,
    }));
  });
  return [...profiles, ...publications];
}

export async function readKlicScheduledPublications(workspaceId: string, accountType: 'personal' | 'company', clientId: string | null = null,
  visible: (id: string, client?: string | null) => boolean = () => true) {
  if (!readableRepository) throw new Error('SOCIAL_REPOSITORY_NOT_INITIALIZED');
  const owner = { ownerType: accountType === 'personal' ? 'personal' as const : 'workspace' as const, ownerId: workspaceId };
  const jobs = await readableRepository.listScheduled(owner);
  const eligible = jobs.filter(job => (!clientId || job.clientId === clientId) && visible(job.connectionId, job.clientId));
  const upcoming = eligible.filter(job => job.status === 'scheduled').sort((a,b) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt));
  return [...upcoming, ...eligible.filter(job => job.status !== 'scheduled').slice(0, 80)].map(job => ({
    workspaceId, clientId, assignedClientId: job.clientId || null, id: job.contentId, publicationId: job.id,
    socialAccountId: job.connectionId, platform: job.provider || null, title: job.title || 'Conteúdo agendado',
    copy: (job.request.text || '').slice(0, 500), status: job.status, scheduledAt: job.scheduledAt,
    providerPostId: job.providerPostId || null,
  }));
}

export function createSocialRepository(options: RouterOptions = {}): SocialIntegrationRepositoryPort {
  const dataFile = options.dataFile === undefined
    ? process.env.NODE_ENV === 'test' ? null : process.env.CLICKO_SOCIAL_DATA_FILE || path.resolve('.clicko-data', 'social-integrations.json')
    : options.dataFile;
  const storageDriver = String(process.env.SOCIAL_STORAGE_DRIVER || (process.env.NODE_ENV === 'production' ? 'postgres' : 'json')).toLowerCase();
  if (process.env.NODE_ENV === 'production' && !options.repository && storageDriver !== 'postgres' && process.env.SOCIAL_ALLOW_SINGLE_INSTANCE_STORE !== 'true') {
    throw new Error('SOCIAL_PRODUCTION_REPOSITORY_REQUIRED');
  }
  return options.repository || (storageDriver === 'postgres'
    ? new PostgresSocialIntegrationRepository(String(process.env.SOCIAL_DATABASE_URL || ''), process.env.SOCIAL_DATABASE_SSL !== 'disable')
    : new SocialIntegrationRepository(validateDataFile(dataFile)));
}

export function createIntegrationsRouter(options: RouterOptions = {}) {
  const providers = socialProviderRegistry();
  const repository = createSocialRepository(options);
  readableRepository = repository;
  const fetcher = options.fetch || fetch;
  const now = options.now || Date.now;
  let cipher: TokenCipher | null = null;
  try { cipher = createTokenCipherFromEnvironment(); } catch { cipher = null; }
  const router = Router();

  const requireCipher = () => {
    if (!cipher) throw new SocialIntegrationError('SOCIAL_CONFIGURATION_REQUIRED', 503, 'A criptografia das integrações sociais precisa ser configurada pelo administrador.');
    return cipher;
  };
  const getProvider = (req: Request) => providers.get(providerId(req))!;
  async function visibleConnections(req: AuthenticatedRequest, provider: SocialProvider) {
    const rows = await repository.list(ownerFor(req), provider.id);
    return rows.filter(item => {
      try { assertSocialScope(req, { clientId: item.clientId, connectionId: item.id }); return true; }
      catch { return false; }
    });
  }

  async function readProfile(provider: SocialProvider, connection: StoredSocialConnection) {
    provider = forConnection(provider, connection);
    const token = { accessToken: requireCipher().decrypt(connection.accessTokenEncrypted), scopes: connection.scopes };
    const context = providerContext(provider, fetcher);
    const account = provider.account
      ? await provider.account(context, token, connection.providerAccountId)
      : (await provider.accounts(context, token)).find(item => item.id === connection.providerAccountId) || null;
    if (!account || account.id !== connection.providerAccountId) throw new SocialIntegrationError('SOCIAL_AUTHORIZATION_REVOKED', 401, 'A conta não está mais disponível nesta autorização.');
    return { displayName: account.displayName, username: account.username, avatarUrl: account.avatarUrl };
  }
  const respondError = (res: Response, error: unknown, requestId = randomUUID()) => {
    const failure = publicIntegrationError(error);
    console.warn('SOCIAL_INTEGRATION_EVENT', { requestId, code: failure.code, status: failure.status });
    return res.status(failure.status).json({ error: failure.publicMessage, code: failure.code, requestId });
  };

  async function refreshConnection(owner: SocialOwner, provider: SocialProvider, connection: StoredSocialConnection, force = false) {
    provider = forConnection(provider, connection);
    const renewalWindow = provider === instagramLoginProvider ? 7 * 86400_000 : 60_000;
    const expiresSoon = connection.tokenExpiresAt && Date.parse(connection.tokenExpiresAt) <= now() + renewalWindow;
    if (!force && !expiresSoon) return connection;
    if (!connection.refreshTokenEncrypted || !provider.refresh || (connection.refreshTokenExpiresAt && Date.parse(connection.refreshTokenExpiresAt) <= now())) {
      await repository.update(connection.id, owner, { status: 'expired', lastError: 'Reconexão necessária.' });
      throw new SocialIntegrationError('SOCIAL_AUTHORIZATION_EXPIRED', 401, 'O token expirou. Reconecte a conta.');
    }
    try {
      const encrypted = requireCipher();
      const currentRefreshToken = encrypted.decrypt(connection.refreshTokenEncrypted);
      const token = await provider.refresh(providerContext(provider, fetcher), currentRefreshToken);
      const scopes = token.scopes.length ? token.scopes : connection.scopes;
      const updated = await repository.update(connection.id, owner, {
        accessTokenEncrypted: encrypted.encrypt(token.accessToken),
        refreshTokenEncrypted: encrypted.encrypt(token.refreshToken || currentRefreshToken),
        tokenExpiresAt: token.expiresAt,
        refreshTokenExpiresAt: token.refreshTokenExpiresAt || connection.refreshTokenExpiresAt,
        scopes,
        capabilities: provider.capabilities(scopes),
        status: 'connected',
        lastError: undefined,
      });
      if (!updated) throw new SocialIntegrationError('SOCIAL_CONNECTION_REQUIRED', 404, 'A conta foi desconectada.');
      return updated;
    } catch (error) {
      await repository.update(connection.id, owner, { status: statusFor(error), lastError: publicIntegrationError(error).publicMessage });
      throw error;
    }
  }

  async function validateDestination(provider: SocialProvider, connection: StoredSocialConnection, request: SocialPublishRequest, auth: AuthContext) {
    if (request.libraryUploadId) return prepareLibraryUpload(auth, connection, request, fetcher);
    if (provider.id === 'youtube' || (provider.id === 'x' && request.mediaUrls?.length)) validateBinaryMedia(connection, request);
    if (!request.destinationId) return;
    if (provider.resources) {
      const token = { accessToken: requireCipher().decrypt(connection.accessTokenEncrypted), scopes: connection.scopes };
      const resources = await provider.resources(providerContext(provider, fetcher), token, connection);
      if (resources.some(resource => resource.id === request.destinationId)) return;
    } else if (request.destinationId === connection.providerAccountId) return;
    throw new SocialIntegrationError('SOCIAL_RESOURCE_INVALID', 403, 'O destino selecionado não pertence a esta conexão.');
  }

  const connectionsPreview = process.env.CLICKO_YOUTUBE_TRIAL === 'true';
  let schedulerBusy = false;
  stopScheduledPublications();
  const reconcileProcessing = async () => {
    const jobs = await repository.claimProcessing(new Date(now() - 60_000).toISOString(), new Date(now()).toISOString(), 4);
    for (const job of jobs) {
      const owner = { ownerType: job.ownerType, ownerId: job.ownerId };
      const timedOut = now() - Date.parse(job.scheduledAt) > 24 * 3600_000;
      try {
        const operation = await repository.publication(owner, job.id);
        const connection = (await repository.list(owner)).find(item => item.id === job.connectionId);
        if (!operation || operation.connectionId !== job.connectionId || operation.providerPostId !== job.providerPostId ||
          !job.providerPostId || !connection || connection.provider !== job.provider ||
          (connection.clientId || null) !== (job.clientId || null)) {
          throw new SocialIntegrationError('SOCIAL_CONNECTION_REQUIRED', 409, 'Destino indisponível.');
        }
        const provider = providers.get(connection.provider);
        if (!provider?.publicationStatus) continue;
        const active = await refreshConnection(owner, provider, connection);
        const status = operation.status === 'processing'
          ? await provider.publicationStatus(providerContext(provider, fetcher),
            { accessToken: requireCipher().decrypt(active.accessTokenEncrypted), scopes: active.scopes }, job.providerPostId)
          : operation.status;
        if (status === 'processing' && !timedOut) continue;
        const result = status === 'processing' ? 'indeterminate' : status;
        const errorCode = result === 'failed' ? 'SOCIAL_PROVIDER_REJECTED' : result === 'indeterminate' ? 'SOCIAL_PUBLICATION_INDETERMINATE' : undefined;
        const timestamp = new Date(now()).toISOString();
        await repository.updatePublication(owner, operation.id, { status: result, errorCode }, timestamp);
        await repository.updateScheduled(owner, job.id, { status: result, errorCode }, timestamp);
      } catch (error) {
        console.warn('SOCIAL_STATUS_CHECK', { publicationId: job.id, code: publicIntegrationError(error).code });
        if (timedOut) await repository.updateScheduled(owner, job.id, { status: 'indeterminate',
          errorCode: 'SOCIAL_PUBLICATION_INDETERMINATE' }, new Date(now()).toISOString());
      }
    }
  };
  const processDuePublications = async () => {
    if (schedulerBusy) return;
    schedulerBusy = true;
    try {
      const stale = await repository.recoverStalePublishing(new Date(now() - 10 * 60_000).toISOString(), new Date(now()).toISOString());
      for (const job of stale) console.warn('SOCIAL_SCHEDULE_EVENT', {
        publicationId: job.id, socialAccountId: job.connectionId, workspaceId: job.ownerId,
        status: 'indeterminate', code: 'SOCIAL_PUBLICATION_INDETERMINATE',
      });
      const jobs = await repository.claimDue(new Date(now()).toISOString(), 3);
      // Keep sends and token renewals ordered per account, but don't serialize unrelated destinations.
      const send = async (job: StoredScheduledPublication) => {
        const owner = { ownerType: job.ownerType, ownerId: job.ownerId };
        let claimed = false;
        try {
          const connection = (await repository.list(owner)).find(item => item.id === job.connectionId);
          if (!connection || connection.status !== 'connected') throw new SocialIntegrationError('ACCOUNT_DISCONNECTED', 409, 'A conta social não está conectada.');
          if ((connection.clientId || null) !== (job.clientId || null) || (job.clientId && !workspaceOwnsClient(job.ownerId, job.clientId))) {
            throw new SocialIntegrationError('SOCIAL_CLIENT_MISMATCH', 409, 'A conta social não pertence ao cliente selecionado.');
          }
          let publisher: AuthContext;
          try { publisher = assertScheduledPublisher(job.ownerId, job.scheduledBy, job.connectionId, job.clientId); }
          catch { throw new SocialIntegrationError('SOCIAL_PUBLISHER_UNAUTHORIZED', 403, 'A autorização de quem agendou não está mais disponível.'); }
          const approval = publicationApprovalStage(job.ownerId, job.contentId);
          if ((job.approvalId && approval?.id !== job.approvalId) || (approval && approval.stage !== 'approved')) {
            throw new SocialIntegrationError('APPROVAL_REQUIRED', 409, 'A publicação ainda não foi aprovada.');
          }
          const provider = forConnection(providers.get(connection.provider)!, connection);
          if (!provider.publish) throw new SocialIntegrationError('SOCIAL_PUBLISHING_NOT_IMPLEMENTED', 409, 'Esta rede não oferece publicação nesta configuração.');
          const active = await refreshConnection(owner, provider, connection);
          validatePublishRequest(job.request, active.capabilities, now());
          validateScheduledProviderRequest(active.provider, job.request);
          const readLibraryUpload = await validateDestination(provider, active, job.request, publisher);
          const key = job.id;
          const requestHash = sha256(JSON.stringify(job.request));
          const existing = await repository.publication(owner, key);
          if (existing) {
            if (existing.connectionId !== job.connectionId || existing.requestHash !== requestHash) {
              throw new SocialIntegrationError('SOCIAL_IDEMPOTENCY_CONFLICT', 409, 'Outra operação já usa este identificador.');
            }
            if (existing.providerPostId) {
              await repository.updateScheduled(owner, job.id, { status: existing.status === 'published' ? 'published' : 'processing', providerPostId: existing.providerPostId }, new Date(now()).toISOString());
              return;
            }
            throw new SocialIntegrationError('SOCIAL_PUBLICATION_INDETERMINATE', 409, 'O resultado anterior desta publicação é incerto.');
          }
          const reserved = await repository.claimPublication(owner, { connectionId: active.id, idempotencyKey: key, requestHash }, new Date(now()).toISOString());
          if (!reserved) throw new SocialIntegrationError('SOCIAL_PUBLICATION_INDETERMINATE', 409, 'Esta operação já foi reservada.');
          claimed = true;
          const token = { accessToken: requireCipher().decrypt(active.accessTokenEncrypted), scopes: active.scopes };
          const context = providerContext(provider, fetcher);
          if (['instagram', 'threads', 'youtube', 'x'].includes(provider.id)) context.signal = AbortSignal.timeout(120_000);
          const result = await provider.publish({ ...context, readLibraryUpload }, token, active, job.request);
          await repository.updatePublication(owner, reserved.id, { status: result.status, providerPostId: result.providerPostId }, new Date(now()).toISOString());
          await repository.updateScheduled(owner, job.id, { status: result.status, providerPostId: result.providerPostId }, new Date(now()).toISOString());
          console.info('SOCIAL_SCHEDULE_EVENT', { publicationId: job.id, socialAccountId: job.connectionId, workspaceId: job.ownerId, provider: connection.provider, status: result.status });
        } catch (error) {
          const failure = publicIntegrationError(error);
          const operation = claimed ? await repository.publication(owner, job.id) : undefined;
          if (operation?.providerPostId) {
            await repository.updateScheduled(owner, job.id, { status: operation.status === 'published' ? 'published' : 'processing', providerPostId: operation.providerPostId }, new Date(now()).toISOString());
            console.warn('SOCIAL_SCHEDULE_EVENT', { publicationId: job.id, socialAccountId: job.connectionId, workspaceId: job.ownerId, status: 'provider_confirmed_store_recovered' });
            return;
          }
          const uncertain = claimed || failure.code === 'SOCIAL_PUBLICATION_INDETERMINATE';
          await repository.updateScheduled(owner, job.id, { status: uncertain ? 'indeterminate' : 'failed', errorCode: failure.code }, new Date(now()).toISOString());
          if (claimed) {
            if (operation) await repository.updatePublication(owner, operation.id, { status: 'indeterminate', errorCode: failure.code }, new Date(now()).toISOString());
          }
          console.warn('SOCIAL_SCHEDULE_EVENT', { publicationId: job.id, socialAccountId: job.connectionId, workspaceId: job.ownerId, status: uncertain ? 'indeterminate' : 'failed', code: failure.code });
        }
      };
      const destinations = [...new Set(jobs.map(job => job.connectionId))];
      const outcomes = await Promise.allSettled(destinations.map(async id => {
        for (const job of jobs.filter(item => item.connectionId === id).sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))) await send(job);
      }));
      for (const outcome of outcomes) if (outcome.status === 'rejected') {
        console.warn('SOCIAL_DELIVERY_ERROR', { code: publicIntegrationError(outcome.reason).code });
      }
      await reconcileProcessing();
    } catch (error) {
      console.warn('SOCIAL_SCHEDULE_LOOP', { code: publicIntegrationError(error).code });
    } finally { schedulerBusy = false; }
  };
  // The HTTP allowlist alone cannot prevent a background worker claiming jobs.
  if (!connectionsPreview) scheduledRunner = processDuePublications;
  const intervalMs = options.schedulerIntervalMs ?? (process.env.NODE_ENV === 'test' ? 0 : 15_000);
  if (scheduledRunner && intervalMs > 0) {
    scheduledTimer = setInterval(() => { void scheduledRunner?.(); }, intervalMs);
    scheduledTimer.unref();
  }

  async function storeAccount(input: StoredOAuthSelectionAccount, state: { ownerType: SocialOwner['ownerType']; ownerId: string; actorId: string; provider: SocialProviderId }, timestamp: string) {
    return repository.upsert({
      ownerType: state.ownerType, ownerId: state.ownerId, actorId: state.actorId, provider: state.provider,
      providerAccountId: input.providerAccountId, accountType: input.accountType, username: input.username,
      displayName: input.displayName, avatarUrl: input.avatarUrl, accessTokenEncrypted: input.accessTokenEncrypted,
      refreshTokenEncrypted: input.refreshTokenEncrypted, tokenExpiresAt: input.tokenExpiresAt,
      refreshTokenExpiresAt: input.refreshTokenExpiresAt, scopes: input.scopes, status: 'connected',
      capabilities: input.capabilities, lastSyncedAt: timestamp, lastError: undefined,
      providerMetadata: input.providerMetadata,
    }, timestamp);
  }

  router.get('/oauth/callback', async (req, res) => {
    const requestId = randomUUID();
    const stateValue = String(req.query.state || '');
    if (!/^[A-Za-z0-9_-]{32,256}$/.test(stateValue)) return res.status(400).send('Autorização expirada ou inválida. Volte à Clicko e tente novamente.');
    const stateHash = sha256(stateValue);
    const pendingState = await repository.findState(stateHash, now());
    const browserBinding = cookieValue(req, OAUTH_BINDING_COOKIE);
    if (!pendingState || !providers.has(pendingState.provider) || !browserBinding || sha256(browserBinding) !== pendingState.browserBindingHash) {
      return res.status(400).send('Autorização expirada ou inválida. Volte à Clicko e tente novamente.');
    }
    const state = await repository.consumeState(stateHash, now());
    if (!state) return res.status(400).send('Autorização expirada ou inválida. Volte à Clicko e tente novamente.');
    res.setHeader('Set-Cookie', clearOauthBindingCookie());
    const destination = new URL(safeReturnTo(state.returnTo), applicationOrigin(req));
    destination.searchParams.set('integration', state.provider);
    if (req.query.error) {
      await repository.audit({ ownerType: state.ownerType, ownerId: state.ownerId, actorId: state.actorId, provider: state.provider, action: 'oauth_cancelled', outcome: 'failure', code: req.query.error === 'access_denied' ? 'access_denied' : 'provider_error' }, new Date(now()).toISOString());
      destination.searchParams.set('status', 'error');
      destination.searchParams.set('reason', 'authorization_denied');
      return res.redirect(destination.toString());
    }
    let stage = 'configuration';
    try {
      const provider = state.provider === 'instagram' && state.instagramLogin ? instagramLoginProvider : providers.get(state.provider)!;
      const encrypted = requireCipher();
      const code = String(req.query.code || '');
      if (!code || code.length > 4096) throw new SocialIntegrationError('SOCIAL_CALLBACK_INCOMPLETE', 400, 'A resposta de autorização está incompleta.');
      const context = providerContext(provider, fetcher);
      if (state.redirectUri !== context.credentials.redirectUri || !validRedirectUri(state.redirectUri)) throw new SocialIntegrationError('SOCIAL_CONFIGURATION_REQUIRED', 503, 'A URL de retorno mudou. Reinicie a conexão.');
      stage = 'exchange';
      const exchanged = await provider.exchangeCode(context, { code, redirectUri: state.redirectUri, codeVerifier: state.codeVerifier });
      stage = 'permissions';
      // A successful /me read proves basic access. Never infer write permissions.
      const basicThreads = state.provider === 'threads' && (connectionsPreview || state.threadsBasicOnly);
      const scopes = basicThreads ? ['threads_basic'] : provider.grantedScopes ? await provider.grantedScopes(context, exchanged) : exchanged.scopes;
      const token = { ...exchanged, scopes };
      stage = 'profile';
      const accounts = await provider.accounts({ ...context, metaPageHint: state.metaPageHint }, token);
      if (!accounts.length && provider.id === 'youtube') {
        throw new SocialIntegrationError('YOUTUBE_CHANNEL_MISSING', 422, 'O Google não retornou nenhum canal do YouTube nesta conta.');
      }
      if (!accounts.length && (provider.id === 'facebook' || provider.id === 'instagram')) {
        throw new SocialIntegrationError('META_NO_COMPATIBLE_ACCOUNT', 403, 'Nenhum perfil compatível foi retornado pela Meta.');
      }
      if (!accounts.length) throw new SocialIntegrationError('SOCIAL_PERMISSION_INSUFFICIENT', 403, 'Nenhuma conta compatível foi disponibilizada pela plataforma.');
      const timestamp = new Date(now()).toISOString();
      stage = 'storage';
      const pendingAccounts: StoredOAuthSelectionAccount[] = accounts.map(account => ({
        providerAccountId: account.id, accountType: account.accountType, username: account.username,
        displayName: account.displayName, avatarUrl: account.avatarUrl,
        accessTokenEncrypted: encrypted.encrypt(account.accessToken || token.accessToken),
        refreshTokenEncrypted: token.refreshToken ? encrypted.encrypt(token.refreshToken) : undefined,
        tokenExpiresAt: token.expiresAt, refreshTokenExpiresAt: token.refreshTokenExpiresAt,
        scopes, capabilities: provider.capabilities(scopes), providerMetadata: account.metadata || {},
      }));
      if (pendingAccounts.length > 1 || state.metaPageHint || state.instagramPageSelection || accounts.some(account => account.metadata?.login === 'facebook-instagram-target')) {
        const selectionToken = randomBytes(32).toString('base64url');
        await repository.addSelection({
          tokenHash: sha256(selectionToken), provider: state.provider, ownerType: state.ownerType,
          ownerId: state.ownerId, actorId: state.actorId, accounts: pendingAccounts,
          expiresAt: new Date(now() + 10 * 60_000).toISOString(), createdAt: timestamp,
        }, now());
        await repository.audit({ ownerType: state.ownerType, ownerId: state.ownerId, actorId: state.actorId, provider: state.provider, action: 'resources_discovered', outcome: 'success' }, timestamp);
        destination.searchParams.set('status', 'selection_required');
        // Keep the one-time selector out of proxy request URLs and referrers.
        destination.hash = new URLSearchParams({ selection: selectionToken }).toString();
        destination.searchParams.set('count', String(pendingAccounts.length));
        return res.redirect(destination.toString());
      }
      const connection = await storeAccount(pendingAccounts[0], state, timestamp);
      await repository.audit({ ownerType: state.ownerType, ownerId: state.ownerId, actorId: state.actorId, provider: state.provider, action: 'connected', outcome: 'success', connectionIds: [connection.id] }, timestamp);
      destination.searchParams.set('status', 'connected');
      destination.hash = new URLSearchParams({ connection: connection.id }).toString();
      destination.searchParams.set('count', String(accounts.length));
      return res.redirect(destination.toString());
    } catch (error) {
      const failure = publicIntegrationError(error);
      await repository.audit({ ownerType: state.ownerType, ownerId: state.ownerId, actorId: state.actorId, provider: state.provider, action: 'oauth_failed', outcome: 'failure', code: failure.code }, new Date(now()).toISOString());
      console.warn('SOCIAL_INTEGRATION_EVENT', { requestId, provider: state.provider, stage, code: failure.code, status: failure.status });
      destination.searchParams.set('status', 'error');
      destination.searchParams.set('reason', state.instagramPageSelection && failure.code === 'META_NO_PAGE_TARGET'
        ? 'instagram_page_unavailable' : callbackReason(error));
      return res.redirect(destination.toString());
    }
  });

  router.use(authenticate);

  router.use((req: AuthenticatedRequest, res, next) => {
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next();
    const origin = req.header('origin');
    const fetchSite = req.header('sec-fetch-site');
    if ((origin && !trustedMutationOrigin(req, origin)) || fetchSite === 'cross-site') {
      return respondError(res, new SocialIntegrationError('SOCIAL_ORIGIN_REJECTED', 403, 'A origem da solicitação não é confiável.'));
    }
    return next();
  });

  router.get('/oauth/selections', permissionOnly('connections.manage'), async (req: AuthenticatedRequest, res) => {
    try {
      const token = req.get('X-Clicko-Selection') || '';
      if (!/^[A-Za-z0-9_-]{32,256}$/.test(token)) throw new SocialIntegrationError('SOCIAL_SELECTION_INVALID', 400, 'A seleção de contas expirou ou é inválida.');
      const selection = await repository.selection(sha256(token), ownerFor(req), req.auth!.user.id, now());
      if (!selection || !providers.has(selection.provider)) throw new SocialIntegrationError('SOCIAL_SELECTION_INVALID', 404, 'A seleção de contas expirou ou é inválida.');
      res.setHeader('Cache-Control', 'private, no-store');
      return res.json({ provider: selection.provider, accounts: selection.accounts.map(({ accessTokenEncrypted: _access, refreshTokenEncrypted: _refresh, providerMetadata: _metadata, ...account }) => account), expiresAt: selection.expiresAt });
    } catch (error) { return respondError(res, error); }
  });

  router.post('/oauth/selections', permissionOnly('connections.manage'), async (req: AuthenticatedRequest, res) => {
    try {
      const token = req.get('X-Clicko-Selection') || '';
      if (!/^[A-Za-z0-9_-]{32,256}$/.test(token)) throw new SocialIntegrationError('SOCIAL_SELECTION_INVALID', 400, 'A seleção de contas expirou ou é inválida.');
      const owner = ownerFor(req);
      const pending = await repository.selection(sha256(token), owner, req.auth!.user.id, now());
      if (!pending || !providers.has(pending.provider)) throw new SocialIntegrationError('SOCIAL_SELECTION_INVALID', 404, 'A seleção de contas expirou ou é inválida.');
      const selectedIds = Array.isArray(req.body?.providerAccountIds) ? [...new Set(req.body.providerAccountIds.filter((id: unknown): id is string => typeof id === 'string'))] : [];
      if (!selectedIds.length || selectedIds.some(id => !pending.accounts.some(account => account.providerAccountId === id))) {
        throw new SocialIntegrationError('SOCIAL_SELECTION_INVALID', 400, 'Escolha ao menos uma conta disponibilizada pelo provedor.');
      }
      const selection = await repository.consumeSelection(sha256(token), owner, req.auth!.user.id, now());
      if (!selection) throw new SocialIntegrationError('SOCIAL_SELECTION_INVALID', 409, 'Esta seleção já foi concluída.');
      const timestamp = new Date(now()).toISOString();
      const connections = await Promise.all(selection.accounts.filter(account => selectedIds.includes(account.providerAccountId)).map(account => storeAccount(account, selection, timestamp)));
      await repository.audit({ ...owner, actorId: req.auth!.user.id, provider: selection.provider, action: 'connected', outcome: 'success', connectionIds: connections.map(connection => connection.id) }, timestamp);
      return res.status(201).json({ provider: selection.provider, connections: connections.map(connection => publicConnection(connection, now())) });
    } catch (error) { return respondError(res, error); }
  });

  router.get('/providers', permissionOnly('connections.read'), (_req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json({ providers: [...providers.values()].map(provider => providerSummary(provider, cipher)) });
  });

  router.get('/connections', permissionOnly('connections.read'), async (req: AuthenticatedRequest, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    const owner = ownerFor(req);
    const connections = (await repository.list(owner)).filter(connection => {
      try { assertSocialScope(req, { clientId: connection.clientId, connectionId: connection.id }); return true; } catch { return false; }
    });
    return res.json({ connections: connections.map(connection => publicConnection(connection, now())), providers: [...providers.values()].map(provider => providerSummary(provider, cipher)) });
  });

  router.get('/connections/:connectionId/tiktok-privacy', permissionOnly('content.publish'), async (req: AuthenticatedRequest, res) => {
    try {
      res.setHeader('Cache-Control', 'private, no-store');
      const owner = ownerFor(req);
      const connection = (await repository.list(owner)).find(item => item.id === req.params.connectionId && item.provider === 'tiktok');
      if (connectionsPreview || !connection || connection.status !== 'connected' || !connection.capabilities.canPublishVideo) {
        throw new SocialIntegrationError('SOCIAL_PERMISSION_INSUFFICIENT', 403, 'Autorize a publicação de vídeos no TikTok.');
      }
      assertSocialScope(req, { clientId: connection.clientId, connectionId: connection.id });
      const provider = providers.get('tiktok')!;
      const active = await refreshConnection(owner, provider, connection);
      const options = await tiktokPrivacyOptions(providerContext(provider, fetcher), requireCipher().decrypt(active.accessTokenEncrypted));
      return res.json({ options });
    } catch (error) { return respondError(res, error); }
  });

  router.get('/publications/scheduled', permissionOnly('connections.read'), async (req: AuthenticatedRequest, res) => {
    try {
      res.setHeader('Cache-Control', 'private, no-store');
      const publications = (await repository.listScheduled(ownerFor(req))).filter(job => {
        try { assertSocialScope(req, { clientId: job.clientId, connectionId: job.connectionId }); return true; } catch { return false; }
      });
      return res.json({ publications });
    } catch (error) { return respondError(res, error); }
  });

  router.post('/publications/schedule', permissionOnly('content.publish'), async (req: AuthenticatedRequest, res) => {
    try {
      const owner = ownerFor(req);
      const contentId = String(req.body?.contentId || '').trim();
      const connectionId = String(req.body?.connectionId || '').trim();
      const clientId = req.body?.clientId == null ? undefined : String(req.body.clientId);
      const scheduledAt = String(req.body?.scheduledAt || '');
      const scheduleTime = scheduleInstant(scheduledAt);
      if (!/^[A-Za-z0-9_-]{3,120}$/.test(contentId) || !connectionId) throw new SocialIntegrationError('SOCIAL_SCHEDULE_INVALID', 400, 'Informe o conteúdo e a conta social.');
      if (!Number.isFinite(scheduleTime) || scheduleTime <= now() || scheduleTime > now() + 366 * 24 * 60 * 60_000) {
        throw new SocialIntegrationError('SOCIAL_SCHEDULE_INVALID', 400, 'Escolha uma data futura de até um ano.');
      }
      const connection = (await repository.list(owner)).find(item => item.id === connectionId);
      if (!connection || connection.status !== 'connected') throw new SocialIntegrationError('SOCIAL_CONNECTION_REQUIRED', 409, 'A conta social não está conectada neste ambiente.');
      assertSocialScope(req, { clientId: clientId || connection.clientId, connectionId });
      if ((connection.clientId || clientId) && (!clientId || !workspaceOwnsClient(req.auth!.workspaceId, clientId) || connection.clientId !== clientId)) {
        throw new SocialIntegrationError('SOCIAL_CLIENT_MISMATCH', 409, 'A conta social não pertence ao cliente selecionado.');
      }
      const provider = providers.get(connection.provider)!;
      if (!provider.publish || !effectiveCapabilities(connection).canSchedule) throw new SocialIntegrationError('SOCIAL_SCHEDULE_UNAVAILABLE', 409, 'Esta conta não oferece publicação automática com as permissões atuais.');
      if (req.body?.request?.scheduledAt) throw new SocialIntegrationError('SOCIAL_SCHEDULE_INVALID', 400, 'Informe o horário somente no campo de agendamento da Clicko.');
      const request = validatePublishRequest(req.body?.request, connection.capabilities, now());
      validateScheduledProviderRequest(connection.provider, request);
      await validateDestination(provider, connection, request, req.auth!);
      if (!request.libraryUploadId && !request.text?.trim() && !request.mediaUrls?.length && !request.providerAssetIds?.length) {
        throw new SocialIntegrationError('SOCIAL_CONTENT_INVALID', 422, 'Informe texto ou mídia válida para a publicação.');
      }
      const approval = publicationApprovalStage(req.auth!.workspaceId, contentId);
      if (approval && approval.stage !== 'approved') throw new SocialIntegrationError('APPROVAL_REQUIRED', 409, 'Aprove o conteúdo antes de confirmar a publicação automática.');
      const input: Omit<StoredScheduledPublication, 'id' | 'ownerType' | 'ownerId' | 'status' | 'createdAt' | 'updatedAt'> = {
        clientId, contentId, connectionId, scheduledBy: req.auth!.user.id, approvalId: approval?.id, request, scheduledAt: new Date(scheduleTime).toISOString(),
        provider: connection.provider, title: String(req.body?.title || '').trim().slice(0, 160) || undefined,
      };
      const existing = (await repository.listScheduled(owner)).find(item => item.contentId === contentId && item.connectionId === connectionId);
      if (existing && existing.status !== 'scheduled') {
        throw new SocialIntegrationError('SOCIAL_SCHEDULE_CONFLICT', 409, 'Este conteúdo já possui um histórico de publicação nesta conta. Crie um novo conteúdo para agendar novamente.');
      }
      if (existing && (existing.scheduledAt !== input.scheduledAt || !isDeepStrictEqual(existing.request, request))) {
        throw new SocialIntegrationError('SOCIAL_SCHEDULE_CONFLICT', 409, 'Este conteúdo já possui um agendamento diferente para esta conta.');
      }
      const job = await repository.schedule(owner, input, new Date(now()).toISOString());
      if (!job) throw new SocialIntegrationError('SOCIAL_CONNECTION_REQUIRED', 409, 'A conta social não está mais disponível.');
      if (job.status !== 'scheduled' || job.scheduledAt !== input.scheduledAt || !isDeepStrictEqual(job.request, request)) {
        throw new SocialIntegrationError('SOCIAL_SCHEDULE_CONFLICT', 409, 'Este conteúdo já possui um agendamento diferente para esta conta.');
      }
      console.info('SOCIAL_SCHEDULE_EVENT', { publicationId: job.id, socialAccountId: connection.id, workspaceId: owner.ownerId, provider: connection.provider, status: job.status });
      return res.status(existing ? 200 : 201).json({ publication: job, replayed: Boolean(existing) });
    } catch (error) { return respondError(res, error); }
  });

  router.patch('/publications/scheduled/:id', permissionOnly('content.publish'), async (req: AuthenticatedRequest, res) => {
    try {
      const owner = ownerFor(req);
      const job = (await repository.listScheduled(owner)).find(item => item.id === req.params.id);
      if (!job) throw new SocialIntegrationError('SOCIAL_SCHEDULE_CONFLICT', 404, 'Agendamento não encontrado neste ambiente.');
      assertSocialScope(req, { clientId: job.clientId, connectionId: job.connectionId });
      const scheduledAt = String(req.body?.scheduledAt || '');
      const scheduleTime = scheduleInstant(scheduledAt);
      if (!Number.isFinite(scheduleTime) || scheduleTime <= now() || scheduleTime > now() + 366 * 24 * 60 * 60_000) {
        throw new SocialIntegrationError('SOCIAL_SCHEDULE_INVALID', 400, 'Escolha uma data futura de até um ano.');
      }
      const updated = await repository.rescheduleScheduled(owner, job.id, new Date(scheduleTime).toISOString(), new Date(now()).toISOString());
      if (!updated) throw new SocialIntegrationError('SOCIAL_SCHEDULE_CONFLICT', 409, 'A publicação já começou ou foi concluída. O agendamento não foi alterado.');
      return res.json({ publication: updated });
    } catch (error) { return respondError(res, error); }
  });

  router.delete('/publications/scheduled/:id', permissionOnly('content.publish'), async (req: AuthenticatedRequest, res) => {
    try {
      const owner = ownerFor(req);
      const job = (await repository.listScheduled(owner)).find(item => item.id === req.params.id);
      if (!job) throw new SocialIntegrationError('SOCIAL_SCHEDULE_CONFLICT', 404, 'Agendamento não encontrado neste ambiente.');
      assertSocialScope(req, { clientId: job.clientId, connectionId: job.connectionId });
      const cancelled = await repository.cancelScheduled(owner, req.params.id, new Date(now()).toISOString());
      if (!cancelled) throw new SocialIntegrationError('SOCIAL_SCHEDULE_CONFLICT', 409, 'Este agendamento não pode mais ser cancelado.');
      return res.json({ publication: cancelled });
    } catch (error) { return respondError(res, error); }
  });

  router.patch('/connections/:connectionId/client', permissionOnly('connections.manage'), async (req: AuthenticatedRequest, res) => {
    try {
      const owner = ownerFor(req);
      const clientId = req.body?.clientId;
      if (clientId !== null && (typeof clientId !== 'string' || !workspaceOwnsClient(req.auth!.workspaceId, clientId))) {
        throw new SocialIntegrationError('SOCIAL_CLIENT_INVALID', 400, 'Selecione um cliente deste ambiente.');
      }
      const current = (await repository.list(owner)).find(item => item.id === req.params.connectionId);
      if (!current) throw new SocialIntegrationError('SOCIAL_CONNECTION_REQUIRED', 404, 'A conta social não foi encontrada neste ambiente.');
      assertSocialScope(req, { clientId: clientId || current.clientId, connectionId: current.id });
      assertSocialScope(req, { clientId: current.clientId, connectionId: current.id });
      const connection = await repository.update(req.params.connectionId, owner, { clientId: clientId || undefined });
      if (!connection) throw new SocialIntegrationError('SOCIAL_CONNECTION_REQUIRED', 404, 'A conta social não foi encontrada neste ambiente.');
      await repository.audit({ ...owner, actorId: req.auth!.user.id, provider: connection.provider, action: 'client_bound', outcome: 'success', connectionIds: [connection.id] }, new Date(now()).toISOString());
      return res.json({ connection: publicConnection(connection, now()) });
    } catch (error) { return respondError(res, error); }
  });

  router.post('/connections/validate', permissionOnly('connections.manage'), async (req: AuthenticatedRequest, res) => {
    try {
      const owner = ownerFor(req);
      const clientId = req.body?.clientId;
      const ids = req.body?.connectionIds;
      if (!Array.isArray(ids) || !ids.length || ids.length > 8 || ids.some((id: unknown) => typeof id !== 'string')) {
        throw new SocialIntegrationError('SOCIAL_SELECTION_INVALID', 400, 'Selecione as contas sociais da publicação.');
      }
      if (clientId != null && (typeof clientId !== 'string' || !workspaceOwnsClient(req.auth!.workspaceId, clientId))) {
        throw new SocialIntegrationError('SOCIAL_CLIENT_INVALID', 400, 'Selecione um cliente deste ambiente.');
      }
      const connections = await repository.list(owner);
      const selected = ids.map((id: string) => connections.find(connection => connection.id === id));
      if (selected.some((connection: StoredSocialConnection | undefined) => !connection || connection.status !== 'connected')) {
        throw new SocialIntegrationError('SOCIAL_CONNECTION_REQUIRED', 409, 'Uma conta social está desconectada ou não pertence a este ambiente.');
      }
      if (selected.some((connection: StoredSocialConnection | undefined) => (connection?.clientId || clientId) && connection?.clientId !== clientId)) {
        throw new SocialIntegrationError('SOCIAL_CLIENT_MISMATCH', 409, 'Esta conta social está vinculada a outro cliente.');
      }
      selected.forEach(connection => assertSocialScope(req, { clientId: clientId || connection?.clientId, connectionId: connection?.id }));
      if (req.body?.requireScheduling === true && selected.some((connection: StoredSocialConnection | undefined) => !effectiveCapabilities(connection!).canSchedule)) {
        throw new SocialIntegrationError('SOCIAL_SCHEDULE_UNAVAILABLE', 409, 'Uma das contas não oferece publicação automática com as permissões atuais.');
      }
      return res.json({ valid: true, connectionIds: ids });
    } catch (error) { return respondError(res, error); }
  });

  async function collectCounters(owner: SocialOwner, connection: StoredSocialConnection) {
    const provider = forConnection(providers.get(connection.provider)!, connection);
    if (!provider.analytics || !effectiveCapabilities(connection).canReadAnalytics) {
      throw new SocialIntegrationError('SOCIAL_PERMISSION_INSUFFICIENT', 403, 'Esta conexão não permite consultar métricas.');
    }
    const token = { accessToken: requireCipher().decrypt(connection.accessTokenEncrypted), scopes: connection.scopes };
    const today = new Date(now()).toISOString().slice(0, 10);
    const context = providerContext(provider, fetcher);
    const analytics = await provider.analytics(context, token, connection, { from: today, to: today });
    if (!Object.keys(analytics.metrics).length) throw new SocialIntegrationError('SOCIAL_ANALYTICS_UNAVAILABLE', 502, 'A rede não retornou métricas para esta conta.');
    const updatedAt = new Date(now()).toISOString();
    analytics.from = analytics.to = updatedAt.slice(0, 10);
    // Additional permissions may be absent. A failed post read must never invalidate profile counters.
    const posts = await collectPosts(context, token.accessToken, connection).catch(() => null);
    const postStatus = posts === null ? 'unavailable' : !posts ? 'not_enabled' : posts.length ? 'available' : 'empty';
    const postSample = posts ? { clientId: connection.clientId || null, accountId: connection.providerAccountId, posts } : undefined;
    const saved = await repository.upsertAnalyticsSnapshot(owner, { connectionId: connection.id, provider: connection.provider,
      from: analytics.from, to: analytics.to, metrics: analytics.metrics, updatedAt, postSample });
    if (!saved) throw new SocialIntegrationError('SOCIAL_CONNECTION_REQUIRED', 409, 'A conexão não está mais disponível.');
    return { analytics, updatedAt, postStatus };
  }

  router.get('/analytics/snapshots', permissionOnly('analytics.read'), async (req: AuthenticatedRequest, res) => {
    try {
      res.setHeader('Cache-Control', 'private, no-store');
      const owner = ownerFor(req);
      const connections = await repository.list(owner);
      const byId = new Map(connections.map(connection => [connection.id, connection]));
      const snapshots = (await repository.listAnalyticsSnapshots(owner)).filter(snapshot => {
        const connection = byId.get(snapshot.connectionId);
        try { if (!connection) return false; assertSocialScope(req, { clientId: connection.clientId, connectionId: connection.id }); return true; } catch { return false; }
      });
      return res.json({ snapshots: snapshots.map(({ postSample, ...profile }) => profile) });
    } catch (error) { return respondError(res, error); }
  });

  router.get('/connections/:connectionId/analytics', permissionOnly('analytics.read'), async (req: AuthenticatedRequest, res) => {
    try {
      const owner = ownerFor(req);
      const stored = (await repository.list(owner)).find(item => item.id === req.params.connectionId);
      if (!stored) throw new SocialIntegrationError('SOCIAL_CONNECTION_REQUIRED', 404, 'A conta social não foi encontrada neste ambiente.');
      assertSocialScope(req, { clientId: stored.clientId, connectionId: stored.id });
      const provider = forConnection(providers.get(stored.provider)!, stored);
      if (!effectiveCapabilities(stored).canReadAnalytics) throw new SocialIntegrationError('SOCIAL_PERMISSION_INSUFFICIENT', 403, 'As permissões concedidas não liberam Analytics para esta conexão.');
      if (!provider.analytics) throw new SocialIntegrationError('SOCIAL_ANALYTICS_UNAVAILABLE', 409, 'O coletor oficial desta rede ainda não está disponível nesta configuração.');
      const to = typeof req.query.to === 'string' ? req.query.to : new Date(now()).toISOString().slice(0, 10);
      const from = typeof req.query.from === 'string' ? req.query.from : new Date(now() - 30 * 24 * 60 * 60_000).toISOString().slice(0, 10);
      const fromTime = isoDateTimestamp(from);
      const toTime = isoDateTimestamp(to, true);
      if (!Number.isFinite(fromTime) || !Number.isFinite(toTime) || fromTime > toTime || toTime - fromTime > 366 * 24 * 60 * 60_000) {
        throw new SocialIntegrationError('SOCIAL_ANALYTICS_RANGE_INVALID', 400, 'Informe um período válido de até 366 dias.');
      }
      const connection = await refreshConnection(owner, provider, stored);
      const { analytics, updatedAt, postStatus } = await collectCounters(owner, connection);
      res.setHeader('Cache-Control', 'private, no-store');
      return res.json({ source: 'provider-api', dataStatus: 'available', postStatus, updatedAt, connectionId: connection.id, provider: connection.provider, analytics });
    } catch (error) { return respondError(res, error); }
  });

  router.post('/connections/:connectionId/publish', permissionOnly('content.publish'), async (req: AuthenticatedRequest, res) => {
    const requestId = randomUUID();
    let claimedId: string | undefined;
    try {
      const owner = ownerFor(req);
      const idempotencyKey = String(req.get('Idempotency-Key') || '');
      if (!/^[A-Za-z0-9._:-]{16,128}$/.test(idempotencyKey)) throw new SocialIntegrationError('SOCIAL_IDEMPOTENCY_KEY_REQUIRED', 400, 'Informe uma chave de idempotência válida para publicar.');
      const stored = (await repository.list(owner)).find(item => item.id === req.params.connectionId);
      if (!stored) throw new SocialIntegrationError('SOCIAL_CONNECTION_REQUIRED', 404, 'A conta social não foi encontrada neste ambiente.');
      assertSocialScope(req, { clientId: stored.clientId || req.body?.clientId, connectionId: stored.id });
      if ((stored.clientId || req.body?.clientId != null) && (typeof req.body?.clientId !== 'string' || stored.clientId !== req.body.clientId || !workspaceOwnsClient(req.auth!.workspaceId, req.body.clientId))) {
        throw new SocialIntegrationError('SOCIAL_CLIENT_MISMATCH', 409, 'A conta social não pertence ao cliente selecionado.');
      }
      const provider = forConnection(providers.get(stored.provider)!, stored);
      if (!provider.publish) throw new SocialIntegrationError('SOCIAL_PUBLISHING_NOT_IMPLEMENTED', 409, 'A publicação por esta rede ainda depende da configuração do fluxo oficial de mídia.');
      const input = req.body && typeof req.body === 'object' ? req.body : {};
      if (input.scheduledAt) throw new SocialIntegrationError('SOCIAL_SCHEDULE_INVALID', 400, 'Use o agendamento da Clicko para publicar no futuro.');
      const connection = await refreshConnection(owner, provider, stored);
      const request = validatePublishRequest(input, connection.capabilities, now());
      const token = { accessToken: requireCipher().decrypt(connection.accessTokenEncrypted), scopes: connection.scopes };
      const readLibraryUpload = await validateDestination(provider, connection, request, req.auth!);
      const requestHash = sha256(JSON.stringify(request));
      const existing = await repository.publication(owner, idempotencyKey);
      if (existing) {
        if (existing.connectionId !== connection.id || existing.requestHash !== requestHash) throw new SocialIntegrationError('SOCIAL_IDEMPOTENCY_CONFLICT', 409, 'Esta chave de publicação já foi usada com outro conteúdo ou conta.');
        if (existing.providerPostId && (existing.status === 'published' || existing.status === 'processing')) {
          return res.json({ status: existing.status, providerPostId: existing.providerPostId, replayed: true });
        }
        throw new SocialIntegrationError('SOCIAL_PUBLICATION_IN_PROGRESS', 409, 'Esta publicação já foi recebida e não será duplicada.');
      }
      const claimed = await repository.claimPublication(owner, { connectionId: connection.id, idempotencyKey, requestHash }, new Date(now()).toISOString());
      if (!claimed) throw new SocialIntegrationError('SOCIAL_PUBLICATION_IN_PROGRESS', 409, 'Esta publicação já foi recebida e não será duplicada.');
      claimedId = claimed.id;
      const context = providerContext(provider, fetcher);
      if (['instagram', 'threads', 'youtube', 'x'].includes(provider.id)) context.signal = AbortSignal.timeout(120_000);
      const result = await provider.publish({ ...context, readLibraryUpload }, token, connection, request);
      await repository.updatePublication(owner, claimed.id, { status: result.status, providerPostId: result.providerPostId, errorCode: undefined }, new Date(now()).toISOString());
      return res.status(201).json({ ...result, replayed: false });
    } catch (error) {
      if (claimedId) {
        const owner = ownerFor(req);
        await repository.updatePublication(owner, claimedId, { status: 'indeterminate', errorCode: publicIntegrationError(error).code }, new Date(now()).toISOString());
      }
      return respondError(res, error, requestId);
    }
  });

  // Discovery and confirmation both validate the live grant. No pending token
  // is sent to the browser, and a disconnected Instagram record is never reused.
  router.post('/instagram/linked-profile', permissionOnly('connections.manage'), async (req: AuthenticatedRequest, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    try {
      const owner = ownerFor(req);
      const actorId = req.auth!.user.id;
      const source = (await visibleConnections(req, facebookProvider)).find(row => row.id === req.body?.connectionId
        && row.actorId === actorId && row.status === 'connected' && row.accountType === 'page'
        && (!row.tokenExpiresAt || Date.parse(row.tokenExpiresAt) > now()));
      if (!source) throw new SocialIntegrationError('SOCIAL_CONNECTION_REQUIRED', 404, 'Conexão indisponível neste ambiente.');
      const cipher = requireCipher();
      const accessToken = cipher.decrypt(source.accessTokenEncrypted);
      const profile = await linkedInstagramProfile(providerContext(facebookProvider, fetcher), accessToken, source.providerAccountId);
      const existing = await repository.list(owner, 'instagram');
      if (!profile || existing.some(row => row.providerAccountId === profile.providerAccountId)) return res.json({ profile: null });
      const { expiresAt, ...identity } = profile;
      if (req.body?.confirm !== true) return res.json({ profile: identity });
      if (identity.providerAccountId !== req.body.providerAccountId || identity.username !== req.body.username
        || !(await visibleConnections(req, facebookProvider)).some(row => row.id === source.id && row.status === 'connected'
          && row.actorId === actorId && row.accessTokenEncrypted === source.accessTokenEncrypted && row.clientId === source.clientId)) {
        throw new SocialIntegrationError('SOCIAL_SELECTION_INVALID', 409, 'A autorização mudou. Confira a conta e tente novamente.');
      }
      const scopes = ['instagram_basic'];
      const timestamp = new Date(now()).toISOString();
      const connection = await repository.upsert({
        ...owner, actorId, clientId: source.clientId, provider: 'instagram', accountType: 'professional', ...identity,
        accessTokenEncrypted: cipher.encrypt(accessToken), scopes, capabilities: instagramProvider.capabilities(scopes),
        tokenExpiresAt: [source.tokenExpiresAt, expiresAt].filter((v): v is string => Boolean(v)).sort()[0],
        providerMetadata: { pageId: source.providerAccountId }, status: 'connected', lastSyncedAt: timestamp,
      }, timestamp, true);
      await repository.audit({ ...owner, actorId, provider: 'instagram', action: 'reconnected', outcome: 'success', connectionIds: [connection.id] }, timestamp);
      return res.status(201).json({ connection: publicConnection(connection, now()) });
    } catch (error) { return respondError(res, error); }
  });

  router.post('/:provider/authorize', permissionOnly('connections.manage'), async (req: AuthenticatedRequest, res) => {
    try {
      const provider = forLogin(getProvider(req));
      requireCipher();
      const credentials = provider.credentials();
      if (!credentials || !validRedirectUri(credentials.redirectUri)) throw new SocialIntegrationError('SOCIAL_CONFIGURATION_REQUIRED', 503, 'A integração precisa ser configurada pelo administrador.');
      const owner = ownerFor(req);
      const state = randomBytes(32).toString('base64url');
      const browserBinding = randomBytes(32).toString('base64url');
      const codeVerifier = provider.usesPkce ? randomBytes(64).toString('base64url') : undefined;
      const callback = redirectUri(provider, req);
      const connectionOnly = ['tiktok', 'facebook', 'instagram', 'x', 'threads', 'youtube'].includes(provider.id)
        && (connectionsPreview || isFreeSocialWorkspace(req.auth!));
      // Ask the Page picker for the missing asset, not for a second Clicko
      // connection. The callback must still verify the Instagram grant.
      const pageConfig = process.env.META_FACEBOOK_FREE_CONFIG_ID?.trim();
      const metaPageHint = req.body?.metaPageHint;
      if (metaPageHint !== undefined && ((provider !== instagramProvider && provider !== facebookProvider)
        || typeof metaPageHint !== 'string' || !/^[1-9]\d{4,23}$/.test(metaPageHint))) {
        throw new SocialIntegrationError('META_PAGE_HINT_INVALID', 400, 'Informe somente o ID numérico da Página do Facebook.');
      }
      const instagramPageSelection = !metaPageHint && provider === instagramProvider && req.body?.selectPage === true;
      const pagePicker = instagramPageSelection && connectionOnly && pageConfig && /^\d+$/.test(pageConfig)
        && pageConfig !== process.env.META_INSTAGRAM_FREE_CONFIG_ID?.trim();
      const login = pagePicker ? facebookProvider : provider;
      const url = new URL(login.authorizationUrl({ credentials, redirectUri: callback, state, connectionOnly, codeChallenge: codeVerifier ? sha256(codeVerifier) : undefined }));
      if (instagramPageSelection) url.searchParams.set('auth_type', 'rerequest');
      await repository.addState({
        stateHash: sha256(state), browserBindingHash: sha256(browserBinding), provider: provider.id, ...owner, actorId: req.auth!.user.id,
        instagramLogin: provider === instagramLoginProvider,
        metaPageHint,
        instagramPageSelection,
        ...(provider.id === 'threads' && connectionOnly ? { threadsBasicOnly: true } : {}),
        redirectUri: callback, returnTo: safeReturnTo(req.body?.returnTo), codeVerifier,
        expiresAt: new Date(now() + 10 * 60_000).toISOString(), createdAt: new Date(now()).toISOString(),
      });
      await repository.audit({ ...owner, actorId: req.auth!.user.id, provider: provider.id, action: 'oauth_started', outcome: 'success' }, new Date(now()).toISOString());
      res.setHeader('Set-Cookie', oauthBindingCookie(browserBinding, 10 * 60));
      return res.json({ authorizationUrl: url.href });
    } catch (error) { return respondError(res, error); }
  });

  router.get('/:provider/status', permissionOnly('connections.read'), async (req: AuthenticatedRequest, res) => {
    try {
      const provider = getProvider(req);
      const owner = ownerFor(req);
      const state = providerSummary(provider, cipher);
      const connections = await visibleConnections(req, provider);
      const refreshed: StoredSocialConnection[] = [];
      for (const connection of connections) {
        try { refreshed.push(await refreshConnection(owner, provider, connection)); }
        catch { refreshed.push((await repository.list(owner, provider.id)).find(item => item.id === connection.id) || connection); }
      }
      return res.json({ ...state, connected: refreshed.some(item => item.status === 'connected'), expired: refreshed.some(item => item.status === 'expired'), connections: refreshed.map(connection => publicConnection(connection, now())) });
    } catch (error) { return respondError(res, error); }
  });

  router.get('/:provider/resources', permissionOnly('connections.read'), async (req: AuthenticatedRequest, res) => {
    try {
      const provider = getProvider(req);
      const owner = ownerFor(req);
      const connections = await visibleConnections(req, provider);
      if (!connections.length) throw new SocialIntegrationError('SOCIAL_CONNECTION_REQUIRED', 401, 'Esta plataforma precisa ser autorizada.');
      const active: StoredSocialConnection[] = [];
      for (const connection of connections) active.push(await refreshConnection(owner, provider, connection));
      const resources = [];
      for (const item of active) {
        if (provider.resources) {
          const token = { accessToken: requireCipher().decrypt(item.accessTokenEncrypted), scopes: item.scopes };
          const available = await provider.resources(providerContext(provider, fetcher), token, item);
          resources.push(...available.map(resource => ({ ...resource, avatar: resource.avatarUrl, connectionId: item.id, capabilities: item.capabilities })));
        } else {
          resources.push({ id: item.providerAccountId, connectionId: item.id, name: item.displayName, handle: item.username ? `@${item.username.replace(/^@/, '')}` : undefined, avatar: item.avatarUrl, type: provider.id === 'facebook' ? 'page' : provider.id === 'youtube' ? 'channel' : provider.id === 'linkedin' && item.accountType === 'organization' ? 'organization' : 'profile', capabilities: item.capabilities });
        }
      }
      return res.json({
        resources,
        permissions: [...new Set(active.flatMap(item => item.scopes))],
      });
    } catch (error) { return respondError(res, error); }
  });

  router.post('/:provider/test', permissionOnly('connections.manage'), async (req: AuthenticatedRequest, res) => {
    try {
      const provider = getProvider(req);
      const owner = ownerFor(req);
      const connections = (await visibleConnections(req, provider)).filter(item => req.body?.connectionId === undefined || item.id === req.body.connectionId);
      if (!connections.length) throw new SocialIntegrationError('SOCIAL_CONNECTION_REQUIRED', 401, 'Esta plataforma precisa ser autorizada.');
      const results: Array<{ id: string; status: StoredSocialConnection['status']; code?: string }> = [];
      for (const stored of connections) {
        try {
          const connection = await refreshConnection(owner, provider, stored);
          const profile = await readProfile(provider, connection);
          await repository.update(connection.id, owner, { ...profile, status: 'connected', lastError: undefined });
          results.push({ id: connection.id, status: 'connected' });
        } catch (error) {
          const failure = publicIntegrationError(error);
          const status = statusFor(error);
          await repository.update(stored.id, owner, { status, lastError: failure.publicMessage });
          results.push({ id: stored.id, status, code: failure.code });
        }
      }
      return res.json({ healthy: results.every(item => item.status === 'connected'), results });
    } catch (error) { return respondError(res, error); }
  });

  router.post('/:provider/refresh', permissionOnly('connections.manage'), async (req: AuthenticatedRequest, res) => {
    try {
      const provider = getProvider(req);
      const owner = ownerFor(req);
      const connections = await visibleConnections(req, provider);
      if (!connections.length) throw new SocialIntegrationError('SOCIAL_CONNECTION_REQUIRED', 401, 'Esta plataforma precisa ser autorizada.');
      const refreshed = [];
      for (const connection of connections) refreshed.push(publicConnection(await refreshConnection(owner, provider, connection, true), now()));
      await repository.audit({ ...owner, actorId: req.auth!.user.id, provider: provider.id, action: 'refreshed', outcome: 'success', connectionIds: connections.map(connection => connection.id) }, new Date(now()).toISOString());
      return res.json({ connections: refreshed });
    } catch (error) { return respondError(res, error); }
  });

  router.post('/:provider/sync', permissionOnly('connections.manage'), async (req: AuthenticatedRequest, res) => {
    try {
      const provider = getProvider(req);
      const owner = ownerFor(req);
      let connections = await visibleConnections(req, provider);
      const requestedConnection = typeof req.body?.connectionId === 'string' ? req.body.connectionId : undefined;
      if (requestedConnection) connections = connections.filter(item => item.id === requestedConnection);
      if (!connections.length) throw new SocialIntegrationError('SOCIAL_CONNECTION_REQUIRED', 401, 'Esta plataforma precisa ser autorizada.');
      const refreshed: StoredSocialConnection[] = [];
      const refreshedIds = new Set<string>();
      for (const connection of connections) {
        const current = await refreshConnection(owner, provider, connection);
        if (current !== connection) refreshedIds.add(connection.id);
        refreshed.push(current);
      }
      connections = refreshed;
      const selected = Array.isArray(req.body?.selectedResourceIds) ? req.body.selectedResourceIds.filter((id: unknown): id is string => typeof id === 'string') : [];
      if (selected.length) {
        const allowed = new Set(connections.flatMap(item => [item.id, item.providerAccountId]));
        if (provider.resources) {
          for (const connection of connections) {
            const token = { accessToken: requireCipher().decrypt(connection.accessTokenEncrypted), scopes: connection.scopes };
            const resources = await provider.resources(providerContext(provider, fetcher), token, connection);
            resources.forEach(resource => allowed.add(resource.id));
          }
        }
        if (selected.some(id => !allowed.has(id))) throw new SocialIntegrationError('SOCIAL_RESOURCE_INVALID', 400, 'Uma das contas selecionadas não pertence a este ambiente.');
        if (!provider.resources) connections = connections.filter(item => selected.includes(item.id) || selected.includes(item.providerAccountId));
      }
      const wantsAnalytics = Array.isArray(req.body?.syncPreferences) && req.body.syncPreferences.includes('analytics');
      if (wantsAnalytics) {
        try { assertGovernanceAccess(req.auth!, { permission: 'analytics.read' }); }
        catch { throw new SocialIntegrationError('SOCIAL_PERMISSION_INSUFFICIENT', 403, 'Sem permissão para consultar métricas.'); }
      }
      if (wantsAnalytics && (connectionsPreview || !connections.some(item => effectiveCapabilities(item).canReadAnalytics))) {
        throw new SocialIntegrationError('SOCIAL_PERMISSION_INSUFFICIENT', 403, 'As permissões concedidas não liberam Analytics para esta conexão.');
      }
      const active: StoredSocialConnection[] = [];
      for (let connection of connections) {
        try {
          let profile;
          try {
            profile = await readProfile(provider, connection);
          } catch (error) {
            // Providers can invalidate access before the advertised expiry. Retry
            // the read once, but never rotate a token twice in one sync.
            if (publicIntegrationError(error).code !== 'SOCIAL_AUTHORIZATION_REVOKED'
              || !forConnection(provider, connection).refresh || !connection.refreshTokenEncrypted || refreshedIds.has(connection.id)) throw error;
            connection = await refreshConnection(owner, provider, connection, true);
            profile = await readProfile(provider, connection);
          }
          const updated = await repository.update(connection.id, owner, {
            ...profile, lastSyncedAt: new Date(now()).toISOString(), status: 'connected', lastError: undefined,
          });
          if (!updated) throw new SocialIntegrationError('SOCIAL_CONNECTION_REQUIRED', 404, 'A conta foi desconectada.');
          active.push(updated);
        } catch (error) {
          await repository.update(connection.id, owner, { status: statusFor(error), lastError: publicIntegrationError(error).publicMessage });
          throw error;
        }
      }
      const syncedAt = active.at(-1)?.lastSyncedAt;
      if (!syncedAt) throw new SocialIntegrationError('SOCIAL_RESOURCE_INVALID', 400, 'Nenhum perfil foi sincronizado.');
      const observations = [];
      if (wantsAnalytics) for (const item of active) {
        if (!effectiveCapabilities(item).canReadAnalytics) continue;
        const { analytics, updatedAt } = await collectCounters(owner, item);
        observations.push({ connectionId: item.id, source: 'provider-api', dataStatus: 'available', updatedAt,
          refreshIntervalMinutes: 60, points: [{ date: analytics.to, ...analytics.metrics }] });
      }
      return res.json({
        status: 'synced', syncedAt, selectedResources: active.length,
        capabilities: active.map(item => ({ connectionId: item.id, providerAccountId: item.providerAccountId, ...effectiveCapabilities(item) })),
        analytics: observations.length === 1 ? observations[0] : undefined,
        analyticsByConnection: wantsAnalytics ? observations : undefined,
      });
    } catch (error) { return respondError(res, error); }
  });

  router.post('/:provider/disconnect', permissionOnly('connections.manage'), async (req: AuthenticatedRequest, res) => {
    try {
      const provider = getProvider(req);
      const owner = ownerFor(req);
      const requestedId = req.body?.connectionId;
      const visible = await visibleConnections(req, provider);
      if ((requestedId !== undefined && (typeof requestedId !== 'string' || !requestedId.trim())) ||
          (requestedId === undefined && visible.length > 1)) {
        throw new SocialIntegrationError('SOCIAL_CONNECTION_REQUIRED', 400, 'Escolha a conta que deseja desconectar.');
      }
      const connections = visible.filter(item => requestedId === undefined || item.id === requestedId);
      if (!connections.length) return res.json({ disconnected: true, count: 0 });
      const removed = await repository.remove(owner, provider.id, connections.map(item => item.id));
      let revocation: 'local_only' | 'confirmed' | 'unconfirmed' = 'local_only';
      if (removed.length && provider.revoke && provider.credentials() && cipher) {
        try {
          await provider.revoke(providerContext(provider, fetcher), cipher.decrypt(removed[0].accessTokenEncrypted));
          revocation = 'confirmed';
        } catch {
          // An expired token or an unavailable provider must not keep credentials in Clicko.
          revocation = 'unconfirmed';
        }
      }
      await repository.audit({ ...owner, actorId: req.auth!.user.id, provider: provider.id, action: 'disconnected', outcome: 'success', code: revocation, connectionIds: removed.map(connection => connection.id) }, new Date(now()).toISOString());
      return res.json({ disconnected: true, count: removed.length, revocation });
    } catch (error) { return respondError(res, error); }
  });

  return router;
}
