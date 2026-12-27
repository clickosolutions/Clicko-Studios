import assert from 'node:assert/strict';
import test from 'node:test';
import { creationContentUrl, creationEditorUrl, type StudioCreation } from './studioLibrary';

const sample: StudioCreation = {
  id: 'asset-123', title: 'Ideias em movimento', kind: 'video', source: 'export', createdAt: '', folderId: null,
  documentId: 'project-123', editor: 'motion', revision: 2, jobId: null, review: null,
};

test('a preview uses the file while editing opens the original project', () => {
  assert.equal(creationEditorUrl(sample), '/studios/video/motion?document=project-123');
  assert.equal(creationEditorUrl({ ...sample, documentId: null }), undefined);
  assert.match(creationContentUrl(sample, { workspaceId: 'space', clientId: 'a&b' }), /asset-123\/content\?workspaceId=space&clientId=a%26b$/);
});

test('routes generated candidates to review and approved clips to the editor', () => {
  const generated = { ...sample, editor: 'video', source: 'generated', jobId: 'job-123' } as const;
  assert.equal(creationEditorUrl({ ...generated, review: 'pending' }), '/studios/video/create?document=project-123&job=job-123');
  assert.equal(creationEditorUrl({ ...generated, review: 'passed' }), '/studios/video/edit?document=project-123&asset=asset-123');
  assert.equal(creationEditorUrl({ ...generated, kind: 'image', editor: 'image' }), '/studios/image/generate?document=project-123&job=job-123');
});

test('private outputs link only to the existing project review', () => {
  assert.equal(creationEditorUrl({ ...sample, privateReview: true, projectId: 'project id' }), '/studios/video/create?project=project+id');
  assert.equal(creationEditorUrl({ ...sample, privateReview: true, projectId: null }), undefined);
});
