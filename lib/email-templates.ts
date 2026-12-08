import { SITE_NAME } from "@/lib/site";

/**
 * Os e-mails da conta: confirmar o e-mail, trocar a senha e o aviso de cadastro
 * repetido. Puro: recebe o nome e os links e devolve assunto, HTML e texto.
 * Igual em todos os projetos (standard-kit/templates/db/lib/): o nome do app vem do `SITE_NAME`.
 */

export type EmailContent = { subject: string; html: string; text: string };

type Message = {
  subject: string;
  greeting: string;
  paragraphs: string[];
  /** Botão principal (o mesmo link vai por extenso no texto). */
  action: { label: string; url: string };
  /** Linhas menores no fim, como o prazo do link. */
  footnotes: string[];
};

const APP_NAME = SITE_NAME;

const escapeHtml = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

/** Primeiro nome, para a saudação; sem nome, uma saudação neutra. */
const greet = (name: string) => {
  const first = name.trim().split(/\s+/)[0];
  return first ? `Olá, ${first}!` : "Olá!";
};

const render = ({ subject, greeting, paragraphs, action, footnotes }: Message): EmailContent => {
  const p = (text: string, style = "margin:0 0 16px;font-size:16px;line-height:24px;color:#18181b;") =>
    `<p style="${style}">${escapeHtml(text)}</p>`;
  const small = "margin:0 0 8px;font-size:13px;line-height:20px;color:#52525b;";
  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:24px 12px;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;">
<div style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:16px;padding:32px 24px;">
<p style="margin:0 0 24px;font-size:20px;font-weight:800;color:#18181b;">${APP_NAME}</p>
${p(greeting)}
${paragraphs.map((text) => p(text)).join("\n")}
<p style="margin:24px 0;"><a href="${escapeHtml(action.url)}" style="display:inline-block;padding:14px 24px;border-radius:14px;background:#18181b;color:#ffffff;font-size:16px;font-weight:700;text-decoration:none;">${escapeHtml(action.label)}</a></p>
${p("Se o botão não funcionar, copie este endereço no navegador:", small)}
<p style="${small}word-break:break-all;"><a href="${escapeHtml(action.url)}" style="color:#52525b;">${escapeHtml(action.url)}</a></p>
${footnotes.map((text) => p(text, small)).join("\n")}
</div>
</body>
</html>`;
  const text = [
    greeting,
    "",
    ...paragraphs.flatMap((line) => [line, ""]),
    `${action.label}: ${action.url}`,
    "",
    ...footnotes,
    "",
    `— ${APP_NAME}`,
  ].join("\n");
  return { subject, html, text };
};

/** Link para confirmar o e-mail, enviado no cadastro e ao tentar entrar sem confirmar. */
export const verifyEmailMessage = ({ name, url }: { name: string; url: string }) =>
  render({
    subject: `${APP_NAME}: confirme seu e-mail`,
    greeting: greet(name),
    paragraphs: ["Falta só confirmar seu e-mail para começar a usar sua conta."],
    action: { label: "Confirmar e-mail", url },
    footnotes: [
      "O link vale por 24 horas.",
      "Se você não criou uma conta, ignore este e-mail: sem a confirmação, ninguém entra com ele.",
    ],
  });

/** Link para escolher uma senha nova. */
export const resetPasswordMessage = ({ name, url }: { name: string; url: string }) =>
  render({
    subject: `${APP_NAME}: troque sua senha`,
    greeting: greet(name),
    paragraphs: [
      "Recebemos um pedido para trocar a senha da sua conta.",
      "Ao trocar, os outros aparelhos conectados saem da conta.",
    ],
    action: { label: "Escolher senha nova", url },
    footnotes: [
      "O link vale por 1 hora e só pode ser usado uma vez.",
      "Se você não pediu, ignore este e-mail: sua senha continua a mesma.",
    ],
  });

/**
 * Alguém tentou criar uma conta com um e-mail que já tem conta. A tela responde
 * igual nos dois casos (para não revelar quem tem conta), então o aviso vem aqui.
 */
export const existingAccountMessage = ({ name, url }: { name: string; url: string }) =>
  render({
    subject: `${APP_NAME}: você já tem uma conta`,
    greeting: greet(name),
    paragraphs: [
      "Alguém tentou criar uma conta com este e-mail, mas ele já tem uma.",
      "Se foi você e esqueceu a senha, escolha uma nova pelo botão abaixo.",
    ],
    action: { label: "Escolher senha nova", url },
    footnotes: ["Se não foi você, ignore este e-mail: nada mudou na sua conta."],
  });
