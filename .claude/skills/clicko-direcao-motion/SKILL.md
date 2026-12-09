---
name: clicko-direcao-motion
description: Dirige a continuidade do roteiro ao corte na Clicko. Use em transições, animação de formas, ritmo, decupagem, montagem sonora e sequências com aparência de apresentações animadas.
---

# Direção de motion na Clicko

Antes de animar, examine os quadros da abertura, da virada e da consequência em tamanho de celular, junto à referência. Julgue a composição em repouso. Onde o olhar cai primeiro? Que detalhe torna o objeto específico daquele mundo? O plano da virada muda escala, matéria, luz ou densidade por alguma razão? Se os três quadros têm a mesma hierarquia, experimente trocar ponto de vista ou meio visual antes de ajustar curvas. Preserve a escala e o enquadramento onde a comparação de estados precisa deles.

Escolha a ferramenta pela imagem que a sequência exige. Para dar peso a um objeto cotidiano, compare captação, 3D com luz e matéria próprias ou ilustração com linguagem definida. Para demonstrar um produto, reserve espaço para que se veja o controle e o resultado exato da ação. Abra a sequência sem som e investigue o que ainda depende do título para ser entendido. Use contraste para preparar a batida principal e permita que o quadro decisivo assente.

1. Abra a timeline e a revisão editorial do projeto. Leia a passagem no campo `continuity.joins`, observando as cenas, a prova e os vínculos ao roteiro dos dois lados.
2. Comece pela consequência que o público verá e decupe de trás para frente. Registre em `directionIntent.motionProgression` o estado herdado, a mudança visível, a consequência e a razão do enquadramento. Decida qual gesto, forma, silêncio ou som conduz a atenção entre os planos. Dê uma função às camadas que precisam se mover.
3. Busque pelo problema com `consultar_repertorio_motion`, por exemplo `oclusão`, `forma`, `ritmo` ou `parece imagem animada`. Leia a ficha pelo ID e abra a passagem da Sol indicada nela. Confira o que muda ao escolher um corte limpo, um movimento ou uma pausa.
4. Antes de alterar uma transição, use `consultar_folgas_emenda` e `simular_emenda` quando a escolha depende de mídia dos dois lados. Escolha composição quando controle de camadas, perspectiva ou matte for essencial. Confira quais recursos o ambiente oferece.
5. Revise uma janela que inclua preparação, corte e consequência. Registre quadro, leitura do espectador e razão para manter ou ajustar a passagem.

Quando trabalhar direto no repositório, as fichas de direção estão em `backend/app/services/studios/motion_direction_cards.json` e os guias técnicos em `backend/app/services/studios/motion_guides/`. Os guias técnicos descrevem ferramentas externas e são exemplos de implementação. Confira os recursos disponíveis e as permissões do projeto antes de executar comandos.
