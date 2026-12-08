import { readFile, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { expect } from "@playwright/test";
import { existingAccountMessage, resetPasswordMessage, verifyEmailMessage } from "@/lib/email-templates";

/**
 * Pasta onde o servidor do E2E grava os e-mails (`EMAIL_OUTBOX` no webServer do
 * playwright.config.ts): nenhum e-mail de verdade sai dos testes.
 */
export const OUTBOX_DIR = join(__dirname, "..", ".e2e-outbox");

/** Assuntos dos e-mails da conta, tirados dos próprios modelos (lib/email-templates.ts). */
const subjectOf = (message: typeof verifyEmailMessage) => message({ name: "", url: "" }).subject;
export const SUBJECTS = {
  confirm: subjectOf(verifyEmailMessage),
  reset: subjectOf(resetPasswordMessage),
  existing: subjectOf(existingAccountMessage),
};

type Email = { to: string; subject: string; text: string; html: string };

/** Apaga os e-mails de execuções anteriores (globalSetup). */
export default async function clearOutbox() {
  await rm(OUTBOX_DIR, { recursive: true, force: true });
}

const readAll = async (): Promise<Email[]> => {
  // o nome começa pela hora do envio: em ordem, o último é o mais novo
  const files = (await readdir(OUTBOX_DIR).catch(() => [] as string[])).filter((f) => f.endsWith(".json")).sort();
  return Promise.all(files.map(async (file) => JSON.parse(await readFile(join(OUTBOX_DIR, file), "utf8")) as Email));
};

/**
 * O último e-mail para `to` com esse assunto, esperando ele chegar. Devolve o
 * e-mail e o link dele.
 */
export const emailTo = async (to: string, subject: string | RegExp) => {
  let found: Email | undefined;
  await expect
    .poll(
      async () => {
        found = (await readAll()).findLast(
          (email) => email.to === to && (typeof subject === "string" ? email.subject === subject : subject.test(email.subject)),
        );
        return Boolean(found);
      },
      { message: `e-mail "${subject}" para ${to}`, timeout: 10_000 },
    )
    .toBe(true);
  const link = found!.text.match(/https?:\/\/\S+/)?.[0];
  if (!link) throw new Error(`o e-mail "${found!.subject}" não tem link`);
  return { ...found!, link };
};

/** Quantos e-mails `to` recebeu até agora. */
export const countEmailsTo = async (to: string) => (await readAll()).filter((email) => email.to === to).length;
