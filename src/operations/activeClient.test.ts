import test from 'node:test';
import assert from 'node:assert/strict';
import { selectedOperationClient } from './activeClient';

test('an unselected workspace never inherits the first strategic/demo client', () => {
  const clients = [{ id: 'draft-client', workspaceId: 'ws-a' }];
  assert.equal(selectedOperationClient(clients, 'ws-a'), undefined);
  assert.equal(selectedOperationClient(clients, 'ws-a', 'missing'), undefined);
});

test('explicit selections preserve attribution but cannot cross workspace boundaries', () => {
  const clients = [{ id: 'client-a', workspaceId: 'ws-a' }, { id: 'client-b', workspaceId: 'ws-b' }];
  assert.equal(selectedOperationClient(clients, 'ws-a', 'client-a'), clients[0]);
  assert.equal(selectedOperationClient(clients, 'ws-a', 'client-b'), undefined);
});
