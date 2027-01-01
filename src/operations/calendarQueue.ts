import type { Post, PostStatus } from '../types';

export function calendarStage(post: Post, approval?: {status?:PostStatus; scheduledAt?:string}): Post {
  // A review date is a proposal, not the worker's current execution time.
  if (!approval || post.scheduledPublicationId || post.status === 'published') return post;
  return {...post, status:approval.status || post.status, scheduledAt:approval.scheduledAt || post.scheduledAt};
}

export function calendarDestination(scheduled:boolean, channels:string[], ids:string[],
  accounts:ReadonlyArray<{id:string;platform:string}>) {
  if (!channels.length) return 'Selecione ao menos uma rede social para o planejamento.';
  if (!scheduled) return;
  if (channels.length !== 1 || ids.length > 1)
    return 'O agendamento automático exige uma conta por conteúdo. Crie uma publicação para cada conta.';
  if (!ids.length || !accounts.some(a => a.id === ids[0] && a.platform === channels[0]))
    return 'Para agendar, selecione uma conta conectada à rede escolhida e vinculada ao cliente.';
}

export function mergeCalendarPost(current: Post[], post: Post) {
  const index = current.findIndex(item => item.workspaceId === post.workspaceId && item.id === post.id);
  if (index < 0) return [post,...current];
  const existing = current[index];
  if (existing.scheduledPublicationId && (existing.scheduledPublicationId !== post.scheduledPublicationId ||
      existing.status !== 'scheduled')) return current;
  return current.map((item,i) => i === index ? post : item);
}
