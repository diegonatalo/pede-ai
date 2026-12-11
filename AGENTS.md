<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Padrão dos projetos

Regras que valem sempre, e regras marcadas com "Se..." que valem só quando o projeto tem aquela característica. Não crie uma funcionalidade só para cumprir uma regra condicional.

## Stack
- Next.js (App Router), TypeScript e Tailwind. Sem `src/`; alias `@/*` para a raiz. Imports entre pastas sempre com `@/`, nunca `../`.
- Gerenciador de pacotes: pnpm. Não altere as configs (`next.config.ts`, `eslint.config.mjs`, `tsconfig`) sem necessidade.

## Versões
- Projeto novo: crie com `pnpm create next-app@latest` e mantenha as versões que ele gerar. Não fixe versões de memória nem rebaixe.
- Dependência nova: `pnpm add <pacote>`; não escreva versões à mão no `package.json`.
- Projeto existente: só atualize quando pedido. As atualizações de rotina chegam como PRs do Dependabot (`.github/dependabot.yml`, toda segunda); mescle aos poucos por causa do limite de deploys.
- Intervalos no formato que o modelo usa: se lá está `^6`, fica `^6`, não `^6.0.3`. O `pnpm update` expande os intervalos curtos; volte-os ao formato do modelo antes de commitar.
- Versão major vai primeiro para o my-app e depois para os projetos. O aviso "my-app atrás em ..." do standard-kit indica uma versão que já chegou a um projeto e falta no modelo.
- `@types/node` acompanha o Node do CI e da Vercel (24), não a última versão.
- Mudou a versão de Next.js, React, TypeScript ou Tailwind: rode o `build` do readme-kit, porque o selo de stack do README mostra essas versões.

## Arquitetura
- `lib/` lógica pura (sem React, sem acesso a `window`). `hooks/` estado e efeitos. `components/` UI. `types/` tipos compartilhados. `app/` só arquivos de rota (`page`, `layout`, `not-found`, `error`, `global-error`, `route`, `robots`, `sitemap`, `opengraph-image`); o corpo de cada tela fica em `components/`.
- Tipo derivado de um schema fica ao lado do schema.
- Dado que o servidor recebe de fora (Server Action e rota de API, inclusive o backup importado) é validado com um schema do zod (`zod`, não `zod/mini`) em `lib/schema.ts`, com `safeParse`, nunca `parse`. A função que o app chama recebe `unknown` e devolve o valor normalizado, ou null ou um erro. Nada de validação manual campo a campo ao lado de um schema.
- No navegador, o zod só entra quando a tela reaproveita um schema do servidor (ex.: conferir antes de enviar). Checagem que só existe no navegador (tema, `localStorage`, dado decifrado no aparelho) fica manual e com teste, porque o zod soma uns 30 KB à página. Pelo mesmo motivo, as constantes que as telas usam (`LIMITS` e afins) ficam fora do arquivo do schema.
- Se guardar dados no navegador: `localStorage` lido com `useSyncExternalStore`, nunca no render do servidor. Chaves no formato `<projeto>:<nome>:v1`, em que `<projeto>` é o nome da pasta do projeto e `<nome>` diz o que é guardado, em inglês (ex.: no `fitlog`, `fitlog:workouts:v1` e `fitlog:theme:v1`). Nunca use um prefixo genérico como `app:`: em `localhost` todos os projetos dividem o mesmo `localStorage`. Todas as chaves num único arquivo. Sem mapas de migração de dados antigos.
- Se tiver backup: o arquivo leva `app: "<projeto>"` e a versão do formato. Importar confere os dois e valida cada registro; arquivo de outro app, de versão desconhecida ou com dado inválido é recusado com uma mensagem, e o que está salvo continua intacto.

## Código
- Componentes com arrow function e export nomeado: `export const Nome = (props: Props) => { ... };`. Só `page`, `layout` e arquivos de rota usam `export default function`.
- Tipagem com `type`, nunca `interface`.
- Código em inglês (variáveis, funções, tipos, dados). Português só em conteúdo exibido e em URLs.
- Arquivos em kebab-case; hooks em `hooks/use-*.ts`.
- Classes condicionais com o helper `cn`, definido só em `lib/cn.ts`.
- Fontes com `next/font/google`, nunca `<link>` do Google Fonts.

## Testes
- Toda feature nova com lógica vem com testes no mesmo commit. Vitest + Testing Library; script `pnpm test`.
- Lógica em `lib/` sempre testada (`nome.test.ts` ao lado do arquivo). Se um componente tem comportamento (formulário, interação, estados), teste-o também. Não teste só aparência.
- Componentes de servidor `async` não se testam com Vitest: cubra com E2E.
- **E2E (Playwright):** obrigatório se o projeto guarda dados da pessoa no navegador (`localStorage` além do tema, ou IndexedDB) ou tem contas (ver "Contas"); opcional nos demais. Teste fluxos que juntam telas e dados, não o que o Vitest já cobre. No mínimo:
  - criar dados pela interface e conferir que continuam depois de recarregar a página;
  - se houver backup: exportar, ficar sem os dados (de preferência um navegador limpo com `browser.newContext()`; também vale apagar pela própria interface ou limpar o storage), importar e conferir os dados, e recusar um arquivo inválido;
  - `e2e/navigation.spec.ts`: cada página abre sem erro no console, e a 404 leva de volta ao início.
- Estrutura do E2E: `playwright.config.ts` na raiz, igual ao modelo do standard-kit (`standard-kit/templates/playwright.config.ts`; com contas, `templates/db/playwright.config.ts`); testes em `e2e/*.spec.ts` (o Vitest fica com `*.test.ts`) e passos repetidos em `e2e/fixtures.ts`; script `test:e2e`. Só Chromium, contra o build de produção; o CI roda o E2E sempre que o `playwright.config.ts` existe.
- Nada de rede de verdade no E2E: APIs externas são simuladas com `page.route`, senão o CI quebra quando a API sai do ar. Seletores por papel e nome, como a pessoa enxerga a tela: de preferência `getByRole`, que ignora as telas escondidas pelo `cacheComponents`; `getByLabel`, `getByText` e `locator("#id")` também acham a cópia escondida.
- Acessibilidade: o E2E confere as telas com o axe pelo `e2e/axe.ts` (igual ao modelo `standard-kit/templates/e2e/axe.ts`, com `@axe-core/playwright`). Toda tela nova entra no `e2e/a11y.spec.ts`, nos temas claro e escuro (se o projeto tiver os dois). A violação se corrige no código do app; `exclude` só para conteúdo decorativo, com um comentário do porquê, e nunca uma regra desligada inteira.

## Interface
- **Responsivo:** mobile-first com os breakpoints do Tailwind, sem rolagem horizontal em telas pequenas.
- **Teclado:** tudo navegável e operável só com o teclado. Elementos nativos (`button`, `a`, `input`) em vez de `div` clicável; foco sempre visível; botão só com ícone leva `aria-label`.
- **Foco depois de uma ação:** o foco nunca cai no `<body>`. Quando o elemento focado some ou muda (abrir/fechar formulário ou painel, excluir item, salvar, trocar de etapa), o foco vai para um destino definido: o gatilho, o item vizinho, o campo novo ou o título da tela nova (`<h1 tabIndex={-1}>`). Botão que pode estar com o foco quando a ação termina não ganha `disabled` (fim de lista, envio em andamento): use `aria-disabled` e ignore o clique. Formulário com erro leva o foco ao primeiro campo inválido, com `aria-invalid` e a mensagem ligada por `aria-describedby`.
- **Anúncios:** mensagem que aparece sem troca de tela ("Salvo", resultado, erro de rede, item adicionado, busca sem resultado) vai numa região `role="status"` (ou `role="alert"` para erro) que já existe no DOM antes da mensagem. Cada rota tem um `<title>` próprio.
- **Contraste do que não é texto:** borda de campo, interruptor desligado, anel de foco, ícone de estado e partes de gráfico com 3:1 contra o fundo, nos dois temas (o axe não mede). Estado nunca só pela cor (selecionado, hoje, respondida): junte texto, ícone ou `aria-pressed`/`aria-current`.
- **Barras fixas:** com cabeçalho ou barra inferior fixos, `scroll-padding-top`/`scroll-padding-bottom` no `html` com a altura real das barras em cada breakpoint, para o foco nunca ficar escondido atrás delas.
- **Reflow:** nada rola para o lado em 320 px nem com zoom de 200% (`min-w-0` em filhos de grid/flex, `wrap-break-word` em texto longo, tabela larga dentro de um contêiner com `overflow-x-auto`). Com E2E, o `e2e/a11y.spec.ts` confere as telas em 320 px com `expectNoHorizontalScroll` do `e2e/axe.ts`.
- **Movimento:** animação respeita `prefers-reduced-motion`; animação em loop ou com mais de 5 s tem como pausar ou pular, e nunca deixa o conteúdo `inert` esperando por ela. Gráfico, mapa e canvas têm alternativa em texto (tabela, lista ou descrição com os dados). Reordenar arrastando também tem botões Subir/Descer.
- **404:** `app/not-found.tsx` customizada, no visual do app, com link para a página inicial.
- **Erros:** `app/error.tsx` (`"use client"`) renderiza `components/error-screen.tsx`, no visual do app, com botão "Tentar de novo" (chama `retry`) e link para a página inicial, e registra o erro com `console.error`. A tela de erro é simples: nada de dados do `localStorage` nem componentes pesados, que podem ser a causa do erro. `app/global-error.tsx` é igual ao do modelo.
- Se tiver tema claro e escuro: classe `dark` no `<html>` e `@custom-variant dark (&:where(.dark, .dark *));` no CSS global. Escolha salva em `<projeto>:theme:v1`, aplicada antes da primeira pintura (sem flash); sem escolha, segue o sistema.
- Se tiver 2 a 5 seções principais de navegação: Bottom Tab Bar abaixo do breakpoint `md`.
- Se tiver modais: prendem o foco, fecham com Esc e devolvem o foco ao botão que os abriu.
- Se tiver várias páginas de conteúdo: link "Pular para o conteúdo" no início, com o `SkipLink` de `components/skip-link.tsx` (igual ao modelo) no layout raiz, antes de `{children}`, e `<main id="conteudo">` em cada tela. Link para âncora da própria página (`#secao`) com `InPageLink`, do mesmo arquivo.

## SEO
- `lib/site.ts` exporta `SITE_URL` (sem barra final, de `NEXT_PUBLIC_SITE_URL`), `SITE_NAME` e `SITE_DESCRIPTION`.
- Layout com `lang="pt-BR"`, `metadataBase`, título, descrição, `openGraph` e `twitter` (`summary_large_image`).
- Se o site for público: imagem OG em `app/opengraph-image.tsx`, `robots.ts`, `sitemap.ts`, `canonical` em cada página (**nunca** no layout) e um `<h1>` por página.

## Landing
- Se tiver landing: `/` é a landing, um Server Component estático (só botões que leem o navegador viram ilhas cliente). O app fica todo sob `/app/...`, e as rotas que já existiam redirecionam com 308 (lista `REDIRECTS` em `lib/redirects.ts`, lida pelo `next.config.ts`, com `permanent: true`). Links internos, 404 e tela de erro apontam para `/app`.
- Estrutura: hero com `<h1>` e CTA "Abrir o app", como funciona, recursos, prints, privacidade em uma frase (se guarda dados), FAQ, CTA final e rodapé. Textos em `lib/landing.ts`, seções em `components/landing/`. O visual é de cada projeto.
- Prints em `public/landing/*.webp`, gerados por `e2e/screenshots.spec.ts` com dados de exemplo, nunca à mão. Botão de dados de exemplo só aparece com o navegador vazio e nunca sobrescreve dados.

## Privacidade
- Se guarda dados da pessoa (mesmo critério do E2E) ou envia dados a terceiros (API externa, formulário, analytics, banco): `app/privacidade/page.tsx` com `components/legal-page.tsx`, link no rodapé (`components/site-footer.tsx`), no sitemap e no `navigation.spec.ts`. A política diz o que é guardado e onde, quem recebe (incluindo a Vercel como hospedagem), o que vai no backup, como apagar e o contato (`PRIVACY_EMAIL` de `lib/site.ts`).
- Se guarda dados ou tem conta: `app/termos/page.tsx`, com o mesmo layout.
- A política diz, para cada dado, para quê, a base legal e **por quanto tempo** fica, e o app cumpre o prazo: o que vence é apagado por uma rotina, não só escondido. Também diz quem é o responsável, os direitos (LGPD, art. 18) e como exercê-los (o que o app faz sozinho e o que é por e-mail). Todo terceiro aparece com o país: Vercel e Neon ficam nos Estados Unidos (transferência internacional, art. 33), e o Neon com a região do banco. Só prometa aviso de mudança se o app avisa de verdade.
- Dado de outras pessoas que o app guarda (clientes de quem usa, quem faz pedido, convidados): prazo definido e rotina que apaga ou anonimiza, e a política diz quem vê.
- Mudou o que se coleta ou com quem se compartilha: atualize a política e a data (`updatedAt`) no mesmo PR.
- Se tiver dado sensível (saúde, opinião política, religião, por exemplo): coleta opcional e com consentimento específico (art. 11, I), dado na tela antes de preencher (caixa que a pessoa marca, dizendo para quê) e revogável; seção própria na política (modelo em `privacidade-servidor.md`); aviso confirmado antes de exportar backup; nunca em URL, log ou analytics. Campo de texto livre não sugere dado sensível no placeholder.
- Chamada a outro domínio direto do navegador (API, formulário) entra no `connect-src` da CSP: `securityHeaders({ connect: [...] })` no `next.config.ts`.
- Sem cookie que não seja necessário (analytics com cookie, pixel, propaganda) sem discutir antes: ele obriga a ter aviso de cookies.
- Os modelos de texto ficam em `standard-kit/templates/legal/`. Eles são ponto de partida e não substituem orientação jurídica.

## Segurança
- Cabeçalhos de segurança em `lib/security-headers.ts` (igual ao do modelo, com o teste), lido pelo `next.config.ts` como o `lib/redirects.ts`.
- Tudo que o servidor recebe tem tamanho máximo, inclusive ids e listas de ids (uma exclusão também grava, por exemplo a marca do apagado). Tabela que cresce com o uso, inclusive as auxiliares, tem teto por conta.
- Toda Server Action ou rota que grava tem limite por conta (`consumeRateLimit`, ver Contas). Rota ou formulário público (sem conta) tem limite por IP e, se o abuso esgota algo de todos (um teto do site, uma cota), um teto global que não trava quem usa direito.
- Trava por tentativas erradas (PIN, código) nunca recusa quem acerta: conte por IP, ou por IP e alvo, e não só pelo alvo, senão qualquer um trava a conta ou a mesa de outra pessoa. Ids de quem pode ser travado não aparecem em lista pública.
- Link vindo do usuário só com `http:` ou `https:` (nunca `javascript:` nem `//outro-site`). Segredo de cron comparado em tempo constante (`timingSafeEqual`).
- No `ci.yml`, as Actions vão fixadas pelo SHA do commit, com a versão num comentário (o Dependabot atualiza os dois).

## Banco de dados
- Se tiver banco: Postgres no Neon pela integração da Vercel, com Drizzle. Schema em `lib/db/schema.ts`; conexão em `lib/db/index.ts`, igual ao modelo: driver `pg` (TCP, com transações de verdade), `attachDatabasePool` do `@vercel/functions` e `pool.on("error")`, senão uma conexão ociosa derrubada pelo Neon vira exceção sem tratamento. Modelos em `standard-kit/templates/db/`.
- Tabela nova: datas em `timestamp` com `withTimezone: true` e dinheiro em centavos (`integer`). Não migre as tabelas que já existem só por isso.
- Código que lê ou grava no banco tem teste contra um Postgres de verdade, que roda no CI (o service do `ci.yml`); teste que só roda com um banco local não conta.
- Migrações em `drizzle/`, geradas por `pnpm db:generate` e aplicadas pelo script `vercel-build` (`drizzle-kit migrate && next build`), que só roda na `main`. As migrações usam `DATABASE_URL_UNPOOLED`. Migração destrutiva (apagar ou renomear coluna) só em duas etapas: primeiro o código para de usar a coluna, depois outro PR a remove.
- Em desenvolvimento, o `.env.local` aponta para uma branch `dev` do Neon, nunca para a de produção. E2E e CI usam um Postgres descartável (service do GitHub Actions).
- Variáveis no `.env.example`. Segredo nunca com `NEXT_PUBLIC_`. Um segredo diferente por ambiente. O que dá para derivar do `SITE_URL` não vira variável.
- Leitura em `lib/data/queries.ts` (`server-only`) e escrita em `lib/data/actions.ts` (`"use server"`). Toda ação confere a sessão, valida a entrada como `unknown` com o schema do zod e os limites de tamanho (`LIMITS`) e filtra pelo `user_id` da sessão. Tabelas do app com chave `(user_id, id)`.
- Escrita em mais de uma tabela é feita numa transação, inclusive criar os dados iniciais na primeira visita (duas abas abertas ao mesmo tempo criam os dados duas vezes).
- Consultas em paralelo (`Promise.all`) usam conexões diferentes do pool e não veem o mesmo retrato do banco. Não deduza o resultado de uma a partir de outra feita ao mesmo tempo (ex.: "não há ajustes, então é a primeira visita"); quando uma depende da outra, leia em sequência ou numa transação.
- Salvamento em segundo plano mostra o erro e avisa antes de fechar a aba (`beforeunload`) enquanto houver algo pendente. O service worker nunca guarda rotas logadas, respostas RSC (`?_rsc`) nem URLs com token (`?token=`, como `/redefinir-senha`).
- Dependência nova com script de instalação vai para o `allowBuilds` do `pnpm-workspace.yaml`, senão o `pnpm install` do CI falha.

## Contas
- Se tiver contas: Better Auth com e-mail e senha e o adaptador do Drizzle. `proxy.ts` faz a checagem otimista do cookie; o layout logado e cada Server Action fazem a checagem de verdade. O `robots.ts` bloqueia as rotas logadas e a API (`disallow`).
- Com `cacheComponents`: a sessão é lida dentro de `<Suspense>` no layout logado, e `export const instant = false` vai em **cada** página logada (só no layout não basta).
- Navegação completa (`window.location.assign`) ao entrar e ao sair. O parâmetro `?de=` aceita só caminhos internos.
- Limite de tentativas guardado no banco (`rateLimit.storage = "database"`): na memória, cada instância da Vercel conta separado. "Excluir conta" apaga tudo em cascata.
- Regras da conta em `lib/auth-guard.ts`, igual ao modelo (`standard-kit/templates/db/lib/`): `guardAccountRoutes` em `hooks.before` (excluir a conta sempre pede a senha, e o cabeçalho da conta recusa a aba antiga) e `limitUser` em `databaseHooks.user.create` e `update` (nome e e-mail com tamanho máximo, sem imagem). Sem isso, o Better Auth aceita nome de qualquer tamanho e exclui a conta sem senha numa sessão de menos de um dia. O adaptador do Drizzle com `transaction: true`, para o cadastro não deixar usuário sem senha. `lib/auth.test.ts` confere essas regras pela API, com o adaptador em memória.
- Limite por conta nas Server Actions (gravações por minuto, por exemplo) com `lib/account-rate-limit.ts`, igual ao modelo (`standard-kit/templates/db/lib/`, com o teste), na tabela `rate_limit` do Better Auth: `consumeRateLimit(chave, { windowMs, max })` antes de gravar; ao excluir a conta, a contagem sai junto (a linha não tem chave estrangeira), com `clearRateLimit(chave)` ou pelo adaptador no `databaseHooks.user.delete`. A chave tem um prefixo próprio do app e o id da conta; o limite fica numa constante do app. Nunca uma cópia própria do upsert.
- E-mails da conta pelo Resend, no domínio `mail.diegonatalo.dev`: confirmação de e-mail obrigatória e "esqueci minha senha". Iguais ao modelo (`standard-kit/templates/db/`): `lib/email.ts`, `lib/email-templates.ts` e `lib/account-emails.ts` (com os testes), `hooks/use-search-params.ts`, `e2e/outbox.ts` e `e2e/account-email.spec.ts`. O `lib/auth.ts` espalha `accountEmails(() => auth.$context, accountEmailAllowance(consumeRateLimit))` em `emailAndPassword` e `emailVerification` (o segundo argumento limita os envios por destinatário e por dia; com os limites desligados nos testes, `async () => true`) e junta `ACCOUNT_EMAIL_RATE_LIMITS` ao `rateLimit.customRules`. O remetente é `<SITE_NAME> <nao-responda@mail.diegonatalo.dev>`, com resposta para o `PRIVACY_EMAIL`. Uma `RESEND_API_KEY` por projeto, só em Production na Vercel. Sem a chave, o e-mail aparece no terminal em desenvolvimento, vira arquivo no E2E (`EMAIL_OUTBOX`) e falha com erro na Vercel.
- As telas dos e-mails têm o visual do app e os textos do contrato, que o `e2e/account-email.spec.ts` confere: `/recuperar-senha` ("Esqueci minha senha", botão "Enviar link", a mesma resposta com ou sem conta), `/redefinir-senha` ("Senha nova", campo "Senha nova", botão "Salvar senha"; link vencido: "Esse link venceu ou já foi usado." e "Pedir um link novo") e `/confirmar-email` ("E-mail confirmado" com o link "Abrir o app", ou "Link vencido"). Depois do cadastro e ao entrar sem confirmar, a tela mostra "Confira seu e-mail" com o botão "Reenviar e-mail". "Esqueci minha senha" é um link na tela de entrar. As rotas ficam em `paths.ts` (`forgotPassword`, `resetPassword`, `confirmEmail`), e o `e2e/fixtures.ts` exporta `HOME`, `signUpUnconfirmed`, `signUpByApi` (que confirma pelo link do e-mail) e `signInByForm`. A tela nunca revela quem tem conta: o cadastro repetido responde igual a um novo e avisa por e-mail. Ao ligar a confirmação num app que já tem contas, uma migração marca as contas antigas como confirmadas.
- Retenção e exclusão com `lib/auth-cleanup.ts`, igual ao modelo (`standard-kit/templates/db/lib/`, com o teste): `scheduleAuthCleanup(ctx)` em `databaseHooks.session.create.after` (apaga sessões e links vencidos, contagens de tentativas paradas há 1 dia e cadastros não confirmados há 7 dias) e `deleteAccountLeftovers(user, ctx)` em `databaseHooks.user.delete.after` (o Better Auth deixa os links de troca de senha da conta excluída).
- Os e-mails da conta não levam o nome do cadastro (quem pede o e-mail pode não ser o dono do endereço).
- Endurecimento do Better Auth no `lib/auth.ts`: `advanced.ipAddress.ipAddressHeaders: ["x-vercel-forwarded-for", "x-forwarded-for"]` (o IP certo na Vercel para o limite de tentativas) e `disabledPaths: ["/change-password"]` (a senha só muda pelo link do e-mail, que tira os outros aparelhos). O limite de login fica por IP, sem trava por conta: trava por conta deixaria qualquer um bloquear o login de outra pessoa. Ajustes tem "Sair" e "Sair de todos os aparelhos" (`authClient.revokeOtherSessions()` e depois `signOut()`).
- Os e-mails saem depois da resposta: `advanced: { backgroundTasks: { handler: waitUntil } }` no `lib/auth.ts`, com `waitUntil` de `@vercel/functions`. Sem isso, "esqueci minha senha" demora mais quando o e-mail tem conta e revela quem tem. O `lib/auth.test.ts` confere os dois (modelo em `standard-kit/templates/db/lib/auth.test.ts`).
- A política de privacidade cita o banco (Neon, nos EUA, com a região), a hospedagem (Vercel, nos EUA), o envio de e-mail (Resend, nos EUA), os cookies de sessão e os prazos de sessão, tentativas, links e cadastro não confirmado (modelo em `standard-kit/templates/legal/privacidade-servidor.md`).
- E2E obrigatório. Uma conta por teste, criada pela API e confirmada pelo link do e-mail (`signUpByApi` em `e2e/fixtures.ts`); `AUTH_RATE_LIMIT=off` só no `webServer.env` do Playwright (`standard-kit/templates/db/playwright.config.ts`), e o código ignora esse `off` quando `VERCEL_ENV === "production"`. `e2e/auth.spec.ts` cobre cadastro pela tela (até confirmar pelo link), entrar, sair, senha errada, e-mail repetido, isolamento entre contas e excluir a conta; o resto dos e-mails fica no `e2e/account-email.spec.ts`.
- Seletores: `getByLabel("Senha", { exact: true })` (senão pega também o botão "Mostrar senha") e avisos buscados dentro do `<main>`, porque o anunciador de rotas do Next também tem `role="alert"`.

## Next 16 com cacheComponents
- Sem `new Date()` nem `Math.random()` durante a renderização; valores que dependem da data são calculados após a hidratação (`useSyncExternalStore` com snapshot de servidor vazio).
- `searchParams`, `params` e dados de runtime pedem `<Suspense>` ou `export const instant = false`. `dynamicParams` não é permitido.
- As telas já visitadas continuam montadas e escondidas no DOM (React Activity, `display: none`), então um id fixo aparece várias vezes. Em componentes de tela, nada de `id`, `htmlFor`, `aria-labelledby`, `aria-describedby`, `aria-controls` nem `name` de rádio literais: use `useId()` num componente cliente (`"use client"`). Num Server Component o `useId()` repete o mesmo valor em cada página; lá, envolva o campo no `<label>` ou use `aria-label`. Exceções: `id="conteudo"` do `<main>` (o `SkipLink` acha o visível) e âncoras de URL (`#secao`, com `InPageLink`).

## Documentação e git
- `README.md` é gerado pelo readme-kit: edite `docs/readme/` e rode `build` e `check`, nunca o README à mão.
- Commits em inglês, no formato Conventional Commits: `feat(scope): add ...`, `fix: ...`, `refactor: ...`, `test: ...`, `docs: ...`, `chore: ...`.
- Nunca commite nem faça push direto na `main`. Antes de alterar qualquer coisa, crie uma branch a partir da `main` atualizada, com o mesmo prefixo dos commits: `feat/...`, `fix/...`, `refactor/...`, `docs/...`, `chore/...`. Ela volta para a `main` por pull request.
- Antes do push, rode `pnpm lint`, `pnpm test` e `pnpm build`. O CI repete os três, mas o erro achado localmente não vira PR vermelho.
- A Vercel só faz deploy da `main` (`vercel.json`); branches e PRs não geram preview. O CI (`.github/workflows/ci.yml`) roda lint, testes e build em cada PR. A conta gratuita da Vercel tem limite de 100 deploys por dia somando todos os projetos, então evite mesclar muitos PRs de uma vez.
