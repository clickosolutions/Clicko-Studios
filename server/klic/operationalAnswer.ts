import type { KlicSource } from '../../src/klic/contracts';
import { connectionAnswer } from './connectionAnswer';
import { socialInsights } from './socialInsights';

const platforms: Record<string, string> = {
  instagram:'Instagram', facebook:'Facebook', youtube:'YouTube', tiktok:'TikTok', threads:'Threads', x:'X',
};
const timestamp = new Intl.DateTimeFormat('pt-BR', {
  timeZone:'America/Sao_Paulo', dateStyle:'short', timeStyle:'short',
});
const label = (value: unknown) => String(value ?? '').replace(/[\r\n<>*_~\[\]\\`#|]/g, ' ').trim().slice(0, 90);
const network = (id: unknown) => platforms[String(id)] || 'Rede social';

function accessIssue(source: KlicSource | undefined, domain: string) {
  if (source?.status === 'denied') return 'Você não tem permissão para consultar ' + domain + '.';
  if (!source || source.status === 'unavailable' || source.provenance === 'browser-local')
    return 'Não consegui confirmar os dados de ' + domain + ' no servidor. Tente novamente mais tarde.';
}

export function operationalAnswer(query: string, sources: KlicSource[], client: boolean, now = Date.now()) {
  const text = query.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
    .replace(/\s+/g, ' ').replace(/^klic,? /, '').replace(/[?!.]+$/, '')
    .replace(/^quanto (seguidores|inscritos)\b/, 'quantos $1')
    .replace(/^(quantos (?:seguidores|inscritos)) tenham\b/, '$1 tenho');
  const scope = client ? 'do cliente selecionado' : 'deste ambiente';
  if (/^(?:(?:quais|quantas|quantos|liste|mostre|qual) (?:sao |e )?(?:as? |os? |minhas |meus )?(?:proximas? |proximos? )?(?:publicacoes|posts|postagens|conteudos|publicacao|post|conteudo) (?:(?:estao|esta|tenho|temos) )?agendad[oa]s?|o que (?:tenho|temos|esta) agendado|quais (?:sao )?(?:os |meus )?(?:proximos )?agendamentos)$/.test(text)) {
    const calendar = sources.find(s => s.domain === 'calendar');
    const issue = accessIssue(calendar, 'agendamentos');
    if (issue || !calendar) return issue;
    // Browser calendar entries cannot provide a publicationId (localContext allowlist).
    const jobs = calendar.records.filter(row => row.publicationId && row.status === 'scheduled');
    const upcoming = jobs.filter(row => Date.parse(String(row.scheduledAt)) >= now)
      .sort((a,b) => Date.parse(String(a.scheduledAt)) - Date.parse(String(b.scheduledAt)));
    const warning = jobs.length > upcoming.length ? '\n\nHá agendamentos vencidos ou sem data válida. Confira o Calendário.' : '';
    if (!upcoming.length) return 'Não há publicações futuras confirmadas na fila ' + scope + '.' + warning;
    const lines = upcoming.slice(0, 8).map(row =>
      '- ' + timestamp.format(Date.parse(String(row.scheduledAt))) + ' · ' + network(row.platform) + ' · ' + (label(row.title) || 'Sem título'));
    return 'Agendamentos ' + scope + ': ' + upcoming.length + (upcoming.length === 1 ? ' envio' : ' envios') + ' na fila. Horário de Brasília.\n\n' +
      lines.join('\n') + (upcoming.length > lines.length ? '\n\nVeja os demais no Calendário.' : '') + warning;
  }
  const audience = /^(?:quantos (?:seguidores|inscritos)|qual (?:e )?o (?:numero|total) de (?:seguidores|inscritos))(?: (?:eu )?(?:tenho|temos))?(?: (?:no|na|do|da) (?:meu )?(instagram|facebook|youtube|tiktok|threads|x))?$/.exec(text);
  const insights = socialInsights(text, sources, now, query);
  if (insights) return insights;
  if (!audience) return connectionAnswer(query, sources, client);
  const analytics = sources.find(s => s.domain === 'analytics' && s.provenance === 'service');
  const issue = accessIssue(analytics, 'Analytics');
  if (issue || !analytics) return issue;
  const platform = audience?.[1] || (text.includes('inscritos') ? 'youtube' : undefined);
  const rows = analytics.records.filter(row => row.metric === 'followers' && row.dataStatus === 'available'
    && (!platform || platform === row.platform) && typeof row.current === 'number' && Number.isSafeInteger(row.current)
    && row.current >= 0 && Number.isFinite(Date.parse(String(row.updatedAt))));
  if (!rows.length) return 'Não encontrei uma medição de ' + (platform === 'youtube' ? 'inscritos' : 'seguidores') +
    (platform ? ' no ' + network(platform) : '') + ' para as contas autorizadas. Atualize o Analytics e tente novamente.';
  const lines = rows.slice(0, 12).map(row => {
    const count = Number(row.current);
    const unit = row.platform === 'youtube' ? (count === 1 ? 'inscrito' : 'inscritos') : (count === 1 ? 'seguidor' : 'seguidores');
    return '- ' + network(row.platform) + (row.accountName ? ' · ' + label(row.accountName) : '') + ': **' +
      count.toLocaleString('pt-BR') + ' ' + unit + '** · ' + timestamp.format(Date.parse(String(row.updatedAt)));
  });
  return 'Últimas medições por conta ' + scope + ' (horário de Brasília):\n\n' + lines.join('\n') +
    (rows.length > lines.length ? '\n\nMostrando 12 de ' + rows.length + ' contas.' : '');
}
