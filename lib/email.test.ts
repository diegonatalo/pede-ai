// @vitest-environment node
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const send = vi.hoisted(() =>
  vi.fn<(body: Record<string, unknown>) => Promise<{ error: { name: string; message: string } | null }>>(
    async () => ({ error: null }),
  ),
);
vi.mock("resend", () => ({
  Resend: class {
    emails = { send };
  },
}));

const { EMAIL_FROM, emailTransport, sendEmail } = await import("@/lib/email");
const { PRIVACY_EMAIL, SITE_NAME } = await import("@/lib/site");

const content = { subject: "Assunto", html: "<p>Oi</p>", text: "Oi" };

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  send.mockClear();
});

describe("emailTransport", () => {
  it("com a chave do Resend, envia pelo Resend (mesmo com a pasta do E2E)", () => {
    expect(emailTransport({ RESEND_API_KEY: "re_x", EMAIL_OUTBOX: "/tmp/x" })).toBe("resend");
  });

  it("na Vercel sem a chave, falha em vez de sumir calado (a pasta do E2E não vale lá)", () => {
    expect(emailTransport({ VERCEL: "1", EMAIL_OUTBOX: "/tmp/x" })).toBe("missing");
  });

  it("no E2E, grava na pasta; em desenvolvimento, mostra no terminal", () => {
    expect(emailTransport({ EMAIL_OUTBOX: "/tmp/x" })).toBe("outbox");
    expect(emailTransport({})).toBe("log");
  });

  it("em produção fora da Vercel sem a chave, falha em vez de mandar o link para o log", () => {
    expect(emailTransport({ NODE_ENV: "production" })).toBe("missing");
  });
});

describe("sendEmail", () => {
  it("o remetente é o nome do app no domínio comum", () => {
    expect(EMAIL_FROM).toBe(`${SITE_NAME} <nao-responda@mail.diegonatalo.dev>`);
  });

  it("envia pelo Resend com o remetente do domínio e resposta para o contato", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_teste");
    await sendEmail("ana@exemplo.test", content);
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        from: EMAIL_FROM,
        to: "ana@exemplo.test",
        replyTo: PRIVACY_EMAIL,
        subject: "Assunto",
        text: "Oi",
      }),
    );
  });

  it("lança erro quando o Resend recusa", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_teste");
    send.mockResolvedValueOnce({ error: { name: "validation_error", message: "domínio não verificado" } });
    await expect(sendEmail("ana@exemplo.test", content)).rejects.toThrow("domínio não verificado");
  });

  it("na Vercel sem a chave, lança erro", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    vi.stubEnv("VERCEL", "1");
    await expect(sendEmail("ana@exemplo.test", content)).rejects.toThrow("RESEND_API_KEY");
    expect(send).not.toHaveBeenCalled();
  });

  it("no E2E, grava um arquivo por e-mail", async () => {
    const dir = await mkdtemp(join(tmpdir(), "outbox-"));
    try {
      vi.stubEnv("RESEND_API_KEY", "");
      vi.stubEnv("VERCEL", "");
      vi.stubEnv("EMAIL_OUTBOX", dir);
      await sendEmail("ana@exemplo.test", content);
      const [file] = await readdir(dir);
      expect(JSON.parse(await readFile(join(dir, file), "utf8"))).toEqual({ to: "ana@exemplo.test", ...content });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("em desenvolvimento, mostra o e-mail no terminal", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    vi.stubEnv("VERCEL", "");
    vi.stubEnv("EMAIL_OUTBOX", "");
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    await sendEmail("ana@exemplo.test", content);
    expect(info).toHaveBeenCalledWith(expect.stringContaining("ana@exemplo.test"));
    expect(send).not.toHaveBeenCalled();
  });
});
