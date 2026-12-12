# Como manter o cofre

Os dois cofres são pastas irmãs na branch `main` do repositório privado da Clicko. A equipe pode consultar os índices no navegador ou abrir cada pasta como um cofre separado no Obsidian. [Desenvolvimento](00%20In%C3%ADcio.md) · [Segundo Cérebro](../Clicko%20-%20Segundo%20C%C3%A9rebro/00%20In%C3%ADcio.md)

1. Se já tem o repositório no computador, atualize a `main` com `git pull --ff-only origin main`. Em um computador sem o projeto, clone o repositório com a sua conta da equipe.
2. No seletor de cofres do Obsidian, use **Abrir pasta como cofre** e escolha `Clicko - Desenvolvimento` dentro do clone. Repita para `Clicko - Segundo Cérebro`.
3. Abra `00 Início.md` em cada cofre. Antes de editar, atualize o clone. Inclua as notas no commit da tarefa e publique as mudanças no GitHub para que apareçam na próxima atualização da equipe.

## Registro de decisões

1. Quando uma mudança alterar a forma de usar ou operar um fluxo, atualize sua nota no [[Mapa do produto]]. Aponte para o código e para o teste que representa o comportamento.
2. Atualize o [[Roadmap]] com o estado e a evidência. Para uma funcionalidade validada só em desenvolvimento, anote o ambiente.
3. No [[Devlog]], registre **data, mudança, motivo, verificação, commit ou PR e próximo passo**. Faça a atualização junto com o código quando possível.

O Git guarda as notas Markdown dos dois cofres. As preferências do Obsidian ficam no diretório local `.obsidian`. Para indicar uma mídia de trabalho, use uma referência de acesso controlado. As menções a **acervo local** identificam mídias mantidas com a produção.

## Codex e Claude Code

O `AGENTS.md` contém a regra compartilhada de consulta e registro. O Codex e o Claude Code recente conseguem ler esse arquivo no projeto. Os métodos e as decisões ficam nas notas dos cofres.

A cópia pessoal anterior em `Documents/Clicko - Segundo Cérebro` pode servir de acervo de trabalho. Use `CLICKO_AUDIOVISUAL_VAULT` para localizar esse acervo quando precisar das mídias. Registre as atualizações que a equipe precisa receber na pasta versionada.

Exemplo. Em um teste de locução, o resultado da comparação entre duas leituras vai ao cofre audiovisual. Se o teste resultar também em uma nova opção de mixagem no Studio, a mudança do produto e sua verificação vão ao cofre técnico.
