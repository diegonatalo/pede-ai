### Testes

```bash
pnpm test
```

Usa [Vitest](https://vitest.dev) e Testing Library. As telas entram com testes a cada etapa. Os testes cobrem:

- **Valores e dados de exemplo:** formatação e leitura de valores em reais (sempre em centavos inteiros); consistência dos dados de exemplo (ids, categorias, preços, mapa sem sobreposição).
- **Regras de estado:** quem pode levar um item, uma comanda ou um chamado para o próximo estado, o que pode ser desfeito e quando a mesa pode fechar.
- **Conta de cada comanda:** itens divididos sem perder nem criar centavos, cancelados fora, taxa de serviço e couvert por pessoa, uma mesa com dois casais e uma amiga; a divisão de itens em partes.
- **Serviços da API:** o cliente só mexe na própria comanda, PIN e papel da equipe, cookies assinados, corpo das requisições conferido com zod.
- **Cliente e filas:** o carrinho; o polling (pausa com a aba escondida); as filas do garçom (confirmar, retirar, chamados, situação das mesas) e da cozinha (colunas por estado, filtro por estação).
- **Mesas e salão:** o link e o QR de cada mesa; a descrição do mapa em palavras; o mapa do salão; a edição do salão (mesas com nome único, mesa aberta não sai, mesa arquivada fica no histórico, mapa dentro da grade e cada mesa uma vez só).
- **Tempo de espera:** os percentis (iguais ao `percentile_cont`), quais preparos contam (só os que terminaram, sem os cancelados, os desfeitos, os de mais de 3 horas e os fora da janela de 30 dias), a hora do dia no fuso do restaurante, a troca de nível com poucas amostras e o peso de cada nível, a previsão do pedido (item mais lento, fila por estação, já em preparo, passou do p90), o texto para o cliente e para o leitor de tela, o atraso na cozinha e a lista de gargalos; os mesmos números na memória e no Postgres.
- **Números:** os números do dia (faturamento, ticket por pessoa, tempos médios de preparo e de entrega, mais pedidos); os períodos (hoje, ontem, 7 dias, mês, datas escolhidas, limites); as planilhas em CSV (ponto e vírgula, vírgula decimal, aspas, fuso, texto que viraria fórmula).
- **Contas e equipe:** o login das contas (criar, entrar, senha errada, e-mail repetido sem revelar quem tem conta); os e-mails da conta (o cadastro não abre sessão até confirmar pelo link, entrar sem confirmar manda um link novo, "esqueci minha senha" troca a senha, vale uma vez e encerra as outras sessões, envio pelo Resend, outbox ou terminal); a equipe com PIN pessoal (cadastro, PIN repetido, novo PIN que derruba as sessões abertas com o anterior, desativar e remover de vez, PINs errados de outros endereços nunca barram o PIN certo, nem o do dono, quem fez cada ação); "Sair de todos os aparelhos" encerra as sessões dos outros navegadores.
- **Telas:** do cliente (código da mesa, comanda, cardápio, carrinho, pedidos, conta com divisão, chamar o garçom), do garçom (login por PIN, agora, mesas), da cozinha (fila, esgotar item) e do gerente (números, QR codes, ajustes de taxa, couvert e confirmação, cardápio com criar, editar, ordenar e excluir em dois passos); a tela de erro.
- **Cardápio:** nome, preço e descrição validados, categoria só excluída vazia, ordem dentro da categoria, limites.
- **Exclusão e privacidade:** a exclusão de restaurante e de conta (só o dono, com confirmação, sem tocar nos outros restaurantes); a limpeza de dados pessoais (só mesas fechadas antes do prazo, valores mantidos, rodar de novo não muda nada) e a senha da rotina agendada.
- **Limites de acesso:** o limite de códigos errados por endereço (janela, falhas ao mesmo tempo, limpeza das contagens, endereço guardado só como HMAC).
- **Avisos no celular:** inscrição só do garçom e do gerente, só em serviços de push conhecidos, remoção só no próprio restaurante, mensagens, quem saiu da equipe e aparelho que sumiu saem da lista, aviso criptografado e assinado com VAPID.
- **Vários restaurantes:** o isolamento (dois restaurantes no mesmo banco, e nenhum vê ou muda nada do outro: mesas, comandas, itens, chamados, eventos, cardápio, equipe e PINs); o endereço de cada restaurante (a API recusa restaurante que não existe, e o login da equipe num restaurante não abre as telas de outro); o cadastro pela conta (endereço inválido, reservado ou repetido, limite por conta, o dono entrando como gerente sem PIN, e só no próprio restaurante).
- **Banco e camada de dados:** a escolha do banco (em produção fora da Vercel, só com `PEDE_AI_STORE` explícito, e o aviso no log de inicialização); o mesmo contrato roda na memória e, com `TEST_DATABASE_URL`, no Postgres, sempre no CI; cada gravação numa transação; tentativas de novo quando duas gravações se cruzam.
- **Regras pela API:** da conta (nome com limite, excluir a conta só com a senha) e da mesa (abrir e fechar a mesa, código de 6 dígitos que erros de outros endereços nunca travam, limite de 10 pedidos por comanda a cada 5 minutos pelo celular, limite de 20 comandas abertas por mesa pelo celular (5 por celular), com a equipe abrindo até 60, de 2 chamados abertos por comanda, de um chamado a cada 30 segundos e de 3 chamados por comanda e 6 por mesa a cada 5 minutos, contando os que o próprio cliente encerrou, confirmação do primeiro pedido, item esgotado, divisão, chamados e o registro de eventos).

Para reexecutar ao salvar: `pnpm test:watch`.

Os testes de ponta a ponta (Playwright, em `e2e/`) abrem o app no Chromium contra o build de produção; cada teste cria a própria conta e o próprio restaurante pela API, como um dono faria. Eles conferem:

- **Páginas:** abrem sem erros; a página inicial carrega as fotos e leva ao cadastro (sem rolar para o lado no celular); os endereços da antiga demonstração não existem mais; a política de privacidade e os termos de uso abrem pela página inicial; a 404 leva de volta ao início; as telas abrem pelo endereço do restaurante (`/r/demo/...`) e avisam quando ele não existe.
- **Conta e restaurante:** a conta só é criada depois de aceitar os termos (pela tela e pela API); o dono criando a conta, confirmando pelo link do e-mail, saindo e entrando de novo; o e-mail repetido, que responde igual a um cadastro novo e avisa a dona da conta; o dono cadastrando o restaurante, entrando como gerente pela conta e usando o próprio PIN num aparelho do restaurante (onde o PIN da demo não entra); o dono excluindo um restaurante e a própria conta (senha errada não apaga nada).
- **Mesa e conta:** dois casais e uma amiga na mesma mesa, cada um com a sua comanda, dividindo um vinho em partes diferentes e conferindo o total de cada conta centavo a centavo até o garçom receber e fechar a mesa; o pedido pela tela com dois celulares na mesma mesa (cada um vê só os próprios pedidos, o estado atualiza sozinho e nada se perde ao recarregar); quem erra o código em várias mesas sendo barrado enquanto outro endereço entra normalmente.
- **Garçom, cozinha e bar:** o chamado do garçom do celular até a tela dele; a cozinha e o bar preparando pela fila e esgotando um item enquanto o cliente acompanha; o garçom abrindo a mesa, confirmando, entregando, recebendo e fechando enquanto o cliente acompanha pelo celular.
- **Tempo de espera:** com um histórico curto de preparos, o cliente vê quando o pedido deve sair, a cozinha vê o item atrasado e o gerente vê os gargalos (com o axe nos dois temas e sem rolar para o lado em 320 px); sem histórico, nenhuma previsão aparece.
- **Gerente:** cadastrando um garçom que entra com o próprio PIN e perde o acesso ao ser desativado ou ao ganhar um PIN novo; criando e tirando mesas e ajustando o mapa; mudando o nome do restaurante; trocando o período dos números e baixando a planilha de itens; montando o cardápio de um restaurante novo (categoria, item, ordem, preço, exclusão) com o cardápio do cliente mudando na hora.
- **E-mails da conta:** o link de confirmação que já entra, o link inventado ou vencido, o reenvio, o "esqueci minha senha" de ponta a ponta (o link vale uma vez e tira os outros aparelhos) e a mesma resposta para e-mail sem conta. Nenhum e-mail sai de verdade: o servidor do teste grava cada um num arquivo, de onde o teste tira o link.
- **Fluxo completo pela API**, com aparelhos separados: o garçom abre a mesa, o cliente entra com o código e pede, a cozinha prepara, o garçom entrega e fecha a mesa.
- **Acessibilidade:** o [axe](https://github.com/dequelabs/axe-core) (WCAG 2.1, níveis A e AA) nas telas principais (página inicial, entrada, conta, recuperar e redefinir a senha, confirmar o e-mail, páginas legais, 404 e as telas do cliente, do garçom, da cozinha e do gerente), nos temas claro e escuro.

```bash
pnpm exec playwright install chromium   # só na primeira vez
pnpm test:e2e                           # gera o build e testa contra ele
```
