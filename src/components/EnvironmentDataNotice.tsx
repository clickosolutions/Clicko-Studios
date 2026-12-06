export function isReservedSampleWorkspace(workspaceId?: string) {
  return workspaceId === 'ws-1' || workspaceId === 'ws-personal';
}
/** No records are deleted or relabelled as fake; warn that reserved seeds coexist. */
export function EnvironmentDataNotice({ workspaceId, billing = false, providerConfirmed = false }: { workspaceId?: string; billing?: boolean; providerConfirmed?: boolean }) {
  if (!isReservedSampleWorkspace(workspaceId) || billing && providerConfirmed) return null;
  return <p role="note" className="rounded-xl border border-white/[0.08] px-4 py-3 text-[12px] leading-relaxed text-[#808080]">
    {billing ? 'Dados iniciais da prévia: os valores, datas e status abaixo não representam uma cobrança confirmada pelo provedor.' : 'Este ambiente reservado contém dados iniciais de demonstração. Clientes, campanhas e memórias iniciais não comprovam atividade ou resultados reais.'}
  </p>;
}
