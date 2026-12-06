/** OFFLINE FIXTURE ONLY. Never presented as a real client report or persisted in application stores. */
import path from "node:path";
import { mkdirSync, writeFileSync } from "node:fs";
import { buildAnalyticsPresentation } from "../src/analytics/presentation";
import { analyticsPresentationPdf } from "../src/analytics/presentationPdf";
import type {
  AnalyticsPoint,
  AnalyticsContent,
} from "../src/analytics/analyticsModel";

async function main() {
  const output = process.argv[2];
  if (!output || !path.isAbsolute(output) || !output.endsWith(".pdf"))
    throw new Error("ABSOLUTE_PDF_OUTPUT_REQUIRED");
  const points = Array.from(
    { length: 7 },
    (_, i) =>
      ({
        date: `2026-12-0${i + 1}`,
        reach: 100 + i * 20,
        views: 180 + i * 30,
        engagements: 12 + i * 2,
        impressions: 200 + i * 30,
        followers: 250 + i,
        posts: 1,
        gained: 1,
        lost: 0,
        likes: 8,
        comments: 2,
        shares: 1,
        saves: 1,
        clicks: null,
      }) as AnalyticsPoint,
  );
  const report = buildAnalyticsPresentation({
    title: "FIXTURE OFFLINE - Relatório de validação",
    workspaceName: "Clicko - ambiente de teste",
    clientName: "Cliente fictício declarado para teste",
    period: "01/12/2026 a 07/12/2026",
    scope: "YouTube - fonte simulada somente neste fixture",
    source: "demo",
    points,
    previous: points.map((row) => ({ ...row, reach: row.reach! * 0.8 })),
    contents: [
      {
        id: "fixture",
        title:
          "Conteúdo fixture para conferir layout, acentuação e limites de página",
        date: "2026-12-03",
        network: "youtube",
        reach: 120,
        views: 210,
      } as AnalyticsContent,
    ],
    introduction:
      "Documento produzido sem chamadas de IA e sem acessar contas sociais. Os dados são exclusivamente uma fixture declarada para validar a geração e a leitura do PDF.",
    analysis:
      "Texto de teste, não resposta de modelo. A leitura deve separar observações de recomendações. Não houve publicação, geração de mídia ou inferência nesta validação.",
    notes:
      "Conferir alinhamento, paginação, contraste e caracteres: São Paulo, evolução, estratégia e ações.",
    generatedAt: "2026-12-03T21:00:00-03:00",
  });
  mkdirSync(path.dirname(output), { recursive: true });
  writeFileSync(output, await analyticsPresentationPdf(report));
  console.log(JSON.stringify({ fixture: true, file: output }));
}
void main();
