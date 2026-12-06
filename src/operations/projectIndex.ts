import type { OperationalProject, OperationalTask, TaskStatus } from './contracts';

/** Per-view index, never a global/user-shared cache. API authorization stays mandatory. */
export function buildProjectIndex(workspaceId: string, projects: readonly OperationalProject[], tasks: readonly OperationalTask[]) {
  const scopedProjects = projects.filter(project => project.workspaceId === workspaceId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const projectById = new Map(scopedProjects.map(project => [project.id, project]));
  const taskById = new Map<string, OperationalTask>();
  const tasksByProject = new Map<string, OperationalTask[]>();
  const openTaskCounts = new Map<string, number>();
  for (const task of tasks) {
    const project = projectById.get(task.projectId);
    if (task.workspaceId !== workspaceId || !project || project.clientId !== task.clientId) continue;
    taskById.set(task.id, task);
    const rows = tasksByProject.get(task.projectId);
    if (rows) rows.push(task); else tasksByProject.set(task.projectId, [task]);
    if (task.status !== 'done') openTaskCounts.set(task.projectId, (openTaskCounts.get(task.projectId) || 0) + 1);
  }
  return { projects: scopedProjects, projectById, taskById, tasksByProject, openTaskCounts };
}

export function selectProjectTasks(index: ReturnType<typeof buildProjectIndex>, projectId: string | undefined, owner: string, query: string) {
  const needle = query.toLocaleLowerCase('pt-BR');
  return (projectId ? index.tasksByProject.get(projectId) || [] : [])
    .filter(task => (owner === 'all' || task.assigneeId === owner)
      && (!needle || `${task.title} ${task.description}`.toLocaleLowerCase('pt-BR').includes(needle)));
}

export function groupTasks(tasks: readonly OperationalTask[]) {
  const result: Record<TaskStatus, OperationalTask[]> = { todo: [], in_progress: [], review: [], done: [] };
  for (const task of tasks) result[task.status].push(task);
  return result;
}
