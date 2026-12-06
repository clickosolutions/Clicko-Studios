import type { OperationalProject, OperationalTask } from '../src/operations/contracts';

/** Declared synthetic load fixture: never presented as customer work or model output. */
export function volumeFixture(projectCount = 800, taskCount = 10000, workspaceId = 'ws-1') {
  const date = '2026-12-01T12:00:00.000Z';
  const projects: OperationalProject[] = Array.from({ length: projectCount }, (_, index) => ({
    id: `qa05-project-${index}`, workspaceId, clientId: null, name: `QA05 fixture — Projeto ${index}`,
    description: 'Dados sintéticos declarados para teste de volume.', status: 'active', dueDate: null,
    revision: 1, createdBy: 'fixture-owner', createdAt: date, updatedAt: date,
  }));
  const statuses = ['todo', 'in_progress', 'review', 'done'] as const;
  const tasks: OperationalTask[] = Array.from({ length: taskCount }, (_, index) => ({
    id: `qa05-task-${index}`, workspaceId, projectId: projects[index % projectCount].id, clientId: null,
    title: `QA05 fixture — Tarefa ${index}`, description: index % 2 ? 'Revisar criação' : 'Conferir entrega',
    status: statuses[index % 4], priority: 'normal', assigneeId: null, dueDate: null,
    links: [], comments: [], revision: 1, createdAt: date, updatedAt: date,
  }));
  return { projects, tasks };
}
