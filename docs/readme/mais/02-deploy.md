### Deploy

Publicado na [Vercel](https://vercel.com), que faz deploy só da branch `main` (`vercel.json`). Para trocar de domínio, defina `NEXT_PUBLIC_SITE_URL` no build.

Na Vercel, os dados ficam no Postgres do Neon (integração da Vercel, que cria a `DATABASE_URL`). No computador, sem `PEDE_AI_STORE=postgres`, ficam na memória do servidor e somem quando ele reinicia; com ela, vão para a branch `dev` do Neon do `.env.local` (nunca a de produção). Em outro servidor (`pnpm start` com `NODE_ENV=production`), a `PEDE_AI_STORE` é obrigatória: `postgres` com a `DATABASE_URL`, ou `memory` de propósito; sem ela, o servidor para na inicialização em vez de guardar tudo na memória sem avisar.

Mudou o schema (`lib/db/schema.ts`)? Rode `pnpm db:generate` e revise a migração em `drizzle/`.

- O deploy da `main` aplica as migrações sozinho antes do build (script `vercel-build`: `drizzle-kit migrate && next build`).
- Antes delas, o `prevercel-build` (`scripts/check-deploy-env.mjs`) confere `SESSION_SECRET` e `CRON_SECRET` e para o deploy sem tocar no banco se faltar algum.
- Um erro do próprio `next build` ainda chega depois da migração: aí o banco fica à frente do código no ar. Por isso toda migração precisa funcionar também com o código anterior (a regra das duas etapas).
- Apagar ou renomear coluna vai em dois PRs: primeiro o código para de usar a coluna, depois outro a remove.
- O app não grava dados sozinho: cada restaurante nasce pelo cadastro da conta, com o salão e o cardápio de exemplo.
