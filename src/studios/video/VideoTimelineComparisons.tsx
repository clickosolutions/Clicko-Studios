import React from "react";
import { apiFetch, apiFetchBlob } from "../../api";
import {
  clampComparisonFrame, comparisonPending, comparisonSides, frameFromPreview, previewSeconds,
  type ComparisonSide, type TimelineComparison,
} from "./timelineComparison";

type Media = { id: string; url?: string; startedAt: number; error?: boolean };
const jobStatus: Record<string, string> = {
  queued: "Na fila", running: "Renderizando", cancel_requested: "Cancelando", cancelled: "Cancelada",
  failed: "Falhou", dead_letter: "Falhou", succeeded: "Pronta",
};
const button = "rounded-md border border-current/25 px-3 py-1.5 disabled:opacity-50";

function usePreviewMedia(id?: string): Media | undefined {
  const [media, setMedia] = React.useState<Media>();
  React.useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    let url: string | undefined;
    const startedAt = performance.now();
    void apiFetchBlob(`/api/v1/assets/${encodeURIComponent(id)}/content`, controller.signal).then(blob => {
      if (controller.signal.aborted) return;
      url = URL.createObjectURL(blob);
      setMedia({ id, url, startedAt });
    }).catch(() => {
      if (!controller.signal.aborted) setMedia({ id, startedAt, error: true });
    });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [id]);
  return media?.id === id ? media : undefined;
}

export function VideoTimelineComparisons({ documentId, revision }: { documentId: string; revision: number }) {
  const root = `/api/v1/studios/v1/video/documents/${encodeURIComponent(documentId)}/timeline`;
  const [open, setOpen] = React.useState(false);
  const [refresh, setRefresh] = React.useState(0);
  const [items, setItems] = React.useState<TimelineComparison[]>();
  const [selected, setSelected] = React.useState("");
  const [error, setError] = React.useState("");

  React.useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    let timer: number | undefined;
    async function load() {
      try {
        const data = await apiFetch<{ items: TimelineComparison[] }>(root + "/comparisons", { signal: controller.signal });
        if (controller.signal.aborted) return;
        setItems(data.items);
        setError("");
        if (data.items.some(comparisonPending)) timer = window.setTimeout(() => void load(), 1500);
      } catch {
        if (!controller.signal.aborted) setError("Não foi possível consultar as comparações deste projeto.");
      }
    }
    void load();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [open, root, revision, refresh]);

  const comparison = items?.find(item => item.comparisonId === selected) ?? items?.[0];
  return <details className="space-y-3 rounded-lg border border-current/20 p-3"
    onToggle={event => setOpen(event.currentTarget.open)}>
    <summary className="cursor-pointer font-medium">Comparação A/B da montagem</summary>
    {open && <>
      <div className="flex flex-wrap items-end gap-2">
        {comparison && <label className="grid gap-1">Comparação
          <select value={comparison.comparisonId} onChange={event => setSelected(event.target.value)}>
            {items?.map(item => <option key={item.comparisonId} value={item.comparisonId}>
              Revisão {item.expectedRevision} · Quadros {item.startFrame}–{item.endFrame - 1} · {item.comparisonId.slice(0, 8)}
            </option>)}
          </select>
        </label>}
        <button type="button" className={button} onClick={() => setRefresh(value => value + 1)}>Atualizar comparações</button>
      </div>
      {error ? <p role="alert">{error}</p> : !items ? <p role="status">Carregando comparações…</p>
        : !comparison && <p>As alternativas pedidas pelo MCP aparecem aqui.</p>}
      {comparison && <>
        {comparison.expectedRevision !== revision && <p>Esta comparação usa a revisão {comparison.expectedRevision}. A timeline está na revisão {revision}.</p>}
        <ComparisonPlayback key={comparison.comparisonId} comparison={comparison} root={root} />
      </>}
    </>}
  </details>;
}

function ComparisonPlayback({ comparison, root }: { comparison: TimelineComparison; root: string }) {
  const mediaA = usePreviewMedia(comparison.sides.A?.result?.assetId);
  const mediaB = usePreviewMedia(comparison.sides.B?.result?.assetId);
  const voiceA = usePreviewMedia(comparison.sides.A?.result?.voiceAssetId);
  const voiceB = usePreviewMedia(comparison.sides.B?.result?.voiceAssetId);
  const media = { A: mediaA, B: mediaB };
  const voice = { A: voiceA, B: voiceB };
  const video = React.useRef<Partial<Record<ComparisonSide, HTMLVideoElement>>>({});
  const audio = React.useRef<Partial<Record<ComparisonSide, HTMLAudioElement>>>({});
  const activeSide = React.useRef<ComparisonSide>("A");
  const audioMode = React.useRef<"mix" | "voice">("mix");
  const switchStarted = React.useRef<{ side: ComparisonSide; start: number } | undefined>(undefined);
  const firstFrames = React.useRef(new Set<string>());
  const [side, setSide] = React.useState<ComparisonSide>("A");
  const [audioSelection, setAudioSelection] = React.useState<"mix" | "voice">("mix");
  const [frame, setFrame] = React.useState(comparison.startFrame);
  const [ready, setReady] = React.useState<Partial<Record<ComparisonSide, string>>>({});
  const [error, setError] = React.useState("");
  const [playing, setPlaying] = React.useState(false);
  const [loop, setLoop] = React.useState(true);
  const playable = (choice: ComparisonSide) => Boolean(media[choice]?.url && ready[choice] === media[choice]?.url);
  const alignAudio = (choice: ComparisonSide, precisely = false) => {
    const track = audio.current[choice];
    const player = video.current[choice];
    if (!player) return;
    const isolate = activeSide.current === choice && audioMode.current === "voice" && Boolean(track?.currentSrc);
    player.muted = isolate;
    if (!track) return;
    if (!isolate) {
      track.pause();
      return;
    }
    if (track.readyState >= 1 && (precisely || Math.abs(track.currentTime - player.currentTime) > 0.07)) {
      track.currentTime = player.currentTime;
    }
    if (player.paused) track.pause();
    else if (track.paused) void track.play().catch(() => {
      if (activeSide.current === choice && audioMode.current === "voice" && !player.paused) {
        setError("Não foi possível tocar o diálogo isolado.");
      }
    });
  };

  function showFrame(choice: ComparisonSide, next: number) {
    setFrame(next);
    const player = video.current[choice];
    const { numerator, denominator } = comparison.frameRate;
    // Seek inside the target frame, avoiding a decoder landing on the preceding boundary.
    if (player) player.currentTime = previewSeconds(comparison, next) + denominator / (2 * numerator);
    alignAudio(choice, true);
  }

  function onFrame(choice: ComparisonSide, mediaTime: number) {
    if (activeSide.current !== choice || video.current[choice]?.seeking) return;
    setFrame(frameFromPreview(comparison, mediaTime));
    const timing = (kind: string, start: number) => window.dispatchEvent(new CustomEvent("clicko:timeline-playback", {
      detail: { comparisonId: comparison.comparisonId, side: choice, kind, milliseconds: performance.now() - start },
    }));
    const source = media[choice];
    if (source?.url && !firstFrames.current.has(source.url)) {
      firstFrames.current.add(source.url);
      timing("firstFrame", source.startedAt);
    }
    if (switchStarted.current?.side === choice) {
      timing("switchReady", switchStarted.current.start);
      switchStarted.current = undefined;
    }
  }

  const frameReader = React.useRef(onFrame);
  frameReader.current = onFrame;
  const activeUrl = media[side]?.url;
  React.useEffect(() => {
    const player = video.current[side];
    if (!player?.requestVideoFrameCallback || !activeUrl) return;
    let callback = 0;
    const next: VideoFrameRequestCallback = (_now, metadata) => {
      frameReader.current(side, metadata.mediaTime);
      callback = player.requestVideoFrameCallback(next);
    };
    callback = player.requestVideoFrameCallback(next);
    return () => player.cancelVideoFrameCallback(callback);
  }, [side, activeUrl]);

  const setAudio = (value: "mix" | "voice") => {
    setError("");
    setAudioSelection(value);
    audioMode.current = value;
    alignAudio(activeSide.current, true);
  };

  function play(choice: ComparisonSide) {
    const player = video.current[choice];
    if (player) void player.play().then(() => alignAudio(choice, true)).catch(cause => {
      if (activeSide.current === choice && cause?.name !== "AbortError") setError("Não foi possível iniciar a prévia.");
    });
  }

  function choose(choice: ComparisonSide) {
    const current = activeSide.current;
    if (choice === current || !playable(choice)) return;
    const old = video.current[current];
    const resume = Boolean(old && !old.paused);
    const position = old && old.readyState >= 2 ? frameFromPreview(comparison, old.currentTime) : frame;
    activeSide.current = choice;
    audio.current[current]?.pause();
    old?.pause();
    setPlaying(false);
    setSide(choice);
    if (!voice[choice]?.url) setAudio("mix");
    switchStarted.current = { side: choice, start: performance.now() };
    showFrame(choice, position);
    if (resume) play(choice);
  }

  function step(amount: number) {
    if (!playable(side)) return;
    video.current[side]?.pause();
    showFrame(side, clampComparisonFrame(comparison, frame + amount));
  }

  function togglePlayback() {
    const player = video.current[side];
    if (!player || !playable(side)) return;
    if (!player.paused) player.pause();
    else {
      setError("");
      play(side);
    }
  }

  const current = comparison.sides[side];
  const hasVoice = Boolean(voice[side]?.url);
  const waveform = current?.result?.waveform?.filter(Number.isFinite);
  return <div className="grid gap-3">
    <div className="flex flex-wrap gap-2" aria-label="Alternativas">
      {comparisonSides.map(choice => {
        const status = comparison.sides[choice]?.status;
        const state = media[choice]?.error ? "Arquivo indisponível" : status === "succeeded" && !playable(choice)
          ? "Carregando" : status ? jobStatus[status] ?? status : "Sem prévia";
        return <button key={choice} type="button" className={button} disabled={!playable(choice)}
          aria-pressed={side === choice} onClick={() => choose(choice)}>{choice} · {state}</button>;
      })}
    </div>
    {comparisonSides.map(choice => {
      const source = media[choice];
      return <React.Fragment key={choice}>
        {source?.url && <video ref={element => { video.current[choice] = element ?? undefined; }} src={source.url}
          className={side === choice ? "max-h-[60vh] w-full rounded bg-black" : "hidden"}
          aria-label={`Prévia ${choice}`} preload="auto" playsInline loop={loop}
          muted={side !== choice || (audioSelection === "voice" && hasVoice)}
          onLoadedData={event => {
            setReady(previous => ({ ...previous, [choice]: source.url }));
            if (!event.currentTarget.requestVideoFrameCallback) onFrame(choice, event.currentTarget.currentTime);
          }}
          onSeeked={event => {
            alignAudio(choice, true);
            if (!event.currentTarget.requestVideoFrameCallback) onFrame(choice, event.currentTarget.currentTime);
          }}
          onTimeUpdate={event => {
            if (!event.currentTarget.requestVideoFrameCallback && !event.currentTarget.seeking) onFrame(choice, event.currentTarget.currentTime);
            if (!event.currentTarget.seeking) alignAudio(choice);
          }}
          onPlay={() => { if (activeSide.current === choice) setPlaying(true); }}
          onPause={() => { if (activeSide.current === choice) setPlaying(false); audio.current[choice]?.pause(); }}
          onEnded={() => { if (activeSide.current === choice) setPlaying(false); audio.current[choice]?.pause(); }}
          onError={() => {
            setReady(previous => ({ ...previous, [choice]: undefined }));
            if (activeSide.current === choice) setError(`Não foi possível reproduzir a alternativa ${choice}.`);
          }} />}
        {voice[choice]?.url && <audio ref={element => { audio.current[choice] = element ?? undefined; }} src={voice[choice].url}
          preload="auto" onLoadedMetadata={() => alignAudio(choice, true)} />}
      </React.Fragment>;
    })}
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className={button} disabled={!playable(side)} onClick={togglePlayback}>{playing ? "Pausar" : "Reproduzir"}</button>
      <button type="button" className={button} disabled={!playable(side) || frame <= comparison.startFrame} onClick={() => step(-1)}>Quadro anterior</button>
      <button type="button" className={button} disabled={!playable(side) || frame >= comparison.endFrame - 1} onClick={() => step(1)}>Próximo quadro</button>
      <label className="inline-flex items-center gap-2"><input type="checkbox" checked={loop} onChange={event => setLoop(event.target.checked)} /> Repetir emenda</label>
      {hasVoice && <label className="inline-flex items-center gap-2">Escuta
        <select value={audioSelection} onChange={event => setAudio(event.target.value === "voice" ? "voice" : "mix")}>
          <option value="mix">Mixagem</option><option value="voice">Diálogo isolado</option>
        </select>
      </label>}
    </div>
    <label className="grid gap-1">
      Quadro na montagem <output>{frame}</output>
      <input type="range" min={comparison.startFrame} max={comparison.endFrame - 1} step={1} value={frame}
        disabled={!playable(side)} onChange={event => showFrame(side, Number(event.target.value))} />
    </label>
    {Boolean(waveform?.length) && <div className="flex h-9 items-center gap-px" role="img" aria-label={`Forma de onda da alternativa ${side}`}>
      {waveform?.map((peak, index) => <span key={index} className="flex-1 bg-current/60"
        style={{ height: `${Math.max(2, Math.min(1, 10 ** (peak / 20)) * 100)}%` }} />)}
    </div>}
    {Boolean(current?.result?.warnings?.length) && <p>Esta alternativa tem avisos de sincronismo ou de mídia no relatório do MCP.</p>}
    {current?.status === "succeeded" && playable(side) && <ComparisonNote root={root} comparison={comparison}
      jobId={current.jobId} side={side} frame={frame} />}
    {error && <p role="alert">{error}</p>}
  </div>;
}

function ComparisonNote({ root, comparison, jobId, frame, side }: {
  root: string;
  comparison: TimelineComparison;
  jobId: string;
  side: ComparisonSide;
  frame: number;
}) {
  const [note, setNote] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [status, setStatus] = React.useState("");
  const request = React.useRef<{ body: string; key: string } | undefined>(undefined);
  async function save() {
    const text = note.trim();
    if (!text || busy) return;
    const body = JSON.stringify({ revision: comparison.expectedRevision, renderJobId: jobId,
      startFrame: frame, endFrame: frame + 1, reviewer: "Revisão no Estúdio", topic: "", change: text, proof: "" });
    if (request.current?.body !== body) request.current = { body, key: crypto.randomUUID() };
    setBusy(true);
    setStatus("");
    try {
      await apiFetch(root + "/report", { method: "POST", body, headers: { "Idempotency-Key": request.current.key } });
      setStatus(`Observação salva na alternativa ${side}, quadro ${frame}.`);
      setNote("");
      request.current = undefined;
    } catch {
      setStatus("Não foi possível salvar a observação.");
    } finally {
      setBusy(false);
    }
  }

  return <details className="grid gap-2">
    <summary className="cursor-pointer">Anotar no quadro atual</summary>
    <label className="grid gap-1">Observação na alternativa {side}
      <textarea rows={2} value={note} maxLength={2000} onChange={event => setNote(event.target.value)} disabled={busy} />
    </label>
    <button type="button" className={button} disabled={busy || !note.trim()} onClick={() => void save()}>Salvar observação</button>
    {status && <p role="status">{status}</p>}
  </details>;
}
