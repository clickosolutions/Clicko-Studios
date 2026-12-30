export class SocialIntegrationError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    readonly publicMessage: string,
  ) {
    super(code);
    this.name = 'SocialIntegrationError';
  }
}

export function publicIntegrationError(error: unknown) {
  if (error instanceof SocialIntegrationError) return error;
  if (error instanceof DOMException && error.name === 'TimeoutError') {
    return new SocialIntegrationError('SOCIAL_PROVIDER_TIMEOUT', 504, 'A plataforma demorou para responder. Tente novamente.');
  }
  return new SocialIntegrationError('SOCIAL_PROVIDER_UNAVAILABLE', 502, 'Não foi possível concluir a comunicação com a plataforma.');
}

export function callbackReason(error: unknown) {
  const failure = publicIntegrationError(error);
  if (failure.code === 'INSTAGRAM_PROFILE_MISSING') return 'instagram_profile_missing';
  if (failure.code === 'YOUTUBE_CHANNEL_MISSING') return 'youtube_channel_missing';
  if (failure.code === 'META_PAGES_NOT_GRANTED') return 'meta_pages_not_granted';
  if (failure.code === 'META_INSTAGRAM_NOT_GRANTED') return 'meta_instagram_not_granted';
  if (failure.code === 'META_INSTAGRAM_UNREADABLE') return 'meta_instagram_unreadable';
  if (failure.code === 'META_NO_COMPATIBLE_ACCOUNT') return 'meta_no_compatible_account';
  if (failure.code === 'META_NO_PAGE_TARGET') return 'meta_no_page_target';
  if (failure.code === 'META_PAGE_ACCESS_MISSING') return 'meta_page_access_missing';
  if (failure.code === 'META_LIST_INCOMPLETE') return 'meta_list_incomplete';
  if (failure.code === 'SOCIAL_PERMISSION_INSUFFICIENT') return 'permission_insufficient';
  if (failure.code === 'SOCIAL_AUTHORIZATION_REVOKED') return 'authorization_revoked';
  if (failure.code === 'SOCIAL_CONFIGURATION_REQUIRED') return 'configuration_required';
  return 'provider_error';
}
