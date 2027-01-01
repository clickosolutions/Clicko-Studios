import test from 'node:test';
import assert from 'node:assert/strict';
import { connectionAnswer } from './connectionAnswer';
import type { KlicSource } from '../../src/klic/contracts';

const question = 'Quantas contas de redes sociais estão conectadas neste ambiente?';
const source: KlicSource = {domain:'connections', provenance:'service', status:'available',
  records:Array.from({length:16}, (_, i) => ({workspaceId:'ws', platform:'instagram', socialAccountId:String(i), connected:i !== 0}))};

test('counts authorized active accounts and distinct providers before prompt sampling', () => {
  assert.match(connectionAnswer(question, [source], false)!, /15 contas conectadas/);
  assert.match(connectionAnswer('Quantas redes tenho conectadas?', [source], true)!, /1 rede social conectada para o cliente/);
  assert.equal(connectionAnswer('Quantas contas conectadas no Instagram?', [source], false), undefined);
});

test('empty, inaccessible, browser-only and unavailable inventories are distinct', () => {
  assert.match(connectionAnswer(question, [{...source,status:'empty',records:[]}], false)!, /Nenhuma/);
  assert.match(connectionAnswer(question, [{...source,status:'denied'}], false)!, /permissão/);
  assert.match(connectionAnswer(question, [{...source,status:'unavailable'}], false)!, /Não consegui/);
  assert.match(connectionAnswer(question, [{...source,provenance:'browser-local'}], false)!, /Não consegui/);
});
