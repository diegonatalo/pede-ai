<!-- Arquivo gerado pelo readme-kit. Não edite aqui: altere docs/readme/ e rode "readme-kit build". -->
<div align="center">

<img src="docs/assets/banner.svg" alt="Pede Aí: Pedidos pela mesa, comanda para cada pessoa e conta dividida. github.com/diegonatalo/pede-ai. Stack: Next.js 16, React 19, TypeScript 6, Tailwind CSS 4" width="100%" />

<br />

<a href="https://dn-pede-ai.vercel.app"><img src="docs/assets/btn-demo.svg" alt="Abrir o app ↗" height="46" /></a>
<a href="https://github.com/diegonatalo/pede-ai"><img src="docs/assets/btn-code.svg" alt="Código ↗" height="46" /></a>

<br />

![Next.js](https://img.shields.io/badge/Next.js_16-000000?style=flat-square&logo=nextdotjs&logoColor=white)
![React](https://img.shields.io/badge/React_19-20232a?style=flat-square&logo=react&logoColor=61dafb)
![TypeScript](https://img.shields.io/badge/TypeScript_6-3178c6?style=flat-square&logo=typescript&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS_4-06b6d4?style=flat-square&logo=tailwindcss&logoColor=white)
![Status](https://img.shields.io/badge/status-em_constru%C3%A7%C3%A3o-c2410c?style=flat-square)
![Licença](https://img.shields.io/badge/licen%C3%A7a-MIT-16a34a?style=flat-square)

</div>

<br />

<div align="center">

<img src="docs/assets/h-sobre.svg" alt="01 · SOBRE: Sobre o projeto" width="100%" />

</div>

**Pedidos pela mesa, comanda para cada pessoa e conta dividida.**<br />
O Pede Aí é um sistema de pedidos para restaurantes. Cada mesa tem um QR code: o cliente escaneia, abre a própria comanda e pede pelo celular. Os itens vão para a fila da cozinha ou do bar, o garçom é avisado quando ficam prontos e leva até a mesa. Pelo app, o cliente também chama o garçom para tirar dúvidas ou pedir a conta.

O caso central é a mesa compartilhada: dois casais ou um grupo de amigos, cada pessoa com a sua comanda, e a conta dividida por comanda (inclusive o item que foi dividido entre várias).

O projeto está em construção, como portfólio.

<br />

<div align="center">

<img src="docs/assets/h-func.svg" alt="02 · FUNCIONALIDADES: O que dá para fazer" width="100%" />

</div>

<div align="center">

<img src="docs/assets/f-01.svg" alt="QR code na mesa: O cliente escaneia, entra com o código da mesa e faz o pedido pelo celular." width="49%" />
<img src="docs/assets/f-02.svg" alt="Comanda por pessoa: Casais e grupos na mesma mesa, cada um com a própria comanda." width="49%" />
<br />
<img src="docs/assets/f-03.svg" alt="Cozinha e bar: Cada estação vê a própria fila e avisa quando o item fica pronto." width="49%" />
<img src="docs/assets/f-04.svg" alt="Garçom avisado: Itens prontos para retirar e chamados da mesa (dúvida ou conta) num só lugar." width="49%" />
<br />
<img src="docs/assets/f-05.svg" alt="Conta dividida: A conta sai por comanda, com itens divididos, taxa de serviço e couvert." width="49%" />
<img src="docs/assets/f-06.svg" alt="QR code e mapa: Folha de QR codes para imprimir, um por mesa, e o mapa do salão com a mesa, os banheiros e o caixa." width="49%" />

</div>

<br />

<div align="center">

<img src="docs/assets/h-stack.svg" alt="03 · STACK: Stack" width="100%" />

</div>

<div align="center">

<img src="docs/assets/stack.svg" alt="Stack: Next.js 16, React 19, TypeScript 6, Tailwind CSS 4, drizzle-orm, Neon Postgres, Vitest 5, @playwright/test" width="100%" />

</div>

<br />

<div align="center">

<img src="docs/assets/h-run.svg" alt="04 · COMO RODAR: Rodando localmente" width="100%" />

</div>

Requer [Node.js](https://nodejs.org) e [pnpm](https://pnpm.io).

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

### 🔑 Variáveis de ambiente

Todas são opcionais no `pnpm dev`: sem banco, os dados ficam na memória do servidor. O `pnpm start` fora da Vercel pede a `PEDE_AI_STORE`. Copie o `.env.example` para `.env.local`; a `DATABASE_URL` dele é a de uma branch `dev` do Neon, nunca a de produção.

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
| `BETTER_AUTH_URL` | Endereço do site para o login, se for diferente do `NEXT_PUBLIC_SITE_URL`. | Na Vercel, o endereço do site; no computador, `localhost` em qualquer porta |
| `NEXT_PUBLIC_SITE_URL` | URL pública do site, usada nas tags Open Graph, no `robots.txt` e no `sitemap.xml`. Sem barra no final. | Usa `https://dn-pede-ai.vercel.app` |

### 🧪 Testes

```bash
pnpm test
```

Usa [Vitest](https://vitest.dev) e Testing Library. Cobrem a formatação e a leitura de valores em reais (sempre em centavos inteiros), a consistência dos dados de exemplo (ids, categorias, preços, mapa sem sobreposição) as regras de estado (quem pode levar um item, uma comanda ou um chamado para o próximo estado, o que pode ser desfeito e quando a mesa pode fechar) a conta de cada comanda (itens divididos sem perder nem criar centavos, cancelados fora, taxa de serviço e couvert por pessoa, uma mesa com dois casais e uma amiga) os serviços da API (o cliente só mexe na própria comanda, PIN e papel da equipe, cookies assinados, corpo das requisições conferido com zod), o carrinho, o polling (pausa com a aba escondida), as filas do garçom (confirmar, retirar, chamados, situação das mesas) e da cozinha (colunas por estado, filtro por estação), a divisão de itens em partes, o link e o QR de cada mesa, a descrição do mapa em palavras, os números do dia (faturamento, ticket por pessoa, tempos médios de preparo e de entrega, mais pedidos), o login das contas (criar, entrar, senha errada, e-mail repetido), a equipe com PIN pessoal (cadastro, PIN repetido, novo PIN que derruba as sessões abertas com o anterior, desativar, bloqueio só da pessoa após 5 erros seguidos, com tempo que dobra, quem fez cada ação), as telas do cliente (código da mesa, comanda, cardápio, carrinho, pedidos, conta com divisão, chamar o garçom) , do garçom (login por PIN, agora, mesas) , da cozinha (fila, esgotar item) e do gerente (números, QR codes, ajustes de taxa, couvert e confirmação, cardápio com criar, editar, ordenar e excluir em dois passos), a edição do cardápio (nome, preço e descrição validados, categoria só excluída vazia, ordem dentro da categoria, limites), a exclusão de restaurante e de conta (só o dono, com confirmação, sem tocar nos outros restaurantes), a limpeza de dados pessoais (só mesas fechadas antes do prazo, valores mantidos, rodar de novo não muda nada) e a senha da rotina agendada, o limite de códigos errados por endereço (janela, falhas ao mesmo tempo, limpeza das contagens, endereço guardado só como HMAC), os períodos dos números (hoje, ontem, 7 dias, mês, datas escolhidas, limites) e as planilhas em CSV (ponto e vírgula, vírgula decimal, aspas, fuso, texto que viraria fórmula), os avisos no celular (inscrição só do garçom e do gerente, só em serviços de push conhecidos, remoção só no próprio restaurante, mensagens, quem saiu da equipe e aparelho que sumiu saem da lista, aviso criptografado e assinado com VAPID), a edição do salão (mesas com nome único, mesa aberta não sai, mesa arquivada fica no histórico, mapa dentro da grade e cada mesa uma vez só), o mapa do salão, o isolamento entre restaurantes (dois restaurantes no mesmo banco, e nenhum vê ou muda nada do outro: mesas, comandas, itens, chamados, eventos, cardápio, equipe e PINs), o endereço de cada restaurante (a API recusa restaurante que não existe, e o login da equipe num restaurante não abre as telas de outro), o cadastro do restaurante pela conta (endereço inválido, reservado ou repetido, limite por conta, o dono entrando como gerente sem PIN, e só no próprio restaurante), a escolha do banco (em produção fora da Vercel, só com `PEDE_AI_STORE` explícito, e o aviso no log de inicialização), a camada de dados (o mesmo contrato roda na memória e, com `TEST_DATABASE_URL`, no Postgres, sempre no CI; cada gravação numa transação; tentativas de novo quando duas gravações se cruzam), as regras da conta pela API (nome com limite, excluir a conta só com a senha) (abrir e fechar a mesa, código com bloqueio depois de 5 erros, limite de 20 comandas abertas por mesa pelo celular (5 por celular), com a equipe abrindo até 60, de 2 chamados abertos por comanda, de um chamado a cada 30 segundos e de 3 chamados por comanda e 6 por mesa a cada 5 minutos, contando os que o próprio cliente encerrou, confirmação do primeiro pedido, item esgotado, divisão, chamados e o registro de eventos) e a tela de erro. As telas entram com testes a cada etapa.

Para reexecutar ao salvar: `pnpm test:watch`.

Os testes de ponta a ponta (Playwright, em `e2e/`) abrem o app no Chromium contra o build de produção; cada teste cria a própria conta e o próprio restaurante pela API, como um dono faria, e confere que as páginas abrem sem erros, que a página inicial carrega as fotos e leva ao cadastro (sem rolar para o lado no celular), que os endereços da antiga demonstração não existem mais, que a política de privacidade e os termos de uso abrem pela página inicial, que a conta só é criada depois de aceitar os termos (pela tela e pela API), que a 404 leva de volta ao início, que as telas abrem pelo endereço do restaurante (`/r/demo/...`) e avisam quando ele não existe, dois casais e uma amiga na mesma mesa, cada um com a sua comanda, dividindo um vinho em partes diferentes e conferindo o total de cada conta centavo a centavo até o garçom receber e fechar a mesa, o chamado do garçom do celular até a tela dele, o gerente cadastrando um garçom que entra com o próprio PIN e perde o acesso ao ser desativado ou ao ganhar um PIN novo, o dono criando a conta, saindo e entrando de novo, o gerente criando e tirando mesas e ajustando o mapa, o gerente mudando o nome do restaurante, o dono excluindo um restaurante e a própria conta (senha errada não apaga nada), quem erra o código em várias mesas sendo barrado enquanto outro endereço entra normalmente, o gerente trocando o período dos números e baixando a planilha de itens, o gerente montando o cardápio de um restaurante novo (categoria, item, ordem, preço, exclusão) com o cardápio do cliente mudando na hora, o dono cadastrando o restaurante, entrando como gerente pela conta e usando o próprio PIN num aparelho do restaurante (onde o PIN da demo não entra), a cozinha e o bar preparando pela fila e esgotando um item enquanto o cliente acompanha, o garçom abrindo a mesa, confirmando, entregando, recebendo e fechando enquanto o cliente acompanha pelo celular, o pedido pela tela com dois celulares na mesma mesa (cada um vê só os próprios pedidos, o estado atualiza sozinho e nada se perde ao recarregar) e o fluxo completo pela API, com aparelhos separados: o garçom abre a mesa, o cliente entra com o código e pede, a cozinha prepara, o garçom entrega e fecha a mesa. Também passa o [axe](https://github.com/dequelabs/axe-core) (WCAG 2.1, níveis A e AA) nas telas principais (página inicial, entrada, conta, páginas legais, 404 e as telas do cliente, do garçom, da cozinha e do gerente), nos temas claro e escuro.

```bash
pnpm exec playwright install chromium   # só na primeira vez
pnpm test:e2e                           # gera o build e testa contra ele
```

<br />

<div align="center">

<img src="docs/assets/h-estrutura.svg" alt="05 · ESTRUTURA: Estrutura" width="100%" />

</div>

```text
app/              Rotas (página inicial, 404, erros, robots, sitemap, imagem OG)
app/api/          Route Handlers finos sobre os serviços de lib/api
components/       Corpo das telas (account/ para a conta do dono, customer/ para o celular do cliente, waiter/, kitchen/, manager/ e staff/ para a equipe, ui/ para estilos comuns)
docs/             Textos e imagens do README (readme-kit)
drizzle/          Migrações do banco, geradas por pnpm db:generate e aplicadas no deploy
e2e/              Testes de ponta a ponta (Playwright)
hooks/            Estado e efeitos de React (polling do feed, visão do cliente e da equipe, tela acesa, aviso sonoro)
lib/              Lógica pura (dinheiro, estados, conta), login das contas (lib/auth, Better Auth), serviços da API (lib/api, com a forma da entrada conferida por zod em lib/api/schema.ts), camada de dados (lib/store: regras + memória ou Postgres), banco (lib/db: schema e conexão, só no servidor) e o restaurante de exemplo (modelo dos restaurantes novos e base dos testes)
scripts/          Conferência dos segredos de produção, rodada no deploy antes das migrações
types/            Tipos do domínio (mesa, comanda, pedido, item, chamado)
proxy.ts          Checagem otimista do cookie da conta: sem ele, /conta vai para /entrar
```

<br />

<div align="center">

<img src="docs/assets/h-mais.svg" alt="06 · MAIS: Mais informações" width="100%" />

</div>

### 🧠 Como funciona

| Conceito | Regra |
|---|---|
| **Sessão da mesa** | O garçom abre a mesa quando o grupo senta. Só dá para pedir com a mesa aberta e o código de 4 dígitos. |
| **Comanda** | Cada pessoa (ou aparelho) tem a sua. O primeiro pedido de cada comanda passa pela confirmação do garçom. Pelo celular, cada aparelho abre até 5 comandas e a mesa chega a 20 abertas; daí em diante quem abre é o garçom, até 60 por mesa, então um cliente que esgota as vagas não trava a mesa. |
| **Item** | Enviado → em preparo → pronto → retirado → entregue. Cada item vai para a cozinha ou para o bar. |
| **Cardápio** | O gerente cria, edita, ordena e exclui categorias e itens (nome, descrição, preço, cozinha ou bar) na seção Cardápio, e o cliente vê na hora. Categoria só é excluída vazia, e excluir pede confirmação. Cada pedido guarda o nome e o preço do momento, então mudar o cardápio não muda contas abertas. Limite de 30 categorias e 300 itens por restaurante. |
| **Salão** | Em Ajustes, o gerente cria, renomeia, ordena e tira mesas do salão, e desenha o mapa (opcional) numa grade: mesas, cozinha, bar, banheiros, caixa e entrada, movidos e redimensionados por botões e salvos de uma vez. Mesa aberta não sai do salão; a que sai some das telas e do QR, mas fica guardada para o histórico de vendas. A quantidade de lugares não é guardada, porque muda no dia a dia. |
| **Números** | O gerente escolhe o período (hoje, ontem, últimos 7 dias, este mês ou datas à escolha, até um ano) e vê faturamento, comandas pagas, pessoas atendidas, média por pessoa, mesas, itens, tempos médios e os mais pedidos. Baixa duas planilhas em CSV (uma linha por item ou por comanda, com taxa, couvert e total), no jeito que o Excel em português abre direto; texto que começaria uma fórmula (`=`, `+`, `-`, `@`) ganha um `'` na frente. O período e as datas das planilhas seguem o fuso do aparelho. |
| **Conta do dono** | O dono do restaurante cria a conta ou entra em `/entrar`, com e-mail e senha (Better Auth; senha guardada só como hash, sessões no banco). Sem o cookie da sessão, `/conta` manda direto para `/entrar` (`proxy.ts`) e volta depois de entrar. Sem serviço externo: por enquanto não há confirmação de e-mail nem redefinição por link. |
| **Equipe** | Cada pessoa tem o próprio PIN de 6 dígitos, criado pelo gerente na seção Equipe e mostrado uma vez só. O banco guarda só uma chave derivada do PIN (HMAC com a chave do app). Cada ação registra quem fez; quem é desativado, ou tem o PIN trocado, perde o acesso na hora nos aparelhos em que tinha entrado (o gerente que troca o próprio PIN continua no aparelho em que está). O gerente pode usar qualquer tela; as outras pessoas, só a do próprio papel. |
| **Acesso** | O celular do cliente e o da equipe guardam um cookie assinado. A equipe escolhe o próprio nome e entra com o PIN pessoal, e o cookie guarda quem entrou em cada tela. Cinco PINs errados seguidos travam só aquela pessoa, por 1 minuto, tempo que dobra a cada novo bloqueio até 1 hora; o resto da equipe continua entrando. Um mesmo endereço de internet só soma 5 PINs errados por dia contra cada pessoa, então não consegue mantê-la travada. Na seção Equipe, o gerente vê quem errou o PIN e destrava a pessoa (gerar um PIN novo também destrava). O código da mesa trava depois de 5 erros naquela mesa, e, depois de 15 erros em 10 minutos somando todas as mesas, o mesmo endereço de internet só entra com o código certo: um erro a mais responde "muitas tentativas", e com 30 erros nada mais é conferido até a janela passar. Assim, quem divide a rede (o Wi-Fi do restaurante ou o IP compartilhado da operadora) e sabe o código não fica de fora. O mesmo vale para os PINs errados de um endereço, somando todas as pessoas (contado por endereço de internet, guardado só como HMAC e apagado pela rotina diária). |
| **Avisos no celular** | Na tela do garçom, "Ligar avisos" inscreve o aparelho (Web Push, sem serviço pago): pedido para confirmar, item pronto e chamado de cliente chegam mesmo com a tela apagada, e tocar no aviso abre a tela do garçom. O envio acontece depois da resposta (`after` do Next), com validade de 5 minutos. Só aceita endereços dos serviços de push dos navegadores (Google, Mozilla, Apple e Windows). Quem é desativado e aparelhos que sumiram saem da lista sozinhos. No iPhone, só com o site adicionado à tela de início. |
| **Vários restaurantes** | Cada restaurante tem endereço próprio (slug) e o próprio salão, cardápio, equipe, mesas e eventos. A camada de dados é criada para um restaurante e toda consulta filtra por ele: nada de um aparece ou muda no outro, nem pelo id. As telas ficam no endereço do restaurante (`/r/<slug>/mesa/<id>`, `/r/<slug>/garcom`, `/r/<slug>/cozinha`, `/r/<slug>/gerente`), o QR de cada mesa aponta para lá e o login da equipe vale só no restaurante em que foi feito. Sem o restaurante no endereço, a API responde 404. |
| **Cadastro do restaurante** | Em `/conta`, o dono cria o restaurante com nome e endereço (até 3 por conta, por enquanto). Ele nasce com o salão e o cardápio de exemplo, e o dono entra na equipe como gerente: pela conta, abre a tela do gerente sem PIN; nos aparelhos do restaurante, usa o PIN de 6 dígitos mostrado uma vez no cadastro. O dono não pode ser desativado pela equipe. |
| **Excluir** | Em `/conta`, o dono exclui um restaurante digitando o endereço dele de novo, ou a conta inteira confirmando a senha (os restaurantes vão junto). Tudo é apagado de verdade, sem volta: cardápio, mesas, equipe, pedidos e números. O nome do restaurante muda nos Ajustes do gerente; o endereço, não, para não invalidar os QR codes. |
| **Privacidade (LGPD)** | Páginas `/privacidade` e `/termos` em linguagem simples (o restaurante é o controlador dos dados dos clientes; o Pede Aí, o operador). O dono aceita os termos ao criar a conta, e de novo quando a versão (`TERMS_VERSION` em `lib/terms.ts`) muda; a versão aceita e a data ficam na conta. Só cookies necessários (mesa, equipe, conta). 30 dias depois que a mesa fecha, o nome da comanda vira "Cliente" e observações e recados são apagados, por uma rotina diária (`/api/cron/privacy`, agendada no GitHub Actions e protegida por `CRON_SECRET`); valores e horários ficam para os números. |
| **Fotos** | As fotos da página inicial são do [Unsplash](https://unsplash.com/license) (uso livre, inclusive comercial), em `public/images/landing/`, servidas pelo `next/image` no tamanho de cada tela. |
| **Visual** | Identidade própria: papel quente, tinta café e laranja-tomate, com tema escuro que segue o sistema. Títulos em Bricolage Grotesque e texto em Geist. Cores de estado (sucesso, atenção, perigo, informação) e estilos de botão, campo, cartão e aviso ficam centralizados (`app/globals.css` e `components/ui/styles.ts`). Cada item do cardápio tem o espaço da foto; sem foto, aparece a ilustração de um prato (`public/images/menu-placeholder.svg`). |
| **Duas pessoas ao mesmo tempo** | Cada mesa tem uma versão. Uma gravação só vale se ninguém gravou a mesma mesa desde a leitura; se gravou, o app relê e tenta de novo. |
| **Conta** | Calculada por comanda, em centavos inteiros: itens próprios, partes de itens divididos (de 1 a 10 partes por comanda, limite que o servidor também confere), taxa de serviço e couvert. |

### 🌐 Deploy

Publicado na [Vercel](https://vercel.com), que faz deploy só da branch `main` (`vercel.json`). Para trocar de domínio, defina `NEXT_PUBLIC_SITE_URL` no build.

Na Vercel, os dados ficam no Postgres do Neon (integração da Vercel, que cria a `DATABASE_URL`). No computador, sem `PEDE_AI_STORE=postgres`, ficam na memória do servidor e somem quando ele reinicia; com ela, vão para a branch `dev` do Neon do `.env.local` (nunca a de produção). Em outro servidor (`pnpm start` com `NODE_ENV=production`), a `PEDE_AI_STORE` é obrigatória: `postgres` com a `DATABASE_URL`, ou `memory` de propósito; sem ela, o servidor para na inicialização em vez de guardar tudo na memória sem avisar.

Mudou o schema (`lib/db/schema.ts`)? Rode `pnpm db:generate` e revise a migração em `drizzle/`. O deploy da `main` aplica as migrações sozinho antes do build (script `vercel-build`: `drizzle-kit migrate && next build`). Antes delas, o `prevercel-build` (`scripts/check-deploy-env.mjs`) confere `SESSION_SECRET` e `CRON_SECRET` e para o deploy sem tocar no banco se faltar algum. Um erro do próprio `next build` ainda chega depois da migração: aí o banco fica à frente do código no ar, e por isso toda migração precisa funcionar também com o código anterior (a regra das duas etapas). Apagar ou renomear coluna vai em dois PRs: primeiro o código para de usar a coluna, depois outro a remove. O app não grava dados sozinho: cada restaurante nasce pelo cadastro da conta, com o salão e o cardápio de exemplo.

### 🧭 Próximos passos

- [x] Domínio: tipos, estados do pedido e cálculo da conta por comanda.
- [x] Tela do cliente: entrar com o código, abrir a comanda, cardápio, carrinho e pedidos.
- [x] Tela do garçom: login por PIN, abrir mesa, confirmar o primeiro pedido, retirar e entregar, receber e fechar.
- [x] Tela da cozinha e do bar: fila em três colunas, filtro por estação e item esgotado.
- [x] Chamar o garçom e conta pelo celular, com divisão de itens em partes.
- [x] Banco de dados (Postgres no Neon, com Drizzle) para funcionar em vários aparelhos.
- [x] Tela do gerente: salão, números do dia e ajustes (taxa, couvert, confirmação do primeiro pedido).
- [x] QR codes para imprimir (um por mesa) e mapa do salão no celular do cliente.
- [x] Fase 2, etapa 1a: conta do dono com e-mail e senha.
- [x] Fase 2, etapa 1b: equipe com PIN pessoal e registro de quem fez cada ação.
- [x] Fase 2, etapa 2: vários restaurantes isolados, endereço `/r/<slug>`, cadastro do restaurante pela conta.
- [x] Fase 2, etapa 3: cardápio editável pelo gerente.
- [x] Fase 2: mesas e mapa do salão editáveis pelo gerente.
- [x] Nome do restaurante editável; excluir restaurante e conta.
- [x] Privacidade: página `/privacidade` e limpeza diária de nomes e recados das mesas antigas.
- [x] Termos de uso em `/termos`, com aceite do dono gravado na conta.
- [ ] Trocar o e-mail de contato provisório (`PRIVACY_EMAIL` em `lib/site.ts`).
- [x] Limite de códigos de mesa errados por endereço de internet.
- [x] Números por período e planilhas em CSV para o gerente.
- [x] Avisos no celular do garçom (Web Push).
- [x] Página inicial de apresentação.
- [x] Sem demonstração pública: usar e testar é pelo fluxo real (conta, restaurante, equipe).
- [x] Nova identidade visual, com o espaço das fotos do cardápio pronto.
- [ ] Fase 2: fotos, tempo real, Pix e nota fiscal.

### 📄 Créditos e licença

- Distribuído sob a licença **MIT**. Veja o arquivo [LICENSE](LICENSE).

<br />

<div align="center">

<img src="docs/assets/h-autor.svg" alt="07 · AUTOR: Autor" width="100%" />

</div>

<div align="center">

<a href="https://diegonatalo.dev"><img src="docs/assets/btn-portfolio.svg" alt="Portfólio ↗" height="46" /></a>
<a href="https://www.linkedin.com/in/diegonatalo/"><img src="docs/assets/btn-linkedin.svg" alt="LinkedIn ↗" height="46" /></a>
<a href="https://github.com/diegonatalo"><img src="docs/assets/btn-github.svg" alt="GitHub ↗" height="46" /></a>

</div>

<br />

<div align="center">

<img src="docs/assets/footer.svg" alt="© 2026 Diego Natalo. Feito com 💚 para quem já esperou demais pela conta." width="100%" />

</div>
