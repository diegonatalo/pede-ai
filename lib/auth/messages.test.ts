import { describe, expect, it } from "vitest";
import { authErrorMessage, emailError, newPasswordError } from "@/lib/auth/messages";

describe("authErrorMessage", () => {
  it("traduz os erros conhecidos", () => {
    expect(authErrorMessage({ code: "INVALID_EMAIL_OR_PASSWORD", status: 401 })).toBe("E-mail ou senha errados.");

    expect(authErrorMessage({ code: "PASSWORD_TOO_SHORT", status: 400 })).toMatch(/8 caracteres/);
    expect(authErrorMessage({ code: "PASSWORD_REQUIRED", status: 400 })).toMatch(/Digite a sua senha/);
    expect(authErrorMessage({ code: "INVALID_NAME", status: 400 })).toMatch(/60 caracteres/);
  });

  it("traduz os erros dos e-mails da conta", () => {
    expect(authErrorMessage({ code: "EMAIL_NOT_VERIFIED", status: 403 })).toBe(
      "Confirme seu e-mail antes de entrar. Enviamos um link novo para a sua caixa de entrada.",
    );
    for (const code of ["INVALID_TOKEN", "TOKEN_EXPIRED"]) {
      expect(authErrorMessage({ code, status: 400 })).toBe("Esse link venceu ou já foi usado. Peça um novo.");
    }
  });

  it("nunca diz se o e-mail tem conta", () => {
    for (const code of ["USER_ALREADY_EXISTS", "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL", "USER_NOT_FOUND"]) {
      const message = authErrorMessage({ code, status: 422 });
      expect(message).not.toMatch(/já existe|não achamos|não existe/i);
    }
    expect(authErrorMessage({ code: "USER_ALREADY_EXISTS", status: 422 })).toBe(
      "Não foi possível criar a conta com esses dados. Se você já tem conta, tente entrar.",
    );
  });

  it("avisa sobre excesso de tentativas pelo status", () => {
    expect(authErrorMessage({ status: 429 })).toMatch(/Muitas tentativas/);
  });

  it("diz o tempo exato de espera do 429 e a hora em que libera", () => {
    const now = new Date(2026, 11, 9, 14, 30, 10).getTime();
    expect(authErrorMessage({ status: 429, retryAfter: 45 }, now)).toBe("Muitas tentativas. Espere 45 segundos e tente de novo.");
    expect(authErrorMessage({ status: 429, retryAfter: 120 }, now)).toBe(
      "Muitas tentativas. Espere 2 minutos e tente de novo. Libera às 14:33.",
    );
  });

  it("usa uma mensagem genérica para o resto", () => {
    expect(authErrorMessage({ code: "ALGO_NOVO", status: 500 })).toBe("Algo deu errado. Tente de novo.");
    expect(authErrorMessage(null)).toBe("Algo deu errado. Tente de novo.");
  });
});

describe("emailError", () => {
  it("aceita e-mail com espaços em volta", () => {
    expect(emailError(" dono@exemplo.com ")).toBeUndefined();
  });

  it("pede o e-mail vazio e recusa o que não parece e-mail", () => {
    expect(emailError("   ")).toBe("Digite o seu e-mail.");
    for (const value of ["dono", "dono@", "dono@exemplo", "do no@exemplo.com"]) {
      expect(emailError(value)).toBe("Este e-mail não parece válido.");
    }
  });
});

describe("newPasswordError", () => {
  it("aceita de 8 a 128 caracteres", () => {
    expect(newPasswordError("12345678")).toBeUndefined();
    expect(newPasswordError("a".repeat(128))).toBeUndefined();
  });

  it("recusa senha vazia, curta ou longa demais", () => {
    expect(newPasswordError("")).toBe("Digite a senha nova.");
    expect(newPasswordError("1234567")).toMatch(/8 caracteres/);
    expect(newPasswordError("a".repeat(129))).toMatch(/longa demais/);
  });
});
