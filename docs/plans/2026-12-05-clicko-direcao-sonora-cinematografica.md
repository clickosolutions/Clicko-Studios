# Direção sonora cinematográfica da Clicko

Plano aprovado em 05/12/2026.

[Plano compartilhado](https://chatgpt.com/space/page_a226bf27df688191b0ec2be786930f09) · [Detalhamento original](https://chatgpt.com/space/page_c04c29dfff0c819197c3d41d226ce442)

A Clicko deve permitir que o Claude dirija o som de cada cena, da escolha dos materiais à masterização. A fala precisa ser compreensível e o fundo sonoro deve acompanhar as mudanças da história.

# Escopo

- Dirigir voz e narração, incluindo interpretação, ritmo e pausas.

- Escolher música e ambientes pela função dramática e pela continuidade entre cenas.

- Abastecer a biblioteca híbrida com acervo próprio, busca automática em bancos externos e geração por IA quando necessária. Controlar custos e licenças em cada aquisição.

- **Orçamento único por produção.** O Claude distribui o teto autorizado entre direção, voz, música, efeitos, licenças e demais recursos. Cada tentativa cobrada entra uma vez no total.

- **Alternativas automáticas.** Se uma opção exceder o saldo, o Claude busca material autorizado no acervo, consulta fontes gratuitas e tenta adaptar a edição. Só pede ampliação se persistir uma perda importante de qualidade. O teto original vale até nova autorização.

- Sincronizar efeitos, silêncios e mudanças de intensidade com ações e viradas.

- Planejar mixagem, masterização e avaliação do arquivo exportado.

- **Pesquisa cinematográfica completa.** Estudar filmes, séries, publicidade, motion graphics, documentários, conteúdos digitais, livros e técnicas profissionais de desenho de som. Aproveitar a pesquisa de direção audiovisual do cofre e identificar lacunas por decisão sonora.

- **Consulta híbrida por cena.** A Clicko sugere referências pela intenção narrativa e o Claude pode pesquisar outras técnicas, aprofundar uma ficha, combinar alternativas ou dispensar sugestões. A decisão criativa cabe ao Claude.

- **Validação por remasterização.** Comparar a versão original e a nova direção sonora de Startups, Volta, Café Aurora e Meu ISP, preservando imagem, cortes e duração.

- **Duas remasterizações nos cortes narrados.** A versão A preserva a interpretação original e recebe tratamento de voz e nova mixagem. A versão B permite redirigir a voz sobre a mesma base sonora. O original fica disponível como referência.

- **Duas direções nos cortes sem narração.** Manter ambos sem voz. A versão A explora imersão cinematográfica, espaço e tensão. A versão B explora ritmo, impacto e precisão dos ataques sonoros.

# Aplicação proposta

O serviço de direção já oferece `ler_guia` e `ler_decupagem`. A proposta é aproveitar a ficha de cena para apresentar uma seleção breve com o motivo de cada indicação. A consulta livre deve alcançar também técnicas fora dessa seleção. Ainda é preciso verificar a cobertura das notas sonoras do cofre no catálogo.

Na virada de Startups, a direção receberia uma sugestão de pausa antes da pergunta. Poderia consultar continuidade de ambiência e escolher manter um som discreto enquanto a música recua. A avaliação deve verificar se a pergunta ganha espaço e se a retomada acompanha a volta dos cartões.

# Diagnóstico inicial

O mixer aceita até 16 camadas com início e ganho. A música pode recuar sob a voz. Ambientes e efeitos ficam fora dessa redução. A montagem usa uma faixa final e descarta o áudio dos clipes, o que exige recuperar o som natural em uma faixa própria.

A direção já acessa áudios vinculados ao projeto. A busca externa das fichas aceita imagens e vídeos. A importação de sons exige ampliar esse caminho. O mixer precisa receber o áudio original de um vídeo como faixa separada. A disponibilidade dos provedores de voz em produção ainda precisa de verificação.

Proposta para a seleção de som. Buscar por função na cena, duração e características sonoras. Conferir a origem e a autorização de uso antes de incorporar o arquivo à mixagem. Se faltar um som, comparar opções externas e de síntese pelo resultado esperado e pelo custo.

Na releitura de Startups, a música recua quando a pergunta aparece no preto. Uma proposta é permitir que a direção marque a pausa, escolha os sons que permanecem e controle a volta da trilha quando preço e entrega reaparecem.

# Controle de gastos proposto

A Clicko registra chamadas de direção e aquisições externas em controles separados. A proposta é verificar os compromissos de ambos sob a mesma trava por produção. Antes do envio, reservar o custo máximo verificável. Se a resposta se perder, manter a reserva até confirmar a cobrança. Um reenvio idêntico recupera o pedido anterior.

Exemplo de teste com valores fictícios. Restam US$ 2 e chegam juntos dois pedidos de US$ 1,50. Apenas um pode ser autorizado. O outro precisa ser reavaliado com o saldo atualizado.

Critério proposto para pedir ampliação. Identificar o trecho e a função sonora comprometida, descrever as alternativas tentadas e informar o custo adicional. Uma trilha diferente que preserve a pausa e o retorno na virada de Startups permite seguir. Uma palavra decisiva que permaneça ininteligível após tratamento e busca de outra tomada pode justificar uma nova gravação.

# Escuta comparativa proposta

Usar volume percebido equivalente e alternar a ordem A/B. Conferir a inteligibilidade da fala, a função dramática da música, a precisão dos efeitos e o cansaço em celular e fones. Verificar também a compatibilidade em mono.

Comparar original e A para avaliar o conjunto do tratamento e da reconstrução sonora. Comparar A e B com o mesmo roteiro e fundo para avaliar a direção de voz. Registrar eventuais mudanças de timbre, duração de frases e ajustes na mixagem que possam influenciar a leitura.

Nos cortes sem voz, comparar as duas direções como conjuntos. Na releitura de Startups, por exemplo, A pode sustentar uma textura discreta sob a pergunta e B pode interromper o pulso e retomá-lo com a entrada dos cartões. Igualar o volume percebido do trecho completo preservando o contraste interno. Avaliar se a virada fica clara, se há tempo para ler e se o som cansa até o final.

O inventário local encontrou locução, música e sons de gestos para Café Aurora, falas e arquivos de áudio no pacote do Meu ISP, cinco WAV no editável de Volta e a trilha e o código de som da releitura de Startups. Conferir a função e a versão de cada faixa antes de comparar.

# Implementação em seis etapas

[Abrir o detalhamento das seis etapas, testes e critérios de aceite](https://chatgpt.com/space/page_c04c29dfff0c819197c3d41d226ce442)

1. Mapear o repertório e publicar fichas por decisão sonora, com evidência e contraindicação.

2. Integrar acervo, som direto, bancos e geração com autorização de uso rastreável.

3. Ligar a consulta híbrida à ficha de cena e permitir ao Claude dirigir e rever os eventos sonoros.

4. Evoluir a edição por camada, automação, mixagem e conferência do arquivo final.

5. Unificar despesas e reservas antes de qualquer teste pago. Verificar qualidade técnica e registrar julgamento auditivo.

6. Comparar oito remasterizações com quatro originais. Preservar imagem e sincronismo, equilibrar volume e registrar os resultados por cena.

# Questões em aberto

As seis etapas foram aprovadas. A implementação começa pela pesquisa cinematográfica e segue pelas dependências técnicas. O valor autorizado de cada produção será registrado antes da execução paga.

# Andamento da implementação

A pesquisa mapeou 29 referências e publicou 24 fichas no catálogo local. O histórico de direção conserva a origem e o hash da ficha consultada. Consulte a auditoria no final deste plano para o estado da conferência audiovisual e dos fornecedores.

# Ordem de execução e responsabilidades

O Claude responde pela intenção, escolha de materiais, interpretação, ritmo e revisão. A Clicko oferece consultas, prévias, execução reproduzível, controle de direitos e despesas. O fluxo funciona no backend da direção, sem exigir que o usuário opere uma mesa de mixagem.

Começar com um inventário dos quatro originais e uma linha de base por trecho. Guardar versão, duração, quadros, áudio disponível e medidas do original. As etapas 1 e 2 podem avançar juntas. A etapa 3 usa os dois catálogos. A etapa 4 pode começar com faixas locais enquanto a direção é integrada. Implementar a reserva da etapa 5 antes de habilitar chamadas pagas nas demais etapas. A etapa 6 depende da integração e da autorização de orçamento para cada produção.

As quantidades e tolerâncias abaixo são metas propostas para homologação interna. Registrar resultados por caso e ajustar critérios com justificativa antes do ensaio final.

# 1. Pesquisa cinematográfica e repertório

**Objetivo.** Permitir que a direção encontre uma solução aplicável ao problema de uma cena e reconheça quando ela prejudicaria a história.

1. Mapear as 29 obras e materiais da pesquisa de direção audiovisual já registrada no cofre. Contar cobertura de voz, música, ambiência, efeitos, silêncio, transição, percepção auditiva e acabamento. Registrar lacunas e evitar duplicação.

2. Selecionar ao menos 24 trechos analisáveis em cinema, séries, documentários, publicidade, motion e conteúdo digital. Incluir exemplos em português, cenas narradas e cenas sem voz. Candidatos incluem Sol, WALL-E, Baby Driver, Duna, comerciais de produto e documentários de natureza. Confirmar acesso e versão antes de citar minutagem.

3. Cruzar cada observação com fontes primárias quando disponíveis, como entrevistas com montadores de som, sessões comentadas e documentação dos autores. Usar livros, cursos e pesquisa de percepção para explicar mecanismos. Identificar inferência auditiva, depoimento da equipe e medição separadamente. Uma mixagem final raramente permite identificar os instrumentos ou processos usados com certeza.

4. Ouvir o trecho primeiro completo, depois sem imagem e por fim observar a imagem em silêncio. Marcar o que se antecipa, o que sai, o que fica e qual ação muda a escuta. Examinar a cena anterior e a seguinte. Verificar se o mesmo gesto funciona em 15 ou 30 segundos.

5. Registrar no segundo cérebro uma ficha por decisão com fonte, tempo, problema, pista sonora, relação com a imagem, técnica, alternativa econômica, contraindicação, procedimento prático e pergunta de escuta. Versionar a parte consultável no catálogo da Clicko e conservar a origem da nota. Usar links para estudo, com autorização própria para qualquer áudio incorporado ao projeto.

**Exemplo de ficha a desenvolver.** Na pergunta de Startups aos 17,50 s, testar o recuo da trilha mantendo uma textura contínua. Uma interrupção total pode reforçar o contraste ou soar como falha. Conferir se a pausa deixa ler a pergunta e se o ataque seguinte coincide com o retorno dos cartões.

**Aceite.** Todas as fichas publicadas têm fonte e trecho verificável, exemplo de execução e condição de falha. Em 12 consultas por intenção, um avaliador encontra pelo menos uma ficha útil nas três primeiras em 10 casos. Incluir buscas sem equivalente e registrar falsos positivos.

# 2. Biblioteca híbrida e aquisição

**Objetivo.** Entregar ao Claude trechos utilizáveis com origem, custo, restrições e características sonoras visíveis antes de escolher.

1. Ampliar a busca de materiais e a importação externa de áudio a partir de scene_reference_search.py e scene_reference_intake.py. Começar com o acervo autorizado e som direto dos vídeos. Extrair uma faixa independente preservando vínculo, deslocamento e versão do arquivo original. Identificar falas e músicas incorporadas que possam duplicar som ou limitar o uso.

2. Manter no catálogo identificador, projeto, origem, autor, licença e sua evidência, atribuição, validade, usos permitidos, hash, duração, canais, taxa de amostragem, nível, picos e trechos úteis. Acrescentar função, densidade, textura, perspectiva, pulso, instrumentação, presença de voz e compatibilidade com repetição. Guardar grau de confiança dos atributos inferidos.

3. Criar uma interface comum de pesquisa, prévia, cotação e aquisição. Avaliar conectores de efeitos como Freesound e Wikimedia Commons, catálogos musicais licenciados e síntese por IA. Verificar termos, permissões comerciais, acesso por API, limites, custo máximo e disponibilidade antes de habilitar cada integração. Um resultado de busca pode servir apenas para estudo.

4. Filtrar por direitos e escopo. Ordenar por função dramática, duração aproveitável, encaixe com a voz e variedade. Apresentar alternativas com trecho sugerido e motivo. Para um clique de restauração, comparar um gesto seco próximo, uma confirmação tonal curta e a opção de usar apenas o som direto. Evitar reaquisição do mesmo arquivo e repetições involuntárias.

5. Se faltar material, buscar em outras fontes, adaptar um trecho permitido ou cotar síntese. Validar o formato real, limitar tamanho e duração, verificar o arquivo recebido e preservar o original. Revalidar direitos no uso e na exportação. Quando houver restrição, sinalizar a camada específica e oferecer substituição.

**Aceite.** Ensaiar 12 consultas com material conhecido e quatro lacunas. Meta de 10 acertos úteis entre os cinco primeiros nas buscas com resposta. Exigir zero uso comercial com autorização ausente, zero acesso cruzado entre espaços e zero aquisições duplicadas em reenvios. Testar arquivo corrompido, fornecedor indisponível e licença retirada.

# 3. Direção sonora por cena

**Objetivo.** O Claude planeja a escuta desde o roteiro e revê o resultado em contexto. A Clicko sugere caminhos e executa a escolha.

1. Estender a ficha de cena com intenção emocional, ação observável, informação indispensável, foco auditivo, continuidade com a cena anterior e próximo ponto de virada. Referenciar marcas já existentes da decupagem. Campos opcionais preservam projetos antigos.

2. A partir de ler_decupagem e ler_guia, recuperar até três sugestões breves por intenção, com justificativa, contraindicação e referência. Disponibilizar pesquisa livre por técnica, obra ou problema. Evitar anexar o cofre completo a cada chamada. Medir custo das consultas e registrar quais sugestões foram usadas, adaptadas ou descartadas.

3. O Claude propõe uma folha de som por cena. Cada evento guarda função, fonte, ponto de entrada na origem, início e fim na montagem, vínculo com palavra ou gesto, ganho, transição e razão editorial. Permitir silêncio deliberado e sons atravessando cortes. Distinguir eventos presos à cena de música contínua presa ao relógio do filme.

4. Para voz, marcar intenção por frase, palavra de ênfase, pausa e respiração. Conferir pronúncia de marcas, números e nomes. Verificar consentimento e versão da voz antes de sintetizar. Para música, mapear entrada, crescimento, recuo e resolução. Para ambiente, manter perspectiva e continuidade espacial. Para efeitos, decidir qual ação precisa ser ouvida e qual pode ficar silenciosa.

5. Entregar prévia do trecho com contexto e medidas. Confirmar se o modelo utilizado consegue avaliar áudio diretamente. Se a entrada for apenas textual, fornecer transcrição, marcas e medições, reservando timbre, emoção e fadiga para escuta humana. Recalcular vínculos após reordenação e sinalizar eventos órfãos. Guardar histórico e permitir reversão por cena.

**Aceite.** Ensaiar consulta sugerida, pesquisa livre, rejeição de sugestões, cena silenciosa, fala sobre música e alteração de montagem. O diretor consegue escolher uma solução fora das sugestões e recuperar a revisão anterior. Conferir todas as marcas após reabrir. Distinguir testes simulados da validação posterior com o Claude real.

# 4. Engenharia, edição e mixagem

**Objetivo.** Executar as decisões no tempo correto e preservar detalhe, inteligibilidade e dinâmica até o arquivo entregue.

1. Evoluir o contrato de video_direction.py e o mixer direction_media.py. Manter o comportamento das camadas atuais com ganho fixo. Acrescentar recorte na fonte, duração, fades, repetição com emenda, panorama e curvas de volume. Medir primeiro o limite atual de 16 camadas com projetos reais. Se necessário, usar submixagens por grupo com rastreabilidade das fontes.

2. Trabalhar em 48 kHz com processamento interno em ponto flutuante. Converter tempo de quadro para amostras sem somar arredondamentos por corte. Agrupar voz, música, efeitos e ambientes. Permitir escuta isolada e conjunta, exportar faixas separadas e guardar o plano de mixagem para reabertura.

3. Na voz, avaliar ruído, reverberação, sibilância, respirações e variação de nível. Aplicar limpeza, equalização, compressão e controle de sibilância apenas quando ajudarem o trecho. Comparar com o original em volume equivalente. Verificar consoantes, naturalidade e pausas.

4. Na música, definir pontos de edição por frase musical, sustentar ambiente sob emendas e reduzir competição com palavras. Estender o recuo automático sob a fala a grupos selecionados, com profundidade e tempos de entrada e recuperação configuráveis. Permitir automação manual pelo Claude. Testar pausas curtas para evitar o volume oscilando entre sílabas.

5. Nos efeitos, alinhar o ataque perceptível ao gesto, conservar caudas e registrar antecipações intencionais. Em ambientes, escolher pontos de repetição sem eventos reconhecíveis e cruzar as extremidades. Conferir a soma em mono para localizar sons que desaparecem.

6. Incorporar a mixagem em assembly_ffmpeg.py e verificar o arquivo codificado em assembly_finishing.py. Usar o perfil de destino, medir volume integrado em LUFS, pico real em dBTP, dinâmica, silêncios previstos e sincronismo. Preservar o vídeo por cópia do fluxo quando compatível.

**Aceite.** Ampliar test_music_ducking.py e test_assembly_finishing.py com voz real e sinais controlados. Verificar eventos no arquivo final com erro máximo de um quadro em relação à marca escolhida, duração sem deriva, volume dentro de 1 LU do alvo e picos dentro do perfil. Testar início negativo na fonte, caudas, transições, silêncio intencional, cancelamento e reabertura de projeto antigo. Registrar emendas audíveis e perda de sílabas por escuta.

# 5. Orçamento único e controle de qualidade

**Objetivo.** Uma produção tem um teto autorizado. Toda compra, tentativa de geração e chamada de direção reduz o mesmo saldo disponível.

1. Vincular as revisões do Claude e as operações externas ao mesmo identificador de produção. Reutilizar a trava de contextual_editing.py e os registros de openrouter_media.py e video_direction.py. Calcular o saldo pelo teto menos cobranças confirmadas e reservas abertas. Preservar limites adicionais já existentes. Contar uma operação conjunta de vídeo e áudio uma única vez.

2. Em uma transação, conferir o saldo e reservar o máximo verificável antes do envio. Reenvio idêntico recupera o estado anterior. Uma nova variante recebe uma nova chave de operação. Recusa comprovada libera a reserva. Resposta perdida ou cancelamento após envio mantém o valor comprometido até conciliação. Sem limite superior verificável, buscar alternativa com custo controlável.

3. Com saldo insuficiente, tentar o acervo, fontes gratuitas e adaptação de edição. Se a perda persistir, registrar trecho, função prejudicada, opções tentadas e custo incremental. Aguardar autorização antes de ampliar o teto. Preservar a melhor versão disponível.

4. Separar falhas verificáveis de avaliação criativa. Restringir exportação com direitos incompatíveis, mídia inválida ou áudio obrigatório ausente. Alertar para possível mascaramento, fadiga, emenda ou silêncio fora das marcas. Apresentar o trecho para decisão do diretor. Guardar medição, parecer e justificativa por versão.

**Aceite.** Com US$ 2 fictícios disponíveis, simular duas operações simultâneas de US$ 1,50 em provedores diferentes. Apenas uma pode ser enviada. Testar cobrança tardia, reenvio, perda de resposta, recusa, cancelamento e revisão do teto. Exigir zero gasto acima do limite, zero duplicação e todos os valores rastreáveis. Testar falhas com dados simulados antes de qualquer ensaio pago.

# 6. Remasterizações e escuta comparativa

**Objetivo.** Quatro originais de referência e oito versões novas com a mesma imagem, duração e cortes. Os gastos desta etapa precisam de um valor autorizado por produção quando a execução começar.

1. Fixar os quatro originais por hash, confirmar os áudios vinculados e marcar trechos críticos. Selecionar a releitura de Startups para a virada. Conferir o conteúdo dos cinco WAV de Volta e identificar se existe voz antes de escolher o protocolo. Conferir se as faixas de Café Aurora e Meu ISP pertencem exatamente ao corte congelado.

2. Começar por Café Aurora para verificar voz, gestos e música. Em seguida Startups para testar contraste sem voz. Aplicar o fluxo em Volta e Meu ISP para examinar a transferência a interface e produto. Fazer prévias curtas antes do filme inteiro e reusar bases aprovadas dentro do teto.

3. Nos narrados, manter a tomada original tratada em A. Em B, redirigir as frases com o mesmo texto e base sonora. Usar o mesmo timbre quando possível e documentar qualquer mudança. Comparar original com A para julgar reconstrução e A com B para julgar interpretação.

4. Nos cortes sem fala, comparar A imersiva com B rítmica. Em Startups, verificar a passagem do gráfico aos 15,50 s à pergunta aos 17,50 s e ao retorno dos cartões aos 18,50 s. Em Volta, se aplicável, diferenciar a prévia de 27,25 s da confirmação aos 29 s. Manter a imagem fixa permite identificar o limite do que o som consegue explicar.

5. Conferir os quadros decodificados e os tempos de apresentação contra o original. Preparar cópias de escuta com diferença integrada de até 0,5 LU no mesmo trecho, aplicando ganho constante e respeitando a margem de pico. Alternar a ordem das versões e ocultar os nomes. Ouvir primeiro o filme inteiro, depois os pontos críticos em fones e celular. Conferir também a soma em mono.

6. Registrar por versão clareza, adequação emocional, precisão do gesto, continuidade, fadiga e preferência. Usar escala de 1 a 5 com 1 para interferência, 3 para funcionamento aceitável e 5 para contribuição clara. Pedir um instante e uma justificativa. Em cenas narradas, anotar palavras decisivas perdidas. Em cenas sem voz, registrar qual ação ou virada o ouvinte percebeu.

7. Entregar por filme o original, A, B, faixas separadas, plano editável, procedência, custo e relatório comparativo. Atualizar o cofre técnico com resultados reproduzíveis e o audiovisual com decisões, exceções e evidências. Registrar empate ou regressão quando ocorrer. Uma preferência individual orienta o projeto e não estabelece uma regra universal.

**Aceite.** Oito versões tecnicamente válidas, imagem preservada e despesas conciliadas. Para recomendar uma troca, exigir melhora percebida no objetivo da cena sem perda de fala essencial ou piora de conforto. Se a comparação for inconclusiva, preservar o original como opção e localizar o motivo. O relatório deve separar êxito técnico da preferência de escuta.

# Validação final pelo MCP

Após concluir as seis etapas, usar o MCP da Clicko para dirigir e editar uma produção por Codex ou Claude Code, com o histórico de operações e a verificação do arquivo final. Registrar se a sessão usou a direção local, sem passar pelo provedor de direção do Claude da Clicko.

# Implementação e verificação local

1. O catálogo tem 24 fichas. As 12 consultas de intenção recuperaram a ficha esperada entre as três primeiras. As duas lacunas da amostra voltaram vazias. Os recortes sem minutagem usam a passagem descrita no material de produção ou roteiro.
2. A busca local classifica sons vinculados, som direto e fontes com autorização no acervo. O ensaio controlado recuperou 12 de 12 faixas e tratou quatro lacunas. O MCP consulta o Wikimedia Commons e o catálogo profissional do Jamendo, que fornece prévias com autorização comercial pendente. A licença obtida externamente pode ser registrada com escopo por produção e data de validade. O ElevenLabs compõe trilhas instrumentais sob o teto da produção.
3. O registro de som por cena sugere caminhos conforme a intenção e recalcula a validade da ficha ao mudar a montagem ou as referências. A direção pode procurar outras fichas e materiais. As escolhas ficam no projeto.
4. O mixer executa recortes, fades, emendas em repetição, automação, tratamento, volume por grupo e entrega de faixas separadas. A remasterização preserva a imagem por cópia do fluxo.
5. Um teto configurado no projeto considera a API de direção do Claude e os trabalhos externos de geração de mídia pelo OpenRouter, inclusive suas reservas pendentes. A operação local pelo MCP usa o perfil DEV. O teste de integração usou um fornecedor simulado.
6. O Codex dirigiu oito remasterizações de Startups, Volta, Café Aurora e Meu ISP pelo MCP da branch Dev-Sparda. Os originais e os MP4 novos coincidiram nos hashes de quadros decodificados e seus tempos. Todos os novos cortes passaram no perfil social de −16 LUFS ±1 LU e pico de até −1 dBTP. A página local de escuta permite reduzir os três níveis ao mesmo alvo e revelar A, B e original depois de ouvir. Custo de API de US$ 0. A preferência de escuta e a adoção de fornecedores pagos seguem em aberto.

# Auditoria de conclusão

| Etapa | Evidência disponível | Entrega ainda aberta |
|---|---|---|
| 1. Repertório | 24 fichas versionadas e busca por intenção verificada em 12 consultas selecionadas. | Completar a revisão com imagem, apenas áudio e imagem em silêncio nos recortes apoiados em roteiro ou depoimento. Registrar o que muda na cena vizinha, a condição de falha e a aplicação a 15 ou 30 s. |
| 2. Biblioteca | Acervo autorizado, extração com vínculo à versão da fonte, prévia WAV, medição sonora e busca por função, duração e presença de voz declarada. O MCP consulta o Commons quando a busca automática fica sem opção local verificada. Jamendo integrado para descoberta de música licenciável. Registro de trilha bloqueia vínculo fora do projeto autorizado ou após a validade. ElevenLabs oferece cotação e composição de trilhas, além dos efeitos. | Validar a classificação no acervo real, a descoberta com credencial Jamendo e a geração/cobrança de música e efeitos na conta ElevenLabs autorizada. A compra profissional ainda ocorre pelo catálogo do fornecedor. |
| 3. Direção por cena | A ficha gera a mixagem e a prévia WAV pelo MCP. Eventos vinculados ao quadro de origem acompanham o gesto ou a palavra na montagem e sinalizam cortes e ocorrências ambíguas. O histórico guarda a ficha usada e permite restaurá-la. | Validar a etapa com mais cenas com fala, a consulta pelo Claude real e a interpretação das sugestões. As pausas são registradas na ficha e podem ser produzidas por espaço entre faixas ou por automação. |
| 4. Engenharia | Mixagem por camada, redução de ruído com compensação do atraso, controle de sibilância e faixas separadas em WAV ou FLAC. Testes mediram ataques no MP4. A confirmação de Volta permaneceu alinhada com a faixa isolada. | Avaliar tratamento, emendas e pausas em escuta humana. A identificação do ataque de Startups teve baixa correlação na mixagem inteira. |
| 5. Orçamento e qualidade | O teto inclui a direção do Claude, OpenRouter, efeitos e música do ElevenLabs e os trabalhos vinculados que usam a reserva compartilhada. A cotação é local. O reenvio recupera a tentativa original, e uma resposta perdida conserva a reserva. A exportação comercial pode exigir direitos verificados nas fontes originais. | Homologar a conciliação do fornecedor real. Registrar separadamente o valor de compras externas até existir uma interface de compra com cotação. |
| 6. Remasterização | Oito versões exportadas pelo MCP, imagem preservada e faixas revisadas do Meu ISP em FLAC. A página de escuta ajusta o volume por filme ou passagem crítica e registra notas e preferências por dispositivo. | A comparação em fones, celular e mono ainda precisa de respostas humanas. |

## Configuração das fontes externas

O adaptador ElevenLabs fica desativado por padrão. Para habilitar em um ambiente autorizado, configure a chave `STUDIO_ELEVENLABS_SOUND_KEY`, os IDs permitidos em `STUDIO_ELEVENLABS_SOUND_WORKSPACES`, o custo máximo por crédito em `STUDIO_ELEVENLABS_SOUND_MAX_USD_PER_CREDIT`, o limite mensal do modelo `eleven_text_to_sound_v2` e o teto da produção. O perfil DEV local fica fora da aquisição. Use a cotação antes do pedido e reutilize sua chave ao verificar a mesma tentativa. [Contrato da API ElevenLabs](https://elevenlabs.io/docs/api-reference/text-to-sound-effects/convert) · [Preços e créditos](https://elevenlabs.io/pricing).

Para música, configure `STUDIO_ELEVENLABS_MUSIC_MAX_USD_PER_MINUTE` conforme a tarifa máxima da conta e o limite mensal de `music_v1`. A reserva arredonda a duração para cima em minutos. O MCP permite cotar `cotar_musica` e solicitar `compor_musica` de 3 a 120 s com o teto confirmado e a chave da tentativa. Verifique a cobrança e os direitos da conta em ambiente autorizado antes de usar a saída comercialmente. [API de composição musical](https://elevenlabs.io/docs/api-reference/music/compose).

Configure `STUDIO_JAMENDO_CLIENT_ID` e `STUDIO_JAMENDO_WORKSPACES` para habilitar `buscar_musica_licenciavel`. Cada resultado começa com licença pendente. Depois de obter o arquivo e a autorização, `registrar_musica_licenciada` salva origem, comprovante e validade no projeto. [Catálogo de faixas e filtro comercial](https://developer.jamendo.com/v3.0/tracks).

A pesquisa em Freesound para produção comercial exige condições de uso próprias da API. A permissão descrita em um arquivo deve ser verificada além da autorização de acesso ao catálogo. [Termos da API Freesound](https://freesound.org/docs/api/terms_of_use.html).

## Ordem para concluir

1. Concluído no perfil DEV. O MCP projetou o efeito do quadro 870 do Volta e do quadro 555 de Startups. Ao mover os planos em 60 quadros, os eventos passaram do quadro 15 ao 75. Nas prévias WAV de 48 kHz, o primeiro sinal acima do limiar de medição ficou a 3 amostras da marca em Volta e na marca em Startups.
2. Inspeção, prévia e reserva compartilhada verificadas localmente. O MCP extraiu Volta entre 26,4 e 30,8 s e Startups entre 15,5 e 19 s, ambos com duração conferida no WAV. Integrar novos adaptadores ao teto e às verificações de uso comercial antes de ativá-los.
3. O ensaio de MP4 passou com sinal controlado e a confirmação de Volta. Startups segue para escuta por baixa confiança na medição da mixagem completa. O master de Meu ISP B foi reproduzido com o mesmo hash ao exportar quatro faixas FLAC revisadas. O Chrome exportou uma resposta de escuta de teste.

## Fontes locais para a próxima homologação

Use o MCP para dirigir, comparar e aplicar as decisões de edição. A narração recebe a interpretação do diretor e pode vir da gravação autorizada ou de um sintetizador local. O Kokoro `pf_dora` é a base das remasterizações e a Clicko já possui uma integração candidata de Chatterbox PT-BR. O MagpieTTS v2607 da NVIDIA é candidato a uma comparação voltada à dicção, números, marcas e siglas. [MagpieTTS](https://huggingface.co/nvidia/magpie_tts_multilingual_357m) · [Chatterbox PT-BR](https://huggingface.co/ResembleAI/Chatterbox-Multilingual-pt-br).

O Google Magenta RealTime 2 e o ACE-Step 1.5 podem fornecer trilhas instrumentais locais. Mantenha a trilha em faixa própria para cortar por frase e ajustar entradas e pausas no mixer. Kenney CC0 e sons próprios cobrem efeitos curtos. MMAudio pode gerar opções de som para um gesto em vídeo, sujeitas à conferência de sincronismo e da licença de cada modelo usado. [Magenta](https://github.com/magenta/magenta-realtime/blob/main/MODEL.md) · [ACE-Step](https://huggingface.co/ACE-Music/Ace-Step1.5) · [Kenney](https://kenney.nl/assets/interface-sounds) · [MMAudio](https://github.com/hkchengrex/MMAudio).

O ensaio da página de escuta no Chrome abriu Startups, alternou entre o filme inteiro e 15,5–19 s, aplicou o ganho de cada modo e exportou uma observação de teste. O formulário conserva as preferências ao trocar de dispositivo. Os testes de música e catálogo foram locais, sem custo de API. A comparação auditiva dos modelos permanece aberta.

## Ensaio de dicção em Meu ISP

Na fala de 8,90 a 11,37 s, a transcrição local recuperou “hotspot” na tomada original, no Kokoro com a grafia original, em Chatterbox PT-BR e em NVIDIA MagpieTTS. O Kokoro com a grafia “hót ispót” retornou “Watchspot”. O Magpie deixou cerca de 0,35 s antes da retomada final e coube na montagem. A tomada de Chatterbox ocupou 3,25 s entre os primeiros e os últimos sinais acima de −42 dB, cerca de 0,8 s além da janela.

O MCP preservou quatro faixas de fundo e o tratamento de voz ao montar a prévia de Magpie com 74 quadros, a 48 kHz e 24 bits. “Hotspot” continuou reconhecível na transcrição da mixagem. Compare a pronúncia direta antes de reescrever nomes foneticamente. Experimente o Magpie quando a pausa ajudar. O teste usa uma frase, sem escolha por escuta humana.
