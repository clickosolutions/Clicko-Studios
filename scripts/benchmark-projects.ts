import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { volumeFixture } from './qa05-volume';

const fixture = volumeFixture();
// Exact previous view algorithm retained for a comparable, scoped microbenchmark.
function previous() {
  const projects = fixture.projects.filter(row => row.status !== 'archived').sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return projects.map(row => [row.id, fixture.tasks.filter(task => task.projectId === row.id && task.status !== 'done').length]);
}
function measure(operation: () => unknown) {
  for (let i = 0; i < 5; i++) operation();
  const values = Array.from({ length: 25 }, () => { const start = performance.now(); operation(); return performance.now() - start; }).sort((a, b) => a - b);
  return { samples: values.length, p50Ms: values[12], p95Ms: values[23] };
}
const before = measure(previous);
let after: unknown;
if (existsSync('src/operations/projectIndex.ts')) {
  const { buildProjectIndex } = await import('../src/operations/projectIndex');
  const next = () => { const index = buildProjectIndex('ws-1', fixture.projects, fixture.tasks); return index.projects.map(project => [project.id, index.openTaskCounts.get(project.id) || 0]); };
  assert.deepEqual(next(), previous());
  after = measure(next);
}
console.log(JSON.stringify({ fixture: 'declared-synthetic', scope: 'project overview computation only, not end-to-end latency or production SLA',
  node: process.version, projects: fixture.projects.length, tasks: fixture.tasks.length, before, after,
  rssMiB: process.memoryUsage().rss / 1024 ** 2 }, null, 2));
