import React from "react";
import { useGovernance } from "../../context/GovernanceContext";
import { useOperationData } from "../../operations/api";
import {
  runtimeTriggers,
  type RuntimeDefinition,
  type RuntimeRun,
  type RuntimeNotification,
} from "../../automations/runtimeContracts";
import type { Flow } from "../../automations/automationModel";
import "./operations.css";
type Data = {
  definitions: RuntimeDefinition[];
  runs: RuntimeRun[];
  notifications: RuntimeNotification[];
  workerEnabled: boolean;
  storage: string;
};
const statusLabels: Record<RuntimeRun["status"], string> = {
  pending: "Pendente",
  waiting: "Aguardando",
  retrying: "Nova tentativa agendada",
  completed: "Concluída",
  blocked: "Bloqueada",
  failed: "Falhou",
  cancelled: "Cancelada",
};
const triggerLabels: Record<RuntimeDefinition["trigger"], string> = {
  manual: "Início manual",
  "project.created": "Projeto criado",
  "project.updated": "Projeto atualizado",
  "task.created": "Tarefa criada",
  "task.updated": "Tarefa atualizada",
  "approval.approved": "Conteúdo aprovado (não publicado)",
};
export function AutomationRuntimePanel({
  flows,
  workspaceId,
}: {
  flows: Flow[];
  workspaceId: string;
}) {
  const { currentUser } = useGovernance();
  return (
    <RuntimePanel
      key={`${workspaceId}:${currentUser?.id}`}
      flows={flows}
      workspaceId={workspaceId}
      userId={currentUser?.id || ""}
    />
  );
}
function RuntimePanel({
  flows,
  workspaceId,
  userId,
}: {
  flows: Flow[];
  workspaceId: string;
  userId: string;
}) {
  const api = useOperationData<Data>(workspaceId, "/automations");
  const [flowId, setFlowId] = React.useState(""),
    [title, setTitle] = React.useState("Aviso interno da operação"),
    [message, setMessage] = React.useState(
      "Revise os próximos passos na Clicko.",
    ),
    [condition, setCondition] = React.useState("");
  const [trigger, setTrigger] =
    React.useState<RuntimeDefinition["trigger"]>("manual");
  const keys = React.useRef<Record<string, string>>({});
  React.useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void api.refresh();
    }, 10000);
    return () => clearInterval(timer);
  }, [api.refresh]);
  async function activate(event: React.FormEvent) {
    event.preventDefault();
    const id = crypto.randomUUID(),
      source = flows.find((row) => row.id === flowId);
    const flow: Flow = source || {
      id,
      title,
      trigger,
      isActive: false,
      executionsCount: 0,
      updatedAt: new Date().toISOString(),
      nodes: [
        {
          id: id + "-start",
          type: "trigger",
          label: "Iniciar",
          details: trigger,
        },
        { id: id + "-notice", type: "notify", label: title, details: message },
      ],
    };
    await api.mutate("/automations", {
      flow,
      trigger,
      recipientId: userId,
      clientId: source?.clientId || null,
      conditionStatus: condition || null,
      active: true,
    });
  }
  return (
    <details className="op-root op-panel" style={{ marginTop: 24 }}>
      <summary>Execução operacional · servidor e histórico real</summary>
      <p className="op-muted">
        Somente condições de status, esperas e avisos internos são executados.
        IA, Studios, publicação, agendamento e mensagens externas não possuem
        handlers. Rascunhos antigos não são ativados automaticamente.
      </p>
      <p className="op-muted">
        {api.data?.workerEnabled
          ? "Worker interno ativo."
          : "Worker periódico desativado: use Processar pendências internas."}{" "}
        Armazenamento: {api.data?.storage || "verificando"}.
      </p>
      {api.error && (
        <p role="alert" className="op-feedback">
          {api.error}
        </p>
      )}
      <form className="op-form" onSubmit={(event) => void activate(event)}>
        <label>
          Origem do fluxo
          <select
            value={flowId}
            onChange={(event) => setFlowId(event.target.value)}
          >
            <option value="">Novo aviso interno para mim</option>
            {flows.map((flow) => (
              <option key={flow.id} value={flow.id}>
                {flow.title}
              </option>
            ))}
          </select>
        </label>
        <label>
          Evento estruturado
          <select
            value={trigger}
            onChange={(event) =>
              setTrigger(event.target.value as typeof trigger)
            }
          >
            {runtimeTriggers.map((value) => (
              <option key={value} value={value}>
                {triggerLabels[value]}
              </option>
            ))}
          </select>
        </label>
        {!flowId && (
          <>
            <label>
              Nome do aviso
              <input
                required
                maxLength={100}
                value={title}
                onChange={(event) => setTitle(event.target.value)}
              />
            </label>
            <label>
              Mensagem interna
              <textarea
                required
                maxLength={2000}
                value={message}
                onChange={(event) => setMessage(event.target.value)}
              />
            </label>
          </>
        )}
        {flowId && (
          <label>
            Status exigido por condição
            <select
              value={condition}
              onChange={(event) => setCondition(event.target.value)}
            >
              <option value="">Sem condição</option>
              {[
                "todo",
                "in_progress",
                "review",
                "done",
                "active",
                "completed",
                "archived",
                "approved",
              ].map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
          </label>
        )}
        <p className="op-muted">
          A ativação salva uma versão no backend. A licença operacional do
          cliente e os acessos são revalidados no servidor. Descrições livres
          não se tornam comandos.
        </p>
        <button
          className="op-button op-primary"
          disabled={api.busy || api.loading}
        >
          Ativar somente etapas internas
        </button>
      </form>
      <button
        className="op-button"
        disabled={api.busy}
        onClick={() => void api.mutate("/automations/process", {})}
      >
        Processar pendências internas
      </button>
      {api.data?.definitions.map((def) => (
        <article className="op-panel" key={def.id}>
          <h3>{def.flow.title}</h3>
          <p>
            {triggerLabels[def.trigger]} · versão {def.revision} ·{" "}
            {def.active ? "Ativa no servidor" : "Pausada no servidor"}
          </p>
          <button
            className="op-button"
            disabled={api.busy}
            onClick={() =>
              void api.mutate("/automations", {
                ...def,
                expectedRevision: def.revision,
                active: !def.active,
              })
            }
          >
            {def.active ? "Pausar rotina" : "Reativar rotina"}
          </button>
          {def.active && def.trigger === "manual" && (
            <button
              className="op-button"
              disabled={api.busy}
              onClick={async () => {
                const key = (keys.current[def.id] ||= crypto.randomUUID());
                if (
                  await api.mutate(`/automations/${def.id}/run`, {
                    requestKey: key,
                  })
                )
                  delete keys.current[def.id];
              }}
            >
              Iniciar execução interna
            </button>
          )}
        </article>
      ))}
      <h3>Execuções persistidas</h3>
      {!api.data?.runs.length && (
        <p>
          Nenhuma execução registrada. Configuração não conta como execução.
        </p>
      )}
      {api.data?.runs.map((run) => (
        <details key={run.id}>
          <summary>
            {run.snapshot.flow.title} · {statusLabels[run.status]} · etapa {run.step}
          </summary>
          <p>
            {["pending", "waiting", "retrying"].includes(run.status)
              ? `Próxima verificação: ${new Date(run.dueAt).toLocaleString("pt-BR")}`
              : `Atualizada: ${new Date(run.updatedAt).toLocaleString("pt-BR")}`} · tentativas nesta etapa: {run.attempts}
          </p>
          {run.history.map((entry, index) => (
            <p key={index}>
              {entry.at} · {entry.status} · {entry.code}
            </p>
          ))}
          {["failed", "blocked"].includes(run.status) && (
            <button
              className="op-button"
              disabled={api.busy}
              onClick={() =>
                void api.mutate(`/automations/runs/${run.id}/retry`, {
                  expectedUpdatedAt: run.updatedAt,
                })
              }
            >
              Solicitar nova tentativa interna
            </button>
          )}
        </details>
      ))}
      <h3>Avisos recebidos</h3>
      {api.data?.notifications.map((notice) => (
        <article className="op-panel" key={notice.id}>
          <strong>{notice.title}</strong>
          <p>{notice.body}</p>
          <small>{new Date(notice.createdAt).toLocaleString("pt-BR")}</small>
        </article>
      ))}
    </details>
  );
}
