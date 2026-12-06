import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, PDFName } from "pdf-lib";
import {
  buildAnalyticsPresentation,
  type PresentationInput,
} from "./presentation";
import { analyticsPresentationPdf } from "./presentationPdf";
import type { AnalyticsPoint, AnalyticsContent } from "./analyticsModel";

const input: PresentationInput = {
  title: "Relatório fixture explícito",
  workspaceName: "Clicko teste",
  clientName: "Cliente fixture",
  period: "2026-12-01 a 2026-12-03",
  scope: "YouTube",
  source: "connected",
  points: [
    {
      date: "2026-12-01",
      reach: 100,
      views: 20,
      engagements: 10,
      followers: null,
      posts: 1,
    } as AnalyticsPoint,
  ],
  previous: [
    {
      date: "2026-11-01",
      reach: 50,
      views: 10,
      engagements: 5,
      followers: null,
      posts: 1,
    } as AnalyticsPoint,
  ],
  contents: [
    {
      id: "a",
      title: "Peça de teste",
      network: "youtube",
      date: "2026-12-01",
      campaignId: "campaign-a",
      reach: 30,
      views: 12,
    } as AnalyticsContent,
  ],
};
test("reports preserve missing metrics and use actual comparison values", () => {
  const data = buildAnalyticsPresentation(input);
  assert.equal(
    data.metrics.find((row) => row.label === "Alcance")?.current,
    100,
  );
  assert.equal(
    data.metrics.find((row) => row.label === "Alcance")?.change,
    100,
  );
  assert.equal(
    data.metrics.find((row) => row.label === "Seguidores · último valor")
      ?.current,
    null,
  );
});
test("campaign filtering never attributes account-wide totals or timeline to a campaign", () => {
  const report = buildAnalyticsPresentation({
    ...input,
    campaignId: "campaign-a",
    analysis: "Interpretação geral da conta, não da campanha",
  });
  assert.equal(report.metrics[0].current, 30);
  assert.equal(report.metrics[0].previous, null);
  assert.equal(report.series.length, 0);
  assert.equal(report.analysis, "");
  const missing = buildAnalyticsPresentation({
    ...input,
    campaignId: "unattributed",
  });
  assert.equal(missing.metrics[0].current, null);
  assert.equal(missing.contents.length, 0);
  assert.ok(missing.warnings.some((row) => row.includes("Nenhum conteúdo")));
});
test("demonstration exports are explicitly marked and never masquerade as real results", () => {
  const report = buildAnalyticsPresentation({ ...input, source: "demo" });
  assert.match(report.warnings[0], /DEMONSTRAÇÃO/);
});
test("PDF export produces a real paginated document with safe text, no external execution or provider request", async () => {
  const report = buildAnalyticsPresentation({
    ...input,
    introduction: "Análise e evolução. São Paulo. ".repeat(160),
    notes: "A".repeat(1400),
    analysis: "Sugestão fixture, não inferência real. 🚀",
  });
  const bytes = await analyticsPresentationPdf(report);
  assert.equal(Buffer.from(bytes).subarray(0, 5).toString(), "%PDF-");
  const pdf = await PDFDocument.load(bytes);
  assert.ok(pdf.getPageCount() >= 3);
  assert.equal(pdf.getTitle(), input.title);
  assert.equal(pdf.getAuthor(), "Clicko teste");
  assert.equal(pdf.catalog.get(PDFName.of("OpenAction")), undefined);
});
