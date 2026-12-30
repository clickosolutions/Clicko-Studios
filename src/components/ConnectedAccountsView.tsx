import React from 'react';
import { klicPageScope, useKlicPageDetails } from '../klic/pageContext';
import {
  ArrowUpRight,
  Check,
  CircleAlert,
  Link2,
  Linkedin,
  Plus,
  RefreshCw,
  ShieldCheck,
  Unplug,
  X,
} from 'lucide-react';
import { siFacebook, siInstagram, siPinterest, siThreads, siTiktok, siX, siYoutube } from 'simple-icons';
import { useGovernance } from '../context/GovernanceContext';
import { useOperations } from '../context/OperationsContext';
import { hasPermission } from '../security/accessControl';
import type { ConnectedAccount, SocialPlatform } from '../types';
import { ClickoLoader } from './ClickoLoader';
import './ConnectedAccountsView.css';

type VisiblePlatform = Extract<SocialPlatform, 'instagram' | 'facebook' | 'tiktok' | 'youtube' | 'linkedin' | 'threads' | 'pinterest' | 'x'>;
type BusyState = 'syncing' | 'disconnecting' | 'assigning';
type ProviderState = { id: VisiblePlatform; name: string; configured: boolean; instagramLogin?: boolean; status: 'ready' | 'configuration_required'; missingConfiguration: string[] };
type ServerConnection = {
  id: string;
  clientId?: string;
  provider: VisiblePlatform;
  providerAccountId: string;
  username?: string;
  displayName: string;
  avatarUrl?: string;
  tokenExpiresAt?: string;
  tokenExpiring?: boolean;
  canRefresh?: boolean;
  accountType?: string;
  createdAt?: string;
  scopes: string[];
  status: 'connected' | 'expired' | 'permission_insufficient' | 'authorization_revoked' | 'error';
  capabilities: NonNullable<ConnectedAccount['capabilities']>;
  lastSyncedAt?: string;
  lastError?: string;
};
type PendingOAuthAccount = {
  providerAccountId: string;
  displayName: string;
  username?: string;
  avatarUrl?: string;
  accountType?: string;
};
type PendingOAuthSelection = { token: string; provider: VisiblePlatform; accounts: PendingOAuthAccount[]; sourceId?: string };

type PlatformDefinition = {
  id: VisiblePlatform;
  name: string;
  icon?: { path: string };
  iconComponent?: React.ComponentType<{ className?: string }>;
};

const socialPlatforms: PlatformDefinition[] = [
  { id: 'instagram', name: 'Instagram', icon: siInstagram },
  { id: 'facebook', name: 'Facebook', icon: siFacebook },
  { id: 'tiktok', name: 'TikTok', icon: siTiktok },
  { id: 'youtube', name: 'YouTube', icon: siYoutube },
  { id: 'linkedin', name: 'LinkedIn', iconComponent: Linkedin },
  { id: 'threads', name: 'Threads', icon: siThreads },
  { id: 'pinterest', name: 'Pinterest', icon: siPinterest },
  { id: 'x', name: 'X', icon: siX },
];

const platformLabel = (platform: SocialPlatform) => socialPlatforms.find((item) => item.id === platform)?.name || platform;

function accountLabel(account: { username?: string; handle?: string; displayName?: string; name?: string }) {
  if (account.username) return `@${account.username.replace(/^@/, '')}`;
  return account.handle || account.name || account.displayName;
}

function connectionHint(platform: PlatformDefinition, direct: boolean, linked: boolean) {
  if (platform.id === 'instagram') return direct ? 'Conta de criador ou empresa'
    : linked ? 'Confira o perfil autorizado pela Meta ou escolha outro.'
      : 'Perfil profissional via Página do Facebook';
  if (platform.id === 'facebook') return 'Página que você administra';
  if (platform.id === 'youtube') return 'Escolha a conta Google do canal. Acesso somente para leitura.';
  return `Autorize o acesso no ${platform.name}.`;
}

function SocialIcon({ definition }: { definition: PlatformDefinition }) {
  if (definition.iconComponent) {
    const Icon = definition.iconComponent;
    return <Icon className="h-5 w-5" />;
  }
  return <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5 fill-current"><path d={definition.icon?.path} /></svg>;
}

function statusPresentation(account?: ConnectedAccount, busy?: BusyState, providerState?: ProviderState) {
  const status = busy || account?.connectionStatus || 'not_configured';

  if (status === 'syncing') return { label: 'Sincronizando', className: 'bg-[#FF7F50]/[0.08] text-[#FF7F50]', pulse: true };
  if (status === 'disconnecting') return { label: 'Desconectando', className: 'bg-[#FF7F50]/[0.08] text-[#FF7F50]', pulse: true };
  if (status === 'synced') return { label: 'Sincronizada', className: 'bg-[#FF7F50]/[0.08] text-[#FF7F50]', pulse: false };
  if (status === 'sync_error') return { label: 'Erro na sincronização', className: 'bg-[#FF7F50]/[0.08] text-[#FF7F50]', pulse: false };
  if (status === 'error') return { label: 'Erro na conexão', className: 'bg-[#FF7F50]/[0.08] text-[#FF7F50]', pulse: false };
  if (status === 'permission_insufficient') return { label: 'Permissão insuficiente', className: 'bg-[#F28500]/[0.08] text-[#F28500]', pulse: false };
  if (status === 'authorization_revoked') return { label: 'Autorização revogada', className: 'bg-[#F28500]/[0.08] text-[#F28500]', pulse: false };
  if (status === 'expired') return { label: account?.canRefresh ? 'Sincronize para renovar' : 'Reconexão necessária', className: 'bg-[#F28500]/[0.08] text-[#F28500]', pulse: false };
  if (account?.tokenExpiring) return { label: 'Acesso perto de vencer', className: 'bg-[#F28500]/[0.08] text-[#F28500]', pulse: false };
  if (providerState && !providerState.configured) return { label: 'Configuração necessária', className: 'bg-white/[0.045] text-[#808080]', pulse: false };
  if (account?.connected && status === 'connected') return { label: 'Conectada', className: 'bg-[#FF7F50]/[0.08] text-[#FF7F50]', pulse: false };
  return { label: 'Não conectada', className: 'bg-white/[0.045] text-[#808080]', pulse: false };
}

function hasExistingConnection(account?: ConnectedAccount) {
  return Boolean(account && (account.connected || ['connected', 'synced', 'syncing', 'sync_error', 'expired', 'permission_insufficient', 'authorization_revoked', 'error'].includes(account.connectionStatus || '')));
}

function formatLastSync(value?: string) {
  if (!value || value === 'Nunca') return 'Ainda não sincronizada';
  if (value === 'Agora') return 'Sincronizada agora';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return `Última sincronização: ${value}`;
  return `Última sincronização: ${new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(date)}`;
}

export function ConnectedAccountsView() {
  const { environmentMode, currentUser } = useGovernance();
  const canManageConnections = hasPermission(currentUser, 'connections.manage');
  const {
    activeWorkspace,
    activeClient,
    clients,
    connectedAccounts: accounts,
    setSocialAccounts,
  } = useOperations();
  const [feedback, setFeedback] = React.useState<{ tone: 'neutral' | 'error'; message: string; retry?: VisiblePlatform; selectPage?: boolean; reviewMeta?: boolean }>();
  const [loadingConnections, setLoadingConnections] = React.useState(true);
  const [busy, setBusy] = React.useState<{ id: string; action: BusyState }>();
  const [disconnectId, setDisconnectId] = React.useState<string>();
  const disconnectDialog = React.useRef<HTMLDialogElement>(null);
  const [providerStates, setProviderStates] = React.useState<Partial<Record<VisiblePlatform, ProviderState>>>({});
  const [pendingSelection, setPendingSelection] = React.useState<PendingOAuthSelection>();
  const [selectingAccounts, setSelectingAccounts] = React.useState(false);
  const [selectedPendingIds, setSelectedPendingIds] = React.useState<string[]>([]);
  const [connectionPickerOpen, setConnectionPickerOpen] = React.useState(false);
  const [authorizing, setAuthorizing] = React.useState<VisiblePlatform>();
  const authorizationRef = React.useRef<AbortController | null>(null);
  useKlicPageDetails('connected-accounts', klicPageScope(activeWorkspace.id, activeClient?.id), {
    view: connectionPickerOpen ? 'Conectar conta' : disconnectId ? 'Desconectar conta' : 'Contas conectadas',
    selected: disconnectId && accounts.some(account => account.id === disconnectId) ? { kind: 'conta', id: disconnectId } : undefined,
  });
  const scopeRef = React.useRef(activeWorkspace.id);
  const connectionPickerTriggerRef = React.useRef<HTMLButtonElement>(null);
  const connectionPickerCloseRef = React.useRef<HTMLButtonElement>(null);
  scopeRef.current = activeWorkspace.id;
  const lastWorkspace = React.useRef(activeWorkspace.id);
  React.useEffect(() => {
    scopeRef.current = activeWorkspace.id;
    if (lastWorkspace.current !== activeWorkspace.id) {
      lastWorkspace.current = activeWorkspace.id;
      setProviderStates({});
      setDisconnectId(undefined);
      setPendingSelection(undefined);
      setConnectionPickerOpen(false);
      setFeedback(undefined);
      setBusy(undefined);
      setAuthorizing(undefined);
    }
    return () => {
      scopeRef.current = '';
      authorizationRef.current?.abort();
      authorizationRef.current = null;
    };
  }, [activeWorkspace.id]);

  const closeConnectionPicker = React.useCallback(() => {
    setConnectionPickerOpen(false);
    window.setTimeout(() => connectionPickerTriggerRef.current?.focus(), 0);
  }, []);

  React.useEffect(() => {
    if (!connectionPickerOpen) return;
    const focusFrame = window.requestAnimationFrame(() => connectionPickerCloseRef.current?.focus());
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeConnectionPicker();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.cancelAnimationFrame(focusFrame);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [closeConnectionPicker, connectionPickerOpen]);


  const integrationHeaders = React.useMemo(() => ({
    'Content-Type': 'application/json',
    'x-workspace-id': activeWorkspace.id,
  }), [activeWorkspace.id]);

  const refreshConnections = React.useCallback(async () => {
    const requestedWorkspace = activeWorkspace.id;
    const response = await fetch('/api/integrations/connections', { headers: integrationHeaders });
    const data = await response.json().catch(() => ({})) as { providers?: ProviderState[]; connections?: ServerConnection[]; error?: string };
    if (scopeRef.current !== requestedWorkspace) return;
    if (!response.ok || !Array.isArray(data.connections)) throw new Error(data.error || 'Não foi possível verificar as conexões sociais.');
    const nextProviders = Object.fromEntries((data.providers || []).map(provider => [provider.id, provider])) as Partial<Record<VisiblePlatform, ProviderState>>;
    setProviderStates(nextProviders);
    setSocialAccounts(data.connections);
    return data.connections;
  }, [activeWorkspace.id, integrationHeaders, setSocialAccounts]);

  React.useEffect(() => {
    // Back from a provider can restore the previous page without remounting it.
    const onReturn = (event: PageTransitionEvent) => {
      if (!event.persisted || !authorizationRef.current) return;
      authorizationRef.current.abort();
      authorizationRef.current = null;
      setAuthorizing(undefined);
      void refreshConnections().catch(() => {
        if (scopeRef.current === activeWorkspace.id) setFeedback({ tone: 'error', message: 'Atualize a página para conferir suas contas.' });
      });
    };
    window.addEventListener('pageshow', onReturn);
    return () => window.removeEventListener('pageshow', onReturn);
  }, [refreshConnections, activeWorkspace.id]);


  const disconnectTarget = accounts.find(account => account.id === disconnectId);
  React.useEffect(() => {
    const dialog = disconnectDialog.current;
    if (!dialog || !disconnectTarget) return;
    dialog.showModal();
    return () => dialog.close();
  }, [disconnectTarget?.id]);

  React.useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const integration = params.get('integration') as VisiblePlatform | null;
    const status = params.get('status');
    const requestedWorkspace = activeWorkspace.id;
    const fragment = new URLSearchParams(window.location.hash.slice(1));
    const connectionId = fragment.get('connection');
    setLoadingConnections(true);
    refreshConnections().then(connections => {
      if (!connections || !integration || status !== 'connected' || scopeRef.current !== requestedWorkspace) return;
      const saved = connections.find(item => item.provider === integration && item.id === connectionId && item.status === 'connected');
      if (saved) setFeedback({ tone: 'neutral', message: `${platformLabel(integration)} conectado: ${accountLabel(saved)}.` });
      else if (!connections.some(item => item.provider === integration && item.status === 'connected')) {
        setFeedback({ tone: 'error', message: 'Não encontramos a conta neste ambiente. Confira o perfil selecionado.' });
      }
    }).catch(() => {
      if (scopeRef.current === requestedWorkspace) setFeedback({ tone: 'error', message: 'Não foi possível carregar as contas. Atualize a página.' });
    }).finally(() => {
      if (scopeRef.current === requestedWorkspace) setLoadingConnections(false);
    });
    if (!integration || !socialPlatforms.some((platform) => platform.id === integration)) return;
    const token = fragment.get('selection') || '';
    window.history.replaceState(window.history.state, '', '/connected-accounts');
    if (status === 'selection_required') {
      if (!/^[A-Za-z0-9_-]{32,256}$/.test(token)) {
        setFeedback({ tone: 'error', message: 'Seleção inválida. Inicie a conexão novamente.' });
        return;
      }
      fetch('/api/integrations/oauth/selections', { headers: { ...integrationHeaders, 'X-Clicko-Selection': token } })
        .then(async response => {
          const data = await response.json().catch(() => ({}));
          if (!response.ok || !Array.isArray(data.accounts)) throw new Error(data.error || 'A seleção de contas expirou. Inicie a conexão novamente.');
          if (scopeRef.current !== requestedWorkspace) return;
          if (data.provider !== integration) throw new Error('A rede retornada não corresponde à autorização.');
          const available = data.accounts as PendingOAuthAccount[];
          setPendingSelection({ token, provider: integration, accounts: available });
          setSelectedPendingIds(available.length === 1 ? [available[0].providerAccountId] : []);
        })
        .catch(error => {
          if (scopeRef.current === requestedWorkspace) setFeedback({ tone: 'error', message: error instanceof Error ? error.message : 'Não foi possível carregar as contas disponíveis.', retry: integration });
        });
      return;
    }
    if (status !== 'connected') {
      const reason = params.get('reason');
      if ((integration === 'facebook' && ['meta_no_page_target', 'meta_page_access_missing'].includes(reason || '')) ||
          (integration === 'instagram' && ['meta_no_page_target', 'meta_page_access_missing', 'meta_no_compatible_account', 'instagram_page_unavailable', 'meta_instagram_unreadable'].includes(reason || ''))) {
        const message = reason === 'meta_no_compatible_account'
          ? 'A Meta retornou a Página, mas não o Instagram profissional. Confira a conta vinculada nas configurações da Página.'
          : reason === 'meta_page_access_missing'
            ? 'A Página apareceu, mas a Meta não liberou o acesso. Use o Facebook de quem gerencia a Página.'
            : reason === 'meta_instagram_unreadable'
              ? 'O Instagram apareceu, mas a Meta não permitiu ler o perfil. Revise o acesso da Clicko à conta e à Página vinculada.'
              : 'O Facebook não listou a Página. Revise o acesso ou use o ID da Página em “Conectar conta”.';
        setFeedback({ tone: 'error', retry: integration, selectPage: integration === 'instagram' && reason === 'meta_no_page_target', reviewMeta: true, message });
        return;
      }
      const message = reason === 'youtube_channel_missing' ? 'Nenhum canal encontrado. Escolha a conta Google vinculada ao seu canal do YouTube.'
        : reason === 'permission_insufficient' ? 'A plataforma não disponibilizou uma conta compatível com as permissões concedidas.'
        : reason === 'instagram_profile_missing' ? 'Entre com uma conta profissional do Instagram (criador ou empresa) e permita o acesso ao perfil.'
        : reason === 'meta_list_incomplete' ? 'Escolha menos Páginas no Facebook e tente novamente.'
        : reason === 'meta_pages_not_granted' ? 'A Meta não liberou a lista de Páginas. Reconecte e autorize o acesso à Página que você administra.'
        : reason === 'meta_instagram_not_granted' ? 'A Meta não autorizou o perfil do Instagram. Reconecte e permita o acesso à conta profissional.'
        : reason === 'meta_no_compatible_account' ? 'A Meta não retornou nenhuma Página. Confira se o perfil usado administra a Página e selecione-a ao reconectar.'
        : reason === 'configuration_required' ? 'A integração precisa ser configurada pelo administrador.'
          : reason === 'authorization_revoked' ? 'A autorização expirou ou foi revogada. Conecte novamente.'
            : reason === 'authorization_denied' ? 'A autorização foi cancelada na plataforma.'
              : 'A plataforma não concluiu a autorização. Tente novamente.';
      setFeedback({ tone: 'error', message, retry: integration });
      return;
    }
  }, [integrationHeaders, refreshConnections, activeWorkspace.id]);

  const confirmPendingSelection = async () => {
    if (!pendingSelection || !selectedPendingIds.length || selectingAccounts) return;
    const requestedWorkspace = activeWorkspace.id;
    setSelectingAccounts(true);
    try {
      const response = pendingSelection.sourceId ? await fetch('/api/integrations/instagram/linked-profile', {
        method: 'POST', headers: integrationHeaders, body: JSON.stringify({ connectionId: pendingSelection.sourceId,
          confirm: true, providerAccountId: selectedPendingIds[0], username: pendingSelection.accounts[0].username }),
      }) : await fetch('/api/integrations/oauth/selections', {
        method: 'POST', headers: { ...integrationHeaders, 'X-Clicko-Selection': pendingSelection.token }, body: JSON.stringify({ providerAccountIds: selectedPendingIds }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Não foi possível concluir a seleção.');
      if (pendingSelection.sourceId && data.connection?.providerAccountId !== selectedPendingIds[0]) throw new Error('O perfil mudou ou já foi conectado. Atualize a página e tente novamente.');
      if (scopeRef.current !== requestedWorkspace) return;
      const platform = pendingSelection.provider;
      setPendingSelection(undefined);
      setSelectedPendingIds([]);
      const connections = await refreshConnections();
      if (!connections || scopeRef.current !== requestedWorkspace) return;
      const saved = connections.filter(item => item.provider === platform && item.status === 'connected' && selectedPendingIds.includes(item.providerAccountId));
      if (saved.length !== selectedPendingIds.length) throw new Error('Não foi possível confirmar todas as contas selecionadas. Confira a lista.');
      setFeedback({ tone: 'neutral', message: saved.length === 1 ? `${platformLabel(platform)} conectado: ${accountLabel(saved[0])}.` : `${saved.length} contas conectadas ao ${platformLabel(platform)}.` });
    } catch (error) {
      if (scopeRef.current === requestedWorkspace) {
        setPendingSelection(undefined);
        setFeedback({ tone: 'error', message: error instanceof Error ? error.message : 'Não foi possível concluir a seleção.', retry: pendingSelection.provider });
      }
    } finally {
      setSelectingAccounts(false);
    }
  };

  const directInstagram = Boolean(providerStates.instagram?.instagramLogin);
  const pages = accounts.filter(item => item.platform === 'facebook' && item.connected);
  const linkedPage = !directInstagram && pages.length === 1 && !accounts.some(item => item.platform === 'instagram' && item.id) ? pages[0] : undefined;
  const connect = async (platform: VisiblePlatform, loginOnly = false, selectPage = false, metaPageHint?: string) => {
    if (busy || authorizationRef.current || !canManageConnections || !providerStates[platform]?.configured) return;
    const controller = new AbortController();
    authorizationRef.current = controller;
    setAuthorizing(platform);
    setFeedback(undefined);
    const timeout = window.setTimeout(() => controller.abort(), 15000);
    try {
      if (platform === 'instagram' && linkedPage && !loginOnly) {
        const lookup = await fetch('/api/integrations/instagram/linked-profile', {
          method: 'POST', headers: integrationHeaders, signal: controller.signal, body: JSON.stringify({ connectionId: linkedPage.id }),
        });
        if (scopeRef.current !== activeWorkspace.id || authorizationRef.current !== controller) return;
        if (!lookup.ok && ![401, 403, 404, 422].includes(lookup.status)) throw new Error('Não foi possível consultar a Meta. Tente novamente.');
        const profile: PendingOAuthAccount | undefined = lookup.ok ? (await lookup.json()).profile : undefined;
        if (profile?.providerAccountId && profile.username) {
          setConnectionPickerOpen(false);
          setPendingSelection({ provider: platform, sourceId: linkedPage.id, token: '', accounts: [profile] });
          setSelectedPendingIds([profile.providerAccountId]);
          authorizationRef.current = null;
          setAuthorizing(undefined);
          return;
        }
      }
      const response = await fetch(`/api/integrations/${platform}/authorize`, {
        method: 'POST',
        signal: controller.signal,
        headers: integrationHeaders,
        body: JSON.stringify({ returnTo: '/connected-accounts', selectPage, metaPageHint }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.authorizationUrl) throw new Error(data.error || data.message || 'Não foi possível iniciar a autorização.');
      if (scopeRef.current !== activeWorkspace.id || authorizationRef.current !== controller) return;
      setConnectionPickerOpen(false);
      window.location.assign(data.authorizationUrl);
    } catch (error) {
      if (scopeRef.current !== activeWorkspace.id || authorizationRef.current !== controller) return;
      authorizationRef.current = null;
      setAuthorizing(undefined);
      const message = controller.signal.aborted || error instanceof TypeError
        ? 'Não foi possível abrir o login. Confira sua conexão e tente novamente.'
        : error instanceof Error ? error.message : 'Não foi possível iniciar a autorização.';
      setConnectionPickerOpen(false);
      setFeedback({ tone: 'error', message, retry: platform });
    } finally {
      window.clearTimeout(timeout);
    }
  };

  const runAccountAction = async (account: ConnectedAccount, action: BusyState, clientId?: string) => {
    if (busy || authorizationRef.current || !canManageConnections) return;
    const workspace = activeWorkspace.id;
    const network = platformLabel(account.platform);
    const endpoint = action === 'assigning'
      ? `connections/${encodeURIComponent(account.id)}/client`
      : `${account.platform}/${action === 'syncing' ? 'sync' : 'disconnect'}`;
    setBusy({ id: account.id, action });
    setFeedback(undefined);
    if (action === 'disconnecting') setDisconnectId(undefined);
    try {
      if (action === 'assigning' && clientId) {
        const client = clients.find(item => item.id === clientId);
        if (!client) throw new Error('Selecione um cliente deste ambiente.');
        const registration = await fetch('/api/governance/clients/register', {
          method: 'POST', headers: integrationHeaders, body: JSON.stringify({ id: client.id, name: client.name }),
        });
        if (!registration.ok) throw new Error('Não foi possível vincular o cliente.');
        if (scopeRef.current !== workspace) return;
      }
      const response = await fetch(`/api/integrations/${endpoint}`, {
        method: action === 'assigning' ? 'PATCH' : 'POST', headers: integrationHeaders,
        body: JSON.stringify(action === 'assigning' ? { clientId: clientId || null } : { connectionId: account.id }),
      });
      const result = await response.json().catch(() => ({}));
      if (scopeRef.current !== workspace) return;
      if (!response.ok) {
        if (action === 'syncing' && ['SOCIAL_AUTHORIZATION_REVOKED', 'SOCIAL_AUTHORIZATION_EXPIRED', 'SOCIAL_PERMISSION_INSUFFICIENT'].includes(result.code)) {
          throw new Error(`Reconecte a conta do ${network} para renovar o acesso.`);
        }
        throw new Error(result.error || 'Não foi possível concluir a operação. Tente novamente.');
      }
      const saved = await refreshConnections();
      if (!saved || scopeRef.current !== workspace) return;
      const current = saved.find(item => item.id === account.id);
      let message: string;
      if (action === 'disconnecting') {
        if (!result.disconnected || current) throw new Error('Não foi possível confirmar a desconexão.');
        message = `Conta desconectada da Clicko: ${accountLabel(account)}.`;
        if (result.revocation === 'unconfirmed') message += ' A rede não confirmou a revogação. Confira os aplicativos autorizados na rede social.';
      } else if (action === 'syncing') {
        if (result.status !== 'synced' || current?.status !== 'connected' || !result.syncedAt || current.lastSyncedAt !== result.syncedAt) {
          throw new Error('Não foi possível confirmar a sincronização. Tente novamente.');
        }
        message = `Perfil do ${network} atualizado: ${accountLabel(current)}.`;
      } else {
        if (!current || (current.clientId || '') !== clientId) throw new Error('Não foi possível confirmar o cliente vinculado.');
        message = 'Vínculo do cliente atualizado.';
      }
      setFeedback({ tone: 'neutral', message });
    } catch (error) {
      if (scopeRef.current !== workspace) return;
      await refreshConnections().catch(() => undefined);
      if (scopeRef.current === workspace) setFeedback({ tone: 'error', message: error instanceof Error && !(error instanceof TypeError)
        ? error.message : 'Não foi possível verificar o resultado. Confira sua internet e atualize a página.' });
    } finally {
      if (scopeRef.current === workspace) setBusy(undefined);
    }
  };

  const connectedAccounts = accounts.filter((account) =>
    socialPlatforms.some(({ id }) => id === account.platform)
    && hasExistingConnection(account),
  );
  const connectedCount = connectedAccounts.filter(account => account.connected).length;
  const connecting = Boolean(authorizing);
  const available = socialPlatforms.filter(item => providerStates[item.id]?.configured);
  const unavailable = socialPlatforms.filter(item => !providerStates[item.id]?.configured);
  const suggested = available.filter(item => !connectedAccounts.some(account => account.platform === item.id));
  const showSuggestions = canManageConnections && !loadingConnections && suggested.length > 0;
  const summary = loadingConnections ? 'Verificando contas…'
    : connectedAccounts.length ? `${connectedCount} ${connectedCount === 1 ? 'conta conectada' : 'contas conectadas'} neste ambiente`
    : showSuggestions ? 'Escolha uma rede para conectar sua primeira conta.' : 'Nenhuma conta conectada neste ambiente.';
  const loginButton = (item: PlatformDefinition) => {
    const linked = connectedAccounts.filter(account => account.platform === item.id && account.connected);
    const opening = authorizing === item.id;
    const action = linked.length ? `Adicionar outra conta do ${item.name}` : `Conectar ${item.name}`;
    return <button key={item.id} type="button" disabled={connecting || Boolean(busy)} aria-busy={opening} onClick={() => connect(item.id)}
      className="cn-network">
      <span className="cn-icon"><SocialIcon definition={item} /></span>
      <span className="cn-network-copy">
        <strong>{opening ? `Verificando ${item.name}…` : action}</strong>
        <span>{connectionHint(item, directInstagram, Boolean(linkedPage))}</span>
        {linked.length > 0 && <span className="cn-linked"><Check size={14} />Já conectado: {linked.map(accountLabel).join(', ')}</span>}
      </span>
      {opening ? <ClickoLoader size="tiny" label="Abrindo login" /> : <ArrowUpRight aria-hidden="true" size={17} />}
    </button>;
  };

  return <div className="cn-workspace mx-auto w-full">
    <section className="cn-panel" aria-labelledby="connections-title">
      <header className="cn-header">
        <div>
          <p className="cn-eyebrow">Integrações</p>
          <h1 id="connections-title">Conexões</h1>
          <p className="cn-summary">{loadingConnections && <ClickoLoader size="tiny" label="Carregando contas" />}{summary}</p>
        </div>
        {canManageConnections ? <button ref={connectionPickerTriggerRef} type="button" aria-haspopup="dialog" disabled={connecting || loadingConnections || Boolean(busy)} onClick={() => setConnectionPickerOpen(true)} className="cn-button cn-primary">
          <Plus size={17} />Conectar conta
        </button> : <span className="cn-summary">Somente leitura</span>}
      </header>

      {feedback && <div role={feedback.tone === 'error' ? 'alert' : 'status'} className="cn-feedback">
        <span className="flex flex-1 basis-52 items-center gap-2">{feedback.tone === 'error' ? <CircleAlert className="h-4 w-4 shrink-0 text-[#F28500]" /> : <Check className="h-4 w-4 shrink-0 text-[#FF7F50]" />}{feedback.message}</span>
        {canManageConnections && feedback.reviewMeta && <a href="https://www.facebook.com/settings/?tab=business_tools" target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">Revisar acesso no Facebook ↗</a>}
        {canManageConnections && feedback.retry && providerStates[feedback.retry]?.configured && <button type="button" disabled={connecting || Boolean(busy)} onClick={() => connect(feedback.retry!, Boolean(feedback.selectPage), feedback.selectPage)} className="cn-button">{feedback.selectPage ? 'Escolher Página no Facebook' : `Tentar novamente · ${platformLabel(feedback.retry)}`}</button>}
        <button type="button" onClick={() => setFeedback(undefined)} className="shrink-0 rounded-md p-1 text-current opacity-60 transition hover:bg-white/[0.05] hover:opacity-100" aria-label="Fechar aviso"><X className="h-3.5 w-3.5" /></button>
      </div>}

      {!loadingConnections && connectedAccounts.length > 0 && <section aria-label="Contas conectadas" className="cn-accounts">
        {connectedAccounts.map((account) => {
          const definition = socialPlatforms.find(({ id }) => id === account.platform)!;
          const platform = definition.id;
          const ready = Boolean(account.connected && ['connected', 'synced', 'syncing'].includes(account.connectionStatus || ''));
          const pending = busy?.id === account.id ? busy.action : undefined;
          const status = statusPresentation(account, pending, providerStates[platform]);
          const reconnect = ['authorization_revoked', 'permission_insufficient'].includes(account.connectionStatus || '')
            || (account.connectionStatus === 'expired' && !account.canRefresh);
          const connectedProfiles = account.providerConnectionIds?.length || 1;
          return <article key={account.id} className="cn-account">
              <div className="flex min-w-0 flex-1 items-center gap-3">
                {account.avatar ? <img src={account.avatar} alt="" className="h-11 w-11 shrink-0 rounded-lg border border-white/[0.06] object-cover" /> : <span className="grid h-11 w-11 shrink-0 place-items-center rounded-lg border border-white/[0.06] bg-black/20 text-[rgba(255,255,255,0.88)]"><SocialIcon definition={definition} /></span>}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="truncate text-sm font-semibold text-white">{platform === 'instagram' ? accountLabel(account) : account.name || definition.name}</h3>
                    <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-[8px] font-medium ${status.className}`}>{status.pulse ? <ClickoLoader size="tiny" label={status.label} /> : <span className="h-1.5 w-1.5 rounded-full bg-current" />}{status.label}</span>
                  </div>
                  <p className="mt-1 truncate text-xs text-[rgba(255,255,255,0.68)]">{definition.name}{platform === 'instagram' && account.name !== account.handle ? ` · ${account.name}` : ''}{platform !== 'instagram' && account.handle && account.handle !== account.name ? ` · ${account.handle}` : ''}{connectedProfiles > 1 ? ` · ${connectedProfiles} perfis` : ''}</p>
                  <p className="mt-1 text-[11px] text-[#aaa]">{reconnect ? 'Autorize a conta novamente para continuar.' : ready || !account.lastError ? formatLastSync(account.lastSync) : account.lastError}</p>
                </div>
              </div>
              {canManageConnections && environmentMode === 'company' && (clients.length > 0 || account.clientId) && <label className="grid gap-1 text-xs">
                Cliente
                <select value={account.clientId || ''} disabled={Boolean(busy) || connecting} onChange={event => runAccountAction(account, 'assigning', event.target.value)}
                  className="max-w-full rounded-lg border border-white/10 bg-[#111111] p-2 xl:max-w-44">
                  <option value="">Sem cliente</option>
                  {clients.map(client => <option key={client.id} value={client.id}>{client.name}</option>)}
                </select>
              </label>}
              {canManageConnections && <div className="cn-actions">
                <button type="button" disabled={Boolean(busy) || connecting || (reconnect && !providerStates[platform]?.configured)}
                  onClick={() => reconnect ? connect(platform) : runAccountAction(account, 'syncing')}
                  className={reconnect ? 'cn-button cn-primary' : 'cn-button'}>
                  {pending === 'syncing' || authorizing === platform ? <ClickoLoader size="tiny" label="Aguarde" /> : reconnect ? <Link2 className="h-4 w-4" /> : <RefreshCw className="h-4 w-4" />}
                  {pending === 'syncing' ? 'Sincronizando…' : reconnect ? 'Reconectar' : 'Sincronizar'}
                </button>
                <button type="button" onClick={() => setDisconnectId(account.id)} disabled={Boolean(busy) || connecting} aria-haspopup="dialog"
                  className="cn-button clicko-disconnect">
                  <Unplug className="h-4 w-4" />{pending === 'disconnecting' ? 'Desconectando…' : 'Desconectar'}
                </button>
              </div>}
          </article>;
        })}
      </section>}

      {showSuggestions && <section aria-label="Redes disponíveis" className="cn-suggestions">
        {connectedAccounts.length > 0 && <h2>Conecte outra rede</h2>}
        <div className="cn-networks">{suggested.map(loginButton)}</div>
      </section>}
    </section>

    <footer className="cn-privacy">
      <ShieldCheck size={16} />
      <p>As contas ficam vinculadas apenas a este ambiente. A Clicko nunca pede sua senha.</p>
    </footer>

    {canManageConnections && connectionPickerOpen && <div className="cn-overlay fixed inset-0 z-[100] grid place-items-center p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="connect-account-title" aria-describedby="connect-account-description">
      <button type="button" className="absolute inset-0" onClick={closeConnectionPicker} aria-label="Fechar seletor de plataformas" />
      <section className="cn-modal relative w-full max-w-[560px] p-5 sm:p-6">
        <div className="flex items-start justify-between gap-4 border-b border-white/[0.06] pb-5">
          <div>
            <p className="cn-eyebrow">Nova conexão</p>
            <h2 id="connect-account-title" className="mt-3 text-xl font-semibold">Conectar uma conta</h2>
            <p id="connect-account-description" className="cn-summary mt-1">Autorize o acesso na rede social para voltar à Clicko.</p>
          </div>
          <button ref={connectionPickerCloseRef} type="button" onClick={closeConnectionPicker} className="rounded-lg p-2 text-[#808080] transition hover:bg-white/[0.05] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF7F50]/40" aria-label="Fechar"><X className="h-4 w-4" /></button>
        </div>

        <div className="mt-4 grid gap-2">{available.map(loginButton)}</div>
        {(providerStates.facebook?.configured || (!directInstagram && providerStates.instagram?.configured)) && <details className="mt-4 border-t border-white/10 pt-3">
          <summary className="cursor-pointer text-sm font-medium">Página não apareceu? Usar ID da Página</summary>
          <form className="mt-3 grid gap-3" onSubmit={event => {
            event.preventDefault();
            const button = (event.nativeEvent as SubmitEvent).submitter;
            const platform = button?.getAttribute('value');
            if (platform !== 'facebook' && platform !== 'instagram') return;
            void connect(platform, true, false, String(new FormData(event.currentTarget).get('pageId')));
          }}>
            <label className="grid gap-2 text-sm">ID da Página do Facebook
              <input name="pageId" required inputMode="numeric" autoComplete="off" pattern="[1-9][0-9]{4,23}" maxLength={24}
                placeholder="Somente números" className="w-full rounded-xl border border-current/20 bg-transparent px-3 py-2" />
            </label>
            <p className="cn-summary">Use o ID do Meta Business Suite. Você confirma a conta antes de conectar. O Instagram usa a Página vinculada, sem conectar o Facebook.</p>
            <div className="flex flex-wrap gap-2">
              {!directInstagram && providerStates.instagram?.configured && <button type="submit" value="instagram" disabled={connecting || Boolean(busy)} className="cn-button">Localizar Instagram</button>}
              {providerStates.facebook?.configured && <button type="submit" value="facebook" disabled={connecting || Boolean(busy)} className="cn-button">Localizar Facebook</button>}
            </div>
          </form>
        </details>}
        {!directInstagram && providerStates.instagram?.configured && <button type="button" disabled={connecting || Boolean(busy)}
          className="mt-3 w-full rounded-lg py-2 text-sm text-[var(--cw-brand-ink)]"
          onClick={() => connect('instagram', true, true)}>Instagram não apareceu? Escolher Página no Facebook</button>}
        {unavailable.length > 0 && <details className="mt-4 border-t border-white/10 pt-4" open={!available.length || undefined}>
          <summary className="cursor-pointer text-xs text-[#aaa]">Redes indisponíveis neste ambiente ({unavailable.length})</summary>
          <ul className="mt-3 grid grid-cols-2 gap-2">{unavailable.map(item => <li key={item.id} className="flex items-center gap-2 py-1 text-xs text-[#aaa]"><SocialIcon definition={item} />{item.name}</li>)}</ul>
        </details>}
        <p className="cn-privacy mb-0"><ShieldCheck className="h-4 w-4 shrink-0 text-[#FF7F50]" />A Clicko não recebe sua senha.</p>
      </section>
    </div>}

    {canManageConnections && disconnectTarget && <dialog ref={disconnectDialog} aria-labelledby="disconnect-title" aria-describedby="disconnect-impact"
      className="cn-modal m-auto w-[calc(100%_-_2rem)] max-w-md p-6"
      onCancel={() => setDisconnectId(undefined)}>
      <h2 id="disconnect-title" className="break-words text-lg font-semibold">Desconectar {accountLabel(disconnectTarget)}?</h2>
      <p id="disconnect-impact" className="mt-3 text-sm leading-6">A Clicko removerá a conexão com o {platformLabel(disconnectTarget.platform)} neste ambiente e cancelará os agendamentos pendentes dessa conta. Sua conta na rede social não será excluída.</p>
      {['instagram', 'facebook'].includes(disconnectTarget.platform) && <p className="mt-2 text-xs leading-5">As permissões compartilhadas da Meta serão mantidas para não afetar outras conexões.</p>}
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <button type="button" className="cn-button" onClick={() => setDisconnectId(undefined)}>Cancelar</button>
        <button type="button" className="cn-button clicko-disconnect" onClick={() => runAccountAction(disconnectTarget, 'disconnecting')}>
          <Unplug className="h-4 w-4" />Desconectar
        </button>
      </div>
    </dialog>}

    {canManageConnections && pendingSelection && <div className="cn-overlay fixed inset-0 z-[110] grid place-items-center p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="select-social-accounts-title">
      <section className="cn-modal w-full max-w-[520px] p-5 sm:p-6">
        <div className="flex items-start justify-between gap-4 border-b border-white/[0.06] pb-4">
          <div>
            <p className="cn-eyebrow">{platformLabel(pendingSelection.provider)}</p>
            <h2 id="select-social-accounts-title" className="mt-1.5 text-lg font-semibold text-white">{pendingSelection.provider === 'instagram' && pendingSelection.accounts.length === 1 ? 'Este é o seu Instagram?' : 'Escolha as contas'}</h2>
            <p className="mt-1 text-sm leading-relaxed text-[#aaa]">{pendingSelection.provider === 'instagram' ? 'Confira o @ antes de confirmar. Nenhuma conta do Facebook será adicionada.' : 'Selecione apenas as contas que deseja conectar a este ambiente.'}</p>
          </div>
          <button type="button" onClick={() => setPendingSelection(undefined)} className="rounded-lg p-2 text-[#808080] transition hover:bg-white/[0.05] hover:text-white" aria-label="Fechar"><X className="h-4 w-4" /></button>
        </div>
        <div className="mt-4 max-h-[48vh] space-y-2 overflow-y-auto">{pendingSelection.accounts.map(item => {
          const selected = selectedPendingIds.includes(item.providerAccountId);
          return <button key={item.providerAccountId} type="button" aria-pressed={selected} disabled={selectingAccounts} onClick={() => setSelectedPendingIds(current => selected ? current.filter(id => id !== item.providerAccountId) : [...current, item.providerAccountId])} className="cn-option flex w-full items-center gap-3 rounded-xl border p-3 text-left">
            {item.avatarUrl ? <img src={item.avatarUrl} alt="" className="h-10 w-10 rounded-lg object-cover" /> : <span className="grid h-10 w-10 place-items-center rounded-lg bg-white/[0.04] text-[9px] uppercase text-[#808080]">{item.accountType?.slice(0, 2) || 'ID'}</span>}
            <span className="min-w-0 flex-1"><strong className="block truncate text-sm font-medium text-white">{accountLabel(item)}</strong>{item.username && <span className="mt-0.5 block truncate text-xs text-[#aaa]">{item.displayName}</span>}</span>
            <span className={`grid h-4 w-4 place-items-center rounded border ${selected ? 'border-[#FF7F50] bg-[#FF7F50] text-black' : 'border-white/15'}`}>{selected && <Check className="h-3 w-3" />}</span>
          </button>;
        })}</div>
        <button type="button" disabled={!selectedPendingIds.length || selectingAccounts} onClick={confirmPendingSelection} className="cn-button cn-primary mt-5 w-full disabled:opacity-45">{selectingAccounts && <ClickoLoader size="tiny" tone="light" label="Adicionando contas" />}{selectedPendingIds.length === 1 ? 'Conectar conta selecionada' : selectedPendingIds.length ? `Conectar ${selectedPendingIds.length} contas` : 'Selecione uma conta'}</button>
        {pendingSelection.sourceId && <button type="button" disabled={selectingAccounts} onClick={() => { setPendingSelection(undefined); void connect('instagram', true); }} className="mt-3 w-full py-2 text-sm text-[#aaa] hover:text-white">Usar outra conta via Facebook</button>}
      </section>
    </div>}
  </div>;
}
