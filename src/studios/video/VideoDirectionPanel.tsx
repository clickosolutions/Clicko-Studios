import React from "react";
import { apiFetch, apiFetchBlob } from "../../api";
import { saveDownload } from "../shared/ProjectFiles";
import { VideoSequenceReview } from "./VideoSequenceReview";
import { VideoTimelineComparisons } from "./VideoTimelineComparisons";
import { VideoSceneCards, type SceneEvidence } from "./VideoSceneCards";
import type { SceneReviewContext } from "./sceneReviewModel";
import type { StudioDocumentRecord } from "../../api/productApi";

type Cue = { clipIndex: number; kind: "voice" | "reading"; label: string; startFrame: number; endFrame: number; startMs?: number; endMs?: number };
type Layer = { assetId: string; role: "voice" | "music" | "effects" | "ambience"; offsetFrames: number; gainDb: number };
type Ducking = { thresholdDb: number; ratio: number; attackMs: number; releaseMs: number };
type Program = { runtime: "python" | "node"; width: number; height: number; frames: number; packages: string[]; code: string };
type BrandCard = { title: string; subtitle: string; aspect: "9:16" | "16:9" | "1:1"; frames: number; accent?: string; background: string };
type Media = { assetId: string; kind: "video" | "audio"; title: string; frames?: number };
type CueTiming = Cue & {
  durationFrames: number; beforeFrames: number; afterFrames: number; holdFrames: number;
  durationMs?: number; beforeMs?: number; afterMs?: number; holdMs?: number;
};
type Revision = {
  id: string; createdAt: string; status: string; operation: string; stale: boolean;
  costUsd: number; reservedUsd: number; documentRevision: number;
  input: { request: { assembly?: unknown; cues: Cue[]; layers: Layer[]; program?: Program; musicDucking?: Ducking;
    template?: BrandCard; direction?: string } };
  result: {
    error?: string; message?: string; direction?: string; media?: Media[]; proposedPlan?: unknown;
    analysisRevisionId?: string; wordCount?: number; cutCount?: number; pauseCount?: number; speechStatus?: string; sceneStatus?: string;
    analysisRead?: { assetId: string; startMs: number; endMs: number }[];
    startFrame?: number; endFrame?: number; cutFrame?: number; selectedAssetId?: string; reason?: string;
    musicDucking?: Ducking;
    template?: BrandCard;
    consulted?: { id: string; sha256: string; source: string }[];
    scenes?: { clipIndex: number; startFrame: number; endFrame: number;
      cues: CueTiming[] }[];
  };
};
type History = {
  items: Revision[]; next?: string; claudeAvailable: boolean; sceneAvailable: boolean; motionClaudeAvailable: boolean;
  projectCost: { costUsd: number; reservedUsd: number }; remainingUsd?: Record<string, number>;
  analysisAvailable?: boolean; templateAvailable?: boolean;
};
type MaterialAnalysis = {
  words: { text: string; startMs: number; endMs: number }[];
  cuts: { timeMs: number }[];
  pauses: { startMs: number; endMs: number }[];
};
const pending = new Set(["queued", "running", "cancel_requested"]);
const seconds = (frames: number) => (frames / 30).toLocaleString("pt-BR", { maximumFractionDigits: 2 }) + " s";
const measured = (frames: number, ms?: number) => ms == null
  ? seconds(frames)
  : (ms / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 3 }) + " s";
const money = (amount: number) => amount.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 6 });
const labelFor: Record<string, string> = { claude: "Direção do Claude", timing: "Voz e leitura", preview: "Prévia de emenda", mix: "Mixagem", scene: "Cena programática", template: "Cartela de marca", decision: "Escolha de mixagem", analyze: "Análise de material", correct_word: "Correção da transcrição" };
const sourceSeconds = (ms: number) => (ms / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 3 }) + " s";
const statusFor: Record<string, string> = { queued: "Na fila", running: "Em andamento", cancel_requested: "Cancelando", failed: "Falhou", succeeded: "Concluída", incomplete: "Incompleta", cancelled: "Cancelada" };

function readPlan(value: string) {
  try {
    const data = JSON.parse(value);
    const assembly = data?.assembly ?? data;
    if (Array.isArray(assembly?.clips)) return { assembly, cues: data.cues as Cue[] | undefined };
  } catch {
    // Allow typing an unfinished plan.
  }
  return {};
}

function assemblyKey(value: unknown, includeAudio = true) {
  const { assembly } = readPlan(JSON.stringify(value) || "");
  if (!assembly) return "";
  return JSON.stringify([
    assembly.aspect ?? "9:16",
    assembly.clips.map((clip: { assetId?: string; startFrame?: number; durationFrames?: number; fit?: string;
      transition?: { kind: string; durationFrames: number } } | null) =>
      [clip?.assetId, clip?.startFrame ?? 0, clip?.durationFrames, clip?.fit ?? "contain",
        clip?.transition?.kind ?? null, clip?.transition?.durationFrames ?? null]),
    includeAudio ? assembly.audioAssetId ?? null : null,
  ]);
}

export function VideoDirectionPanel({ document, plan, materials, reviewMaterials, disabled, onPlan, onMaterial, onDocument }: {
  document: StudioDocumentRecord; plan: string;
  materials: { assetId: string; title: string }[]; disabled: boolean;
  reviewMaterials: { assetId: string; title: string }[];
  onPlan: (value: string) => void; onMaterial: () => void;
  onDocument: (value: StudioDocumentRecord) => void;
}) {
  const { documentId, revision } = document;
  const root = `/api/v1/studios/v1/video/documents/${encodeURIComponent(documentId)}/direction`;
  const [history, setHistory] = React.useState<History>();
  const [review, setReview] = React.useState<{ count: number; range: SceneEvidence; scene: SceneReviewContext }>();
  const [reviewRefresh, setReviewRefresh] = React.useState(0);
  const [older, setOlder] = React.useState<Revision[]>([]);
  const [cursor, setCursor] = React.useState<string>();
  const [cues, setCues] = React.useState<Cue[]>([]);
  const [layers, setLayers] = React.useState<Layer[]>([]);
  const [ducking, setDucking] = React.useState<Ducking>();
  const [emenda, setEmenda] = React.useState(1);
  const [beforeFrames, setBeforeFrames] = React.useState(45);
  const [afterFrames, setAfterFrames] = React.useState(45);
  const [replaceIndex, setReplaceIndex] = React.useState(0);
  const [mixChoice, setMixChoice] = React.useState<{ revision: string; media: Media }>();
  const [mixReason, setMixReason] = React.useState("");
  const [direction, setDirection] = React.useState("");
  const [phase, setPhase] = React.useState("voice");
  const [prior, setPrior] = React.useState<string>();
  const [analysisAsset, setAnalysisAsset] = React.useState("");
  const [analysis, setAnalysis] = React.useState<{ id: string; report: MaterialAnalysis }>();
  const [wordIndex, setWordIndex] = React.useState(0);
  const [wordText, setWordText] = React.useState("");
  const [program, setProgram] = React.useState<Program>({ runtime: "python", width: 480, height: 854, frames: 60, packages: [], code: "" });
  const [template, setTemplate] = React.useState<BrandCard>({ title: "", subtitle: "", aspect: "9:16", frames: 75, background: "#101221" });
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [comparison, setComparison] = React.useState<{ revision: string; media: Media }[]>([]);
  const lastRequest = React.useRef<{ key: string; body: string } | undefined>(undefined);
  const { assembly, cues: planCues } = readPlan(plan);
  const refresh = React.useCallback(async () => setHistory(await apiFetch<History>(root)), [root]);
  const active = history?.items.some(item => pending.has(item.status));
  const jobIds = history?.items.flatMap(item => (item.result.media || []).map(media => media.assetId)) || [];
  const materialSignature = jobIds.join(",");

  React.useEffect(() => {
    void refresh().catch(cause => setError(cause.message));
  }, [refresh, revision]);
  React.useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => void refresh().catch(cause => setError(cause.message)), 1600);
    return () => window.clearInterval(timer);
  }, [active, refresh]);
  React.useEffect(() => {
    if (materialSignature) onMaterial();
  }, [materialSignature, onMaterial]);

  function editCue(index: number, patch: Partial<Cue>) {
    setCues(rows => rows.map((row, i) => i === index ? {
      ...row, ...(patch.startFrame != null || patch.endFrame != null ? { startMs: undefined, endMs: undefined } : {}), ...patch,
    } : row));
  }
  function editLayer(index: number, patch: Partial<Layer>) {
    setLayers(rows => rows.map((row, i) => i === index ? { ...row, ...patch } : row));
  }
  async function run(operation: string, extra: Record<string, unknown> = {}) {
    setBusy(true);
    setError("");
    const body = JSON.stringify({ expectedRevision: revision, operation, assembly, cues, phase, direction,
      priorRevisionId: prior, ...extra });
    if (lastRequest.current?.body !== body) lastRequest.current = { key: crypto.randomUUID(), body };
    try {
      await apiFetch(root, { method: "POST", body, headers: { "Idempotency-Key": lastRequest.current.key } });
      lastRequest.current = undefined;
      await refresh();
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Falha na revisão.");
      return false;
    }
    finally { setBusy(false); }
  }
  const working = disabled || busy || active;
  const items = [...(history?.items || []), ...older.filter(item => !history?.items.some(recent => recent.id === item.id))]
    .filter(item => item.input?.request);
  async function loadOlder() {
    const before = cursor === "" ? undefined : cursor || history?.next;
    if (!before) return;
    try {
      const batch = await apiFetch<History>(root + "?before=" + encodeURIComponent(before));
      setOlder(rows => [...rows, ...batch.items]);
      setCursor(batch.next || "");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Falha ao carregar o histórico."); }
  }
  const sourceOptions = [...new Map(materials.map(asset => [asset.assetId, asset.title])).entries()];
  const cutWindow = { cutIndex: emenda, beforeFrames, afterFrames };
  const canReduceMusic = layers.some(layer => layer.role === "voice" && layer.assetId)
    && layers.some(layer => layer.role === "music" && layer.assetId);
  const validWindow = Number.isInteger(beforeFrames) && Number.isInteger(afterFrames)
    && beforeFrames >= 1 && beforeFrames <= 90 && afterFrames >= 1 && afterFrames <= 90
    && assembly && emenda < assembly.clips.length;

  return <section className="space-y-4 rounded-lg border border-current/20 p-4" aria-label="Direção audiovisual">
    <h3 className="text-lg font-semibold">Direção audiovisual</h3>
    {document.composition.narrative?.editingMode === "motion" && <VideoTimelineComparisons documentId={documentId} revision={revision} />}
    <VideoSceneCards root={root} document={document} videos={reviewMaterials} disabled={working} onSaved={saved => {
      onDocument(saved);
      if (saved.assets.length !== document.assets.length) onMaterial();
    }}
      reviewRefresh={reviewRefresh}
      onReview={(range, scene) => setReview(previous => ({ count: (previous?.count ?? 0) + 1, range, scene }))} />
    <VideoSequenceReview key={review?.count ?? 0} root={root} videos={reviewMaterials}
      initialRange={review?.range} scene={review?.scene} revision={revision}
      onSaved={() => setReviewRefresh(value => value + 1)} />
    {error && <p role="alert">{error}</p>}
    <div className="flex flex-wrap items-end gap-3">
      <label className="grid gap-1">Material para analisar
        <select value={analysisAsset} onChange={event => setAnalysisAsset(event.target.value)}>
          <option value="">Escolha um vídeo ou áudio</option>
          {Array.from(new Map(materials.map(material => [material.assetId, material.title])).entries()).map(([id, title]) =>
            <option key={id} value={id}>{title}</option>)}
        </select>
      </label>
      <button type="button" disabled={working || !analysisAsset || !history?.analysisAvailable}
        onClick={() => void run("analyze", { analysisAssetId: analysisAsset, assembly: undefined, cues: [], priorRevisionId: undefined })}>
        Analisar material
      </button>
      {history && !history.analysisAvailable && <p role="status">Análise de materiais indisponível neste ambiente.</p>}
    </div>
    <div className="grid max-w-2xl gap-2">
      <label className="grid gap-1">Pedido para o Claude <textarea rows={3} maxLength={4000} value={direction} onChange={e => setDirection(e.target.value)} /></label>
      <label>Etapa <select value={phase} onChange={e => setPhase(e.target.value)}>
        <option value="voice">Voz e leitura</option><option value="cuts">Decupagem</option><option value="sound">Som</option>
        {history?.motionClaudeAvailable && <option value="motion">Motion graphics</option>}
      </select></label>
      {prior && <button type="button" onClick={() => setPrior(undefined)}>Retirar revisão de referência</button>}
      <button type="button" className="justify-self-start rounded-lg bg-blue-600 px-4 py-2 text-white" disabled={working || !history?.claudeAvailable || !direction.trim()} onClick={() => void run("claude")}>Pedir revisão ao Claude</button>
      {history && !history.claudeAvailable && <p>API do Claude indisponível para este espaço.</p>}
      {history?.remainingUsd && <p>Saldo da etapa {money(history.remainingUsd[phase] ?? 0)}</p>}
    </div>
    <details>
      <summary>Voz e leitura</summary>
      <p>Informe o início e o fim na linha do tempo, em quadros a 30 fps.</p>
      {Array.isArray(planCues) && <button type="button" onClick={() => setCues(planCues)}>Carregar marcações do plano</button>}
      {cues.map((cue, index) => <fieldset className="my-2 flex flex-wrap gap-3" key={index}>
        <legend>Marcação {index + 1}</legend>
        <label>Cena <input type="number" min={1} max={100} value={cue.clipIndex + 1} onChange={e => editCue(index, { clipIndex: Number(e.target.value) - 1 })} /></label>
        <label>Tipo <select value={cue.kind} onChange={e => editCue(index, { kind: e.target.value as Cue["kind"] })}><option value="voice">Fala</option><option value="reading">Texto legível</option></select></label>
        <label>Descrição <input maxLength={200} value={cue.label} onChange={e => editCue(index, { label: e.target.value })} /></label>
        <label>Início <input type="number" min={0} value={cue.startFrame} onChange={e => editCue(index, { startFrame: Number(e.target.value) })} /></label>
        <label>Fim <input type="number" min={1} value={cue.endFrame} onChange={e => editCue(index, { endFrame: Number(e.target.value) })} /></label>
        <button type="button" onClick={() => setCues(rows => rows.filter((_, i) => i !== index))}>Remover marcação</button>
      </fieldset>)}
      <button type="button" onClick={() => setCues(rows => [...rows, { clipIndex: 0, kind: "voice", label: "Narração", startFrame: 0, endFrame: 30 }])}>Adicionar intervalo</button>{" "}
      <button type="button" disabled={!assembly || working} onClick={() => void run("timing")}>Verificar e salvar tempos</button>
    </details>
    <details>
      <summary>Prévia de emenda</summary>
      <label>Entre cenas <select value={emenda} onChange={e => setEmenda(Number(e.target.value))}>
        {(assembly?.clips || []).slice(1).map((_: unknown, index: number) => <option key={index} value={index + 1}>{index + 1} e {index + 2}</option>)}
      </select></label>{" "}
      <label>Quadros antes <input type="number" min={1} max={90} value={beforeFrames} onChange={e => setBeforeFrames(Number(e.target.value))} /></label>{" "}
      <label>Quadros depois <input type="number" min={1} max={90} value={afterFrames} onChange={e => setAfterFrames(Number(e.target.value))} /></label>{" "}
      <button type="button" disabled={working || !validWindow} onClick={() => void run("preview", cutWindow)}>Gerar prévia</button>
    </details>
    <details>
      <summary>Voz, trilha, efeitos e ambiente</summary>
      {layers.map((layer, index) => <fieldset className="my-2 flex flex-wrap gap-3" key={index}>
        <legend>Faixa {index + 1}</legend>
        <label>Material <select value={layer.assetId} onChange={e => editLayer(index, { assetId: e.target.value })}>
          <option value="">Selecione o áudio</option>
          {sourceOptions.map(([id, title]) => <option key={id} value={id}>{title}</option>)}
        </select></label>
        <label>Tipo <select value={layer.role} onChange={e => editLayer(index, { role: e.target.value as Layer["role"] })}>
          <option value="voice">Voz</option><option value="music">Trilha</option><option value="effects">Efeito</option><option value="ambience">Ambiente</option>
        </select></label>
        <label>Entrada em quadros <input type="number" min={0} value={layer.offsetFrames} onChange={e => editLayer(index, { offsetFrames: Number(e.target.value) })} /></label>
        <label>Volume em dB <input type="number" min={-60} max={12} step={0.5} value={layer.gainDb} onChange={e => editLayer(index, { gainDb: Number(e.target.value) })} /></label>
        <button type="button" disabled={working || !assembly || !layer.assetId} onClick={() => void run("mix", { layers: [layer] })}>Ouvir faixa isolada</button>
        <button type="button" onClick={() => setLayers(rows => rows.filter((_, i) => i !== index))}>Remover faixa</button>
      </fieldset>)}
      <button type="button" disabled={layers.length >= 16} onClick={() => setLayers(rows => [...rows, { assetId: "", role: "voice", offsetFrames: 0, gainDb: 0 }])}>Adicionar faixa</button>{" "}
      <label><input type="checkbox" checked={!!ducking && canReduceMusic} disabled={!canReduceMusic || working}
        onChange={event => setDucking(event.target.checked ? { thresholdDb: -30, ratio: 5, attackMs: 20, releaseMs: 300 } : undefined)}
      /> Reduzir trilha durante a fala</label>{" "}
      <button type="button" disabled={working || !assembly || !layers.length || layers.some(layer => !layer.assetId)}
        onClick={() => void run("mix", { layers, musicDucking: canReduceMusic ? ducking : undefined })}>Preparar mixagem</button>
    </details>
    <details>
      <summary>Cartela de marca</summary>
      {history && !history.templateAvailable ? <p>Renderizador de cartelas indisponível neste ambiente.</p> :
        <div className="flex flex-wrap gap-3">
          <label>Título da cartela <input maxLength={42} value={template.title} onChange={event => setTemplate({ ...template, title: event.target.value })} /></label>
          <label>Subtítulo <input maxLength={70} value={template.subtitle} onChange={event => setTemplate({ ...template, subtitle: event.target.value })} /></label>
          <label>Proporção da cartela <select value={template.aspect} onChange={event => setTemplate({ ...template, aspect: event.target.value as BrandCard["aspect"] })}>
            <option>9:16</option><option>16:9</option><option>1:1</option>
          </select></label>
          <label>Quadros da cartela <input type="number" min={30} max={180} value={template.frames} onChange={event => setTemplate({ ...template, frames: Number(event.target.value) })} /></label>
          <label>Fundo <input type="color" value={template.background} onChange={event => setTemplate({ ...template, background: event.target.value })} /></label>
          <label>Cor de destaque <input placeholder="Cor da marca" maxLength={7} value={template.accent || ""} onChange={event => setTemplate({ ...template, accent: event.target.value || undefined })} /></label>
          <button type="button" disabled={working || !history?.templateAvailable || !template.title.trim()
            || !Number.isInteger(template.frames) || template.frames < 30 || template.frames > 180
            || (!!template.accent && !/^#[0-9a-f]{6}$/i.test(template.accent))}
          onClick={() => void run("template", { template, assembly: undefined, cues: [] })}>Renderizar cartela</button>
        </div>}
    </details>
    <details>
      <summary>Renderizar cena programática</summary>
      <p>Use Python com Pillow ou JavaScript com Chromium. Exporte PNGs numerados a partir de 000000.png em SCENE_OUTPUT.</p>
      {history && !history.sceneAvailable && <p>Renderizador isolado indisponível neste ambiente.</p>}
      <div className="flex flex-wrap gap-3">
        <label>Runtime <select value={program.runtime} onChange={e => setProgram({ ...program, runtime: e.target.value as Program["runtime"] })}><option value="python">Python</option><option value="node">Node.js</option></select></label>
        {(["width", "height"] as const).map(key => <label key={key}>{key === "width" ? "Largura" : "Altura"} <select value={program[key]} onChange={e => setProgram({ ...program, [key]: Number(e.target.value) })}>
          {[480, 720, 854, 1080, 1920].map(value => <option key={value} value={value}>{value}</option>)}
        </select></label>)}
        <label>Quadros <input type="number" min={1} max={300} value={program.frames} onChange={e => setProgram({ ...program, frames: Number(e.target.value) })} /></label>
        {program.runtime === "node" && ["three", "gsap"].map(name => <label key={name}><input type="checkbox" checked={program.packages.includes(name)} onChange={e => setProgram({ ...program, packages: e.target.checked ? [...program.packages, name] : program.packages.filter(item => item !== name) })} /> {name}</label>)}
      </div>
      <label className="grid gap-1">Código da cena <textarea className="font-mono" rows={6} maxLength={32000} value={program.code} onChange={e => setProgram({ ...program, code: e.target.value })} /></label>
      <button type="button" disabled={working || !history?.sceneAvailable || !program.code.trim()} onClick={() => void run("scene", { program })}>Renderizar e salvar cena</button>
    </details>
    <h4 className="font-semibold">Histórico do projeto</h4>
    {history?.projectCost && <p>Consumo do projeto {money(history.projectCost.costUsd)} · reservado {money(history.projectCost.reservedUsd)}</p>}
    {comparison.length > 0 && <CompareMedia root={root} selections={comparison} />}
    {mixChoice && assembly && <form className="grid max-w-xl gap-2" onSubmit={event => {
      event.preventDefault();
      const selected = { ...assembly, audioAssetId: mixChoice.media.assetId };
      void run("decision", { assembly: selected, priorRevisionId: mixChoice.revision,
        selectedAssetId: mixChoice.media.assetId, direction: mixReason }).then(saved => {
        if (!saved) return;
        onPlan(JSON.stringify({ assembly: selected, cues }, null, 2));
        setMixChoice(undefined);
        setMixReason("");
      });
    }}>
      <label className="grid gap-1">Justificativa da escolha da mixagem <textarea required maxLength={4000} value={mixReason} onChange={e => setMixReason(e.target.value)} /></label>
      <div className="flex gap-3">
        <button type="submit" disabled={working || !mixReason.trim()}>Salvar escolha e aplicar ao plano</button>
        <button type="button" onClick={() => setMixChoice(undefined)}>Cancelar escolha</button>
      </div>
    </form>}
    {items.map(item => {
      const stale = item.stale || (!!assembly && !!item.input.request.assembly
        && assemblyKey(item.input.request.assembly) !== assemblyKey(assembly));
      const samePicture = !!assembly && assemblyKey(item.input.request.assembly, false) === assemblyKey(assembly, false);
      return <details key={item.id} className="border-b border-current/20 pb-2">
        <summary>{labelFor[item.operation]} · {statusFor[item.status] || item.status} · revisão {item.documentRevision} · {new Date(item.createdAt).toLocaleString("pt-BR")}{stale ? " · montagem diferente da atual" : ""}</summary>
        {item.result.error && <p role="alert">{item.result.message || item.result.error}</p>}
        {item.result.analysisRevisionId && <>
          <p>{item.result.cutCount} mudanças de cena · {item.result.wordCount} palavras · {item.result.pauseCount} pausas candidatas</p>
          {item.result.sceneStatus === "unavailable" && <p>Detecção de cenas indisponível nesta análise.</p>}
          {["model_unavailable", "unavailable"].includes(item.result.speechStatus || "") && <p>Transcrição indisponível neste ambiente.</p>}
          <button type="button" onClick={() => void apiFetch<MaterialAnalysis>(`${root}/${item.id}/analysis`)
            .then(report => { setAnalysis({ id: item.id, report }); setWordIndex(0); setWordText(report.words[0]?.text || ""); })
            .catch(cause => setError(cause.message))}>Abrir análise e transcrição</button>
          {analysis?.id === item.id && <div className="space-y-3">
            <button type="button" onClick={() => saveDownload(new Blob([JSON.stringify(analysis.report, null, 2)],
              { type: "application/json" }), "analise-do-material.json")}>Baixar análise</button>
            {!!analysis.report.words.length && <form className="grid max-w-lg gap-2" onSubmit={event => {
              event.preventDefault();
              void run("correct_word", { priorRevisionId: item.id, wordIndex, wordText, assembly: undefined, cues: [] })
                .then(saved => { if (saved) setAnalysis(undefined); });
            }}>
              <label>Palavra no tempo de origem <select value={wordIndex} onChange={event => {
                const index = Number(event.target.value);
                setWordIndex(index); setWordText(analysis.report.words[index].text);
              }}>{analysis.report.words.map((word, index) =>
                <option key={index} value={index}>{sourceSeconds(word.startMs)} · {word.text}</option>)}</select></label>
              <label>Texto corrigido <input value={wordText} maxLength={500} onChange={event => setWordText(event.target.value)} /></label>
              <button type="submit" disabled={working || !wordText.trim()}>Salvar nova revisão</button>
            </form>}
            {analysis.report.cuts.length > 0 && <p>Mudanças de cena · {analysis.report.cuts.map(cut => sourceSeconds(cut.timeMs)).join(", ")}</p>}
            {analysis.report.pauses.length > 0 && <ul>{analysis.report.pauses.map((pause, index) => <li key={pause.startMs}>
              {sourceSeconds(pause.startMs)} a {sourceSeconds(pause.endMs)}
              <PauseAudio path={`${root}/${item.id}/pauses/${index}/preview`} onError={setError} />
            </li>)}</ul>}
          </div>}
        </>}
        {item.result.analysisRead?.map((evidence, index) => <p key={index}>
          Material {evidence.assetId} · trecho consultado de {sourceSeconds(evidence.startMs)} a {sourceSeconds(evidence.endMs)}
        </p>)}
        {item.operation === "claude" && <p>Consumo {money(item.costUsd)}{item.reservedUsd > 0 ? ` · reservado ${money(item.reservedUsd)}` : ""}</p>}
        {item.result.direction && <p className="whitespace-pre-wrap">{item.result.direction}</p>}
        {item.result.musicDucking && <p>Trilha reduzida durante a fala · retorno em {item.result.musicDucking.releaseMs} ms</p>}
        {item.result.template && <p>{item.result.template.title} · {item.result.template.aspect} · {seconds(item.result.template.frames)}</p>}
        {item.result.reason && <p>{item.result.reason}</p>}
        {item.result.startFrame != null && item.result.endFrame != null &&
          <p>Prévia de {seconds(item.result.startFrame)} a {seconds(item.result.endFrame)} na montagem.</p>}
        {item.result.consulted?.length ? <p>Guias consultados: {item.result.consulted.map(card => card.id).join(", ")}</p> : null}
        {item.result.scenes?.map(scene => <div key={scene.clipIndex}>
          <p>Cena {scene.clipIndex + 1} · {seconds(scene.startFrame)} a {seconds(scene.endFrame)}</p>
          {(["voice", "reading"] as const).map(kind => {
            const notes = scene.cues.filter(cue => cue.kind === kind);
            return notes.length ? <ul key={kind}>{notes.map((cue, index) => <li key={index}>
              {cue.label} ({kind === "voice" ? "fala" : "leitura"}) · {measured(cue.durationFrames, cue.durationMs)}
              {(cue.beforeMs ?? cue.beforeFrames) > 0 ? ` · começa ${measured(cue.beforeFrames, cue.beforeMs)} antes` : ""}
              {(cue.afterMs ?? cue.afterFrames) > 0 ? ` · cruza a saída em ${measured(cue.afterFrames, cue.afterMs)}` : ` · ${measured(cue.holdFrames, cue.holdMs)} até a saída`}
            </li>)}</ul> : <p key={kind}>{kind === "voice" ? "Tempo de fala" : "Tempo de leitura"} desconhecido.</p>;
          })}
        </div>)}
        {pending.has(item.status) && <button type="button" disabled={item.status === "cancel_requested"} onClick={() => {
          void apiFetch(`${root}/${item.id}/cancel`, { method: "POST" }).then(refresh).catch(cause => setError(cause.message));
        }}>Cancelar revisão</button>}
        {item.result.proposedPlan != null && <button type="button" onClick={() => {
          onPlan(JSON.stringify(item.result.proposedPlan, null, 2));
          setCues(readPlan(JSON.stringify(item.result.proposedPlan)).cues || []);
        }}>Aplicar plano do Claude ao rascunho</button>}
        {!pending.has(item.status) && <button type="button" aria-pressed={prior === item.id} onClick={() => {
          setPrior(item.id);
          setCues(item.input.request.cues);
          setLayers(item.input.request.layers);
          setDucking(item.input.request.musicDucking || undefined);
          if (item.operation === "claude") setDirection(item.input.request.direction || "");
          if (item.input.request.program) setProgram(item.input.request.program);
          if (item.input.request.template) setTemplate(item.input.request.template);
        }}>Usar como ponto de partida</button>}
        {item.input.request.assembly != null && <button type="button" onClick={() => onPlan(JSON.stringify({
          assembly: item.input.request.assembly, cues: item.input.request.cues,
        }, null, 2))}>Recuperar montagem desta revisão</button>}
        {item.result.media?.map(media => <div className="flex flex-wrap gap-2" key={media.assetId}>
          <span>{media.title}</span>
          <button type="button" onClick={() => setComparison(now => now.some(x => x.media.assetId === media.assetId)
            ? now.filter(x => x.media.assetId !== media.assetId)
            : [...now.filter(x => x.media.kind === media.kind).slice(-1), { revision: item.id, media }])}>Alternar na comparação</button>
          {media.kind === "audio" && samePicture && item.status === "succeeded" && <>
            <button type="button" disabled={working || !validWindow} onClick={() => void run("preview", { ...cutWindow,
              assembly: { ...assembly, audioAssetId: media.assetId }, priorRevisionId: item.id,
            })}>Ouvir na emenda selecionada</button>
            <button type="button" onClick={() => { setMixChoice({ revision: item.id, media }); setMixReason(""); }}>Escolher mixagem</button>
          </>}
          {media.kind === "video" && media.frames && assembly && <>
            <label>Substituir cena <select value={replaceIndex} onChange={e => setReplaceIndex(Number(e.target.value))}>
              {assembly.clips.map((_: unknown, i: number) => <option key={i} value={i}>{i + 1}</option>)}
            </select></label>
            <button type="button" disabled={working || !assembly.clips[replaceIndex] || assembly.clips[replaceIndex].durationFrames > media.frames}
              onClick={() => onPlan(JSON.stringify({
                assembly: { ...assembly, clips: assembly.clips.map((clip: object, i: number) => i === replaceIndex
                  ? { ...clip, assetId: media.assetId, startFrame: 0 } : clip) }, cues,
              }, null, 2))}>Aplicar cena mantendo a duração</button>
          </>}
          {media.kind === "video" && media.frames ? <code>{media.assetId}</code> : null}
        </div>)}
      </details>;
    })}
    {((cursor ?? history?.next) || "") && <button type="button" onClick={() => void loadOlder()}>Carregar revisões anteriores</button>}
  </section>;
}

function PauseAudio({ path, onError }: { path: string; onError: (message: string) => void }) {
  const [url, setUrl] = React.useState("");
  React.useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  if (url) return <audio src={url} controls preload="metadata" />;
  return <button className="ml-2" type="button" onClick={() =>
    void apiFetchBlob(path).then(blob => setUrl(URL.createObjectURL(blob))).catch(cause => onError(cause.message))}>
    Ouvir pausa
  </button>;
}

function CompareMedia({ root, selections }: { root: string; selections: { revision: string; media: Media }[] }) {
  const [choice, setChoice] = React.useState(0);
  const [source, setSource] = React.useState("");
  const [error, setError] = React.useState("");
  const player = React.useRef<HTMLMediaElement | null>(null);
  const playhead = React.useRef(0);
  const playing = React.useRef(false);
  const selected = selections[choice] || selections[0];
  const path = `${root}/${selected.revision}/${selected.media.assetId}/content`;
  React.useEffect(() => {
    let url = "";
    const controller = new AbortController();
    setSource("");
    setError("");
    void apiFetchBlob(path, controller.signal).then(blob => {
      if (!controller.signal.aborted) { url = URL.createObjectURL(blob); setSource(url); }
    }).catch(() => { if (!controller.signal.aborted) setError("Não foi possível abrir a mídia."); });
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url); };
  }, [path]);
  const props = {
    controls: true,
    src: source,
    onLoadedMetadata: (event: React.SyntheticEvent<HTMLMediaElement>) => {
      const media = event.currentTarget;
      media.currentTime = Math.min(playhead.current, media.duration || 0);
      if (playing.current) void media.play().catch(() => {});
    },
  };
  return <div className="space-y-2">
    {selections.map((item, index) => <button className="mr-3" type="button" key={item.media.assetId} aria-pressed={item === selected} onClick={() => {
      playhead.current = player.current?.currentTime || 0;
      playing.current = player.current?.paused === false;
      setChoice(index);
    }}>{index === 0 ? "A" : "B"} · {item.media.title}</button>)}
    {error && <p role="alert">{error}</p>}
    {source && (selected.media.kind === "audio"
      ? <audio {...props} ref={node => { player.current = node; }} />
      : <video className="max-h-72" {...props} ref={node => { player.current = node; }} />)}
  </div>;
}
