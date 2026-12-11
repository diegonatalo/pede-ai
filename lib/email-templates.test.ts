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
    const email = message({ url: URL });
    expect(email.subject).toBe(subject);
    expect(email.html).toContain(button);
    expect(email.html).toContain(`href="${URL.replaceAll("&", "&amp;")}"`);
    expect(email.text).toContain(`${button}: ${URL}`);
    expect(email.text.startsWith("Olá!")).toBe(true);
  });

  it("não leva o nome do cadastro (quem pede o e-mail pode não ser o dono do endereço)", () => {
    for (const message of [verifyEmailMessage, resetPasswordMessage, existingAccountMessage]) {
      const email = message({ url: URL });
      expect(email.text.split("\n")[0]).toBe("Olá!");
    }
  });

  it("diz quanto tempo cada link vale", () => {
    expect(verifyEmailMessage({ url: URL }).text).toContain("24 horas");
    expect(resetPasswordMessage({ url: URL }).text).toContain("1 hora");
  });
});
