import {
  aggregatePoints,
  percentChange,
  type AnalyticsContent,
  type AnalyticsPoint,
} from "./analyticsModel";

export type AnalyticsPresentation = {
  title: string;
  workspaceName: string;
  clientName: string;
  period: string;
  scope: string;
  source: "connected" | "demo";
  introduction: string;
  analysis: string;
  notes: string;
  generatedAt: string;
  metrics: Array<{
    label: string;
    current: number | null;
    previous: number | null;
    change: number | null;
    percent?: boolean;
  }>;
  contents: Array<{
    title: string;
    network: string;
    date: string;
    reach: number | null;
    views: number | null;
  }>;
  series: Array<{ date: string; reach: number | null; views: number | null }>;
  warnings: string[];
};
export type PresentationInput = {
  title: string;
  workspaceName: string;
  clientName: string;
  period: string;
  scope: string;
  source: "connected" | "demo";
  points: AnalyticsPoint[];
  previous: AnalyticsPoint[];
  contents: AnalyticsContent[];
  campaignId?: string;
  introduction?: string;
  analysis?: string;
  notes?: string;
  generatedAt?: string;
};
export function buildAnalyticsPresentation(
  input: PresentationInput,
): AnalyticsPresentation {
  const selected = input.campaignId
    ? input.contents.filter((row) => row.campaignId === input.campaignId)
    : input.contents;
  const totals = aggregatePoints(input.points);
  const previous = aggregatePoints(input.previous);
  const sum = (
    field:
      "reach" | "views" | "likes" | "comments" | "shares" | "saves" | "clicks",
  ) => {
    const values = selected
      .map((row) => row[field])
      .filter(
        (value): value is number =>
          typeof value === "number" && Number.isFinite(value),
      );
    return values.length ? values.reduce((a, b) => a + b, 0) : null;
  };
  const metrics = input.campaignId
    ? [
        {
          label: "Alcance dos conteúdos atribuídos",
          current: sum("reach"),
          previous: null,
          change: null,
        },
        {
          label: "Visualizações dos conteúdos atribuídos",
          current: sum("views"),
          previous: null,
          change: null,
        },
        {
          label: "Curtidas dos conteúdos atribuídos",
          current: sum("likes"),
          previous: null,
          change: null,
        },
        {
          label: "Comentários dos conteúdos atribuídos",
          current: sum("comments"),
          previous: null,
          change: null,
        },
      ]
    : (
        [
          ["Alcance", "reach"],
          ["Impressões", "impressions"],
          ["Visualizações", "views"],
          ["Interações", "engagements"],
          ["Seguidores · último valor", "followers"],
          ["Taxa de engajamento", "engagementRate"],
        ] as const
      ).map(([label, key]) => ({
        label,
        current: totals[key],
        previous: previous[key],
        change: percentChange(totals[key], previous[key]),
        percent: key === "engagementRate",
      }));
  const warnings = [
    "Métricas não fornecidas aparecem como indisponíveis, nunca como zero presumido.",
    "Totais de alcance podem somar observações; não representam necessariamente pessoas únicas.",
  ];
  if (input.source === "demo")
    warnings.unshift(
      "DEMONSTRAÇÃO: este documento não representa resultados reais de uma conta.",
    );
  if (input.campaignId)
    warnings.push(
      "Filtro de campanha usa apenas conteúdos com atribuição explícita. Totais gerais da conta e evolução diária não são atribuídos artificialmente à campanha.",
    );
  if (input.campaignId && !selected.length)
    warnings.push(
      "Nenhum conteúdo com métricas e atribuição confirmada a esta campanha neste período.",
    );
  if (!input.points.length)
    warnings.push("Sem observações para o período selecionado.");
  return {
    title: input.title.trim().slice(0, 150) || "Relatório de desempenho",
    workspaceName: input.workspaceName,
    clientName: input.clientName,
    period: input.period,
    scope: input.scope,
    source: input.source,
    introduction: (input.introduction || "").slice(0, 4000),
    // The reused Analytics interpretation describes the account/date scope,
    // not campaign-attributed metrics. Never mislabel it as campaign analysis.
    analysis: input.campaignId ? "" : (input.analysis || "").slice(0, 8000),
    notes: (input.notes || "").slice(0, 4000),
    generatedAt: input.generatedAt || new Date().toISOString(),
    metrics,
    contents: selected
      .slice(0, 40)
      .map(({ title, network, date, reach, views }) => ({
        title,
        network,
        date,
        reach,
        views,
      })),
    series: input.campaignId
      ? []
      : input.points.filter(point=>!point.coverage)
          .slice(-90)
          .map(({ date, reach, views }) => ({ date, reach, views })),
    warnings,
  };
}
