import type { ConnectedAccount, LibraryAsset, Post } from '../types';

type PublishKind = 'text' | 'image' | 'carousel' | 'video' | 'short_video' | 'story' | 'document';
export type CalendarPublishRequest = { kind: PublishKind; text?: string; title?: string; mediaUrls?: string[]; libraryUploadId?: string; userConsentConfirmed?: boolean; privacyLevel?: string };

/** Converts a calendar post to an official-provider request, never uploading a browser-local URL. */
export function calendarPublishRequest(post: Post, account: ConnectedAccount, assets: LibraryAsset[]): CalendarPublishRequest {
  const selected = (post.assetIds || []).map(id => assets.find(asset => asset.id === id && asset.workspaceId === post.workspaceId));
  const media = selected.map(asset => asset?.url).filter((url): url is string => Boolean(url?.startsWith('https://')));
  if (media.length !== selected.length) throw new Error('Há um arquivo indisponível ou sem URL HTTPS. Nenhum anexo será descartado. Revise a seleção.');
  if (post.imageUrl?.startsWith('https://') && !media.includes(post.imageUrl)) media.unshift(post.imageUrl);
  if (post.videoUrl?.startsWith('https://') && !media.includes(post.videoUrl)) media.unshift(post.videoUrl);
  const capabilities = account.capabilities;
  let kind: PublishKind;
  const hasVideo = Boolean(post.videoUrl?.startsWith('https://')) || selected.some(asset =>
    asset?.type === 'video' || asset?.mimeType?.startsWith('video/') || /\.(mp4|mov|webm)(?:$|[?#])/i.test(asset?.url || ''));
  if (post.libraryUploadId && (media.length || !['youtube','x'].includes(account.platform))) throw new Error('Escolha uma única mídia compatível com a conta.');
  if (post.format === 'post') kind = post.libraryUploadId && post.libraryUploadType ? post.libraryUploadType : hasVideo ? 'video' : media.length ? 'image' : 'text';
  else if (post.format === 'carousel') kind = 'carousel';
  else if (post.format === 'reels' || post.format === 'youtube-short') kind = 'short_video';
  else if (post.format === 'story') kind = 'story';
  else if (post.format === 'thread') kind = 'text';
  else throw new Error('Este formato é de planejamento e não possui publicação oficial nesta rede.');
  const capability = ({ text: 'canPublishText', image: 'canPublishImage', carousel: 'canPublishCarousel', video: 'canPublishVideo', short_video: 'canPublishShortVideo', story: 'canPublishStory', document: 'canPublishDocument' } as const)[kind];
  if (!capabilities?.[capability]) throw new Error('A conta não tem permissão para publicar este formato.');
  if (kind !== 'carousel' && media.length > 1) throw new Error('Este formato permite apenas uma mídia. Revise os anexos.');
  if (kind === 'text' && media.length) throw new Error('Este formato de texto não envia anexos.');
  if (kind === 'short_video' && !hasVideo && post.libraryUploadType !== 'video') throw new Error('Selecione um vídeo para este formato.');
  if (kind !== 'text' && !media.length && !post.libraryUploadId) throw new Error('Escolha uma mídia disponível na Biblioteca antes de agendar.');
  if (kind === 'carousel' && hasVideo) throw new Error('Use apenas imagens neste carrossel.');
  if (kind === 'carousel' && media.length < 2) throw new Error('O carrossel precisa de ao menos duas mídias acessíveis.');
  if (kind === 'text' && !post.copy.trim()) throw new Error('Informe o texto antes de agendar.');
  if (account.platform === 'tiktok' && !post.tiktokConsentConfirmed) throw new Error('Confirme o consentimento para publicar no TikTok.');
  if (account.platform === 'youtube' && !post.youtubePrivacy) throw new Error('Escolha a visibilidade do vídeo no YouTube.');
  return { kind, text: post.copy, title: post.title, ...(media.length ? { mediaUrls: media } : {}),
    ...(post.libraryUploadId ? { libraryUploadId: post.libraryUploadId } : {}),
    ...(account.platform === 'youtube' ? { privacyLevel: post.youtubePrivacy } : {}),
    ...(account.platform === 'tiktok' ? { userConsentConfirmed: true, privacyLevel: post.tiktokPrivacy || 'SELF_ONLY' } : {}) };
}
