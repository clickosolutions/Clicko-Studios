import type { KlicSource } from '../../src/klic/contracts';

/** Only answer unambiguous inventory questions. Never count the model's truncated sample. */
export function connectionAnswer(query: string, sources: KlicSource[], client: boolean) {
  const text = query.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/\s+/g, ' ');
  const match = /^(?:klic,? )?quantas (contas(?: (?:de redes sociais|sociais))?|redes(?: sociais)?) (?:(?:eu )?tenho |estao |temos )?conectadas(?: (?:neste ambiente|na clicko|aqui))?[?.!]*$/.exec(text);
  if (!match) return;
  const source = sources.find(item => item.domain === 'connections' && item.provenance === 'service');
  if (source?.status === 'denied') return 'Você não tem permissão para consultar as conexões deste ambiente.';
  if (!source || source.status === 'unavailable') return 'Não consegui consultar as conexões agora. Tente novamente em instantes.';
  const networks = match[1].startsWith('redes');
  const ids = new Set(source.records.filter(row => row.connected === true)
    .map(row => networks ? row.platform : row.socialAccountId).filter(Boolean));
  const label = networks ? 'rede social' : 'conta';
  const scope = client ? 'para o cliente selecionado' : 'neste ambiente';
  if (!ids.size) return `Nenhuma ${label} conectada ${scope} no seu escopo de acesso.`;
  const plural = networks ? 'redes sociais' : 'contas';
  return `Você tem ${ids.size} ${ids.size === 1 ? label + ' conectada' : plural + ' conectadas'} ${scope}.`;
}
