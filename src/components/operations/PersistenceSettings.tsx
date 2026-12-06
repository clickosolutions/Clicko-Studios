import { useOperations } from '../../context/OperationsContext';
import './operations.css';
const labels = { loading:'Verificando', local:'Dados locais — migração ainda não ativada', synced:'Versão confirmada no servidor', saving:'Salvando no servidor', conflict:'Escolha de versão necessária', offline:'Sincronização não confirmada' };
export function PersistenceSettings() {
  const { privateDraftSync: sync } = useOperations();
  const busy = sync.status === 'saving' || sync.status === 'loading';
  return <section className="op-root op-panel" aria-label="Persistência dos rascunhos deste perfil">
    <h2>Dados deste perfil</h2><p>{labels[sync.status]}</p>
    <p className="op-muted">Clientes de marca, campanhas, ideias, planejamento, referências de arquivos e memórias legadas podem ser migrados preservando uma cópia local. Depois da ativação, novas alterações são sincronizadas com revisão de conflitos. Isso não substitui os arquivos nativos, permissões, contas sociais, cobrança ou projetos dos Studios.</p>
    <p className="op-muted">{sync.storage === 'postgres' ? 'PostgreSQL' : 'Servidor local de instância única — não é armazenamento de nuvem homologado'}{sync.updatedAt ? ` · ${new Date(sync.updatedAt).toLocaleString('pt-BR')}` : ''}</p>
    {sync.error && <p role="alert" className="op-feedback">{sync.error}</p>}
    <div className="op-actions">
      <button className="op-button op-primary" disabled={busy} onClick={() => void sync.push()}>Migrar / manter dados locais no servidor</button>
      <button className="op-button" disabled={busy} onClick={() => void sync.pull()}>Recuperar versão do servidor</button>
    </div>
    {sync.history.length > 0 && <details><summary>Versões anteriores deste perfil</summary>
      <ul>{sync.history.map(version => <li key={version.revision}>
        Versão {version.revision} · {new Date(version.updatedAt).toLocaleString('pt-BR')}{' '}
        <button className="op-button" disabled={busy} onClick={() => void sync.restore(version.revision)}>Recuperar versão {version.revision}</button>
      </li>)}</ul><p className="op-muted">Recuperar cria uma nova versão no servidor e preserva o estado atual no histórico e em uma cópia local. Até dez versões são mantidas.</p>
    </details>}
    <p className="op-muted">A migração é explícita. Nenhum cache antigo é apagado. Recuperar preserva uma cópia local antes de aplicar a versão remota.</p>
  </section>;
}
