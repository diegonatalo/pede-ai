import "server-only";
import { randomUUID } from "node:crypto";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Resend } from "resend";
import type { EmailContent } from "@/lib/email-templates";
import { PRIVACY_EMAIL, SITE_NAME } from "@/lib/site";

/**
 * Remetente dos e-mails da conta. O domínio `mail.diegonatalo.dev` é o mesmo em todos
 * os projetos, verificado no Resend; muda só o nome do app. As respostas vão para o
 * contato do app (`PRIVACY_EMAIL`).
 */
export const EMAIL_FROM = `${SITE_NAME} <nao-responda@mail.diegonatalo.dev>`;

export type EmailTransport = "resend" | "outbox" | "log" | "missing";

type Env = Record<string, string | undefined>;

/**
 * Por onde o e-mail sai:
 * - `resend`: com `RESEND_API_KEY` (produção).
 * - `missing`: na Vercel ou em produção fora dela, sem a chave. O envio falha com erro, em
 *   vez de sumir calado ou de mandar o link (que dá acesso à conta) para o log do servidor.
 * - `outbox`: com `EMAIL_OUTBOX` (só o E2E), grava um arquivo JSON por e-mail nessa pasta.
 * - `log`: em desenvolvimento, mostra o e-mail (com o link) no terminal.
 */
export function emailTransport(env: Env): EmailTransport {
  if (env.RESEND_API_KEY) return "resend";
  if (env.VERCEL) return "missing";
  if (env.EMAIL_OUTBOX) return "outbox";
  if (env.NODE_ENV === "production") return "missing";
  return "log";
}

let client: Resend | undefined;

/** Envia um e-mail da conta. Lança erro se o envio falhar. */
export async function sendEmail(to: string, content: EmailContent): Promise<void> {
  const env = process.env;
  switch (emailTransport(env)) {
    case "resend": {
      client ??= new Resend(env.RESEND_API_KEY);
      const { error } = await client.emails.send({
        from: EMAIL_FROM,
        to,
        replyTo: PRIVACY_EMAIL,
        subject: content.subject,
        html: content.html,
        text: content.text,
      });
      if (error) throw new Error(`Resend: ${error.name}: ${error.message}`);
      return;
    }
    case "missing":
      throw new Error("RESEND_API_KEY não configurada: o e-mail não foi enviado.");
    case "outbox": {
      const dir = env.EMAIL_OUTBOX!;
      await mkdir(dir, { recursive: true });
      // grava com outro nome e renomeia: quem lê a pasta nunca vê um arquivo pela metade
      const file = join(dir, `${Date.now()}-${randomUUID()}.json`);
      await writeFile(`${file}.tmp`, JSON.stringify({ to, ...content }));
      await rename(`${file}.tmp`, file);
      return;
    }
    case "log":
      console.info(`[e-mail] para ${to}: ${content.subject}\n${content.text}`);
  }
}
