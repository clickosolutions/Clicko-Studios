import test from 'node:test';
import assert from 'node:assert/strict';
import { volumeFixture } from '../../scripts/qa05-volume';
import { buildProjectIndex, selectProjectTasks, groupTasks } from './projectIndex';

test('the indexed overview preserves the prior counts and never mutates input arrays', () => {
  const data = volumeFixture(30, 400);
  Object.freeze(data.projects); Object.freeze(data.tasks);
  const index = buildProjectIndex('ws-1', data.projects, data.tasks);
  for (const project of data.projects) assert.equal(index.openTaskCounts.get(project.id) || 0,
    data.tasks.filter(task => task.projectId === project.id && task.status !== 'done').length);
});
test('task search keeps owner, project and Portuguese case matching semantics', () => {
  const data = volumeFixture(3, 24);
  data.tasks[0] = { ...data.tasks[0], title: 'Revisão do anúncio', assigneeId: 'owner-a' };
  const index = buildProjectIndex('ws-1', data.projects, data.tasks);
  assert.deepEqual(selectProjectTasks(index, data.projects[0].id, 'owner-a', 'REVISÃO'), [data.tasks[0]]);
  assert.equal(selectProjectTasks(index, data.projects[0].id, 'owner-b', 'REVISÃO').length, 0);
  assert.equal(selectProjectTasks(index, undefined, 'all', '').length, 0);
  const tasks = selectProjectTasks(index, data.projects[0].id, 'all', '');
  assert.equal(Object.values(groupTasks(tasks)).flat().length, tasks.length);
});
test('foreign scopes, orphan IDs and inconsistent client attribution cannot affect counts or selection', () => {
  const data = volumeFixture(2, 4);
  const foreign = { ...data.projects[0], id: 'foreign', workspaceId: 'other' };
  const tasks = [...data.tasks, { ...data.tasks[0], id: 'foreign-task', workspaceId: 'other' },
    { ...data.tasks[0], id: 'orphan', projectId: 'absent' }, { ...data.tasks[0], id: 'client-mismatch', clientId: 'foreign-client' }];
  const index = buildProjectIndex('ws-1', [...data.projects, foreign], tasks);
  assert.equal(index.projects.length, 2); assert.equal(index.taskById.size, 4);
  assert.equal(index.projectById.has('foreign'), false);
});
