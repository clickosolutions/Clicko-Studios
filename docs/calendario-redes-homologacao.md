# Calendário e Analytics — verificação operacional

Estado: implementação local, sem envio a redes sociais. Conectar um perfil não autoriza publicar. Cada usuário precisa autorizar o aplicativo da Clicko, não uma conta compartilhada de um funcionário. As credenciais do aplicativo e as aprovações dos provedores continuam necessárias. Nunca incluir tokens no navegador ou em relatórios.

| Rede | Caminho implementado no Calendário | Métricas lidas pelo adaptador |
|---|---|---|
| Instagram profissional | Imagem, carrossel de imagens e Reel. Aguarda processamento do vídeo. | Seguidores, usando o tipo de login da conexão. |
| Facebook | Página administrada: texto, foto, vídeo. O ID de vídeo não comprova a conclusão da transcodificação. | Seguidores da Página, não curtidas. |
| TikTok | Vídeo por URL, privacidade consultada e consentimento. Consulta posterior do envio agendado. | Seguidores com user.info.stats; a solicitação adicional depende de TIKTOK_STATS_ENABLED=true fora do modo básico. |
| Threads | Texto, imagem ou vídeo. Aguarda a mídia. | Seguidores com threads_manage_insights. |
| X | Texto, imagem ou vídeo; envio em partes e verificação do processamento para mídias autorizadas. | Seguidores caso o acesso do aplicativo permita. |
| YouTube | Leitura por padrão. Envio por sessão de upload com confirmação do canal, visibilidade e processamento. | Inscritos e visualizações acumuladas do canal quando disponíveis. |

LinkedIn e Pinterest permanecem suspensos. Estes são caminhos de código e não certificações de entrega. O histórico inicia nas coletas; nenhuma série anterior é inventada. Os totais de visualização não são somados entre dias. A KLIC não foi alterada: o leitor existente pode consultar a última observação autorizada por conta. Não há garantia de atualização em tempo real sem nova coleta.

## Verificação local

**Biblioteca privada (X e YouTube)**: a opção de uploads no Calendário utiliza o serviço existente da Biblioteca, configurado por CLICKO_STUDIOS_ORIGIN e CLICKO_STUDIOS_BRIDGE_SECRET. Para esses uploads não é preciso exportar o arquivo para um bucket público. O agendamento guarda apenas a referência do upload, sem URL assinada ou token do usuário. A leitura revalida o autor, o ambiente, o cliente, a presença no catálogo ativo e o tamanho recebido. A conta precisa manter a autorização e o arquivo deve permanecer disponível até o envio. Isso não torna a Biblioteca acessível às redes que exigem download por URL. Não habilitar o worker sem uma revisão prévia dos trabalhos e das permissões.

**Alternativa via CDN**: as instruções a seguir são para links externos e não para os uploads privados.

Para os envios binários, configurar SOCIAL_MEDIA_ORIGIN com a origem HTTPS de um bucket dedicado e controlado pela Clicko, sem redirecionamentos ou cookies. O formato estrito é /social/{personal ou workspace}/{id do workspace}/{identificador}.mp4 (ou .jpg, .jpeg e .png no X). Não use uma origem compartilhada com gravação pública. O servidor valida tipo e tamanho declarado e efetivo (máximo de 64 MiB por vídeo, 5 MiB por imagem), sem encaminhar credenciais para o bucket. É necessário provisionar o armazenamento e a exportação da Biblioteca para esse caminho. Para o YouTube habilitar YOUTUBE_UPLOAD_ENABLED=true somente após aprovação e consentimento; para X verificar media.write em X_SCOPES caso use escopos personalizados. Não ampliar permissões de sessões anteriores. Um vídeo privado processado não é um vídeo público.

- npm.cmd run lint, npm.cmd run build, npm.cmd test. Os testes de contrato não acionam provedores externos.
- Com binários PostgreSQL no PATH: node scripts/qa-postgres.mjs. Usa cluster temporário em loopback, porta 56439, sem Neon. Exercita migrações, concorrência, isolamento, persistência e restauração.
- Uma conta por agendamento. Conferir fuso, data futura, autorização, cliente e aprovação. Um arquivo local não pode ser enviado como se fosse público. O endereço HTTPS deve continuar acessível à rede no instante do envio; não inserir credenciais no endereço.
- O worker revalida o autor, o plano, o vínculo e as permissões. Antes de ativá-lo, revisar registros antigos sem scheduledBy: não há como inferir seu autor com segurança; se continuarem pendentes, recriá-los com autorização e cancelar os anteriores. Sem autor, falham antes do envio.
- No TikTok, processing não é sucesso. O identificador do envio é usado para consulta, não como link público. Um retorno incerto exige conferência no provedor antes de qualquer nova tentativa. A consulta periódica cobre os agendamentos, não o endpoint de envio imediato.

## Critérios para liberar

### Checagem antes do piloto

Rode `node scripts/check-social-pilot.mjs https://<origem-da-homologacao>`. A checagem usa somente GET sem sessão: exige prontidão completa, Studios ativos e rejeição das consultas privadas com 401. Não atesta fila, plano, sessão válida nem OAuth. Na prévia pública atual a prontidão completa retorna 503; esse ambiente não é um destino para o piloto de envio.

Antes do primeiro envio, registre conta de teste, conteúdo, formato e horário autorizados. Use um workspace isolado, confirme que a fila começa vazia e confira a confirmação do provedor. Tire evidências sem tokens: ID da operação, estados, horário e resultado conferido na rede. Repita o cenário de reinício com destino controlado e verifique que o conteúdo não foi duplicado.

1. Homologação isolada com servidor persistente, PostgreSQL e plano com Calendário/Analytics. Não habilitar o worker na prévia de conexão (CLICKO_YOUTUBE_TRIAL). Inventariar trabalhos vencidos antes de ligar o processamento. Verificar se os processos de governança e o worker recebem permissões atualizadas.
2. Validar cada app e escopo fora de sandbox, incluindo o domínio de mídia exigido pelo TikTok. Usar consentimento individual, sem desconectar previamente. Testar revogação, renovação e troca de workspace em contas controladas.
3. Com autorização específica para conteúdo e destino, conferir envio, fuso, cancelamento, reprogramação, falha, reinício e número de publicações diretamente na rede. Validar mídia após processamento e moderação. Verificar se o endereço do arquivo pode ser emitido novamente para material privado da Biblioteca.
4. Conferir valores com os painéis oficiais, distinguir contadores de métricas do período. Não prometer alcance, retenção, cliques ou engajamento por post a partir de contadores de perfil.
5. Medir atraso da fila, limites de API, concorrência, renovação simultânea de tokens e capacidade do banco com carga representativa e vários processos. O polling não garante entrega no segundo exato. Não há homologação de um milhão de usuários/dia.
