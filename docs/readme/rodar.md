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
