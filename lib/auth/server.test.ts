// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createAuth } from "@/lib/auth/server";
import { existingAccountMessage, resetPasswordMessage, verifyEmailMessage } from "@/lib/email-templates";
import { ACCOUNT_WRITE_LIMIT, accountWriteKey } from "@/lib/rate-limit";
import { getRateLimiter } from "@/lib/store";
import { TERMS_VERSION } from "@/lib/terms";

// Fora do Next, o `server-only` sempre lança: aqui ele não faz nada, como no servidor.
vi.mock("server-only", () => ({}));

// Os e-mails da conta ficam numa lista, de onde os testes tiram os links.
const sent = vi.hoisted(() => [] as { to: string; subject: string; text: string }[]);
// `hold` segura o envio (um Resend lento), para conferir que a resposta não espera por ele
const mail = vi.hoisted(() => ({ hold: null as Promise<void> | null }));
vi.mock("@/lib/email", () => ({
  sendEmail: async (to: string, content: { subject: string; text: string }) => {
    if (mail.hold) await mail.hold;
    sent.push({ to, subject: content.subject, text: content.text });
  },
}));

// Excluir a conta apaga os restaurantes pelo store global: aqui ele é o da memória, mesmo no CI.
vi.stubEnv("PEDE_AI_STORE", "");

// Sem DATABASE_URL o login usa a memória. Cada teste usa um e-mail próprio, porque a memória
// fica no globalThis do processo (como no `pnpm dev`).
const auth = createAuth({ SESSION_SECRET: "segredo-de-teste-com-tamanho-suficiente" });
let counter = 0;
const email = () => `dono${++counter}-${Date.now()}@exemplo.com`;
const PASSWORD = "senha-forte-1";

const subjectOf = (message: typeof verifyEmailMessage) => message({ url: "" }).subject;
const SUBJECTS = {
  confirm: subjectOf(verifyEmailMessage),
  reset: subjectOf(resetPasswordMessage),
  existing: subjectOf(existingAccountMessage),
};

beforeEach(() => {
  sent.length = 0;
  mail.hold = null;
});

/** As tabelas do login em memória (lib/auth/server.ts), para conferir o que sobrou. */
const memory = () =>
  (globalThis as typeof globalThis & { __pedeAiAuthMemory: Record<string, Record<string, unknown>[]> })
    .__pedeAiAuthMemory;

const codeOf = async (promise: Promise<unknown>) => {
  try {
    await promise;
    return "ok";
  } catch (error) {
    return (error as { body?: { code?: string } }).body?.code ?? "sem código";
  }
};

const ORIGIN = "http://localhost:3000";
const HEADERS = { host: "localhost:3000", origin: ORIGIN };
const cookiesOf = (response: Response) =>
  response.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");

const post = async (path: string, body: object, cookie?: string) => {
  const response = await auth.handler(
    new Request(`${ORIGIN}/api/auth/${path}`, {
      method: "POST",
      headers: { ...HEADERS, "content-type": "application/json", ...(cookie && { cookie }) },
      body: JSON.stringify(body),
    }),
  );
  const json = (await response.json().catch(() => null)) as { code?: string; token?: string | null } | null;
  return { status: response.status, code: json?.code, token: json?.token, cookie: cookiesOf(response) };
};

const get = async (url: string, cookie?: string) => {
  const response = await auth.handler(new Request(url, { headers: { ...HEADERS, ...(cookie && { cookie }) } }));
  return { status: response.status, location: response.headers.get("location"), cookie: cookiesOf(response) };
};

/** O link do último e-mail mandado para `to`. */
const linkSentTo = (to: string) => {
  const found = sent.findLast((item) => item.to === to);
  const url = found?.text.match(/https?:\/\/\S+/)?.[0];
  if (!found || !url) throw new Error(`nenhum link enviado para ${to}`);
  return { subject: found.subject, url };
};

const signUp = (name: string, address: string, password = PASSWORD) =>
  post("sign-up/email", { name, email: address, password, termsVersion: TERMS_VERSION, callbackURL: "/confirmar-email" });

/** Cria a conta e abre o link de confirmação, que já entra: devolve o cookie da sessão. */
const signUpConfirmed = async (name = "Eva", address = email()) => {
  const created = await signUp(name, address);
  if (created.status !== 200) return { ...created, address };
  const opened = await get(linkSentTo(address).url);
  return { ...opened, code: undefined, address };
};

describe("login das contas", () => {
  it("cria a conta sem abrir sessão e entra depois de confirmar", async () => {
    const address = email();
    const result = await auth.api.signUpEmail({
      body: { name: "Diego", email: address, password: PASSWORD, termsVersion: TERMS_VERSION },
    });
    expect(result.user).toMatchObject({ name: "Diego", email: address, emailVerified: false });
    expect(result.token).toBeNull();
    await get(linkSentTo(address).url);
    const signedIn = await auth.api.signInEmail({ body: { email: address, password: PASSWORD } });
    expect(signedIn.user.email).toBe(address);
  });

  it("recusa senha errada e senha curta", async () => {
    const { address } = await signUpConfirmed("Bia");
    expect(await codeOf(auth.api.signInEmail({ body: { email: address, password: "errada-123" } }))).toBe(
      "INVALID_EMAIL_OR_PASSWORD",
    );
    expect(
      await codeOf(
        auth.api.signUpEmail({ body: { name: "Caio", email: email(), password: "curta", termsVersion: TERMS_VERSION } }),
      ),
    ).toBe("PASSWORD_TOO_SHORT");
  });
});

describe("confirmação do e-mail", () => {
  it("o cadastro não abre sessão e manda o link; o link confirma e já entra", async () => {
    const address = email();
    const created = await signUp("Ana", address);
    expect(created.status).toBe(200);
    expect(created.token).toBeNull();
    expect(created.cookie).not.toContain("session_token");

    const { subject, url } = linkSentTo(address);
    expect(subject).toBe(SUBJECTS.confirm);
    const opened = await get(url);
    expect(opened.status).toBe(302);
    expect(opened.location).toBe("/confirmar-email");
    expect(opened.cookie).toContain("session_token");
    const session = await auth.api.getSession({ headers: new Headers({ cookie: opened.cookie }) });
    expect(session?.user).toMatchObject({ email: address, emailVerified: true });
  });

  it("entrar sem confirmar recusa com EMAIL_NOT_VERIFIED e manda um link novo", async () => {
    const address = email();
    await signUp("Ana", address);
    sent.length = 0;
    const result = await post("sign-in/email", { email: address, password: PASSWORD, callbackURL: "/confirmar-email" });
    expect(result.status).toBe(403);
    expect(result.code).toBe("EMAIL_NOT_VERIFIED");
    expect(result.cookie).not.toContain("session_token");
    expect(linkSentTo(address).subject).toBe(SUBJECTS.confirm);
  });

  it("com a senha errada, não manda link nenhum", async () => {
    const address = email();
    await signUp("Ana", address);
    sent.length = 0;
    expect((await post("sign-in/email", { email: address, password: "outra-senha-123" })).code).toBe(
      "INVALID_EMAIL_OR_PASSWORD",
    );
    expect(sent).toHaveLength(0);
  });

  it("cadastro com e-mail que já tem conta responde igual e avisa a dona da conta por e-mail", async () => {
    const { address } = await signUpConfirmed("Ana");
    sent.length = 0;
    const again = await signUp("Outra", address, "outra-senha-123");
    expect(again.status).toBe(200);
    expect(again.cookie).not.toContain("session_token");
    const { subject, url } = linkSentTo(address);
    expect(subject).toBe(SUBJECTS.existing);
    expect(new URL(url).pathname).toBe("/recuperar-senha");
    // a senha continua a de antes
    expect((await post("sign-in/email", { email: address, password: "outra-senha-123" })).code).toBe(
      "INVALID_EMAIL_OR_PASSWORD",
    );
    expect((await post("sign-in/email", { email: address, password: PASSWORD })).status).toBe(200);
  });
});

describe("esqueci minha senha", () => {
  const request = (address: string) => post("request-password-reset", { email: address, redirectTo: "/redefinir-senha" });
  const tokenFrom = async (address: string) => {
    const opened = await get(linkSentTo(address).url);
    const location = new URL(opened.location!, ORIGIN);
    return { pathname: location.pathname, token: location.searchParams.get("token") };
  };

  it("o link troca a senha, confirma o e-mail e vale uma vez só", async () => {
    const address = email();
    await signUp("Ana", address);
    sent.length = 0;
    expect((await request(address)).status).toBe(200);
    expect(linkSentTo(address).subject).toBe(SUBJECTS.reset);

    // o link passa pelo Better Auth e volta para a tela com o token
    const { pathname, token } = await tokenFrom(address);
    expect(pathname).toBe("/redefinir-senha");
    expect(token).toBeTruthy();

    const NEW = "senha-nova-456789";
    expect((await post("reset-password", { newPassword: NEW, token })).status).toBe(200);
    // quem trocou a senha pelo link do e-mail provou que lê esse e-mail
    expect((await post("sign-in/email", { email: address, password: PASSWORD })).code).toBe("INVALID_EMAIL_OR_PASSWORD");
    expect((await post("sign-in/email", { email: address, password: NEW })).status).toBe(200);
    expect((await post("reset-password", { newPassword: "mais-uma-senha-1", token })).code).toBe("INVALID_TOKEN");
  });

  it("trocar a senha encerra a sessão que já estava aberta", async () => {
    const { address, cookie } = await signUpConfirmed();
    expect(await auth.api.getSession({ headers: new Headers({ cookie }) })).not.toBeNull();
    await request(address);
    const { token } = await tokenFrom(address);
    await post("reset-password", { newPassword: "senha-nova-456789", token });
    expect(
      await auth.api.getSession({ headers: new Headers({ cookie }), query: { disableCookieCache: true } }),
    ).toBeNull();
  });

  it("responde sem esperar o envio do e-mail: o tempo não revela quem tem conta", async () => {
    const address = email();
    await signUp("Ana", address);
    mail.hold = new Promise(() => {}); // o Resend nunca responde
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error("a resposta esperou o e-mail (falta advanced.backgroundTasks em lib/auth/server.ts)")),
        3000,
      );
    });
    try {
      expect((await Promise.race([request(address), late])).status).toBe(200);
    } finally {
      clearTimeout(timer);
    }
  });

  it("e-mail sem conta responde igual e não manda nada", async () => {
    const result = await request("ninguem@exemplo.com");
    expect(result.status).toBe(200);
    expect(sent).toHaveLength(0);
  });

  it("o mesmo endereço recebe poucos e-mails, mesmo com pedidos de IPs diferentes", async () => {
    const { ACCOUNT_EMAIL_LIMITS } = await import("@/lib/account-emails");
    // os limites como em produção (só ligam com NODE_ENV=production)
    const limited = createAuth({
      SESSION_SECRET: "segredo-de-teste-com-tamanho-suficiente",
      NODE_ENV: "production",
      PEDE_AI_STORE: "memory",
    });
    const address = email();
    const call = (path: string, body: object, ip: string) =>
      limited.handler(
        new Request(`${ORIGIN}/api/auth/${path}`, {
          method: "POST",
          headers: { ...HEADERS, "content-type": "application/json", "x-vercel-forwarded-for": ip },
          body: JSON.stringify(body),
        }),
      );
    const created = await call(
      "sign-up/email",
      { name: "Ana", email: address, password: PASSWORD, termsVersion: TERMS_VERSION, callbackURL: "/confirmar-email" },
      "203.0.113.200",
    );
    expect(created.status).toBe(200);
    for (let i = 1; i <= 5; i++) {
      const result = await call("request-password-reset", { email: address, redirectTo: "/redefinir-senha" }, `203.0.113.${i}`);
      // a resposta é a mesma: o limite não revela nada
      expect(result.status).toBe(200);
    }
    await vi.waitFor(() => expect(sent.filter((item) => item.to === address)).toHaveLength(ACCOUNT_EMAIL_LIMITS.perRecipient.max));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(sent.filter((item) => item.to === address)).toHaveLength(ACCOUNT_EMAIL_LIMITS.perRecipient.max);
  });

  it("token inventado é recusado", async () => {
    expect((await post("reset-password", { newPassword: "senha-nova-456789", token: "inventado" })).code).toBe(
      "INVALID_TOKEN",
    );
  });
});

describe("aceite dos termos", () => {
  it("cria a conta só com a versão atual e grava a data do servidor", async () => {
    expect(await codeOf(auth.api.signUpEmail({ body: { name: "Sem", email: email(), password: PASSWORD } }))).toBe(
      "TERMS_NOT_ACCEPTED",
    );
    expect(
      await codeOf(
        auth.api.signUpEmail({ body: { name: "Velha", email: email(), password: PASSWORD, termsVersion: "2020-01-01" } }),
      ),
    ).toBe("TERMS_NOT_ACCEPTED");
    const result = await auth.api.signUpEmail({
      body: { name: "Com", email: email(), password: PASSWORD, termsVersion: TERMS_VERSION },
    });
    expect(result.user).toMatchObject({ termsVersion: TERMS_VERSION });
    expect((result.user as { termsAcceptedAt?: unknown }).termsAcceptedAt).toBeInstanceOf(Date);
  });

  it("não aceita versão errada ao atualizar a conta", async () => {
    // O cookie da sessão aberta pelo link de confirmação, como o navegador mandaria.
    const { cookie } = await signUpConfirmed("Dani");
    const headers = new Headers({ cookie });
    expect(await codeOf(auth.api.updateUser({ headers, body: { termsVersion: "2020-01-01" } }))).toBe("TERMS_NOT_ACCEPTED");
    expect(await codeOf(auth.api.updateUser({ headers, body: { termsVersion: TERMS_VERSION } }))).toBe("ok");
  });
});

describe("regras da conta pela API (lib/auth-guard.ts)", () => {
  it("recusa nome grande demais no cadastro e na edição", async () => {
    expect((await signUp("a".repeat(200_000), email())).code).toBe("INVALID_NAME");
    const { cookie } = await signUpConfirmed();
    expect((await post("update-user", { name: "a".repeat(500_000) }, cookie)).code).toBe("INVALID_NAME");
  });

  it("excluir a conta pede a senha, mesmo com a sessão recém-criada", async () => {
    const { address, cookie } = await signUpConfirmed("Fábio");
    expect((await post("delete-user", {}, cookie)).code).toBe("PASSWORD_REQUIRED");
    expect((await post("delete-user", { password: "errada-123" }, cookie)).code).toBe("INVALID_PASSWORD");
    expect(await codeOf(auth.api.signInEmail({ body: { email: address, password: PASSWORD } }))).toBe("ok");
    expect((await post("delete-user", { password: PASSWORD }, cookie)).status).toBe(200);
    expect(await codeOf(auth.api.signInEmail({ body: { email: address, password: PASSWORD } }))).toBe(
      "INVALID_EMAIL_OR_PASSWORD",
    );
  });

  it("não deixa nada da conta: sessões, senha, links de troca de senha e contagem de mudanças", async () => {
    const { address, cookie } = await signUpConfirmed("Gil");
    const id = memory().user.find((row) => row.email === address)?.id;
    await post("request-password-reset", { email: address, redirectTo: "/redefinir-senha" });
    expect(memory().verification.some((row) => row.value === id)).toBe(true);
    const limiter = getRateLimiter(ACCOUNT_WRITE_LIMIT);
    await limiter.claim(accountWriteKey(String(id)), Date.now());
    expect((await post("delete-user", { password: PASSWORD }, cookie)).status).toBe(200);
    expect(memory().user.filter((row) => row.id === id)).toEqual([]);
    expect(memory().session.filter((row) => row.userId === id)).toEqual([]);
    expect(memory().account.filter((row) => row.userId === id)).toEqual([]);
    expect(memory().verification.filter((row) => row.value === id)).toEqual([]);
    expect(await limiter.peek(accountWriteKey(String(id)), Date.now())).toBeNull();
  });
});

describe("trocar a senha", () => {
  it("só pelo link do e-mail: a troca pela API, que não tira os outros aparelhos, fica desligada", async () => {
    const { address, cookie } = await signUpConfirmed();
    const result = await post("change-password", { currentPassword: PASSWORD, newPassword: "senha-nova-456789" }, cookie);
    expect(result.status).toBe(404);
    expect((await post("sign-in/email", { email: address, password: PASSWORD })).status).toBe(200);
  });
});
