import React from "react";
import {
  Plus,
  ListTodo,
  LayoutGrid,
  List,
  RefreshCw,
  ArrowUpRight,
  Sparkles,
} from "lucide-react";
import { useGovernance } from "../../context/GovernanceContext";
import { useOperations } from "../../context/OperationsContext";
import { hasPermission } from "../../security/accessControl";
import { useOperationData } from "../../operations/api";
import {
  taskStatuses,
  taskStatusLabels,
  priorities,
  priorityLabels,
  type OperationalProject,
  type OperationalTask,
  type OperationLink,
  type TaskStatus,
} from "../../operations/contracts";
import type { NavigationTab } from "../../types";
import { klicPageScope, useKlicPageDetails } from "../../klic/pageContext";
import { OperationDialog } from "./OperationDialog";
import { useLibraryReferences } from '../../operations/useLibraryReferences';
import { buildProjectIndex, selectProjectTasks, groupTasks } from '../../operations/projectIndex';
import { pageWindow } from '../../utils/pagination';
import { ListPagination } from '../ListPagination';
import '../ListPagination.css';
import "./operations.css";

type ViewData = {
  projects: OperationalProject[];
  tasks: OperationalTask[];
  clients: Array<{ id: string; name: string }>;
  members: Array<{ id: string; name: string }>;
  storage: string;
};
export function ProjectsView({
  onNavigate,
}: {
  onNavigate: (tab: NavigationTab) => void;
}) {
  const { activeAccount, currentUser } = useGovernance();
  return (
    <ProjectWorkspace
      key={`${activeAccount.workspaceId}:${currentUser?.id}`}
      workspaceId={activeAccount.workspaceId}
      onNavigate={onNavigate}
    />
  );
}
function ProjectWorkspace({
  workspaceId,
  onNavigate,
}: {
  workspaceId: string;
  onNavigate: (tab: NavigationTab) => void;
}) {
  const api = useOperationData<ViewData>(workspaceId, "/projects");
  const { currentUser, approvals } = useGovernance();
  const { posts, assets } = useOperations();
  const [selected, setSelected] = React.useState("");
  const [projectDialog, setProjectDialog] = React.useState<
    "new" | OperationalProject
  >();
  const [taskDialog, setTaskDialog] = React.useState<"new" | string>();
  const [query, setQuery] = React.useState("");
  const [client, setClient] = React.useState("all");
  const [owner, setOwner] = React.useState("all");
  const [layout, setLayout] = React.useState<"kanban" | "list">("kanban");
  const [showArchived, setShowArchived] = React.useState(false);
  const [projectPage, setProjectPage] = React.useState(1);
  const [taskPage, setTaskPage] = React.useState(1);
  const deferredQuery = React.useDeferredValue(query);
  const editable = hasPermission(currentUser, "content.edit");
  const canCreate = hasPermission(currentUser, "content.create");
  const index = React.useMemo(() => buildProjectIndex(workspaceId, api.data?.projects || [], api.data?.tasks || []),
    [workspaceId, api.data?.projects, api.data?.tasks]);
  const clientNames = React.useMemo(() => new Map(api.data?.clients.map(row => [row.id, row.name])), [api.data?.clients]);
  const memberNames = React.useMemo(() => new Map(api.data?.members.map(row => [row.id, row.name])), [api.data?.members]);
  const projects = React.useMemo(() => index.projects
    .filter(
      (row) =>
        (showArchived || row.status !== "archived") &&
        (client === "all" || row.clientId === client),
    ), [index, showArchived, client]);
  const project = projects.find((row) => row.id === selected) || projects[0];
  const tasks = React.useMemo(() => selectProjectTasks(index, project?.id, owner, deferredQuery), [index, project?.id, owner, deferredQuery]);
  const projectWindow = pageWindow(projects, projectPage, 25);
  const taskWindow = pageWindow(tasks, taskPage, 50);
  const allGroups = React.useMemo(() => groupTasks(tasks), [tasks]);
  const visibleGroups = groupTasks(taskWindow.items);
  const currentTask = taskDialog ? index.taskById.get(taskDialog) : undefined;
  const nativeLibrary = useLibraryReferences(workspaceId, project?.clientId, Boolean(taskDialog));
  const resources: OperationLink[] = !taskDialog ? [] : [
    ...nativeLibrary.links,
    ...assets
      .filter(
        (row) =>
          row.workspaceId === workspaceId &&
          (row.clientId || null) === (project?.clientId || null),
      )
      .map((row) => ({
        kind: "library" as const,
        id: row.id,
        label: row.title,
      })),
    ...posts
      .filter(
        (row) =>
          row.workspaceId === workspaceId &&
          (row.clientId || null) === (project?.clientId || null),
      )
      .map((row) => ({
        kind: "calendar" as const,
        id: row.id,
        label: row.title,
      })),
    ...approvals
      .filter(
        (row) =>
          row.workspaceId === workspaceId &&
          (row.clientId || null) === (project?.clientId || null),
      )
      .map((row) => ({
        kind: "approvals" as const,
        id: row.id,
        label: row.title,
      })),
  ];
  useKlicPageDetails("projects", klicPageScope(workspaceId, project?.clientId), {
    view: "Projetos e Tarefas",
    selected: project ? { kind: "projeto", id: project.id } : undefined,
    filters: { cliente: client, responsável: owner },
  });
  const setStatus = async (task: OperationalTask, status: TaskStatus) => {
    if (editable && task.status !== status)
      await api.mutate(
        `/tasks/${task.id}`,
        { expectedRevision: task.revision, status },
        "PATCH",
      );
  };
  return (
    <div className="op-root">
      <header className="op-header">
        <div>
          <span className="op-eyebrow">Operação corporativa</span>
          <h1>Projetos e Tarefas</h1>
          <p>
            Da direção à entrega. Responsáveis, prazos e contexto no mesmo
            lugar.
          </p>
        </div>
        <div className="op-actions">
          <button
            className="op-button"
            disabled={api.loading || api.busy}
            onClick={() => void api.refresh()}
            aria-label="Atualizar projetos"
          >
            <RefreshCw size={15} />
          </button>
          {hasPermission(currentUser, "content.create") && (
            <button
              className="op-button op-primary"
              onClick={() => setProjectDialog("new")}
            >
              <Plus size={15} />
              Novo projeto
            </button>
          )}
        </div>
      </header>
      {api.error && (
        <p role="alert" className="op-feedback">
          {api.error}
          <button onClick={() => void api.refresh()}>Atualizar dados</button>
        </p>
      )}
      <div className="op-toolbar">
        <div className="op-filters">
          <label>
            Cliente
            <select value={client} onChange={(e) => { setClient(e.target.value); setProjectPage(1); setSelected(''); setTaskPage(1); }}>
              <option value="all">Todos os clientes</option>
              {api.data?.clients.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Projetos arquivados
            <select
              value={String(showArchived)}
              onChange={(e) => { setShowArchived(e.target.value === "true"); setProjectPage(1); }}
            >
              <option value="false">Ocultar arquivados</option>
              <option value="true">Incluir arquivados</option>
            </select>
          </label>
        </div>
        <span className="op-muted">
          {api.data?.storage === "postgres"
            ? "Persistência no banco"
            : "Persistência no servidor local"}{" "}
          · sem projetos de demonstração
        </span>
      </div>
      {api.loading && !api.data ? (
        <p role="status">Carregando projetos…</p>
      ) : !projects.length ? (
        <section className="op-empty">
          <ListTodo size={27} />
          <h2>Uma entrega começa com um projeto.</h2>
          <p>
            Organize o trabalho por cliente e acompanhe as tarefas sem misturar
            arquivos de criação com gestão operacional.
          </p>
        </section>
      ) : (
        <div className="op-columns">
          <aside className="op-project-sidebar" aria-label="Projetos">
            <div className="op-stack op-project-list">
            {projectWindow.items.map((row) => (
              <button
                key={row.id}
                className="op-choice"
                aria-pressed={project?.id === row.id}
                onClick={() => { setSelected(row.id); setTaskPage(1); }}
              >
                <strong>{row.name}</strong>
                <small>
                  {(row.clientId && clientNames.get(row.clientId)) || "Workspace"}{" "}
                  ·{" "}
                  {row.status === "active"
                    ? "Em andamento"
                    : row.status === "completed"
                      ? "Concluído"
                      : "Arquivado"}
                </small>
                <small>
                  {index.openTaskCounts.get(row.id) || 0}{" "}
                  tarefas abertas
                  {row.dueDate &&
                    ` · ${row.dueDate.split("-").reverse().join("/")}`}
                </small>
              </button>
            ))}
            </div>
            <ListPagination label="projetos" {...projectWindow} disabled={api.busy} onPage={page => {
              setProjectPage(page); setSelected(projects[(page - 1) * 25]?.id || ''); setTaskPage(1);
            }}/>
          </aside>
          <section className="op-panel">
            <div className="op-header">
              <div>
                <h2>{project.name}</h2>
                <p>
                  {project.description ||
                    "Adicione uma descrição para orientar a equipe."}
                </p>
              </div>
              <div className="op-actions">
                {editable && (
                  <button
                    className="op-button"
                    onClick={() => setProjectDialog(project)}
                  >
                    Editar projeto
                  </button>
                )}
                {canCreate && project.status === "active" && (
                  <button
                    className="op-button op-primary"
                    onClick={() => setTaskDialog("new")}
                  >
                    <Plus size={14} />
                    Nova tarefa
                  </button>
                )}
              </div>
            </div>
            <div className="op-toolbar">
              <div className="op-filters">
                <input
                  aria-label="Pesquisar tarefas"
                  placeholder="Pesquisar tarefas…"
                  value={query}
                  onChange={(e) => { setQuery(e.target.value); setTaskPage(1); }}
                />
                <label>
                  Responsável
                  <select
                    value={owner}
                    onChange={(e) => { setOwner(e.target.value); setTaskPage(1); }}
                  >
                    <option value="all">Todos</option>
                    {api.data?.members.map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="op-actions">
                <button
                  className="op-button"
                  aria-label="Visualização Kanban"
                  aria-pressed={layout === "kanban"}
                  onClick={() => setLayout("kanban")}
                >
                  <LayoutGrid size={15} />
                </button>
                <button
                  className="op-button"
                  aria-label="Visualização em lista"
                  aria-pressed={layout === "list"}
                  onClick={() => setLayout("list")}
                >
                  <List size={15} />
                </button>
              </div>
            </div>
            <p className="op-muted">
              Arraste uma tarefa entre colunas ou altere sua etapa no detalhe.
              As alterações são salvas no servidor.
            </p>
            {layout === "kanban" ? (
              <div className="op-kanban" aria-label="Quadro Kanban" aria-busy={query !== deferredQuery}>
                {taskStatuses.map((status) => (
                  <section
                    className="op-lane"
                    key={status}
                    aria-label={taskStatusLabels[status]}
                    onDragOver={(e) => {
                      if (editable && !api.busy) e.preventDefault();
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      const id = e.dataTransfer.getData(
                        "application/x-clicko-task",
                      );
                      const task = tasks.find((row) => row.id === id);
                      if (task && !api.busy) void setStatus(task, status);
                    }}
                  >
                    <h3>
                      {taskStatusLabels[status]}
                      <span>
                        {allGroups[status].length}
                      </span>
                    </h3>
                    {visibleGroups[status]
                      .map((task) => (
                        <TaskCard
                          key={task.id}
                          task={task}
                          name={
                            task.assigneeId ? memberNames.get(task.assigneeId) : undefined
                          }
                          editable={editable && !api.busy}
                          open={() => setTaskDialog(task.id)}
                        />
                      ))}
                  </section>
                ))}
              </div>
            ) : (
              <div className="op-list" aria-busy={query !== deferredQuery}>
                {taskWindow.items.map((task) => (
                  <TaskCard
                    key={task.id}
                    task={task}
                    name={
                      task.assigneeId ? memberNames.get(task.assigneeId) : undefined
                    }
                    editable={editable && !api.busy}
                    open={() => setTaskDialog(task.id)}
                  />
                ))}
              </div>
            )}
            {!tasks.length && <p className="op-muted" role="status">{query || owner !== 'all'
              ? 'Nenhuma tarefa corresponde aos filtros. Tente outra busca ou responsável.'
              : 'Este projeto ainda não tem tarefas. Use Nova tarefa para começar.'}</p>}
            <ListPagination label="tarefas" {...taskWindow} onPage={setTaskPage} disabled={api.busy || query !== deferredQuery}/>
            {taskWindow.pages > 1 && <p className="op-muted">Os totais por etapa incluem todas as tarefas encontradas, não apenas esta página.</p>}
            <div className="op-link-list" aria-label="Contexto da operação">
              {(
                [
                  "workspace",
                  "calendar",
                  "approvals",
                  "team",
                  "automations",
                ] as NavigationTab[]
              ).map((tab) => (
                <ContextLink key={tab} tab={tab} onNavigate={onNavigate} />
              ))}
              <button
                className="op-button op-klic"
                onClick={() => onNavigate("ai-chat")}
              >
                <Sparkles size={14} />
                Consultar KLIC
              </button>
            </div>
          </section>
        </div>
      )}
      {projectDialog && (
        <ProjectForm
          key={projectDialog === "new" ? "new" : projectDialog.id}
          project={projectDialog === "new" ? undefined : projectDialog}
          clients={api.data?.clients || []}
          busy={api.busy}
          error={api.error}
          close={() => setProjectDialog(undefined)}
          save={async (value) => {
            const ok = await api.mutate(
              projectDialog === "new"
                ? "/projects"
                : `/projects/${projectDialog.id}`,
              value,
              projectDialog === "new" ? "POST" : "PATCH",
            );
            if (ok) {
              setProjectDialog(undefined);
              if (projectDialog === "new") setSelected("");
            }
          }}
        />
      )}
      {taskDialog && project && (
        <TaskForm
          key={
            currentTask ? `${currentTask.id}:${currentTask.revision}` : "new"
          }
          task={currentTask}
          members={api.data?.members || []}
          resources={resources}
          resourceNotice={nativeLibrary.notice}
          editable={currentTask ? editable : canCreate}
          busy={api.busy}
          error={api.error}
          close={() => setTaskDialog(undefined)}
          onNavigate={onNavigate}
          save={async (value) => {
            const ok = await api.mutate(
              currentTask
                ? `/tasks/${currentTask.id}`
                : `/projects/${project.id}/tasks`,
              value,
              currentTask ? "PATCH" : "POST",
            );
            if (ok) setTaskDialog(undefined);
          }}
        />
      )}
    </div>
  );
}
function ContextLink({
  tab,
  onNavigate,
}: {
  tab: NavigationTab;
  onNavigate: (tab: NavigationTab) => void;
}) {
  const { canAccess } = useGovernance();
  return canAccess(tab) ? (
    <button className="op-button" onClick={() => onNavigate(tab)}>
      {
        {
          workspace: "Cliente",
          calendar: "Calendário",
          approvals: "Aprovações",
          team: "Equipe",
          automations: "Automações",
        }[tab]
      }
      <ArrowUpRight size={12} />
    </button>
  ) : null;
}
function TaskCard({
  task,
  name,
  editable,
  open,
}: {
  task: OperationalTask;
  name?: string;
  editable: boolean;
  open: () => void;
}) {
  return (
    <button
      className="op-task"
      draggable={editable}
      onDragStart={(e) =>
        e.dataTransfer.setData("application/x-clicko-task", task.id)
      }
      onClick={open}
    >
      <span className="op-tag" data-priority={task.priority}>
        {priorityLabels[task.priority]}
      </span>
      <strong className="block">{task.title}</strong>
      <small>
        {name || "Sem responsável"}
        {task.dueDate && ` · ${task.dueDate.split("-").reverse().join("/")}`}
      </small>
      <small>
        {taskStatusLabels[task.status]}
        {task.comments.length ? ` · ${task.comments.length} comentários` : ""}
        {task.links.length ? ` · ${task.links.length} vínculos` : ""}
      </small>
    </button>
  );
}
function ProjectForm({
  project,
  clients,
  busy,
  error,
  save,
  close,
}: {
  project?: OperationalProject;
  clients: ViewData["clients"];
  busy: boolean;
  error: string;
  save: (value: unknown) => void;
  close: () => void;
}) {
  const [name, setName] = React.useState(project?.name || "");
  const [description, setDescription] = React.useState(
    project?.description || "",
  );
  const [clientId, setClient] = React.useState(project?.clientId || "");
  const [dueDate, setDate] = React.useState(project?.dueDate || "");
  const [status, setStatus] = React.useState(project?.status || "active");
  return (
    <OperationDialog
      title={project ? "Editar projeto" : "Novo projeto"}
      busy={busy}
      error={error}
      onClose={close}
    >
      <form
        className="op-form"
        onSubmit={(e) => {
          e.preventDefault();
          save({
            name,
            description,
            dueDate: dueDate || null,
            ...(project
              ? { expectedRevision: project.revision, status }
              : { clientId: clientId || null }),
          });
        }}
      >
        <label>
          Nome
          <input
            required
            maxLength={160}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label>
          Descrição
          <textarea
            maxLength={4000}
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </label>
        <div className="op-form-row">
          <label>
            Cliente
            <select
              disabled={!!project}
              value={clientId}
              onChange={(e) => setClient(e.target.value)}
            >
              <option value="">Sem cliente · workspace</option>
              {clients.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Prazo
            <input
              type="date"
              value={dueDate}
              onChange={(e) => setDate(e.target.value)}
            />
          </label>
        </div>
        {project && (
          <label>
            Status
            <select
              value={status}
              onChange={(e) =>
                setStatus(e.target.value as OperationalProject["status"])
              }
            >
              <option value="active">Em andamento</option>
              <option value="completed">Concluído</option>
              <option value="archived">Arquivado</option>
            </select>
          </label>
        )}
        <button
          className="op-button op-primary"
          disabled={busy || !name.trim()}
        >
          {busy ? "Salvando…" : "Salvar projeto"}
        </button>
      </form>
    </OperationDialog>
  );
}
function TaskForm({
  task,
  members,
  resources,
  resourceNotice,
  editable,
  busy,
  error,
  save,
  close,
  onNavigate,
}: {
  task?: OperationalTask;
  members: ViewData["members"];
  resources: OperationLink[];
  resourceNotice: string;
  editable: boolean;
  busy: boolean;
  error: string;
  save: (value: unknown) => void;
  close: () => void;
  onNavigate: (tab: NavigationTab) => void;
}) {
  const [title, setTitle] = React.useState(task?.title || "");
  const [description, setDescription] = React.useState(task?.description || "");
  const [status, setStatus] = React.useState<TaskStatus>(
    task?.status || "todo",
  );
  const [priority, setPriority] = React.useState(task?.priority || "normal");
  const [assigneeId, setAssignee] = React.useState(task?.assigneeId || "");
  const [dueDate, setDate] = React.useState(task?.dueDate || "");
  const [comment, setComment] = React.useState("");
  const [links, setLinks] = React.useState(task?.links || []);
  return (
    <OperationDialog
      title={task ? "Detalhes da tarefa" : "Nova tarefa"}
      busy={busy}
      error={error}
      onClose={close}
    >
      <form
        className="op-form"
        onSubmit={(e) => {
          e.preventDefault();
          save({
            title,
            description,
            status,
            priority,
            assigneeId: assigneeId || null,
            dueDate: dueDate || null,
            ...(task
              ? {
                  expectedRevision: task.revision,
                  links,
                  ...(comment.trim() ? { comment } : {}),
                }
              : {}),
          });
        }}
      >
        <fieldset disabled={!editable || busy} className="op-form">
          <label>
            Título
            <input
              required
              maxLength={180}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          <label>
            Descrição
            <textarea
              maxLength={8000}
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
          <div className="op-form-row">
            <label>
              Responsável
              <select
                value={assigneeId}
                onChange={(e) => setAssignee(e.target.value)}
              >
                <option value="">Sem responsável</option>
                {members.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Prazo
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDate(e.target.value)}
              />
            </label>
            <label>
              Prioridade
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as typeof priority)}
              >
                {priorities.map((key) => (
                  <option key={key} value={key}>
                    {priorityLabels[key]}
                  </option>
                ))}
              </select>
            </label>
            {task && (
              <label>
                Etapa
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as TaskStatus)}
                >
                  {taskStatuses.map((key) => (
                    <option key={key} value={key}>
                      {taskStatusLabels[key]}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          {task && (
            <>
              <p className="op-muted">{resourceNotice}</p>
              <label>
                Anexos e conteúdos vinculados
                <select
                  value=""
                  onChange={(e) => {
                    const item = resources.find(
                      (row) => `${row.kind}:${row.id}` === e.target.value,
                    );
                    if (
                      item &&
                      !links.some(
                        (row) => row.kind === item.kind && row.id === item.id,
                      )
                    )
                      setLinks([...links, item].slice(0, 20));
                  }}
                >
                  <option value="">Selecionar recurso do contexto atual</option>
                  {resources.map((row) => (
                    <option
                      key={`${row.kind}:${row.id}`}
                      value={`${row.kind}:${row.id}`}
                    >
                      {row.kind === "library"
                        ? "Arquivo"
                        : row.kind === "calendar"
                          ? "Calendário"
                          : "Aprovação"}{" "}
                      · {row.label}
                    </option>
                  ))}
                </select>
              </label>
              <p className="op-muted">
                Arquivos permanecem na Biblioteca, sem duplicar armazenamento.
                Envie novos arquivos lá e vincule-os à tarefa.
              </p>
              <div className="op-link-list">
                {links.map((link, index) => (
                  <span className="op-tag" key={`${link.kind}:${link.id}`}>
                    <button type="button" onClick={() => onNavigate(link.kind)}>
                      {link.label}
                    </button>
                    <button
                      type="button"
                      aria-label={`Desvincular ${link.label}`}
                      onClick={() =>
                        setLinks(links.filter((_, i) => i !== index))
                      }
                    >
                      {" "}
                      ×
                    </button>
                  </span>
                ))}
              </div>
              <label>
                Adicionar comentário
                <textarea
                  maxLength={4000}
                  rows={2}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                />
              </label>
            </>
          )}
          {editable && (
            <button className="op-button op-primary" disabled={!title.trim()}>
              {busy ? "Salvando…" : "Salvar tarefa"}
            </button>
          )}
        </fieldset>
      </form>
      {task && (
        <section className="op-comments">
          <h3>Comentários</h3>
          {task.comments.length ? (
            task.comments.map((row) => (
              <article key={row.id}>
                <small>
                  {row.authorName} ·{" "}
                  {new Date(row.createdAt).toLocaleString("pt-BR")}
                </small>
                <p>{row.body}</p>
              </article>
            ))
          ) : (
            <p className="op-muted">Nenhum comentário registrado.</p>
          )}
        </section>
      )}
    </OperationDialog>
  );
}
