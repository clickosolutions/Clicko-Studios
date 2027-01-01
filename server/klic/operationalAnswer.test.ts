import test from 'node:test';
import assert from 'node:assert/strict';
import { operationalAnswer } from './operationalAnswer';
import { domainsFor } from './context';
import type { KlicSource } from '../../src/klic/contracts';

const question = 'Quantos seguidores eu tenho no Instagram?';
const metric = {workspaceId:'test', platform:'instagram', metric:'followers', current:0, dataStatus:'available',
  accountName:'Conta de teste', updatedAt:'2026-12-31T12:00:00Z'};
const analytics: KlicSource = {domain:'analytics', status:'available', provenance:'service', records:[metric,
  {...metric,platform:'youtube',current:1234}]};

test('followers query selects Analytics, preserves zero, platform and measurement date', () => {
  assert.ok(domainsFor(question, 'ai-chat').includes('analytics'));
  const result = operationalAnswer(question, [analytics], true)!;
  assert.match(result, /0 seguidores/);
  assert.match(result, /31\/12\/2026/);
  assert.doesNotMatch(result, /YouTube/);
  assert.match(operationalAnswer('Quantos inscritos tenho no YouTube?', [analytics], false)!, /1\.234 inscritos/);
});

test('missing, denied, untrusted and unavailable measurements never produce a total', () => {
  assert.match(operationalAnswer(question, [{...analytics,status:'denied'}], false)!, /permissão/);
  assert.match(operationalAnswer(question, [{...analytics,provenance:'browser-local'}], false)!, /Não consegui/);
  assert.match(operationalAnswer(question, [{...analytics,status:'unavailable'}], false)!, /Não consegui/);
  assert.match(operationalAnswer(question, [{...analytics,records:[{...metric,current:null}]}], false)!, /Não encontrei/);
});

test('profile totals cannot rank individual posts', () => {
  assert.match(operationalAnswer('Qual conteúdo apresentou melhor desempenho?', [analytics], false)!, /por publicação/);
});

test('calendar reports only confirmed future sends, ordered and scoped, never a local draft', () => {
  const job = {workspaceId:'test', status:'scheduled', scheduledAt:'2027-01-02T15:00:00Z', title:'Segundo', publicationId:'b'};
  const calendar: KlicSource = {domain:'calendar',provenance:'mixed',status:'available',records:[
    job, {...job,title:'Primeiro',publicationId:'a',scheduledAt:'2027-01-01T15:00:00Z'},
    {...job,title:'Local',publicationId:undefined}, {...job,title:'Cancelado',status:'cancelled'},
    {...job,title:'Entregue',status:'published'}, {...job,title:'Atrasado',scheduledAt:'2026-12-01T15:00:00Z'}]};
  const result = operationalAnswer('Quais publicações estão agendadas?', [calendar], true, Date.parse('2027-01-01'))!;
  assert.match(result, /2 envios/);
  assert.match(result, /Primeiro.*\n.*Segundo/);
  assert.match(result, /vencidos/);
  assert.doesNotMatch(result, /Local|Cancelado|Entregue|Atrasado/);
});
