import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { EnvironmentDataNotice, isReservedSampleWorkspace } from './EnvironmentDataNotice';

test('reserved example data is labelled without classifying new personal accounts or real payments as samples', () => {
  assert.equal(isReservedSampleWorkspace('ws-1'), true);
  assert.equal(isReservedSampleWorkspace('ws-personal-real-account'), false);
  assert.match(renderToStaticMarkup(<EnvironmentDataNotice workspaceId="ws-1" />), /demonstração/);
  assert.match(renderToStaticMarkup(<EnvironmentDataNotice workspaceId="ws-personal" billing />), /não representam uma cobrança confirmada/);
  assert.equal(renderToStaticMarkup(<EnvironmentDataNotice workspaceId="ws-personal-real-account" />), '');
  assert.equal(renderToStaticMarkup(<EnvironmentDataNotice workspaceId="ws-personal" billing providerConfirmed />), '');
});
