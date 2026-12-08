import { describe, expect, it } from "vitest";
import { existingAccountMessage, resetPasswordMessage, verifyEmailMessage } from "@/lib/email-templates";
import { SITE_NAME } from "@/lib/site";

const URL = "https://exemplo.vercel.app/api/auth/verify-email?token=abc&callbackURL=%2Fconfirmar-email";

describe("e-mails da conta", () => {
  it.each([
    ["confirmar o e-mail", verifyEmailMessage, `${SITE_NAME}: confirme seu e-mail`, "Confirmar e-mail"],
    ["trocar a senha", resetPasswordMessage, `${SITE_NAME}: troque sua senha`, "Escolher senha nova"],
    ["conta que já existe", existingAccountMessage, `${SITE_NAME}: você já tem uma conta`, "Escolher senha nova"],
  ])("%s: assunto, botão e o link por extenso no HTML e no texto", (_, message, subject, button) => {
    const email = message({ name: "Ana Souza", url: URL });
    expect(email.subject).toBe(subject);
    expect(email.html).toContain(button);
    expect(email.html).toContain(`href="${URL.replaceAll("&", "&amp;")}"`);
    expect(email.text).toContain(`${button}: ${URL}`);
    expect(email.text.startsWith("Olá, Ana!")).toBe(true);
  });

  it("escapa o nome no HTML (o nome vem do cadastro)", () => {
    const email = verifyEmailMessage({ name: '<img src=x onerror="alert(1)">', url: URL });
    expect(email.html).not.toContain("<img");
    expect(email.html).toContain("&lt;img");
  });

  it("sem nome, a saudação é neutra", () => {
    expect(resetPasswordMessage({ name: "  ", url: URL }).text.startsWith("Olá!")).toBe(true);
  });

  it("diz quanto tempo cada link vale", () => {
    expect(verifyEmailMessage({ name: "Ana", url: URL }).text).toContain("24 horas");
    expect(resetPasswordMessage({ name: "Ana", url: URL }).text).toContain("1 hora");
  });
});
