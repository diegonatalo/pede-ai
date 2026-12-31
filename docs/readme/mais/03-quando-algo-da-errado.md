### Quando algo dá errado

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
