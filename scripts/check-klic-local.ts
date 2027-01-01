import express from 'express';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createGovernanceRouter } from '../server/governance';
import { createKlicRuntime } from '../server/klic/router';
import { ConversationStore } from '../server/klic/conversations';
import { KlicMemory } from '../server/klic/store';
import { localChat } from '../server/klic/localChat';
import { createKlicVoiceRouter } from '../server/voice/router';
import { localVoiceEnabled, stopLocalVoice } from '../server/voice/local';
import { createIntegrationsRouter } from '../server/integrations';
import { SocialIntegrationRepository } from '../server/integrations/repository';
import { emptyCapabilities } from '../server/integrations/types';

assert.equal(process.env.NODE_ENV, 'test');
const provider = localChat();
assert.ok(provider);
const folder = mkdtempSync(join(tmpdir(), 'clicko-local-chat-'));
const app = express();
app.use(express.json({limit:'8mb'}));
app.use('/api/klic/voice',createKlicVoiceRouter());
app.use('/governance', createGovernanceRouter({dataFile:null}));
const repository = new SocialIntegrationRepository(null);
app.use('/api/integrations', createIntegrationsRouter({repository}));
app.use('/api/klic', createKlicRuntime({ memory:new KlicMemory(null), conversations:new ConversationStore(folder),
  conversationProvider:provider }).router);
const server = app.listen(0, '127.0.0.1');
try {
  await new Promise(resolve => server.once('listening', resolve));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const port = address.port;
  const scope = {workspaceId:'ws-1', userId:'usr-master', clientId:null};
  const post = (route:string, body:object) => fetch('http://127.0.0.1:' + address.port + '/api/klic/conversations/' + route,{
    method:'POST', headers:{'content-type':'application/json','x-user-id':scope.userId,'x-workspace-id':scope.workspaceId},
    body: JSON.stringify({...body,workspaceId:scope.workspaceId,source:'ai-chat'}),signal:AbortSignal.timeout(95000),
  });
  const {id} = await (await post('create',{})).json();
  assert.ok(id);
  const word = 'LUA' + Math.floor(Math.random()*900+100);
  async function ask(message:string) {
    const response = await post('send',{conversationId:id,requestId:randomUUID(),message});
    const events = (await response.text()).trim().split('\n').map(line => JSON.parse(line));
    const reply = events.filter(event => event.type === 'delta').map(event => event.data).join('');
    assert.equal(events.at(-1).type, 'done');
    assert.equal(new ConversationStore(folder).read(scope,id).messages.at(-1)?.content, reply);
    return reply;
  }
  for (const message of ['O código da campanha é ' + word + '. Responda apenas com o código.', 'Qual é o código da campanha? Responda só com o código.']) {
    assert.ok((await ask(message)).includes(word), 'O modelo não recuperou o código da campanha');
    console.log('Resposta transmitida, conferida e recuperada do disco.');
  }
  const owner = {ownerType:'workspace' as const,ownerId:scope.workspaceId};
  const account = repository.upsert({...owner,provider:'instagram',providerAccountId:'pilot',displayName:'Piloto',
    accessTokenEncrypted:'test-only',scopes:[],status:'connected',capabilities:emptyCapabilities(),providerMetadata:{}});
  const question = 'Quantos seguidores tenho no Instagram?';
  assert.match(await ask(question), /Não encontrei/);
  repository.upsertAnalyticsSnapshot(owner, {connectionId:account.id,provider:'instagram',from:'2026-12-01',to:'2026-12-31',
    metrics:{followers:4321},updatedAt:'2026-12-31T12:00:00Z'});
  assert.match(await ask(question), /4\.321 seguidores/);
  if (localVoiceEnabled()) {
    async function synthesize(voice:string,text:string) {
      const response = await fetch('http://127.0.0.1:' + port + '/api/klic/voice/synthesize',{
        method:'POST',headers:{'content-type':'application/json','x-user-id':scope.userId,'x-workspace-id':scope.workspaceId},
        body:JSON.stringify({voice,text}),signal:AbortSignal.timeout(45000),
      });
      assert.equal(response.status,200);
      const wav = Buffer.from(await response.arrayBuffer());
      assert.equal(wav.toString('ascii',0,4),'RIFF');
      assert.ok(wav.length > 10000);
      return wav;
    }
    const female = await synthesize('female',question);
    const male = await synthesize('male',question);
    assert.ok(!male.equals(female));
    for (const data of [female,male]) {
      const response = await post('transcribe',{attachment:{name:'fala.wav',type:'audio/wav',size:data.length,
        dataUrl:'data:audio/wav;base64,'+data.toString('base64')}});
      assert.equal(response.status,200);
      const {transcript} = await response.json();
      console.log('Frase de teste:', transcript);
      assert.match(transcript,/instagram/i);
      const reply = await ask(transcript);
      assert.match(reply,/4\.321 seguidores/);
      await synthesize(data===female?'female':'male',reply.replace(/[*_#>|~]/g,'').replace(/\s+/g,' '));
    }
    console.log('Voz feminina e masculina: síntese, transcrição, pergunta e resposta falada verificadas.');
  }
  assert.match(await ask('Quais publicações estão agendadas?'), /Não há publicações futuras/);
  assert.match(await ask('Qual conteúdo apresentou melhor desempenho?'), /por publicação/);
  const measured = new Date().toISOString();
  repository.upsertAnalyticsSnapshot(owner, {connectionId:account.id,provider:'instagram',from:'2026-12-01',to:'2026-12-31',
    metrics:{followers:4321},updatedAt:measured,postSample:{clientId:null,accountId:'pilot',
      posts:[10,20].map(n => ({id:String(n), title:'Teste '+n, format:'IMAGE', publishedAt:measured, likes:n, comments:0}))}});
  assert.match(await ask('Qual conteúdo apresentou melhor desempenho?'), /Líder: Teste 20/);
  assert.match(await ask('Analise a publicação ID 10'), /Posição 2 de 2/);
  assert.match(await ask('Quais recomendações estratégicas para meus posts?'), /48 h/);
  assert.match(await ask('Quais clientes precisam de atenção?'), /vínculo de cliente/);
  console.log('Consultas de Analytics e Calendário verificadas com registros isolados, sem chamadas sociais.');
} finally {
  stopLocalVoice();
  server.close();
  rmSync(folder, {recursive:true,force:true});
}
