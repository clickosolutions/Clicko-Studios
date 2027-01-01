import React from 'react';
import { localApi, type AgentTask } from '../local/localApi';
import type { CraftDocument } from '../craft/craftApi';
import { apiFetchBlob } from '../../api';

type Props = {
  workspaceId: string;
  current?: CraftDocument;
  locked: boolean;
  dirty: boolean;
  open: (id: string, plan?: AgentTask) => Promise<void>;
};

const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;

export function KlicImageReview(props: Props) {
  const query = new URLSearchParams(window.location.search);
  const id = query.get('document');
  const task = query.get('task');
  if (!id || !uuid.test(id)) return null;
  return <Review key={id + task} {...props} id={id} taskId={task} />;
}

function Review({ id, taskId, current, workspaceId, locked, dirty, open }: Props & {id: string; taskId: string | null}) {
  const attempted = React.useRef(false);
  const [task, setTask] = React.useState<AgentTask>();
  const [preview, setPreview] = React.useState<string>();
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const active = current?.documentId === id && current.workspaceId === workspaceId;
  const revision = active ? current.revision : undefined;

  React.useEffect(() => {
    if (attempted.current || locked) return;
    attempted.current = true;
    if (!dirty) void open(id);
  }, [locked, dirty, open, id]);

  React.useEffect(() => {
    if (!revision) return;
    const abort = new AbortController();
    const { signal } = abort;
    let url: string | undefined;
    setTask(undefined);
    setPreview(undefined);
    setError('');
    if (taskId && uuid.test(taskId)) {
      void localApi.task(id, taskId, signal).then(value => {
        if (!signal.aborted && value.documentId === id && value.id === taskId) setTask(value);
      }).catch(() => { if (!signal.aborted) setError('Não foi possível recuperar o plano da KLIC.'); });
    }
    void localApi.preview(id, signal).then(blob => {
      if (!signal.aborted) {
        url = URL.createObjectURL(blob);
        setPreview(url);
      }
    }).catch(() => { if (!signal.aborted) setError('Prévia indisponível. Reabra o projeto.'); });
    return () => { abort.abort(); if (url) URL.revokeObjectURL(url); };
  }, [id, taskId, revision]);

  if (!active) return <div className="is-feedback">
    <span>Projeto da KLIC</span>
    <button disabled={locked} onClick={() => void open(id)}>Abrir projeto</button>
  </div>;

  const canApply = task?.status === 'succeeded' && !task.appliedRevision &&
    task.documentRevision === revision && Boolean(task.result?.commands?.length);
  async function execute(operation: () => Promise<void>) {
    setBusy(true);
    setError('');
    try { await operation(); }
    catch { setError('Operação não confirmada. Reabra o projeto para conferir a versão salva.'); }
    finally { setBusy(false); }
  }

  return <section aria-label="Projeto da KLIC" className="is-controls mb-4">
    <strong>{current.title} · Versão {revision}</strong>
    {task?.instruction && <p className="break-words">{task.instruction}</p>}
    {task?.result?.rationale && <p>{task.result.rationale}</p>}
    {task?.appliedRevision ? <p>Plano aplicado na versão {task.appliedRevision}.</p>
      : task && task.documentRevision !== revision ? <p>Este plano pertence a uma versão anterior.</p>
      : task && !canApply ? <p>Nenhuma alteração disponível para aplicar.</p> : null}
    {preview && current.composition.pages[0]?.layers.length > 0 &&
      <img src={preview} alt="Composição salva" className="max-h-72 max-w-full mx-auto" />}
    {error && <p role="alert">{error}</p>}
    {dirty && <p>Salve o briefing antes de continuar.</p>}
    <div className="flex flex-wrap gap-2">
      {canApply && <button className="is-primary" disabled={dirty || locked || busy}
        onClick={() => void open(id, task)}>Aplicar plano da KLIC</button>}
      {current.composition.pages[0]?.layers.length > 0 &&
        <button disabled={dirty || locked || busy} onClick={() => void execute(async () => {
          const result = await localApi.exportImage(id, current.revision, 'klic-image:' + id + ':' + current.revision);
          const blob = await apiFetchBlob(result.downloadUrl);
          const link = document.createElement('a');
          link.href = URL.createObjectURL(blob);
          link.download = current.title + '.png';
          link.click();
          window.setTimeout(() => URL.revokeObjectURL(link.href), 30000);
        })}>Exportar PNG</button>}
      <button disabled={busy || locked} onClick={() => void open(id)}>Reabrir projeto</button>
    </div>
  </section>;
}
