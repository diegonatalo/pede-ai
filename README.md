<!-- Arquivo gerado pelo readme-kit. Não edite aqui: altere docs/readme/ e rode "readme-kit build". -->
<div align="center">

<img src="docs/assets/banner.svg" alt="Pede Aí: Pedidos pela mesa, comanda para cada pessoa e conta dividida. Stack: Next.js 16, React 19, TypeScript 6, Tailwind CSS 4" width="100%" />

<a href="https://dn-pede-ai.vercel.app"><img src="docs/assets/btn-demo.svg" alt="Abrir o app ↗" height="46" /></a>

[![CI](https://github.com/diegonatalo/pede-ai/actions/workflows/ci.yml/badge.svg)](https://github.com/diegonatalo/pede-ai/actions/workflows/ci.yml)
![Next.js](https://img.shields.io/badge/Next.js_16-000000?style=flat-square&logo=nextdotjs&logoColor=white)
![React](https://img.shields.io/badge/React_19-20232a?style=flat-square&logo=react&logoColor=61dafb)
![TypeScript](https://img.shields.io/badge/TypeScript_6-3178c6?style=flat-square&logo=typescript&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS_4-06b6d4?style=flat-square&logo=tailwindcss&logoColor=white)
![Status](https://img.shields.io/badge/status-em_constru%C3%A7%C3%A3o-c2410c?style=flat-square)
![Licença](https://img.shields.io/badge/licen%C3%A7a-MIT-16a34a?style=flat-square)

<a href="#como-funciona">Como funciona</a> · <a href="#rodando-localmente">Rodando localmente</a> · <a href="#próximos-passos">Próximos passos</a>

</div>

## Sobre

O Pede Aí é um sistema de pedidos para restaurantes. Cada mesa tem um QR code: o cliente escaneia, abre a própria comanda e pede pelo celular. Os itens vão para a fila da cozinha ou do bar, o garçom é avisado quando ficam prontos e leva até a mesa. Pelo app, o cliente também chama o garçom para tirar dúvidas ou pedir a conta.

O caso central é a mesa compartilhada: dois casais ou um grupo de amigos, cada pessoa com a sua comanda, e a conta dividida por comanda (inclusive o item que foi dividido entre várias).

O projeto está em construção, como portfólio.

**Stack:** Next.js 16 · React 19 · TypeScript 6 · Tailwind CSS 4 · drizzle-orm · Neon Postgres · Resend · Vitest 5 · @playwright/test

## Destaques

- **Restaurantes isolados.** A camada de dados é criada para um restaurante e toda consulta filtra por ele; um teste confere dois restaurantes no mesmo banco.
- **Conta em centavos inteiros.** A conta sai por comanda, com itens divididos em partes sem perder nem criar centavos, taxa de serviço e couvert.
- **Gravações sem conflito.** Cada mesa tem uma versão: se outra gravação chegou antes, o app relê e tenta de novo, sempre numa transação.
- **Acesso protegido.** PIN pessoal guardado só como HMAC e limite de tentativas por endereço de internet, que nunca barra quem acerta.
- **Testes de ponta a ponta.** Vitest com o mesmo contrato na memória e no Postgres, Playwright contra o build de produção e axe (WCAG 2.1 A e AA) nos temas claro e escuro.

## Funcionalidades

- **QR code na mesa.** O cliente escaneia, entra com o código da mesa e faz o pedido pelo celular.
- **Comanda por pessoa.** Casais e grupos na mesma mesa, cada um com a própria comanda.
- **Cozinha e bar.** Cada estação vê a própria fila e avisa quando o item fica pronto.
- **Tempo de espera.** O cliente vê quando o pedido deve sair, a cozinha vê o que atrasou e o gerente vê os gargalos, pelos tempos reais de preparo.
- **Garçom avisado.** Itens prontos para retirar e chamados da mesa (dúvida ou conta) num só lugar.
- **Conta dividida.** A conta sai por comanda, com itens divididos, taxa de serviço e couvert.
- **QR code e mapa.** Folha de QR codes para imprimir, um por mesa, e o mapa do salão com a mesa, os banheiros e o caixa.

## Como funciona

| Conceito | Regra |
|---|---|
| **Sessão da mesa** | O garçom abre a mesa quando o grupo senta. Só dá para pedir com a mesa aberta e o código de 6 dígitos. A mesa fecha com todas as comandas pagas ou canceladas; se ainda falta entregar algum item (inclusive um pedido que espera a confirmação), a tela diz quantos e pergunta antes, e o servidor recusa fechar sem essa confirmação. |
| **Comanda** | Cada pessoa (ou aparelho) tem a sua. O primeiro pedido de cada comanda passa pela confirmação do garçom. Pelo celular, cada aparelho abre até 5 comandas e a mesa chega a 20 abertas; daí em diante quem abre é o garçom, até 60 por mesa, então um cliente que esgota as vagas não trava a mesa. |
| **Item** | Enviado → em preparo → pronto → retirado → entregue. Cada item vai para a cozinha ou para o bar. "Retirei" tocado por engano se desfaz em "Devolver ao balcão", até a entrega. |
| **Pedido pela equipe** | Para quem está sem celular, o garçom ou o gerente abre a comanda na própria mesa ("Abrir comanda") e lança o pedido ("Lançar pedido"), que vai direto para a cozinha e o bar, sem confirmação. O pedido pela metade fica guardado na tela enquanto a pessoa atende outra coisa. Com a conta já pedida, a equipe reabre a comanda antes ("Reabrir para pedir mais"). O reenvio depois de uma queda de rede não duplica o pedido. |
| **Cancelar e recusar** | O cliente cancela sozinho até o preparo começar, e o garçom também, em "Ver comanda", na aba Mesas. Depois disso, inclusive com o item já entregue ("Tirar da conta"), só o gerente. O garçom ou o gerente recusa o primeiro pedido de uma comanda, que continua aberta e volta a esperar a confirmação no pedido seguinte. A cozinha recusa o que ainda não começou ("Acabou") e, no mesmo toque, pode tirar o prato do cardápio; o garçom recebe o aviso "Avisar a mesa" até dizer que avisou. A comanda inteira o garçom cancela se nada dela começou a ser preparado; depois, só o gerente, e um item dividido com outra comanda precisa antes ficar só com quem pediu ("Dividir ou passar"). A equipe sempre escolhe um motivo numa lista curta, em dois toques, e o cliente vê o motivo no pedido dele. O que é cancelado em preparo ou pronto vira um aviso de 5 minutos na cozinha. As regras ficam em `lib/cancellation.ts`, usadas pelas telas e pelo servidor. |
| **Cardápio** | O gerente cria, edita, ordena e exclui categorias e itens (nome, descrição, preço, cozinha ou bar) na seção Cardápio, e o cliente vê na hora. Categoria só é excluída vazia, e excluir pede confirmação. Cada pedido guarda o nome e o preço do momento, então mudar o cardápio não muda contas abertas. Limite de 30 categorias e 300 itens por restaurante. |
| **Salão** | Em Ajustes, o gerente cria, renomeia, ordena e tira mesas do salão, e desenha o mapa (opcional) numa grade: mesas, cozinha, bar, banheiros, caixa e entrada, movidos e redimensionados por botões e salvos de uma vez. O desenho pela metade não some se outra pessoa mexe no salão enquanto isso; se o mapa salvo mudou, a tela avisa antes de salvar por cima. Mesa aberta não sai do salão; a que sai some das telas e do QR, mas fica guardada para o histórico de vendas. A quantidade de lugares não é guardada, porque muda no dia a dia. |
| **Números** | O gerente escolhe o período (hoje, ontem, últimos 7 dias, este mês ou datas à escolha, até um ano) e vê faturamento, comandas pagas, pessoas atendidas, média por pessoa, mesas, itens, tempos médios, os mais pedidos e os cancelamentos por motivo. Baixa duas planilhas em CSV (uma linha por item ou por comanda, com taxa, couvert e total), no jeito que o Excel em português abre direto; texto que começaria uma fórmula (`=`, `+`, `-`, `@`) ganha um `'` na frente. O período e as datas das planilhas seguem o fuso do aparelho. As linhas da planilha só são lidas ao baixar, em partes e em fluxo, e um período que já acabou não é relido a cada pedido novo. |
| **Tempo de espera** | Cada item mede o tempo do início do preparo até ficar pronto ("Não estava pronto" continua o mesmo preparo, contado desde o começo; devolver ao balcão mantém o horário em que ficou pronto). Com os preparos dos últimos 30 dias, o app calcula a mediana (p50) e o tempo de 9 em cada 10 preparos (p90) por item, por estação (cozinha ou bar) e por hora do dia (fuso de São Paulo). No Postgres a conta é feita no banco (`percentile_cont` com `GROUPING SETS`), sem carregar as mesas; na memória, com as mesmas regras, e os dois passam pelo mesmo teste de contrato. Um nível com menos de 5 preparos usa o de cima (item → estação → restaurante); com mais, é puxado para ele com peso n/(n+5). O pedido do cliente mostra "Sai em ~N min" (ou uma faixa, de 5 em 5 acima de 10 min): o item mais lento do pedido, descontado o que já passou no preparo, mais o tempo típico da estação para cada leva de 3 itens à frente na fila. Sem dados do restaurante, ou depois do p90, a previsão some. A cozinha vê "Atrasado" no item em preparo há mais tempo que o p90 dele, e o gerente vê os "Gargalos da cozinha" em Números: itens, estações e horários mais demorados, com quantos preparos sustentam cada número. Os números ficam guardados por um minuto em cada servidor. |
| **Conta do dono** | O dono do restaurante cria a conta ou entra em `/entrar`, com e-mail e senha (Better Auth; senha guardada só como hash, sessões no banco). Sem o cookie da sessão, `/conta` manda direto para `/entrar` (`proxy.ts`) e volta depois de entrar. O e-mail é confirmado por um link (pelo [Resend](https://resend.com)) antes do primeiro acesso, e "Esqueci minha senha" manda um link para escolher uma senha nova, que tira a conta dos outros aparelhos. Sair da conta fecha também, naquele aparelho, a tela do gerente aberta pelo dono; "Sair de todos os aparelhos" fecha em todos, sem mudar o PIN. O cadastro com um e-mail que já tem conta responde igual a um novo e avisa a dona da conta por e-mail. |
| **Equipe** | Cada pessoa tem o próprio PIN de 6 dígitos, criado pelo gerente na seção Equipe e mostrado uma vez só. O banco guarda só uma chave derivada do PIN (HMAC com a chave do app). Cada ação registra quem fez; quem é desativado, ou tem o PIN trocado, perde o acesso na hora nos aparelhos em que tinha entrado (o gerente que troca o próprio PIN continua no aparelho em que está). Quem foi desativado pode ser removido de vez ("Remover", com confirmação): nome, papel e PIN saem do banco, e o registro das ações fica só com o id. O gerente pode usar qualquer tela; as outras pessoas, só a do próprio papel. A equipe vai até 100 pessoas, contando as desativadas. |
| **Acesso** | O celular do cliente e o da equipe guardam um cookie assinado. O do cliente lembra também as comandas das últimas 3 mesas em que ele esteve: quem muda de mesa e volta, com o código, encontra a comanda de antes. A equipe escolhe o próprio nome e entra com o PIN pessoal, e o cookie guarda quem entrou em cada tela. Cada entrada vale 12 horas, contadas dela: outra pessoa entrar em outra tela do mesmo aparelho não renova as que já estavam abertas. Os erros contam por endereço de internet, nunca só pela pessoa ou pela mesa: errar de um lugar nunca impede quem sabe o PIN ou o código de entrar de outro. Cinco PINs errados de um mesmo endereço contra a mesma pessoa param o login dela só a partir daquele endereço, por 15 minutos. Na seção Equipe, o gerente vê quantos PINs errados cada pessoa tem e destrava (gerar um PIN novo também destrava). A mesa não trava; depois de 15 códigos errados em 10 minutos somando todas as mesas, o mesmo endereço de internet só entra com o código certo: um erro a mais responde "muitas tentativas", e com 30 erros nada mais é conferido até a janela passar. Assim, quem divide a rede (o Wi-Fi do restaurante ou o IP compartilhado da operadora) e sabe o código não fica de fora. O mesmo vale para os PINs errados de um endereço, somando todas as pessoas (contado por endereço de internet, guardado só como HMAC e apagado pela rotina diária). As consultas públicas (situação da mesa, nomes do login e o cardápio fora da mesa) têm um teto alto por endereço, de 1.200 por minuto, e nenhum envio passa de 64 KB. Quem já entrou também tem um teto de mudanças por minuto: 240 por pessoa da equipe, 60 por aparelho de cliente e 30 por conta de dono. Todo bloqueio (PIN, código da mesa e login da conta) diz em texto quanto falta esperar e a hora em que libera; o erro que bloqueia já avisa o bloqueio, e o PIN errado que vem antes dele avisa que o próximo bloqueia. Pelo celular, cada comanda manda até 10 pedidos a cada 5 minutos; a equipe lança sem esse limite. |
| **Avisos no celular** | Na tela do garçom, "Ligar avisos" inscreve o aparelho (Web Push, sem serviço pago): pedido para confirmar, item pronto, item recusado pela cozinha e chamado de cliente chegam mesmo com a tela apagada, e tocar no aviso abre a tela do garçom. O envio acontece depois da resposta (`after` do Next), com validade de 5 minutos. Só aceita endereços dos serviços de push dos navegadores (Google, Mozilla, Apple e Windows). Sair da tela do garçom desliga os avisos daquele restaurante no aparelho, e quem entra depois vê só o estado dos próprios. Quem trabalha em dois restaurantes com o mesmo celular recebe os avisos dos dois, e desligar um não mexe no outro. Sem conexão, a tela diz que a pessoa ainda não saiu, e os avisos continuam. Desativar ou remover alguém apaga na hora os aparelhos dessa pessoa, e o PIN novo e "Sair de todos os aparelhos" também (o gerente que troca o próprio PIN segue com os avisos no aparelho em que está). Os avisos param junto com o acesso, 12 horas depois da entrada, e voltam quando a pessoa entra de novo; os aparelhos que sumiram saem no próximo envio. No iPhone, só com o site adicionado à tela de início: a tela diz como fazer, e o atalho abre a tela da equipe daquele restaurante. |
| **Vários restaurantes** | Cada restaurante tem endereço próprio (slug) e o próprio salão, cardápio, equipe, mesas e eventos. A camada de dados é criada para um restaurante e toda consulta filtra por ele: nada de um aparece ou muda no outro, nem pelo id. As telas ficam no endereço do restaurante (`/r/<slug>/mesa/<id>`, `/r/<slug>/garcom`, `/r/<slug>/cozinha`, `/r/<slug>/gerente`), o QR de cada mesa aponta para lá e o login da equipe vale só no restaurante em que foi feito. Sem o restaurante no endereço, a API responde 404. |
| **Cadastro do restaurante** | Em `/conta`, o dono cria o restaurante com nome e endereço (até 3 por conta, por enquanto). Ele nasce com o salão e o cardápio de exemplo, e o dono entra na equipe como gerente: pela conta, abre a tela do gerente sem PIN; nos aparelhos do restaurante, usa o PIN de 6 dígitos mostrado uma vez no cadastro. O dono não pode ser desativado pela equipe. |
| **Excluir** | Em `/conta`, o dono corrige o nome da conta, baixa um JSON com a conta e tudo dos restaurantes dela ("Baixar meus dados", sem senha, PINs nem códigos de mesa; o arquivo sai em fluxo, lido em partes) e exclui um restaurante digitando o endereço dele de novo, ou a conta inteira confirmando a senha (os restaurantes vão junto). Tudo é apagado de verdade, sem volta: cardápio, mesas, equipe, pedidos e números. O nome do restaurante muda nos Ajustes do gerente; o endereço, não, para não invalidar os QR codes. |
| **Privacidade (LGPD)** | Páginas `/privacidade` e `/termos` em linguagem simples (o restaurante é o controlador dos dados dos clientes; o Pede Aí, o operador). O dono aceita os termos ao criar a conta, e de novo quando a versão (`TERMS_VERSION` em `lib/terms.ts`) muda; a versão aceita e a data ficam na conta. Só cookies necessários (mesa, equipe, conta). 30 dias depois que a mesa fecha (ou, se ninguém fechar, 30 dias depois de cada um ser escrito), o nome da comanda vira "Cliente" e observações e recados são apagados; valores e horários ficam para os números. A rotina (`lib/privacy-cleanup.ts`) roda todo dia por `/api/cron/privacy` (agendada no GitHub Actions e protegida por `CRON_SECRET`) e também depois das ações da equipe, no máximo uma vez por hora, sem depender só do agendador. No login, sessões e links vencidos e cadastros não confirmados há 7 dias são apagados depois de cada login e na rotina diária (`lib/auth-cleanup.ts`), e os e-mails da conta saem depois da resposta, para o tempo não revelar quem tem conta. |
| **Fotos** | As fotos da página inicial são do [Unsplash](https://unsplash.com/license) (uso livre, inclusive comercial), em `public/images/landing/`, servidas pelo `next/image` no tamanho de cada tela. |
| **Visual** | Identidade própria: papel quente, tinta café e laranja-tomate, com tema escuro que segue o sistema. Títulos em Bricolage Grotesque e texto em Geist. Cores de estado (sucesso, atenção, perigo, informação) e estilos de botão, campo, cartão e aviso ficam centralizados (`app/globals.css` e `components/ui/styles.ts`). Cada item do cardápio tem o espaço da foto; sem foto, aparece a ilustração de um prato (`public/images/menu-placeholder.svg`). |
| **Duas pessoas ao mesmo tempo** | Cada mesa tem uma versão. Uma gravação só vale se ninguém gravou a mesma mesa desde a leitura; se gravou, o app relê e tenta de novo. O cardápio e o salão seguem a mesma regra, com o número do último evento que mexeu neles no lugar da versão: dois gerentes editando juntos, ou a cozinha esgotando um item no meio da edição, não apagam a mudança um do outro. Nos ajustes e na equipe, cada gravação leva só o que mudou. No Postgres, uma trava por restaurante faz os eventos ficarem visíveis na ordem do número deles, para a consulta periódica das telas não pular nenhum. |
| **Sem conexão na hora do pedido** | Quando a tela fica uns 10 segundos sem resposta do servidor, as telas do cliente e da equipe avisam que podem estar desatualizadas, com a hora da última atualização; o aviso some sozinho. O celular sorteia um id para o pedido (e para a comanda nova) e o repete se a pessoa reenviar. Se o primeiro envio já tinha chegado, o servidor devolve o mesmo pedido em vez de criar outro; se os itens mudaram desde então, ele avisa que o anterior já chegou. |
| **Conta** | Calculada por comanda, em centavos inteiros: itens próprios, partes de itens divididos (de 1 a 10 partes por comanda, limite que o servidor também confere), taxa de serviço e couvert. O cliente divide ou passa um item pelo celular, e o garçom ou o gerente em "Ver comanda", na aba Mesas ("Dividir ou passar"), inclusive o que foi pedido sem celular. Em "Ver comanda", o garçom ou o gerente tira a taxa de serviço de uma comanda, ou volta a cobrar, até ela ser paga: o cliente vê a conta sem a taxa, as outras comandas não mudam e o registro guarda quem fez. Ali também aparece quantas pessoas a comanda cobre (o número que quem abriu a comanda disse, e que multiplica o couvert), e a equipe corrige o número até o pagamento. Marcar como paga pede confirmação com o nome e o valor (e avisa se há pedido esperando a confirmação do garçom, que ainda não foi para o preparo), e só vale se o total ainda é o que a tela mostrava: se a conta mudou, o servidor recusa e a tela mostra o total novo. Ao marcar, os valores daquele momento (itens, taxa, couvert e total) ficam gravados: mudar a taxa ou o couvert depois não muda a conta paga nem o faturamento. Comandas pagas antes de isso existir seguem calculadas com a configuração atual. Item com parte já paga não muda mais de divisão nem pode ser cancelado, por ninguém, antes de o gerente desfazer o pagamento. Se foi engano, o gerente desfaz o pagamento na tela dele (em dois passos), enquanto a mesa está aberta: a comanda volta para "Conta pedida" e o registro guarda o pagamento e o desfazer. |

## Rodando localmente

Requer [Node.js](https://nodejs.org) 24 ou mais novo e [pnpm](https://pnpm.io).

```bash
git clone https://github.com/diegonatalo/pede-ai.git
cd pede-ai
pnpm install
pnpm dev        # http://localhost:3000
```

| Comando | O que faz |
|---|---|
| `pnpm dev` | Servidor de desenvolvimento |
| `pnpm build` | Checa os tipos e gera o build de produção |
| `pnpm start` | Serve o build de produção |
| `pnpm lint` | Roda o ESLint |
| `pnpm test` | Roda os testes (Vitest) |
| `pnpm test:coverage` | Roda os testes com relatório de cobertura |
| `pnpm test:watch` | Reexecuta os testes ao salvar |
| `pnpm test:e2e` | Roda os testes de ponta a ponta (Playwright) |
| `pnpm db:generate` | Gera uma migração nova a partir de `lib/db/schema.ts` |
| `pnpm db:migrate` | Aplica as migrações no banco do `.env.local` (a branch `dev` do Neon) |

### Variáveis de ambiente

Todas são opcionais no `pnpm dev`: sem banco, os dados ficam na memória do servidor. O `pnpm start` fora da Vercel pede a `PEDE_AI_STORE`. Copie o `.env.example` para `.env.local`; a `DATABASE_URL` dele é a de uma branch `dev` do Neon, nunca a de produção.

<details>
<summary>Ver as 12 variáveis</summary>

| Variável | Descrição | Se não definir |
|---|---|---|
| `DATABASE_URL` | Postgres (Neon) com pooling, usado pelo app. Criada pela integração Neon da Vercel. No computador, o nome do banco precisa terminar em `_dev`. | Dados na memória |
| `DATABASE_URL_UNPOOLED` | Conexão direta, usada pelas migrações (`pnpm db:migrate`). | Usa a `DATABASE_URL` |
| `PEDE_AI_STORE` | `postgres` para usar o banco da `DATABASE_URL` fora da Vercel (no `pnpm dev`, a branch `dev` do `.env.local`), ou `memory`. **Obrigatória no `pnpm start` fora da Vercel**: em produção, a memória só vale pedida de propósito, e o log de inicialização avisa que os dados somem ao reiniciar. O E2E define `memory` sozinho se ela faltar (no CI, roda no Postgres). | No `pnpm dev`, memória; no `pnpm start`, o servidor não sobe |
| `TEST_DATABASE_URL` | Banco de teste (um branch do Neon) para rodar os testes do store no Postgres. Cada teste apaga as tabelas: use um nome como `pede_ai_dev_test`; fora de `_dev` e `_dev_test`, é recusado. No CI, é o Postgres descartável do `ci.yml`, então esses testes sempre rodam lá. | Testes do Postgres pulados (no computador) |
| `SESSION_SECRET` | Chave que assina os cookies do cliente e da equipe e, sem `BETTER_AUTH_SECRET`, também as sessões das contas. Também embaralha o IP nas contagens de tentativas. **Obrigatória na Vercel**: lá há várias instâncias, e cada uma geraria a própria chave (as sessões cairiam e o limite de login contaria separado). | Gera uma chave aleatória a cada início do servidor |
| `CRON_SECRET` | Senha da rotina diária de privacidade (`/api/cron/privacy`). Vai na Vercel e, com o mesmo valor, nos segredos do repositório no GitHub: o workflow `privacy-cleanup.yml` chama a rota todo dia às 6h de Brasília. | A limpeza não roda |
| `VAPID_PUBLIC_KEY` e `VAPID_PRIVATE_KEY` | Chaves dos avisos no celular da equipe (Web Push). Gere uma vez com `pnpm exec web-push generate-vapid-keys` e ponha na Vercel. A privada fica só no servidor. | A tela do garçom não oferece avisos |
| `VAPID_SUBJECT` | Contato do dono do app para os serviços de push (`mailto:...` ou um endereço https). | O endereço do site |
| `BETTER_AUTH_SECRET` | Chave só do login das contas (Better Auth), se quiser separada da `SESSION_SECRET`. | Usa a `SESSION_SECRET` |
| `RESEND_API_KEY` | Chave do [Resend](https://resend.com) (permissão "Sending access"), para os e-mails de confirmação e de troca de senha da conta do dono, enviados por `nao-responda@mail.diegonatalo.dev`. | Em desenvolvimento, o e-mail (com o link) aparece no terminal do `pnpm dev`; na Vercel, o cadastro e o "esqueci minha senha" dão erro |
| `BETTER_AUTH_URL` | Endereço do site para o login, se for diferente do `NEXT_PUBLIC_SITE_URL`. | Na Vercel, o endereço do site; no computador, `localhost` em qualquer porta |
| `NEXT_PUBLIC_SITE_URL` | URL pública do site, usada nas tags Open Graph, no `robots.txt` e no `sitemap.xml`. Sem barra no final. | Usa `https://dn-pede-ai.vercel.app` |

</details>

### Testes

```bash
pnpm test
```

Usa [Vitest](https://vitest.dev) e Testing Library. As telas entram com testes a cada etapa. Os testes cobrem:

- **Valores e dados de exemplo:** formatação e leitura de valores em reais (sempre em centavos inteiros); consistência dos dados de exemplo (ids, categorias, preços, mapa sem sobreposição).
- **Regras de estado:** quem pode levar um item, uma comanda ou um chamado para o próximo estado, o que pode ser desfeito e quando a mesa pode fechar (com item não entregue, só com a confirmação); quem cancela item e comanda em cada ponto, os motivos de cada papel, o item pago que ninguém cancela, a recusa do primeiro pedido e a da cozinha.
- **Conta de cada comanda:** itens divididos sem perder nem criar centavos, cancelados fora, taxa de serviço e couvert por pessoa, a comanda sem taxa de serviço, o número de pessoas corrigido pela equipe (inclusive ao mesmo tempo que o pagamento), uma mesa com dois casais e uma amiga; a divisão de itens em partes, pelo cliente e pela equipe; a conta paga que não muda depois (taxa, couvert e divisão); o pagamento recusado quando o total mudou, e desfeito só pelo gerente.
- **Serviços da API:** o cliente só mexe na própria comanda, PIN e papel da equipe, cookies assinados, corpo das requisições conferido com zod.
- **Cliente e filas:** o carrinho; o polling (pausa com a aba escondida, nenhuma mudança perdida quando algo é gravado durante a leitura, e o aviso de tela desatualizada quando o servidor não responde); o cardápio que só vai de novo ao celular quando muda; a comanda que volta quando o celular troca de mesa e retorna; as filas do garçom (confirmar, avisar a mesa, retirar, chamados, situação das mesas) e da cozinha (colunas por estado, filtro por estação, lugar mantido ao dividir um item, aviso do que foi cancelado no meio do preparo).
- **Mesas e salão:** o link e o QR de cada mesa; a descrição do mapa em palavras; o mapa do salão; a edição do salão (mesas com nome único, mesa aberta não sai, mesa arquivada fica no histórico, mapa dentro da grade e cada mesa uma vez só).
- **Tempo de espera:** os percentis (iguais ao `percentile_cont`), quais preparos contam (só os que terminaram, sem os cancelados, os desfeitos, os de mais de 3 horas e os fora da janela de 30 dias), a hora do dia no fuso do restaurante, a troca de nível com poucas amostras e o peso de cada nível, a previsão do pedido (item mais lento, fila por estação, já em preparo, passou do p90), o texto para o cliente e para o leitor de tela, o atraso na cozinha e a lista de gargalos; os mesmos números na memória e no Postgres.
- **Números:** os números do dia (faturamento, ticket por pessoa, tempos médios de preparo e de entrega, mais pedidos, cancelamentos por motivo); os períodos (hoje, ontem, 7 dias, mês, datas escolhidas, limites); as planilhas em CSV (ponto e vírgula, vírgula decimal, aspas, fuso, texto que viraria fórmula), lidas em partes e só ao baixar.
- **Contas e equipe:** o login das contas (criar, entrar, senha errada, e-mail repetido sem revelar quem tem conta); os e-mails da conta (o cadastro não abre sessão até confirmar pelo link, entrar sem confirmar manda um link novo, "esqueci minha senha" troca a senha, vale uma vez e encerra as outras sessões, envio pelo Resend, outbox ou terminal); a equipe com PIN pessoal (cadastro, PIN repetido, novo PIN que derruba as sessões abertas com o anterior, desativar e remover de vez, PINs errados de outros endereços nunca barram o PIN certo, nem o do dono, quem fez cada ação); "Sair de todos os aparelhos" encerra as sessões dos outros navegadores; sair da conta fecha a tela do gerente do dono, sem tocar nas de outras pessoas.
- **Telas:** do cliente (código da mesa, comanda, cardápio, carrinho, pedidos, conta com divisão, chamar o garçom), do garçom (login por PIN, agora, mesas, abrir comanda, lançar pedido com rascunho e reenvio sem duplicar), da cozinha (fila, esgotar item) e do gerente (números, QR codes, ajustes de taxa, couvert e confirmação, cardápio com criar, editar, ordenar e excluir em dois passos); a tela de erro.
- **Cardápio:** nome, preço e descrição validados, categoria só excluída vazia, ordem dentro da categoria, limites.
- **Exclusão e privacidade:** a exclusão de restaurante e de conta (só o dono, com confirmação, sem tocar nos outros restaurantes); a limpeza de dados pessoais (mesas fechadas antes do prazo e, nas que seguem abertas, só o que foi escrito antes dele; valores mantidos, rodar de novo não muda nada) e a senha da rotina agendada.
- **Limites de acesso:** o teto das consultas públicas por endereço, o de mudanças por minuto (pessoa da equipe, aparelho de cliente e conta) e o tamanho máximo do envio; o limite de códigos errados por endereço (janela, falhas ao mesmo tempo, limpeza das contagens, endereço guardado só como HMAC).
- **Avisos no celular:** inscrição só do garçom e do gerente, só em serviços de push conhecidos, remoção só no próprio restaurante, o mesmo aparelho em dois restaurantes, mensagens, quem saiu da equipe, trocou o PIN ou saiu de todos os aparelhos e o aparelho que sumiu saem da lista, a entrada vencida que não recebe mais, aviso criptografado e assinado com VAPID.
- **Vários restaurantes:** o isolamento (dois restaurantes no mesmo banco, e nenhum vê ou muda nada do outro: mesas, comandas, itens, chamados, eventos, cardápio, equipe e PINs); o endereço de cada restaurante (a API recusa restaurante que não existe, e o login da equipe num restaurante não abre as telas de outro); o cadastro pela conta (endereço inválido, reservado ou repetido, limite por conta, o dono entrando como gerente sem PIN, e só no próprio restaurante).
- **Banco e camada de dados:** a escolha do banco (em produção fora da Vercel, só com `PEDE_AI_STORE` explícito, e o aviso no log de inicialização); o mesmo contrato roda na memória e, com `TEST_DATABASE_URL`, no Postgres, sempre no CI; cada gravação numa transação; tentativas de novo quando duas gravações se cruzam; o pedido e a comanda reenviados que não duplicam, nem com dois envios ao mesmo tempo; as edições simultâneas de cardápio, salão, ajustes e equipe, que não se apagam; os eventos visíveis na ordem (só no Postgres).
- **Regras pela API:** da conta (nome com limite, excluir a conta só com a senha) e da mesa (abrir e fechar a mesa, código de 6 dígitos que erros de outros endereços nunca travam, limite de 10 pedidos por comanda a cada 5 minutos pelo celular, limite de 20 comandas abertas por mesa pelo celular (5 por celular), com a equipe abrindo até 60, de 2 chamados abertos por comanda, de um chamado a cada 30 segundos e de 3 chamados por comanda e 6 por mesa a cada 5 minutos, contando os que o próprio cliente encerrou, confirmação do primeiro pedido, item esgotado, divisão, chamados e o registro de eventos).

Para reexecutar ao salvar: `pnpm test:watch`.

Os testes de ponta a ponta (Playwright, em `e2e/`) abrem o app no Chromium contra o build de produção; cada teste cria a própria conta e o próprio restaurante pela API, como um dono faria. Eles conferem:

- **Páginas:** abrem sem erros; a página inicial carrega as fotos e leva ao cadastro (sem rolar para o lado no celular); os endereços da antiga demonstração não existem mais; a política de privacidade e os termos de uso abrem pela página inicial; a 404 leva de volta ao início; as telas abrem pelo endereço do restaurante (`/r/demo/...`) e avisam quando ele não existe.
- **Conta e restaurante:** a conta só é criada depois de aceitar os termos (pela tela e pela API); o dono criando a conta, confirmando pelo link do e-mail, saindo e entrando de novo; o e-mail repetido, que responde igual a um cadastro novo e avisa a dona da conta; o dono cadastrando o restaurante, entrando como gerente pela conta e usando o próprio PIN num aparelho do restaurante (onde o PIN da demo não entra); o dono excluindo um restaurante e a própria conta (senha errada não apaga nada).
- **Mesa e conta:** dois casais e uma amiga na mesma mesa, cada um com a sua comanda, dividindo um vinho em partes diferentes e conferindo o total de cada conta centavo a centavo até o garçom receber e fechar a mesa; o pedido pela tela com dois celulares na mesma mesa (cada um vê só os próprios pedidos, o estado atualiza sozinho e nada se perde ao recarregar); o pedido reenviado depois de a resposta se perder, que chega uma vez só; quem erra o código em várias mesas sendo barrado enquanto outro endereço entra normalmente.
- **Garçom, cozinha e bar:** o chamado do garçom do celular até a tela dele; a cozinha e o bar preparando pela fila e esgotando um item enquanto o cliente acompanha; o garçom abrindo a mesa, confirmando, entregando, recebendo e fechando enquanto o cliente acompanha pelo celular.
- **Pedido pela equipe:** o garçom abre uma comanda, é interrompido, volta ao rascunho e envia direto para a cozinha; o gerente reabre uma comanda com a conta pedida e lança mais um item.
- **Cancelar e recusar:** o garçom recusa o primeiro pedido e o cliente vê o motivo e pede de novo; a cozinha recusa o que acabou, tira do cardápio e o garçom avisa a mesa; com o preparo começado, só o gerente cancela, a cozinha vê o aviso e os números contam o motivo.
- **Tempo de espera:** com um histórico curto de preparos, o cliente vê quando o pedido deve sair, a cozinha vê o item atrasado e o gerente vê os gargalos (com o axe nos dois temas e sem rolar para o lado em 320 px); sem histórico, nenhuma previsão aparece.
- **Gerente:** cadastrando um garçom que entra com o próprio PIN e perde o acesso ao ser desativado ou ao ganhar um PIN novo; criando e tirando mesas e ajustando o mapa; mudando o nome do restaurante; trocando o período dos números e baixando a planilha de itens; montando o cardápio de um restaurante novo (categoria, item, ordem, preço, exclusão) com o cardápio do cliente mudando na hora.
- **E-mails da conta:** o link de confirmação que já entra, o link inventado ou vencido, o reenvio, o "esqueci minha senha" de ponta a ponta (o link vale uma vez e tira os outros aparelhos) e a mesma resposta para e-mail sem conta. Nenhum e-mail sai de verdade: o servidor do teste grava cada um num arquivo, de onde o teste tira o link.
- **Fluxo completo pela API**, com aparelhos separados: o garçom abre a mesa, o cliente entra com o código e pede, a cozinha prepara, o garçom entrega e fecha a mesa.
- **Acessibilidade:** o [axe](https://github.com/dequelabs/axe-core) (WCAG 2.1, níveis A e AA) nas telas principais (página inicial, entrada, conta, recuperar e redefinir a senha, confirmar o e-mail, páginas legais, 404 e as telas do cliente, do garçom, da cozinha e do gerente), nos temas claro e escuro.

```bash
pnpm exec playwright install chromium   # só na primeira vez
pnpm test:e2e                           # gera o build e testa contra ele
```

## Estrutura

<details>
<summary>Ver a árvore de pastas</summary>

```text
app/              Rotas (página inicial, 404, erros, robots, sitemap, imagem OG)
app/api/          Route Handlers finos sobre os serviços de lib/api
components/       Corpo das telas (account/ para a conta do dono, customer/ para o celular do cliente, waiter/, kitchen/, manager/ e staff/ para a equipe, ui/ para estilos comuns)
docs/             Textos e imagens do README (readme-kit)
drizzle/          Migrações do banco, geradas por pnpm db:generate e aplicadas no deploy
e2e/              Testes de ponta a ponta (Playwright)
hooks/            Estado e efeitos de React (polling do feed, visão do cliente e da equipe, comandos da equipe, restaurante da tela, conta do dono e seus restaurantes, parâmetros da URL depois de hidratar, relatório do gerente, tempos de preparo da cozinha, avisos push, hora e data atuais, tela acesa, aviso sonoro)
lib/              Lógica pura (dinheiro, estados, conta, tempos de preparo e previsão de saída em lib/prep-stats.ts e lib/kitchen-eta.ts), login das contas (lib/auth, Better Auth), e-mails da conta pelo Resend (lib/email.ts, lib/email-templates.ts e lib/account-emails.ts: confirmação e troca de senha), serviços da API (lib/api, com a forma da entrada conferida por zod em lib/api/schema.ts), camada de dados (lib/store: regras + memória ou Postgres), banco (lib/db: schema e conexão, só no servidor) e o restaurante de exemplo (modelo dos restaurantes novos e base dos testes)
scripts/          Conferência dos segredos de produção, rodada no deploy antes das migrações
types/            Tipos do domínio (mesa, comanda, pedido, item, chamado)
proxy.ts          Checagem otimista do cookie da conta: sem ele, /conta vai para /entrar
```

</details>

## Deploy

Publicado na [Vercel](https://vercel.com), que faz deploy só da branch `main` (`vercel.json`). Para trocar de domínio, defina `NEXT_PUBLIC_SITE_URL` no build.

Na Vercel, os dados ficam no Postgres do Neon (integração da Vercel, que cria a `DATABASE_URL`). No computador, sem `PEDE_AI_STORE=postgres`, ficam na memória do servidor e somem quando ele reinicia; com ela, vão para a branch `dev` do Neon do `.env.local` (nunca a de produção). Em outro servidor (`pnpm start` com `NODE_ENV=production`), a `PEDE_AI_STORE` é obrigatória: `postgres` com a `DATABASE_URL`, ou `memory` de propósito; sem ela, o servidor para na inicialização em vez de guardar tudo na memória sem avisar.

Mudou o schema (`lib/db/schema.ts`)? Rode `pnpm db:generate` e revise a migração em `drizzle/`.

- O deploy da `main` aplica as migrações sozinho antes do build (script `vercel-build`: `drizzle-kit migrate && next build`).
- Antes delas, o `prevercel-build` (`scripts/check-deploy-env.mjs`) confere `SESSION_SECRET` e `CRON_SECRET` e para o deploy sem tocar no banco se faltar algum.
- Um erro do próprio `next build` ainda chega depois da migração: aí o banco fica à frente do código no ar. Por isso toda migração precisa funcionar também com o código anterior (a regra das duas etapas).
- Apagar ou renomear coluna vai em dois PRs: primeiro o código para de usar a coluna, depois outro a remove.
- O app não grava dados sozinho: cada restaurante nasce pelo cadastro da conta, com o salão e o cardápio de exemplo.

## Quando algo dá errado

Roteiros curtos para produção. O que está aqui foi conferido no código deste repositório. O caminho dentro dos painéis da Vercel, do Neon e do Resend não foi, e o **ensaio de restauração do banco ainda não foi feito** (faça numa branch de teste do Neon e anote a data aqui).

**Onde olhar primeiro**

| Sinal | Onde olhar |
|---|---|
| O site no ar é o anterior, mesmo com o PR mesclado | O log do deploy na Vercel. "Defina na Vercel (Production)" é segredo faltando, e o banco não mudou. Erro do `drizzle-kit migrate` é a migração. Erro do `next build` vem depois dela: o banco já está à frente do código. |
| Telas com "Sem conexão com o servidor" | Os logs do servidor na Vercel. `Database query failed` traz o código do Postgres, sem nenhum dado das pessoas; `Postgres idle connection lost` sozinho não é problema (a conexão é refeita). |
| Os avisos não chegam no celular do garçom | `pede-ai: aviso não enviado`, com o código do serviço de push. Sem as chaves `VAPID_*`, a tela nem oferece os avisos. Se for um celular só, a entrada dele pode ter vencido (12 horas) ou o PIN mudou: a pessoa entra de novo na tela do garçom. |
| Os e-mails da conta não chegam | `E-mail da conta não enviado: limite de envios` é o limite do próprio app. Fora isso, o painel do Resend e a `RESEND_API_KEY`. |
| A limpeza de dados pessoais falhou | A aba Actions do GitHub, em "Limpeza de dados pessoais" (dá para rodar de novo à mão). Erro 401 é `CRON_SECRET` diferente entre o GitHub e a Vercel. |

**Voltar um deploy**

1. Reverta o PR no GitHub: a `main` publica sozinha a versão anterior.
2. O banco não volta junto: não existe migração de desfazer. A versão anterior funciona com o banco novo só se a migração seguiu a regra das duas etapas (seção Deploy). Confira isso antes de reverter.
3. Não apague do `drizzle/` uma migração que já rodou: se o PR revertido trazia uma, devolva o arquivo no mesmo PR. Para corrigir o schema, crie outra migração.

**Restaurar o banco**

1. No Neon, crie uma branch a partir de um momento anterior ao problema. Não restaure por cima da principal: ela é a única cópia do que veio depois. Até quando dá para voltar depende do plano; confira no painel.
2. Confira os dados nessa branch: restaurantes, mesas abertas e os últimos eventos (tabela `events`).
3. Troque `DATABASE_URL` e `DATABASE_URL_UNPOOLED` na Vercel, as duas para a mesma branch, e faça um deploy novo. O build aplica as migrações que faltarem.
4. O que aconteceu depois daquele momento some, inclusive exclusões: refaça as contas e os restaurantes que alguém tinha apagado e rode à mão a "Limpeza de dados pessoais".

**Trocar um segredo**

Troque na Vercel (Production) e faça um deploy novo.

| Segredo | O que acontece ao trocar | Depois da troca |
|---|---|---|
| `SESSION_SECRET` | **Todos os PINs da equipe deixam de valer**, em todos os restaurantes, porque o banco guarda o PIN embaralhado com esta chave. A equipe e os clientes saem das telas, e as contagens de tentativas recomeçam. Sem `BETTER_AUTH_SECRET`, os donos também saem da conta. | Fora do horário de serviço: cada dono entra em `/conta`, abre a tela do gerente (sem PIN) e gera um PIN novo para cada pessoa em Equipe, inclusive o dele. Quem está à mesa entra de novo com o código; as comandas e os pedidos continuam no banco, com o garçom. |
| `BETTER_AUTH_SECRET` | Os donos saem da conta. Senhas e PINs continuam valendo. Criar esta chave onde ela não existia tem o mesmo efeito. | Cada dono entra de novo. |
| `CRON_SECRET` | A limpeza diária falha enquanto os dois lugares não tiverem o mesmo valor. | Troque também nos segredos do repositório no GitHub e rode o workflow à mão. |
| `VAPID_PUBLIC_KEY` e `VAPID_PRIVATE_KEY` | Os avisos param nos celulares já inscritos, que foram ligados com a chave antiga. Troque as duas juntas (`pnpm exec web-push generate-vapid-keys`). | Cada pessoa desliga e liga os avisos de novo na tela do garçom. |
| `RESEND_API_KEY` | Sem uma chave válida, o cadastro e o "Esqueci minha senha" não mandam e-mail. | Peça um "Esqueci minha senha" para a própria conta e confira se chega. Só então apague a chave antiga no Resend. |
| Senha do banco | O site para até o deploy novo. | Atualize `DATABASE_URL` e `DATABASE_URL_UNPOOLED` juntas. |

## Próximos passos

- [ ] Fase 2: fotos, tempo real, Pix e nota fiscal.

## Créditos e licença

- Distribuído sob a licença **MIT**. Veja o arquivo [LICENSE](LICENSE).

<br />

<div align="center">
<sub>Feito com 💚 para quem já esperou demais pela conta.<br />
© 2026 Diego Natalo · <a href="https://diegonatalo.dev">Portfólio</a> · <a href="https://www.linkedin.com/in/diegonatalo/">LinkedIn</a> · <a href="https://github.com/diegonatalo">GitHub</a></sub>
</div>
