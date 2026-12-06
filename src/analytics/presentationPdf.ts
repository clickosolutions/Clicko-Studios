import { PDFDocument, StandardFonts, rgb, type PDFPage } from "pdf-lib";
import type { AnalyticsPresentation } from "./presentation";

/** Client-side vector PDF. No upload, external font, provider call, script or remote image. */
export async function analyticsPresentationPdf(
  report: AnalyticsPresentation,
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(report.title);
  pdf.setAuthor(report.workspaceName);
  pdf.setCreator("Clicko Studios");
  pdf.setLanguage("pt-BR");
  const regular = await pdf.embedFont(StandardFonts.Helvetica),
    bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const supported = new Set(regular.getCharacterSet());
  let replaced = false;
  const clean = (value: string) =>
    Array.from(
      value
        .normalize("NFC")
        .replace(/[\r\t]/g, " ")
        .replace(/[–—‑]/g, "-"),
    )
      .map((char) =>
        supported.has(char.codePointAt(0)!) || char === "\n"
          ? char
          : ((replaced = true), "?"),
      )
      .join("");
  const black = rgb(0.08, 0.085, 0.095),
    gray = rgb(0.38, 0.4, 0.43),
    coral = rgb(1, 0.498, 0.314),
    light = rgb(0.92, 0.93, 0.94);
  let page: PDFPage;
  let y = 0;
  const addPage = () => {
    page = pdf.addPage([595.28, 841.89]);
    page.drawRectangle({
      x: 0,
      y: 786,
      width: 595.28,
      height: 56,
      color: black,
    });
    page.drawText("CLICKO STUDIOS", {
      x: 48,
      y: 808,
      size: 12,
      font: bold,
      color: rgb(1, 1, 1),
    });
    page.drawRectangle({ x: 48, y: 778, width: 38, height: 3, color: coral });
    y = 747;
  };
  const ensure = (height: number) => {
    if (y - height < 60) addPage();
  };
  const line = (value: string, size = 11, weight = false, color = black) => {
    ensure(size + 8);
    page.drawText(clean(value), {
      x: 48,
      y,
      size,
      font: weight ? bold : regular,
      color,
    });
    y -= size + 8;
  };
  const paragraph = (
    value: string,
    size = 10,
    weight = false,
    color = gray,
  ) => {
    const font = weight ? bold : regular;
    const max = 499;
    for (const raw of clean(value).split("\n")) {
      let current = "";
      for (const token of raw.split(/\s+/).filter(Boolean)) {
        // Split long URLs/identifiers too: a valid PDF may not paint beyond its margins.
        const parts: string[] = [];
        let part = "";
        for (const char of token) {
          if (font.widthOfTextAtSize(part + char, size) > max) {
            parts.push(part);
            part = char;
          } else part += char;
        }
        if (part) parts.push(part);
        for (const word of parts) {
          const next = current ? `${current} ${word}` : word;
          if (font.widthOfTextAtSize(next, size) > max && current) {
            line(current, size, weight, color);
            current = word;
          } else current = next;
        }
      }
      if (current) line(current, size, weight, color);
      else y -= 8;
    }
  };
  const number = (value: number | null, percent = false) =>
    value === null
      ? "Indisponível"
      : new Intl.NumberFormat("pt-BR", {
          maximumFractionDigits: percent ? 2 : 0,
        }).format(value) + (percent ? "%" : "");
  addPage();
  paragraph(
    report.source === "demo"
      ? "DEMONSTRAÇÃO - NÃO REPRESENTA RESULTADOS REAIS"
      : "RELATÓRIO DE DESEMPENHO",
    9,
  );
  y -= 9;
  paragraph(report.title, 22, true, black);
  y -= 4;
  paragraph(
    `${report.clientName} | ${report.workspaceName}\n${report.period}\n${report.scope}`,
    11,
  );
  y -= 12;
  if (report.introduction) {
    line("Contexto", 13, true);
    paragraph(report.introduction);
    y -= 10;
  }
  ensure(75);
  line("Indicadores", 14, true);
  for (const metric of report.metrics) {
    ensure(50);
    page.drawLine({
      start: { x: 48, y: y + 3 },
      end: { x: 547, y: y + 3 },
      thickness: 0.5,
      color: light,
    });
    line(metric.label, 10, true);
    paragraph(
      `Atual: ${number(metric.current, metric.percent)}  |  Anterior: ${number(metric.previous, metric.percent)}  |  Variação: ${metric.change === null ? "Sem comparação" : `${metric.change >= 0 ? "+" : ""}${number(metric.change, true)}`}`,
      10,
    );
  }
  if (report.series.some((row) => row.reach !== null)) {
    ensure(155);
    y -= 10;
    line("Evolução do alcance observado", 13, true);
    const values = report.series.filter((row) => row.reach !== null);
    const max = Math.max(1, ...values.map((row) => row.reach!));
    const width = 499 / values.length;
    const baseline = y - 90;
    for (let i = 0; i < values.length; i++)
      page.drawRectangle({
        x: 48 + i * width,
        y: baseline,
        width: Math.max(0.5, width - 1),
        height: Math.max(0.5, (values[i].reach! / max) * 78),
        color: coral,
      });
    page.drawLine({
      start: { x: 48, y: baseline },
      end: { x: 547, y: baseline },
      thickness: 0.5,
      color: gray,
    });
    y = baseline - 15;
    paragraph(
      `${values[0]?.date || ""} a ${values.at(-1)?.date || ""} | Maior observação: ${number(max)}`,
      9,
    );
    y -= 8;
  }
  if (report.analysis) {
    ensure(65);
    line("Interpretação e recomendações", 14, true);
    paragraph(
      "Leitura contextual da KLIC, incluída após revisão. Não constitui comprovação de causalidade.",
      9,
    );
    paragraph(report.analysis);
    y -= 12;
  }
  if (report.contents.length) {
    ensure(70);
    line("Conteúdos do período", 14, true);
    for (const row of report.contents) {
      ensure(70);
      paragraph(`${row.title} | ${row.network} | ${row.date}`, 11);
      paragraph(
        `Alcance: ${number(row.reach)} | Visualizações: ${number(row.views)}`,
        9,
      );
      y -= 5;
    }
  }
  if (report.notes) {
    ensure(55);
    line("Notas da apresentação", 13, true);
    paragraph(report.notes);
    y -= 10;
  }
  ensure(65);
  line("Fontes e limites de leitura", 13, true);
  for (const warning of report.warnings) paragraph("- " + warning, 9);
  if (replaced)
    paragraph(
      "Alguns símbolos incompatíveis com a fonte padrão do PDF foram substituídos por ?. O texto original permanece na interface.",
      9,
    );
  const pages = pdf.getPages();
  pages.forEach((item, index) => {
    item.drawText(`${index + 1} / ${pages.length}`, {
      x: 503,
      y: 29,
      size: 8,
      font: regular,
      color: gray,
    });
    item.drawText("Clicko | " + clean(report.generatedAt.slice(0, 10)), {
      x: 48,
      y: 29,
      size: 8,
      font: regular,
      color: gray,
    });
  });
  return pdf.save();
}
