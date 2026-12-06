import React from "react";
import { Download, Sparkles, Presentation } from "lucide-react";
import type { useAnalyticsReport } from "../../analytics/useAnalyticsReport";
import { buildAnalyticsPresentation } from "../../analytics/presentation";
import { useOperations } from "../../context/OperationsContext";
import { formatNumber, formatPercent } from "../../analytics/analyticsModel";
import { EnvironmentDataNotice } from '../EnvironmentDataNotice';
import "./operations.css";

export function AnalyticsReports({
  report: r,
}: {
  report: ReturnType<typeof useAnalyticsReport>;
}) {
  const { activeWorkspace, campaigns } = useOperations();
  const [title, setTitle] = React.useState("Relatório de desempenho");
  const [introduction, setIntro] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [campaignId, setCampaign] = React.useState("");
  const [includeAnalysis, setIncludeAnalysis] = React.useState(false);
  const [exporting, setExporting] = React.useState(false);
  const [error, setError] = React.useState("");
  const epoch = React.useRef(0);
  React.useEffect(() => {
    epoch.current++;
    return () => {
      epoch.current++;
    };
  }, [activeWorkspace.id, r.client, r.start, r.end, r.network, r.account]);
  const scopeCampaigns = campaigns.filter(
    (row) =>
      row.workspaceId === activeWorkspace.id &&
      (r.client === "all" || row.clientId === r.client),
  );
  const campaign = scopeCampaigns.find((row) => row.id === campaignId);
  const data = buildAnalyticsPresentation({
    title,
    workspaceName: activeWorkspace.name,
    clientName:
      r.client === "all"
        ? "Todos os clientes autorizados"
        : r.clients.find((row) => row.id === r.client)?.name ||
          "Cliente selecionado",
    period: `${r.start} a ${r.end}`,
    scope: `${r.network === "all" ? "Todas as redes" : r.network} | ${r.account === "all" ? "Todas as contas" : r.dataset?.networks.find((row) => row.accountId === r.account)?.accountLabel || "Conta selecionada"}${campaign ? ` | Campanha: ${campaign.name}` : ""}`,
    source: r.demoMode ? "demo" : "connected",
    points: r.points,
    previous: r.compare ? r.previous : [],
    contents: r.contents,
    campaignId: campaign?.id,
    introduction,
    notes,
    analysis: includeAnalysis ? r.analysis || "" : "",
  });
  const download = async () => {
    if (exporting || !r.points.length) return;
    const current = epoch.current;
    setExporting(true);
    setError("");
    try {
      const { analyticsPresentationPdf } =
        await import("../../analytics/presentationPdf");
      const bytes = await analyticsPresentationPdf(data);
      if (current !== epoch.current) return;
      const url = URL.createObjectURL(
        new Blob([bytes as BlobPart], { type: "application/pdf" }),
      );
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `clicko-relatorio-${r.start}-${r.end}${r.demoMode ? "-demonstracao" : ""}.pdf`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      if (current === epoch.current)
        setError(
          "Não foi possível exportar o PDF. Os dados e a personalização foram preservados.",
        );
    } finally {
      setExporting(false);
    }
  };
  return (
    <section
      className="op-root"
      style={{ padding: "0" }}
      aria-label="Relatórios e Apresentações"
    >
      <EnvironmentDataNotice workspaceId={activeWorkspace.id} />
      <header className="op-header">
        <div>
          <span className="op-eyebrow">Analytics · apresentação</span>
          <h2 className="text-xl font-medium">
            Resultados que contam uma história.
          </h2>
          <p>
            Use os filtros do Analytics para definir cliente, período, rede e
            conta.
          </p>
        </div>
        <button
          className="op-button op-primary"
          disabled={exporting || !r.points.length}
          onClick={() => void download()}
        >
          <Download size={15} />
          {exporting ? "Preparando PDF…" : "Exportar PDF"}
        </button>
      </header>
      {error && (
        <p role="alert" className="op-feedback">
          {error}
        </p>
      )}
      <div className="op-two">
        <section className="op-panel op-form">
          <h2>Personalizar apresentação</h2>
          <label>
            Título
            <input
              maxLength={150}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          <label>
            Campanha
            <select
              value={campaign?.id || ""}
              onChange={(e) => setCampaign(e.target.value)}
            >
              <option value="">Todas · métricas da conta</option>
              {scopeCampaigns.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.name}
                </option>
              ))}
            </select>
          </label>
          <p className="op-muted">
            Campanhas exigem atribuição explícita nas métricas do conteúdo. Sem
            atribuição, o relatório informa a lacuna e não inventa resultados.
          </p>
          <label>
            Introdução
            <textarea
              maxLength={4000}
              rows={3}
              value={introduction}
              onChange={(e) => setIntro(e.target.value)}
            />
          </label>
          <label>
            Notas e próximos passos
            <textarea
              maxLength={4000}
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </label>
          <button
            className="op-button op-klic"
            disabled={Boolean(campaign) || r.demoMode || r.analyzing || !r.points.length}
            onClick={() => void r.askKlic()}
          >
            <Sparkles size={14} />
            {r.analyzing
              ? "Consultando…"
              : "Solicitar leitura contextual da KLIC"}
          </button>
          {campaign && (
            <p className="op-muted">
              A leitura da KLIC existente usa o recorte geral do Analytics. Ela
              não é atribuída à campanha nem incluída neste PDF; a análise
              específica de campanha depende de métricas atribuídas e integração
              própria.
            </p>
          )}
          {!campaign && r.analysis && (
            <>
              <p className="op-muted">{r.analysis}</p>
              <label style={{ flexDirection: "row", alignItems: "center" }}>
                <input
                  style={{ width: 18 }}
                  type="checkbox"
                  checked={includeAnalysis}
                  onChange={(e) => setIncludeAnalysis(e.target.checked)}
                />
                Revisei e quero incluir esta leitura
              </label>
            </>
          )}
          <p className="op-muted">
            A exportação ocorre neste navegador, sem reenviar as métricas ou a
            apresentação para um serviço externo.
          </p>
        </section>
        <section className="op-panel op-report-preview">
          <span className="op-eyebrow">
            <Presentation size={14} className="inline" /> Prévia da apresentação
            {r.demoMode ? " · DEMONSTRAÇÃO" : ""}
          </span>
          <h2>{data.title}</h2>
          <p className="op-muted">
            {data.clientName}
            <br />
            {data.period}
            <br />
            {data.scope}
          </p>
          {introduction && <p className="op-muted">{introduction}</p>}
          <table>
            <thead>
              <tr>
                <th>Indicador</th>
                <th>Atual</th>
                <th>Anterior</th>
              </tr>
            </thead>
            <tbody>
              {data.metrics.map((row) => (
                <tr key={row.label}>
                  <td>{row.label}</td>
                  <td>
                    {row.percent
                      ? formatPercent(row.current)
                      : formatNumber(row.current, false)}
                  </td>
                  <td>
                    {row.percent
                      ? formatPercent(row.previous)
                      : formatNumber(row.previous, false)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {data.analysis && (
            <>
              <h3>Leitura contextual</h3>
              <p className="op-muted">{data.analysis}</p>
            </>
          )}
          {notes && (
            <>
              <h3>Próximos passos</h3>
              <p className="op-muted">{notes}</p>
            </>
          )}
          {data.warnings.map((row) => (
            <p className="op-muted" key={row}>
              {row}
            </p>
          ))}
        </section>
      </div>
    </section>
  );
}
