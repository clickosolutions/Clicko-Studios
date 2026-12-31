import { SocialIntegrationError } from './errors';
import type { SocialProviderId, SocialPublishRequest, StoredSocialConnection } from './types';

/** Clicko-side scheduling is advertised only where the official publisher can accept a prepared request. */
export function supportsClickoScheduling(connection: StoredSocialConnection) {
  const caps = connection.capabilities;
  if (connection.provider === 'instagram') return caps.canPublishImage;
  if (connection.provider === 'tiktok' || connection.provider === 'youtube') return caps.canPublishVideo || caps.canPublishShortVideo;
  if (['facebook', 'linkedin', 'threads', 'x'].includes(connection.provider)) return caps.canPublishText;
  return false;
}

export function validateScheduledProviderRequest(provider: SocialProviderId, request: SocialPublishRequest) {
  const media = request.libraryUploadId ? [request.libraryUploadId] : request.mediaUrls || [];
  if (request.kind === 'text' ? media.length !== 0 || !request.text?.trim() : request.kind !== 'carousel' && media.length !== 1) {
    throw new SocialIntegrationError('SOCIAL_MEDIA_REQUIRED', 422, 'Use texto sem anexos ou uma única mídia compatível com o formato.');
  }
  if (provider === 'instagram' && (!['image', 'video', 'short_video', 'carousel'].includes(request.kind)
    || (request.kind === 'carousel' && (media.length < 2 || media.length > 10)))) {
    throw new SocialIntegrationError('SOCIAL_FORMAT_UNSUPPORTED', 422, 'Use uma imagem, um Reel ou um carrossel de 2 a 10 imagens no Instagram.');
  }
  if (provider === 'tiktok' && (!['video', 'short_video'].includes(request.kind) || !media.length || request.userConsentConfirmed !== true)) {
    throw new SocialIntegrationError('SOCIAL_USER_CONSENT_REQUIRED', 422, 'O TikTok exige vídeo HTTPS e consentimento explícito antes do agendamento.');
  }
  if (provider === 'youtube' && (!['video', 'short_video'].includes(request.kind) || !request.title?.trim() || request.title.length > 100 ||
      !['private','unlisted','public'].includes(request.privacyLevel || ''))) {
    throw new SocialIntegrationError('SOCIAL_FORMAT_UNSUPPORTED', 422, 'Escolha vídeo, visibilidade e título com até 100 caracteres para o YouTube.');
  }
  if (provider === 'facebook' && !['text', 'image', 'video'].includes(request.kind)) throw new SocialIntegrationError('SOCIAL_FORMAT_UNSUPPORTED', 422, 'Este formato não está habilitado no Facebook.');
  if (provider === 'threads' && !['text', 'image', 'video', 'short_video'].includes(request.kind)) throw new SocialIntegrationError('SOCIAL_FORMAT_UNSUPPORTED', 422, 'Este formato não está habilitado no Threads.');
  if (provider === 'pinterest' || provider === 'linkedin') throw new SocialIntegrationError('SOCIAL_SCHEDULE_UNAVAILABLE', 409, 'Esta rede ainda não oferece publicação automática no calendário.');
}
