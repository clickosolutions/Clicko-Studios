import React from "react";
import { Plus, Radar, ExternalLink, Trash2 } from "lucide-react";
import { useGovernance } from "../../context/GovernanceContext";
import { useOperations } from "../../context/OperationsContext";
import { useOperationData } from "../../operations/api";
import type { RadarMonitor } from "../../operations/contracts";
import type { NavigationTab } from "../../types";
import { hasPermission } from "../../security/accessControl";
import { klicPageScope, useKlicPageDetails } from "../../klic/pageContext";
import { KlicRadarSection } from "../KlicRadarSection";
import { OperationDialog } from "./OperationDialog";
import "./operations.css";

export function RadarView({
  onNavigate,
}: {
  onNavigate: (tab: NavigationTab) => void;
}) {
  const { activeAccount, currentUser } = useGovernance();
  return (
    <RadarWorkspace
      key={`${activeAccount.workspaceId}:${currentUser?.id}`}
      onNavigate={onNavigate}
    />
  );
}
function RadarWorkspace({
  onNavigate,
}: {
  onNavigate: (tab: NavigationTab) => void;
}) {
  const { activeWorkspace, activeClient } = useOperations();
  const { currentUser } = useGovernance();
  const api = useOperationData<{ monitors: RadarMonitor[]; storage: string }>(
    activeWorkspace.id,
    "/radar/monitors",
  );
  const [open, setOpen] = React.useState(false);
  const [name, setName] = React.useState("");
  const [term, setTerm] = React.useState("");
  const [kind, setKind] = React.useState<"keyword" | "competitor">("keyword");
  const [url, setUrl] = React.useState("");
  const [region, setRegion] = React.useState<"BR" | "GLOBAL">("BR");
  const [selected, setSelected] = React.useState<RadarMonitor>();
  const monitors = (api.data?.monitors || []).filter(
    (row) => (row.clientId || null) === (activeClient?.id || null),
  );
  useKlicPageDetails(
    "radar",
    klicPageScope(activeWorkspace.id, activeClient?.id),
    {
      view: "Inteligência de mercado",
      selected: selected
        ? { kind: "monitoramento", id: selected.id }
        : undefined,
    },
  );
  return (
    <div className="op-root">
      <header className="op-header">
        <div>
          <span className="op-eyebrow">Inteligência de mercado</span>
          <h1>Radar</h1>
          <p>Conecte sinais observados às próximas decisões da sua marca.</p>
        </div>
        {hasPermission(currentUser, "content.create") && (
          <button className="op-button" onClick={() => setOpen(true)}>
            <Plus size={14} />
            Salvar acompanhamento
          </button>
        )}
      </header>
      {api.error && (
        <p role="alert" className="op-feedback">
          {api.error}
          <button onClick={() => void api.refresh()}>Tentar novamente</button>
        </p>
      )}
      <section className="op-panel">
        <h2>Palavras-chave e referências competitivas</h2>
        <p className="op-muted">
          Acompanhamentos salvos filtram as descobertas das fontes existentes.
          Referências de concorrentes não implicam coleta privada, varredura
          automática ou acesso às métricas deles.
        </p>
        {api.loading ? (
          <p role="status" className="op-muted">
            Carregando acompanhamentos…
          </p>
        ) : monitors.length ? (
          <div className="op-link-list">
            <button
              className="op-button"
              aria-pressed={!selected}
              onClick={() => setSelected(undefined)}
            >
              Todos os sinais
            </button>
            {monitors.map((row) => (
              <div className="op-actions" key={row.id}>
                <button
                  className="op-button"
                  aria-pressed={selected?.id === row.id}
                  onClick={() => setSelected(row)}
                >
                  {row.name}
                  <span className="op-tag">
                    {row.kind === "keyword" ? "Palavra-chave" : "Concorrente"}
                  </span>
                </button>
                {row.url && (
                  <a
                    className="op-button"
                    href={row.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Abrir referência ${row.name}`}
                  >
                    <ExternalLink size={12} />
                  </a>
                )}
                <button
                  className="op-button"
                  disabled={api.busy}
                  aria-label={`Remover acompanhamento ${row.name}`}
                  onClick={() => {
                    if (
                      window.confirm(
                        `Remover o acompanhamento “${row.name}”? Os resultados e projetos não serão apagados.`,
                      )
                    )
                      void api
                        .mutate(
                          `/radar/monitors/${row.id}`,
                          { expectedRevision: row.revision },
                          "DELETE",
                        )
                        .then((ok) => {
                          if (ok && selected?.id === row.id)
                            setSelected(undefined);
                        });
                  }}
                >
                  <Trash2 size={12} />
                </button>
              </div>
            ))}
          </div>
        ) : (
          <p className="op-muted">
            <Radar size={14} className="inline" /> Nenhum acompanhamento salvo
            neste contexto. As descobertas abaixo vêm das fontes disponíveis,
            não de dados simulados.
          </p>
        )}
      </section>
      <KlicRadarSection
        key={`${activeWorkspace.id}:${activeClient?.id || ""}:${selected?.id || "all"}`}
        source="radar"
        initialQuery={selected?.term || ""}
        initialRegion={selected?.region || "BR"}
        activeWorkspace={activeWorkspace}
        onNavigate={onNavigate}
      />
      {open && (
        <OperationDialog
          title="Novo acompanhamento"
          onClose={() => setOpen(false)}
          busy={api.busy}
          error={api.error}
        >
          <form
            className="op-form"
            onSubmit={(e) => {
              e.preventDefault();
              void api
                .mutate("/radar/monitors", {
                  name,
                  term,
                  kind,
                  url: url || null,
                  region,
                  clientId: activeClient?.id || null,
                })
                .then((ok) => {
                  if (ok) {
                    setOpen(false);
                    setName("");
                    setTerm("");
                    setUrl("");
                  }
                });
            }}
          >
            <label>
              Nome
              <input
                required
                maxLength={140}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label>
              Tipo
              <select
                value={kind}
                onChange={(e) => setKind(e.target.value as typeof kind)}
              >
                <option value="keyword">Palavra-chave / nicho</option>
                <option value="competitor">Referência de concorrente</option>
              </select>
            </label>
            <label>
              Termo para filtrar as descobertas
              <input
                required
                maxLength={160}
                value={term}
                onChange={(e) => setTerm(e.target.value)}
              />
            </label>
            <label>
              Região
              <select
                value={region}
                onChange={(e) => setRegion(e.target.value as typeof region)}
              >
                <option value="BR">Brasil</option>
                <option value="GLOBAL">Global · EUA como referência</option>
              </select>
            </label>
            <label>
              Site de referência · opcional
              <input
                type="url"
                maxLength={1000}
                placeholder="https://"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
              />
            </label>
            <p className="op-muted">
              O site será salvo como referência. Nenhum conteúdo dele será
              coletado automaticamente.
            </p>
            <button
              className="op-button op-primary"
              disabled={api.busy || !name.trim() || !term.trim()}
            >
              {api.busy ? "Salvando…" : "Salvar acompanhamento"}
            </button>
          </form>
        </OperationDialog>
      )}
    </div>
  );
}
