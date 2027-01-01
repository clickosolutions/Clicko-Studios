import type { KlicSource } from '../../src/klic/contracts';

type Row = KlicSource['records'][number];
const day = 86400000;
const clean = (v: unknown) => String(v ?? '').replace(/[\p{C}<>*_[\]\\~|#\x60]/gu,' ').trim().slice(0,90);
const normalize = (v: unknown) => String(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const date = (v: unknown) => new Date(String(v)).toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'});
const network = (v: unknown) => ({instagram:'Instagram',facebook:'Facebook',tiktok:'TikTok',youtube:'YouTube',threads:'Threads',x:'X'}[String(v)] || 'Rede');
const valid = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
const usable = (s?: KlicSource) => s?.provenance === 'service' && ['available','empty'].includes(s.status);

function attention(sources: KlicSource[], now: number, platform?: string) {
  const connections = sources.find(s => s.domain === 'connections');
  if (!usable(connections)) return 'Não consegui consultar as conexões autorizadas para identificar clientes.';
  const calendar = sources.find(s => s.domain === 'calendar');
  const jobs = calendar && calendar.provenance !== 'browser-local' && ['available','empty'].includes(calendar.status)
    ? calendar.records.filter(j => j.publicationId) : undefined;
  const analytics = sources.find(s => s.domain === 'analytics');
  const latest = new Map<string,number>();
  const engagement = new Map<string,Row[]>();
  if (usable(analytics)) for (const row of analytics!.records) {
    if (row.metric !== 'publication' || !row.assignedClientId || row.dataStatus !== 'available') continue;
    const key = JSON.stringify([row.assignedClientId,row.socialAccountId]);
    const measured = Date.parse(String(row.updatedAt));
    latest.set(key, measured);
    const age = measured - Date.parse(String(row.publishedAt));
    if (age >= 2*day && age <= 30*day && measured <= now && now-measured <= 7*day) {
      if (!engagement.has(key)) engagement.set(key,[]);
      engagement.get(key)!.push(row);
    }
  }
  const alerts: {priority:number; line:string}[] = [];
  let linked = 0;
  for (const a of connections!.records) {
    if (!a.clientName || !a.assignedClientId || !a.socialAccountId || (platform && platform !== a.platform)) continue;
    linked++;
    const reasons: string[] = [];
    const own = jobs?.filter(j => j.assignedClientId === a.assignedClientId && j.socialAccountId === a.socialAccountId);
    const recent = own?.filter(j => Date.parse(String(j.scheduledAt)) >= now - 7*day && Date.parse(String(j.scheduledAt)) <= now);
    if (recent?.some(j => j.status === 'indeterminate')) reasons.push('envio incerto nos últimos 7 dias: confira na rede antes de repetir');
    if (a.connected === false) reasons.push('acesso interrompido: revise a conexão');
    if (recent?.some(j => j.status === 'failed')) reasons.push('falha de envio nos últimos 7 dias: revise o Calendário');
    const urgent = reasons.length > 0;
    if (a.connected && a.tokenExpiring) reasons.push('acesso perto de vencer: sincronize a conta');
    if (own && !own.some(j => j.status === 'scheduled' && Date.parse(String(j.scheduledAt)) > now))
      reasons.push('sem envio futuro na fila da Clicko: confira o planejamento');
    const key = JSON.stringify([a.assignedClientId,a.socialAccountId]);
    const measured = latest.get(key);
    const mature = engagement.get(key) || [];
    if (mature.length >= 3 && mature.every(p => p.comments === 0 && p.likes === 0))
      reasons.push(mature.length + ' posts de 2 a 30 dias sem reações ou comentários na medição: revise a abordagem e teste uma pergunta direta');
    if (a.connected && usable(analytics) && (!measured || now - measured > 7*day))
      reasons.push('sem métricas recentes por publicação: confira o Analytics');
    if (reasons.length) alerts.push({priority:urgent ? 0 : a.tokenExpiring ? 1 : 2,
      line:'- ' + clean(a.clientName) + ' · ' + network(a.platform) + ' · ' + clean(a.accountName) + ': ' + reasons.join('; ') + '.'});
  }
  if (!linked) return 'Não encontrei contas com vínculo de cliente identificável no seu acesso. Confira as atribuições em Conexões.';
  const partial = !jobs || !usable(analytics) ? '\n\nCobertura parcial: não consegui consultar ' + [!jobs && 'o Calendário', !usable(analytics) && 'o Analytics'].filter(Boolean).join(' e ') + '.' : '';
  return (alerts.length ? 'Prioridades por cliente e conta (envios e acesso primeiro):\n\n' +
    alerts.sort((a,b) => a.priority-b.priority).slice(0,12).map(a => a.line).join('\n') +
    (alerts.length > 12 ? '\nMostrando 12 de ' + alerts.length + ' alertas.' : '') :
    'Nenhum alerta identificado nas contas vinculadas que pude avaliar.') + partial;
}

export function socialInsights(text: string, sources: KlicSource[], now: number, raw = text) {
  const platform = text.match(/\b(instagram|facebook|tiktok|youtube|threads|x)\b/)?.[1];
  if (/clientes?.*(atencao|priori|risco)|priori.*clientes?/.test(text)) return attention(sources,now,platform);
  const strategy = /recomendacoes estrategicas?|recomendacao estrategica|recomend.*(posts?|publicac|desempenho)|melhorar.*(estrategia|post|publica|conteudo|engajamento)|estrategia.*(post|publica|conteudo|redes)|o que (devo|posso) repetir/.test(text);
  const posts = /\b(posts?|postage[mn]s?|publicac(?:ao|oes)|conteudos?|videos?|reels?)\b/.test(text);
  if (!strategy && !(posts && /analise|analisar|desempenho|melhor|mais (visto|curtid|visualiza|coment|compartilh|engajamento)|resultado|metricas|perform/.test(text))) return;
  const analytics = sources.find(s => s.domain === 'analytics');
  if (analytics?.status === 'denied') return 'Você não tem permissão para consultar o Analytics.';
  if (!usable(analytics)) return 'Não consegui confirmar os dados do Analytics no servidor.';
  const selected = raw.match(/(?:post|publica[cç][aã]o|v[ií]deo|conte[uú]do|reel)\s+(?:com )?(?:id[: ]+|#)([\w-]+)/i)?.[1];
  const title = text.match(/["“]([^"”]+)["”]/)?.[1] || text.match(/^(?:analise|analisar) (?:a |o )?(?:post|publicacao|video|conteudo|reel) (?!do |da |no |na |mais |com |id |#)(.+)$/)?.[1];
  const groups = new Map<string,Row[]>();
  for (const r of analytics!.records) {
    if (r.metric !== 'publication' || r.dataStatus !== 'available' || !r.postId || !r.socialAccountId ||
        (platform && platform !== r.platform) || !Number.isFinite(Date.parse(String(r.publishedAt))) ||
        !(Date.parse(String(r.updatedAt)) <= now + 60000)) continue;
    if (/\b(videos?|reels?)\b/.test(text) && normalize(r.format) !== 'video') continue;
    const key = JSON.stringify([r.platform,r.socialAccountId,r.format]);
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key)!.push(r);
  }
  if (!groups.size) return 'Não há métricas por publicação disponíveis para esse recorte. Sincronize o Analytics e confira as permissões da rede. Totais do perfil não classificam posts.';
  const requested = /visualiza|mais visto/.test(text) ? 'views' : /curtid/.test(text) ? 'likes' : /coment/.test(text) ? 'comments' : /compartilh/.test(text) ? 'shares' : undefined;
  const lines: string[] = [];
  for (const group of groups.values()) {
    const a = group[0];
    const matches = (r: Row) => selected ? r.postId === selected : !title || normalize(r.title).includes(title);
    if (!group.some(matches)) continue;
    const keys = {likes:a.platform === 'facebook' ? 'reações' : 'curtidas', comments:['threads','x'].includes(String(a.platform)) ? 'respostas' : 'comentários',
      views:'visualizações',shares:'compartilhamentos'};
    const metric = requested || (group.some(r => valid(r.likes) && valid(r.comments)) ? 'sum' : 'views');
    const unit = metric === 'sum' ? keys.likes + ' + ' + keys.comments : keys[metric];
    const ranked = group.flatMap(r => {
      const n = metric === 'sum' ? valid(r.likes) && valid(r.comments) ? r.likes+r.comments : undefined : r[metric];
      return valid(n) ? [{r,n}] : [];
    }).sort((a,b) => b.n-a.n);
    const stale = now-Date.parse(String(a.updatedAt)) > 7*day;
    const header = network(a.platform) + ' · ' + clean(a.accountName) + ' · ' + clean(a.format) + ' · medição de ' + date(a.updatedAt);
    const shown = [...ranked.map(x => x.r),...group.filter(r => !ranked.some(x => x.r === r))].filter(matches);
    const details = shown.slice(0,selected || title || /individua|cada|analise/.test(text) ? 10 : 3).map(r => {
      const counts = Object.entries(keys).filter(([k]) => valid(r[k])).map(([k,v]) => Number(r[k]).toLocaleString('pt-BR') + ' ' + v);
      return '- ' + date(r.publishedAt) + ' · ' + (clean(r.title) || 'Sem título') + ' (ID ' + String(r.postId).replace(/[^\w-]/g,'') + '): ' + counts.join(', ');
    });
    let comparison = ranked.length + '/' + group.length + ' com ' + unit + '. ';
    if (ranked.length < 2) comparison += 'Sem base para comparar.' + (strategy && !stale ? ' Reúna mais posts do mesmo formato e compare os indicadores após o mesmo tempo.' : '');
    else {
      const best = ranked[0], second = ranked[1];
      const target = ranked.find(x => matches(x.r));
      if (target) comparison += 'Posição ' + (1+ranked.filter(x => x.n > target.n).length) + ' de ' + ranked.length + ' (' + target.n + '). ';
      else comparison += 'A publicação selecionada não tem esse indicador. ';
      if (best.n === second.n) comparison += 'Empate na liderança (' + best.n + ').';
      else comparison += 'Líder: ' + (clean(best.r.title) || clean(best.r.postId)) + ' (' + best.n + ' contra ' + second.n + ').';
      if (!stale && (strategy || selected || title) && target && target.r.comments === 0 && valid(target.r.likes) && target.r.likes > 0)
        comparison += ' Há reações, mas nenhuma resposta. Teste uma pergunta específica no encerramento e compare os comentários após 48 h.';
      else if (!stale && (strategy || selected || title) && target) comparison += best.n === second.n
        ? ' Teste duas aberturas diferentes no mesmo formato e compare após o mesmo tempo.'
        : ' Teste uma variação do tema líder, mudando só a abertura. Compare ' + unit + ' após 48 h em cada versão.';
    }
    if (stale) comparison += ' Medição com mais de 7 dias. Atualize antes de decidir.';
    lines.push(header + '\n' + details.join('\n') + '\n' + comparison);
  }
  if (!lines.length) return 'Não localizei essa publicação na amostra sincronizada. Confira o ID ou use o título entre aspas.';
  return 'Amostra recente por conta e formato. Totais acumulados; o tempo de exposição varia.\n\n' + lines.slice(0,6).join('\n\n') +
    (lines.length > 6 ? '\n\nMostrando 6 de ' + lines.length + ' grupos. Filtre pela rede ou pelo cliente.' : '');
}
