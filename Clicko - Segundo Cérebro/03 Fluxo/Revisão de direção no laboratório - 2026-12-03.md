# Revisão de direção no laboratório Clicko

Foram usados materiais das produções locais de 1º de dezembro. As duas cenas de Lua são provas técnicas independentes. O ensaio gastou US$ 0 de API.

| Caso | Evidência | O que ainda precisa de revisão |
|---|---|---|
| Cinema no terraço | O teste simulou uma locução que atravessa o corte da primeira cartela. Na montagem, o diagnóstico usa quadros a 30 fps. | Ouvir a tomada original em uma avaliação futura. |
| Fases da Lua | A fala final acaba aos 14,63 s de um filme de 15 s. Sobram 0,37 s depois da fala. | Marcar quando a comparação fica legível. A pausa final sozinha não mede o tempo de leitura. |
| Guarda-chuva | A prévia cobre 7,5 a 10,5 s e tem áudio. O SSIM entre a prévia e o trecho exportado é 0,9932. O histórico reabriu no navegador e a prévia carregou. | Observar se o encaixe fica compreensível a velocidade normal e se o clique reforça a ação. |
| Botão perdido | A e B têm 16 s. B reduz a trilha em 9 dB, usando os mesmos efeitos e ambiente. | Escolher a mixagem por escuta comparativa. |
| Lua 2D e 3D | Python/Pillow renderizou 60 quadros. Node/Three.js renderizou 30 quadros, com esfera, luz direcional e câmera em movimento. O Chromium também abriu um contexto WebGL2 no contêiner. | Medir entendimento da relação entre Sol, Lua e observador. |

A integração da API foi ensaiada com resposta simulada, incluindo consulta a guia, histórico, controle de custo e recusa por etapa sem verba.

O teste mostra que uma mudança de ponto de vista pode mover a área iluminada em tela sem mudar a iluminação da esfera. Para testar se a metáfora ensina, preserve a fala e a duração e peça a alguém que explique o que mudou depois de uma única exibição.

Veja [Laboratório Clicko sem API - 2026-12-01](Laborat%C3%B3rio%20Clicko%20sem%20API%20-%202026-12-01.md), [Motion e aha estético](../01%20Dire%C3%A7%C3%A3o/Motion%20e%20aha%20est%C3%A9tico.md) e [Como a Clicko aprende com os cortes](Como%20a%20Clicko%20aprende%20com%20os%20cortes.md).

Implementação local validada na revisão [340aefb57](https://github.com/vexel-bot/res/commit/340aefb57).

## Segundo ensaio com a Clicko

A comparação de Lua conservou a narração e os 15 s. O novo plano mostra o que a Terra vê junto ao esquema da iluminação. Ao revisar os quadros, foi corrigida a posição da Terra para manter a relação entre a direção da luz e a fase observada. Vale manter essa checagem antes da exportação de explicações científicas.

Em Guarda-chuva, a vareta chega ao marcador no trecho do clique. O corte ainda pode deixar implícita a peça que recebe a vareta. Nas próximas decupagens, vale mostrar o objeto de encaixe e a ação no mesmo plano quando a clareza da montagem depender desse gesto.

Em Luz, a segunda tomada separa o nome da marca do convite. Em Botão perdido, a comparação troca a trilha e preserva as demais faixas. A escolha editorial depende de escuta sem informação sobre a variante. Ambos os ensaios foram preparados sem API paga.

Complemento do plano audiovisual publicado na revisão [de018bb26](https://github.com/vexel-bot/res/commit/de018bb26).
