import { test } from 'node:test';
import assert from 'node:assert/strict';
import { operationalAnswer } from './operationalAnswer';
import { collectPosts } from '../integrations/postMetrics';
import type { KlicSource } from '../../src/klic/contracts';

const now = Date.parse('2026-12-10T12:00:00Z');
const date = new Date(now).toISOString();
const base = {workspaceId:'ws', assignedClientId:'c', socialAccountId:'a', platform:'instagram'};
const post = {...base, metric:'publication', dataStatus:'available', updatedAt:date,publishedAt:date,format:'IMAGE',
  postId:'a1',title:'Café',likes:0,comments:2};
const analytics:KlicSource = {domain:'analytics',status:'available',provenance:'service',records:[post,
  {...post,postId:'b2',title:'Chá',likes:24},{...post,postId:'c3',title:'Suco',likes:999,comments:undefined}]};
const ask = (q:string, sources=[analytics]) => operationalAnswer(q,sources,false,now) || '';
test('análise individual e estratégia não presumem contagens ausentes',()=>{
  assert.match(ask('Analise a publicação "Café"'),/0 curtidas.*2 comentários\n2\/3.*Posição 2 de 2/s);
  assert.match(ask('Qual post teve mais curtidas?'),/Líder: Suco/);
  assert.match(ask('Qual post teve mais visualizações?'),/Sem base para comparar/);
  assert.match(ask('Recomendações estratégicas'),/Líder: Chá.*48 h/);
  assert.match(ask('Analise o post ID inexistente'),/Não localizei/);
  const video = [{...analytics,records:[{...post,postId:'Ab_C',format:'video'}]}];
  assert.match(ask('Analise o vídeo ID Ab_C',video),/ID Ab_C/);
  assert.match(ask('Analise o vídeo ID ab_c',video),/Não localizei/);
});
test('não compara redes ou formatos distintos e não recomenda sobre amostra antiga',()=>{
  const stale = {...post,updatedAt:'2026-10-01'};
  const result = ask('Recomendações estratégicas',[{...analytics,records:[stale,{...stale,platform:'facebook'},
    {...stale,format:'VIDEO'},{...stale,postId:'b2'}]}]);
  assert.match(result,/Empate/);
  assert.match(result,/7 dias/);
  assert.doesNotMatch(result,/48 h|Líder/);
  assert.match(ask('Analise meus posts',[{...analytics,provenance:'browser-local'}]),/Não consegui/);
});
test('alertas exigem vínculo e fila autorizados e ignoram calendário local',()=>{
  const accounts:KlicSource = {domain:'connections',status:'available',provenance:'service',
    records:[{...base,clientName:'Agência',connected:true,tokenExpiring:true},{...base,assignedClientId:null,clientName:'Oculto'}]};
  const calendar:KlicSource = {domain:'calendar',status:'available',provenance:'mixed',
    records:[{...base,status:'indeterminate',scheduledAt:date,publicationId:'job'},{...base,status:'scheduled',scheduledAt:'2027-01-01'}]};
  const q='Quais clientes precisam de atenção?';
  assert.match(ask(q,[accounts,calendar,analytics]),/Agência.*incerto.*perto de vencer.*sem envio futuro/);
  assert.doesNotMatch(ask(q,[accounts,{...calendar,status:'denied'}]),/Oculto|incerto|sem envio futuro/);
  const quiet = [1,2,3].map(i=>({...post,postId:String(i),comments:0,publishedAt:'2026-12-04'}));
  assert.match(ask(q,[accounts,{...analytics,records:quiet}]),/3 posts/);
  assert.doesNotMatch(ask(q,[accounts,{...analytics,records:[...quiet.slice(1),{...quiet[0],likes:undefined}]}]),/3 posts/);
});
const context = (replies:unknown[]) => ({signal:AbortSignal.timeout(3000), fetch:async () => Response.json(replies.shift())});
const account = {providerAccountId:'1',scopes:[],providerMetadata:{}};
test('YouTube filtra uploads privados e de outro canal',async()=>{
  const item = {id:'vid',snippet:{channelId:'1',publishedAt:date},statistics:{viewCount:'0'},status:{privacyStatus:'public'}};
  const result = await collectPosts(context([{items:[{id:'1',contentDetails:{relatedPlaylists:{uploads:'pl'}}}]},
    {items:['vid','other','private'].map(videoId=>({contentDetails:{videoId}}))},
    {items:[item,{...item,id:'other',snippet:{...item.snippet,channelId:'2'}},{...item,id:'private',status:{privacyStatus:'private'}}]}]),
    'test',{...account,provider:'youtube'});
  assert.equal(result?.length,1);
  assert.equal(result?.[0].views,0);
  assert.equal(result?.[0].likes,undefined);
});
test('escopos e normalização dos demais provedores',async()=>{
  const row={id:'1',timestamp:date};
  const read=(provider:'instagram'|'facebook'|'threads'|'x'|'tiktok',data:unknown[],scopes:string[]=[]) =>
    collectPosts(context(data),'test',{...account,provider,scopes});
  assert.equal(await read('tiktok',[]),undefined);
  assert.equal(await read('x',[]),undefined);
  assert.equal((await read('instagram',[{data:[{...row,like_count:0,comments_count:-1}]}]))?.[0].comments,undefined);
  assert.equal((await read('facebook',[{data:[{...row,created_time:date,reactions:{summary:{total_count:5}}}]}]))?.[0].likes,5);
  assert.equal((await read('threads',[{data:[row]},{data:[{name:'views',values:[{value:31}]}]}],['threads_manage_insights']))?.[0].views,31);
  assert.equal((await read('tiktok',[{data:{videos:[{...row,create_time:now/1000,share_count:2}]}}],['video.list']))?.[0].shares,2);
});
