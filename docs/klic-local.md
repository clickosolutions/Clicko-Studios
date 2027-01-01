# Piloto de conversa local da KLIC

Perguntas de verificação: “Quantos seguidores tenho no Instagram?”, “Quantos inscritos tenho no YouTube?”, “Quais publicações estão agendadas?” e “Qual conteúdo apresentou melhor desempenho?”. O teste `npm run check:klic` usa registros sintéticos em memória para as consultas sociais e o modelo real para as perguntas de contexto. Não solicita sincronização externa. A resposta de agenda lista até oito envios futuros em horário de Brasília, não rascunhos locais ou itens já processados. Os números de audiência são da última medição disponível por perfil, não de uma leitura ao vivo.

Windows x64, CPU. Use somente com dados de teste. O comando inicia uma instância privada para uma conversa por vez. Não é um servidor de produção.

## Instalação em outra máquina

Diretório: `%LOCALAPPDATA%\Clicko\KlicPilot`, fora do repositório.

1. Baixe [llama.cpp b13879 para CPU x64](https://github.com/ggml-org/llama.cpp/releases/download/b13879/llama-b13879-bin-win-cpu-x64.zip). Antes de extrair, confira com Get-FileHash o SHA-256 do ZIP: `c4cc453e438a10185cd2599d47da7823fb86ef52264e41095539d109c12d2510`. Extraia em `runtime`, mantendo o executável e as DLLs juntos.
2. Baixe [Qwen3-0.6B-Q8_0.gguf](https://huggingface.co/Qwen/Qwen3-0.6B-GGUF/resolve/23749fefcc72300e3a2ad315e1317431b06b590a/Qwen3-0.6B-Q8_0.gguf) na raiz do diretório do piloto. O inicializador verifica o modelo e o executável por SHA-256.
3. Com as dependências da Clicko instaladas, execute `npm run check:klic`. O teste usa o modelo real, a autenticação de teste e um diretório temporário. Verifica transmissão, contexto e persistência, não a qualidade geral do modelo.
4. Mantenha FFmpeg e FFprobe no PATH ou em `%LOCALAPPDATA%\Clicko\KlicPilot\ffmpeg` com suas DLLs. O piloto inclui essa pasta apenas no processo local; sem FFmpeg os Studios não ficam prontos.
5. Execute `npm run dev:klic`, abra a URL indicada pelo perfil local e entre na KLIC. Encerre com `npm run dev:stop` em outro terminal do mesmo projeto, usando o mesmo CLICKO_LOCAL_DATA_DIR se personalizado. Para voltar ao perfil anterior, use `npm run dev:local`.

O piloto aceita texto e, com o pacote opcional, fala. Não envia o pedido ao Gemini em caso de falha. Imagens e geração de mídia não fazem parte desse provedor. O perfil local mantém a admissão financeira desativada para chamadas externas pagas.

## Voz opcional no piloto

Na pasta do piloto, crie um ambiente virtual Python 3.12 chamado `voice` com faster-whisper==1.2.1, kokoro-onnx==0.4.9 e soundfile==0.14.0. Instale os modelos fora do Git:

- Em `voice-assets`, coloque kokoro-v1.0.int8.onnx e voices-v1.0.bin da [distribuição Kokoro ONNX](https://github.com/thewh1teagle/kokoro-onnx/releases/tag/model-files-v1.0).
- Em `voice-assets/whisper`, coloque config.json, tokenizer.json, vocabulary.txt e model.bin do [Whisper Base multilíngue](https://huggingface.co/Systran/faster-whisper-base/tree/main).

O iniciador verifica os hashes dos pesos antes de habilitar o perfil. Sem ambiente de voz instalado, continua em modo texto. Com voz instalada, `npm run check:klic` testa as duas identidades em português, transcrição e resposta falada, sem microfone. A captura usa MediaRecorder WebM ou Ogg; o áudio do piloto passa por memória e pipes, sem arquivos temporários do worker. O texto enviado entra no histórico normal. O worker atende uma operação por vez e encerra após 90 s ocioso. Em caso de indisponibilidade de síntese, a interface ainda pode usar as vozes do navegador, cuja disponibilidade varia.

Na KLIC, abra o botão de ondas sonoras, autorize o microfone e escolha Feminina ou Masculina para a próxima resposta. O ícone de microfone isolado dita um rascunho. A preferência é salva neste navegador por usuário e ambiente.

O modelo recebe até seis mensagens recentes e referências selecionadas pelo backend, com limite de entrada e até 512 tokens de saída. Pedidos concorrentes ou acima dos limites recebem erro em vez de serem tratados como sucesso. Para aumentar a capacidade, medir a latência e a qualidade em português antes de escolher outro modelo e dimensionar réplicas.
