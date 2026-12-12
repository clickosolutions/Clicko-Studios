# Fontes locais para narração, trilha e efeitos

Pesquisa documental em 05/12/2026. O Codex ou o Claude dirige a edição e aplica as decisões pelo MCP. O sintetizador recebe texto e direção de voz. O mixer recebe as faixas separadas e sincroniza cada entrada. Uma opção local elimina a cobrança por chamada e usa os recursos da máquina que a hospeda.

| Função | Opção | Como aplicar na Clicko |
|---|---|---|
| Narração com direção própria | Chatterbox PT-BR | A integração candidata já existe. Comparar com a tomada humana ou Kokoro em frases que tenham pausa, números e marcas. Usar uma gravação de referência com consentimento quando for necessário preservar identidade vocal. [Modelo MIT](https://huggingface.co/ResembleAI/Chatterbox-Multilingual-pt-br) |
| Dicção de números, siglas e marcas | NVIDIA MagpieTTS v2607 | Comparar as vozes de catálogo em português brasileiro. Testar o dicionário de pronúncia com o nome da marca e normalizar números de acordo com o texto que deve ser ouvido. A NVIDIA identifica o modelo como disponível para uso comercial sob licença própria. [Modelo](https://huggingface.co/nvidia/magpie_tts_multilingual_357m) · [NeMo-Speech.cpp](https://github.com/NVIDIA/NeMo-Speech.cpp/blob/main/docs/tts/configuration.md) |
| Narração de base | Kokoro 82M | `pf_dora` foi usada em Café Aurora e Meu ISP. Conferir de novo nomes próprios e estrangeirismos. O corte de Meu ISP precisou preservar trechos da voz original para recuperar a clareza de palavras do produto. [Vozes](https://huggingface.co/hexgrad/Kokoro-82M/blob/main/VOICES.md) |
| Revisão da dicção | NVIDIA Parakeet TDT v3 | Comparar a transcrição das palavras críticas e os tempos com as marcas do roteiro. O fabricante registra diferença de desempenho entre variantes do português. Escutar a faixa acompanha a medição. [Modelo](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3) |
| Música instrumental sob medida | Google Magenta RealTime 2 e ACE-Step 1.5 | Procurar duas versões da mesma função dramática, uma textura sem bateria para a fala e outra com pulso para a retomada. Magenta permite controle por texto, áudio e MIDI. O ACE-Step gera a trilha localmente e tem pesos publicados sob MIT. [Magenta](https://github.com/magenta/magenta-realtime/blob/main/MODEL.md) · [ACE-Step](https://huggingface.co/ACE-Music/Ace-Step1.5) |
| Gesto de interface e confirmações | Kenney Interface Sounds e Plinkfx | Escolher entre clique seco, confirmação tonal e silêncio no gesto. Kenney oferece amostras CC0. Plinkfx disponibiliza sons CC0 e exportação WAV com variações reproduzíveis. [Kenney](https://kenney.nl/assets/interface-sounds) · [Plinkfx](https://github.com/maximilianfeix/plinkfx) |
| Ambiência e material real | Som direto, gravação própria e Commons | Preservar uma textura contínua quando a trilha sair. Registrar origem, condição de uso e o intervalo de extração. Guardar em faixa separada o que deve acompanhar o corte. |
| Efeitos específicos da imagem | MMAudio | Experimentar recortes curtos quando o acervo falhar. Ouvir o resultado isolado e conferir sincronismo com o quadro de origem. Verificar as licenças do modelo e dos componentes exatos antes de uso comercial. [Repositório e limites](https://github.com/hkchengrex/MMAudio/blob/main/README.md) |

VibeVoice Realtime da Microsoft permite experimentar português, e a documentação indica que o modelo foi feito principalmente para inglês. MusicGen e AudioGen do Meta AudioCraft têm pesos sob CC BY-NC. Para banco gratuito, Mixkit permite trilhas e efeitos em anúncios on-line sob as condições dos itens. Guardar a licença junto ao material e conferir se ela permite entrega de arquivos separados antes de disponibilizar faixas. [Microsoft](https://github.com/microsoft/VibeVoice/blob/main/docs/vibevoice-realtime-0.5b.md) · [Meta](https://github.com/facebookresearch/audiocraft#license) · [Trilha Mixkit](https://mixkit.co/license/modal/musicFree/) · [Efeitos Mixkit](https://mixkit.co/license/modal/sfxFree/).

## Aplicação editorial da Sol

A ficha [Sol - retomada-sonora](../04%20Refer%C3%AAncias/Decis%C3%B5es%20editoriais%20da%20Sol/Sol%20-%20retomada-sonora.md) documenta que a energia volta antes da fala entre 57 e 60 s. A identidade das fontes sonoras permanece indeterminada. O procedimento reaproveitável começa pela voz e pela imagem. Marque a palavra que precisa ser lembrada, segure a pausa com um fundo baixo e escolha um único sinal de retomada. A trilha pode entrar antes da frase quando anunciar a mudança ajuda o espectador. Segure a entrada se a camada disputar atenção com a palavra ou antecipar a conclusão cedo demais.

Em **Startups, 15,5 a 19 s**, compare a pergunta com a textura baixa e o retorno dos cartões com um ataque no quadro de origem. Julgue se quem assiste entende o que está sendo comparado. Em **Volta, 26,4 a 30,8 s**, reserve sons diferentes para encontrar a versão e restaurar a proposta. Ouça se a pessoa percebe as duas ações com os olhos fora da tela e verifique de novo junto da imagem. Em **Meu ISP, 6,9 a 13 s**, compare a fala isolada antes da mixagem. Peça a transcrição de “hotspot” e da frase que explica a rede. Só depois avalie tom, ênfase e conforto com a trilha. Registre a observação no instante exato e compare a passagem em volume equivalente.

A documentação sustenta a seleção dos candidatos. A qualidade para a Clicko ainda depende de escuta comparativa. [Remasterização sonora pelo MCP](../04%20Refer%C3%AAncias/Remasteriza%C3%A7%C3%A3o%20sonora%20pelo%20MCP.md) reúne os cortes e o que já foi medido.

## Ensaio de dicção em Meu ISP

Na fala de 8,90 a 11,37 s, a transcrição local recuperou “hotspot” na tomada original, no Kokoro com a grafia original, em Chatterbox PT-BR e em NVIDIA MagpieTTS. O Kokoro com a grafia “hót ispót” retornou “Watchspot”. O Magpie deixou cerca de 0,35 s antes da retomada final e coube na montagem. A tomada de Chatterbox ocupou 3,25 s entre os primeiros e os últimos sinais acima de −42 dB, cerca de 0,8 s além da janela.

O MCP preservou quatro faixas de fundo e o tratamento de voz ao montar a prévia de Magpie com 74 quadros, a 48 kHz e 24 bits. “Hotspot” continuou reconhecível na transcrição da mixagem. Compare a pronúncia direta antes de reescrever nomes foneticamente. Experimente o Magpie quando a pausa ajudar. O teste usa uma frase, sem escolha por escuta humana.

## Retorno de escuta da prévia de Meu ISP

O usuário descreveu a prévia do Magpie, 8,90 a 11,37 s, como ruim e estourada. A inspeção confirmou margem de pico no arquivo e encontrou uma camada de efeito de destaque com nível próximo ao da voz no intervalo. A transcrição havia recuperado a palavra central. Use uma referência de voz limpa, compare as camadas isoladas e confira conforto e dinâmica no mesmo nível de escuta antes de escolher a tomada.

A nova prévia usa a voz original e a trilha em segundo plano, com saída suave nos dois canais. O MCP preservou a janela de 74 quadros. O arquivo mede −19,90 LUFS, pico real de −7,10 dBTP e zero amostras no teto. O retorno do usuário avalia a primeira prévia. A mixagem revisada segue para escuta.

## Entonação da prévia revisada de Meu ISP

Na janela de 8,90 a 11,37 s, a voz isolada e a prévia apontam a mesma hierarquia. O começo concentra a altura da voz. A estimativa mediana em “nome” fica perto de 221 Hz na prévia, contra 165 Hz em “hotspot”. “Seu” ocupa cerca de 0,16 s e tem poucos quadros sonoros com altura medível. O artigo anterior a “hotspot” tem cerca de 5 dB a mais de energia nas janelas medidas. A pausa depois de “provedor” é de aproximadamente 0,12 s. Os tempos de palavra são estimativas de transcrição, e a sensação de ênfase pela escuta depende também de duração, ataque e timbre.

A direção para este texto é conversar na abertura, dar peso discreto a “seu” para marcar o benefício de usar a marca do provedor e deixar uma pausa de 0,16 a 0,20 s antes de nomear o produto. O artigo passa leve e a última palavra termina com articulação e uma queda de tom. A mixagem já permite ouvir a locução. Uma nova interpretação pode organizar melhor a atenção dentro da frase, com a voz seca primeiro e a trilha recuada na entrada de “hotspot”. O aceite é a pessoa conseguir explicar a diferença da rede e nomear o recurso depois de uma escuta. O ensaio mede uma frase e fundamenta uma proposta editorial.
