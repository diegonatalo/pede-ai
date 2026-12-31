// @vitest-environment node
import { NextRequest } from "next/server";
import { beforeAll, describe, expect, it, vi } from "vitest";
import {
  CUSTOMER_COOKIE,
  handleAccount,
  handleCustomer,
  handlePublic,
  handleStaff,
  MAX_BODY_BYTES,
  respond,
  STAFF_COOKIE,
} from "@/lib/api/http";
import { readSessionSecret } from "@/lib/api/config";
import type { StaffIdentity } from "@/lib/api/identity";
import { error, streamed, success } from "@/lib/api/result";
import {
  ACCOUNT_WRITE_LIMIT,
  CUSTOMER_WRITE_LIMIT,
  PUBLIC_READ_LIMIT,
  rateKey,
  STAFF_WRITE_LIMIT,
  staffWriteKey,
} from "@/lib/rate-limit";
import { newRestaurantData, sampleRestaurantData } from "@/lib/restaurant-template";
import { getRateLimiter, getRegistry, getStore } from "@/lib/store";

// Fora do Next, o `server-only` sempre lança: aqui ele não faz nada, como no servidor.
vi.mock("server-only", () => ({}));

// Quem está logado na conta vem do cabeçalho, sem o login de verdade.
vi.mock("@/lib/auth/server", () => ({
  getAuth: () => ({
    api: {
      getSession: async ({ headers }: { headers: Headers }) => {
        const id = headers.get("x-user");
        return id ? { user: { id, name: "Dona", email: `${id}@exemplo.com` } } : null;
      },
    },
  }),
}));

// Estes testes usam o mundo em memória, mesmo no CI (onde PEDE_AI_STORE=postgres vale para o job).
vi.stubEnv("PEDE_AI_STORE", "");

// Restaurante de exemplo, criado no mundo em memória do processo antes dos testes.
const URL_BASE = "http://localhost/api/teste?r=demo";

beforeAll(async () => {
  await getRegistry().create(sampleRestaurantData());
});

const post = (body: string, headers: Record<string, string> = { "content-type": "application/json" }) =>
  new NextRequest(URL_BASE, { method: "POST", body, headers });

/** Copia o cookie gravado numa resposta para uma requisição nova, como o navegador faria. */
const cookieFrom = (response: Response, name: string) => {
  const header = response.headers.get("set-cookie") ?? "";
  const match = header.match(new RegExp(`${name}=([^;]+)`));
  return match ? `${name}=${match[1]}` : "";
};

describe("respond", () => {
  it("devolve JSON com o status e sem cache", async () => {
    const response = await respond(error("forbidden"));
    expect(response.status).toBe(403);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toMatchObject({ error: "forbidden" });
  });

  it("grava o cookie httpOnly e o apaga com null", async () => {
    const saved = await respond(success({}, { customer: { sessionId: "s1", tabIds: [], exp: Date.now() + 60_000 } }));
    const header = saved.headers.get("set-cookie") ?? "";
    expect(header).toContain(`${CUSTOMER_COOKIE}=`);
    expect(header.toLowerCase()).toContain("httponly");
    expect(header.toLowerCase()).toContain("samesite=lax");

    const removed = await respond(success({}, { customer: null }));
    expect(removed.headers.get("set-cookie")).toMatch(new RegExp(`${CUSTOMER_COOKIE}=;`));
  });

  describe("resposta em partes", () => {
    const chunks = (pulled: string[], fail?: number) =>
      (async function* () {
        try {
          for (const [index, chunk] of ['{"rows":[', '"ação"', "]}"].entries()) {
            if (index === fail) throw new Error("banco fora do ar");
            pulled.push(chunk);
            yield chunk;
          }
        } finally {
          pulled.push("fim");
        }
      })();

    it("sai como JSON sem cache, no ritmo de quem lê", async () => {
      const pulled: string[] = [];
      const response = await respond(streamed(chunks(pulled)));
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toBe("application/json");
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(pulled).not.toContain("fim");
      expect(await response.json()).toEqual({ rows: ["ação"] });
    });

    it("falha no começo é erro; no meio, corta a resposta", async () => {
      await expect(respond(streamed(chunks([], 0)))).rejects.toThrow("banco fora do ar");
      const cut = await respond(streamed(chunks([], 2)));
      await expect(cut.json()).rejects.toThrow();
    });

    it("quem desiste do download encerra a leitura", async () => {
      const pulled: string[] = [];
      const response = await respond(streamed(chunks(pulled)));
      await response.body!.cancel();
      expect(pulled.at(-1)).toBe("fim");
      expect(pulled).not.toContain("]}");
    });
  });
});

describe("handleCustomer", () => {
  it("recusa corpo que não é JSON", async () => {
    const response = await handleCustomer(post("code=1234", { "content-type": "application/x-www-form-urlencoded" }), () =>
      success({}),
    );
    expect(response.status).toBe(415);
  });

  // SEG-PED-04: `includes("application/json")` aceitava um tipo que outro site manda sem CORS.
  it("recusa text/plain com application/json escondido num parâmetro", async () => {
    const response = await handleCustomer(post("{}", { "content-type": "text/plain; x=application/json" }), () =>
      success({}),
    );
    expect(response.status).toBe(415);
    expect((await handleCustomer(post("{}", { "content-type": "Application/JSON; charset=utf-8" }), () => success({}))).status).toBe(200);
  });

  it("recusa JSON quebrado e aceita corpo vazio", async () => {
    expect((await handleCustomer(post("{"), () => success({}))).status).toBe(400);
    const response = await handleCustomer(post(""), (_identity, body) => success({ body }));
    expect(await response.json()).toEqual({ body: {} });
  });

  it("lê de volta a identidade gravada no cookie", async () => {
    const identity = { sessionId: "s1", tabIds: ["t1"], exp: Date.now() + 60_000 };
    const saved = await respond(success({}, { customer: identity }));
    const request = new NextRequest(URL_BASE, { headers: { cookie: cookieFrom(saved, CUSTOMER_COOKIE) } });
    const response = await handleCustomer(request, (read) => success(read));
    expect(await response.json()).toEqual(identity);
  });

  it("limita as mudanças de cada aparelho por minuto, sem travar a leitura nem o resto da mesa", async () => {
    const cookieOf = async (tabId: string) =>
      cookieFrom(
        await respond(success({}, { customer: { sessionId: "s-limite", tabIds: [tabId], exp: Date.now() + 60_000 } })),
        CUSTOMER_COOKIE,
      );
    const [mine, other] = [await cookieOf("t-1"), await cookieOf("t-2")];
    const write = (cookie: string) =>
      handleCustomer(post("{}", { "content-type": "application/json", cookie }), () => success({}));
    for (let index = 0; index < CUSTOMER_WRITE_LIMIT.failures; index += 1) expect((await write(mine)).status).toBe(200);
    expect((await write(mine)).status).toBe(429);
    expect((await write(other)).status).toBe(200);
    expect((await handleCustomer(new NextRequest(URL_BASE, { headers: { cookie: mine } }), () => success({}))).status).toBe(200);
  });

  it("ignora cookie adulterado", async () => {
    const request = new NextRequest(URL_BASE, { headers: { cookie: `${CUSTOMER_COOKIE}=eyJ4IjoxfQ.assinatura` } });
    const response = await handleCustomer(request, (read) => success({ read }));
    expect(await response.json()).toEqual({ read: null });
  });
});

describe("tamanho do corpo", () => {
  const small = JSON.stringify({ note: "x".repeat(MAX_BODY_BYTES - 100) });
  const big = JSON.stringify({ note: "x".repeat(MAX_BODY_BYTES) });

  it("recusa 1 MB declarado sem ler o corpo nem chamar o serviço", async () => {
    const run = vi.fn(() => success({}));
    const request = post("{}", { "content-type": "application/json", "content-length": "1000000" });
    const read = vi.spyOn(request, "text");
    const response = await handleCustomer(request, run);
    expect(response.status).toBe(413);
    expect(await response.json()).toMatchObject({ error: "payload_too_large" });
    expect(read).not.toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
  });

  it("sem o tamanho declarado, confere o que chegou; dentro do limite passa", async () => {
    expect((await handleCustomer(post(big), () => success({}))).status).toBe(413);
    expect((await handleCustomer(post(small), () => success({}))).status).toBe(200);
  });
});

describe("handlePublic", () => {
  const read = (ip: string) =>
    handlePublic(new NextRequest(URL_BASE, { headers: { "x-forwarded-for": ip } }), () => success({ ok: true }));

  it("responde 429 acima do teto do endereço, com o tempo de espera, sem afetar os outros", async () => {
    const limiter = getRateLimiter(PUBLIC_READ_LIMIT);
    const key = rateKey("public-read", "203.0.113.7", readSessionSecret(process.env));
    for (let index = 1; index < PUBLIC_READ_LIMIT.failures; index += 1) await limiter.claim(key, Date.now());
    expect((await read("203.0.113.7")).status).toBe(200);
    const blocked = await read("203.0.113.7");
    expect(blocked.status).toBe(429);
    const body = await blocked.json();
    expect(body).toMatchObject({ error: "locked", message: expect.stringMatching(/^Muitos acessos desta rede\. Espere /) });
    expect(body.retryAfter).toBeGreaterThan(0);
    expect(body.retryAfter).toBeLessThanOrEqual(60);
    expect((await read("203.0.113.8")).status).toBe(200);
  });
});

describe("handleAccount", () => {
  const JSON_TYPE = { "content-type": "application/json" };

  it("exige a conta logada", async () => {
    expect((await handleAccount(post("{}"), () => success({}))).status).toBe(401);
  });

  it("limita as mudanças de cada conta por minuto, sem travar a leitura nem as outras", async () => {
    const run = vi.fn(() => success({}));
    const write = (user: string) => handleAccount(post("{}", { ...JSON_TYPE, "x-user": user }), run);
    for (let index = 0; index < ACCOUNT_WRITE_LIMIT.failures; index += 1) expect((await write("u-1")).status).toBe(200);
    expect((await write("u-1")).status).toBe(429);
    expect(run).toHaveBeenCalledTimes(ACCOUNT_WRITE_LIMIT.failures);
    expect((await write("u-2")).status).toBe(200);
    expect((await handleAccount(new NextRequest(URL_BASE, { headers: { "x-user": "u-1" } }), run)).status).toBe(200);
  });
});

describe("handleStaff", () => {
  const cookieWith = async (seats: StaffIdentity["seats"]) =>
    cookieFrom(await respond(success({}, { staff: { seats, exp: Date.now() + 60_000 } })), STAFF_COOKIE);

  const call = (role: string, cookie: string) =>
    handleStaff(new NextRequest(`${URL_BASE}&role=${role}`, { headers: { cookie } }), (resolved) =>
      success({ resolved }),
    );

  it("exige alguém da equipe na tela pedida e passa quem é", async () => {
    // Equipe da demonstração, que já existe no store em memória.
    const cookie = await cookieWith({ "demo:kitchen": { id: "staff-demo-kitchen", name: "Cozinha da demo" } });
    expect(await (await call("kitchen", cookie)).json()).toEqual({
      resolved: { role: "kitchen", staffId: "staff-demo-kitchen", name: "Cozinha da demo" },
    });
    expect((await call("waiter", cookie)).status).toBe(401);
    expect((await call("customer", cookie)).status).toBe(400);
  });

  it("tira o acesso de quem foi desativado ou não existe mais, mesmo com o cookie válido", async () => {
    const store = getStore("demo");
    const manager = { role: "manager" as const, staffId: "staff-demo-manager" };
    const created = await store.createStaff({ name: "Bruno", role: "waiter" }, manager);
    if (!created.ok) throw new Error(created.error);
    const cookie = await cookieWith({
      "demo:waiter": { id: created.value.member.id, name: "Bruno" },
      "demo:kitchen": { id: "staff-demo-kitchen", name: "Cozinha da demo" },
    });
    expect((await call("waiter", cookie)).status).toBe(200);

    await store.setStaffActive(created.value.member.id, false, manager);
    const response = await call("waiter", cookie);
    expect(response.status).toBe(401);
    // A tela do garçom sai do cookie; a da cozinha continua.
    const next = cookieFrom(response, STAFF_COOKIE);
    expect((await call("waiter", next)).status).toBe(401);
    expect((await call("kitchen", next)).status).toBe(200);

    const ghost = await cookieWith({ "demo:waiter": { id: "ninguem", name: "Ninguém" } });
    expect((await call("waiter", ghost)).status).toBe(401);
  });

  it("derruba quem entrou com o PIN anterior quando o gerente troca o PIN", async () => {
    const store = getStore("demo");
    const manager = { role: "manager" as const, staffId: "staff-demo-manager" };
    const created = await store.createStaff({ name: "Dora", role: "waiter" }, manager);
    if (!created.ok) throw new Error(created.error);
    const { id } = created.value.member;
    const cookie = await cookieWith({
      "demo:waiter": { id, name: "Dora", pinVersion: 0 },
      "demo:kitchen": { id: "staff-demo-kitchen", name: "Cozinha da demo" },
    });
    // Cookie de antes da versão do PIN conta como a versão inicial.
    const legacy = await cookieWith({ "demo:waiter": { id, name: "Dora" } });
    expect((await call("waiter", cookie)).status).toBe(200);
    expect((await call("waiter", legacy)).status).toBe(200);

    const reset = await store.resetStaffPin(id, manager);
    if (!reset.ok) throw new Error(reset.error);
    const response = await call("waiter", cookie);
    expect(response.status).toBe(401);
    expect((await call("waiter", legacy)).status).toBe(401);
    // A tela da Dora sai do cookie; a da cozinha continua.
    const next = cookieFrom(response, STAFF_COOKIE);
    expect((await call("waiter", next)).status).toBe(401);
    expect((await call("kitchen", next)).status).toBe(200);

    // Quem entra de novo, com o PIN novo, leva a versão nova e volta a usar a tela.
    const fresh = await cookieWith({ "demo:waiter": { id, name: "Dora", pinVersion: reset.value.member.pinVersion } });
    expect((await call("waiter", fresh)).status).toBe(200);
  });

  it("limita as mudanças de cada pessoa por minuto; ler e os colegas seguem livres", async () => {
    const cookie = await cookieWith({
      "demo:kitchen": { id: "staff-demo-kitchen", name: "Cozinha da demo" },
      "demo:waiter": { id: "staff-demo-waiter", name: "Garçom da demo" },
    });
    const run = vi.fn(() => success({}));
    const write = (role: string) =>
      handleStaff(
        new NextRequest(`${URL_BASE}&role=${role}`, {
          method: "POST",
          body: "{}",
          headers: { cookie, "content-type": "application/json" },
        }),
        run,
      );
    const limiter = getRateLimiter(STAFF_WRITE_LIMIT);
    const key = staffWriteKey("demo", "staff-demo-kitchen");
    for (let index = 1; index < STAFF_WRITE_LIMIT.failures; index += 1) await limiter.claim(key, Date.now());
    expect((await write("kitchen")).status).toBe(200);
    const blocked = await write("kitchen");
    expect(blocked.status).toBe(429);
    expect(await blocked.json()).toMatchObject({
      error: "locked",
      message: expect.stringMatching(/^Muitas mudanças em pouco tempo\. Espere /),
    });
    expect(run).toHaveBeenCalledTimes(1);
    expect((await call("kitchen", cookie)).status).toBe(200);
    expect((await write("waiter")).status).toBe(200);
  });

  it("responde 404 para restaurante que não existe", async () => {
    const cookie = await cookieWith({ "demo:kitchen": { id: "staff-demo-kitchen", name: "Cozinha da demo" } });
    const response = await handleStaff(
      new NextRequest("http://localhost/api/teste?role=kitchen&r=nao-existe", { headers: { cookie } }),
      () => success({}),
    );
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ error: "restaurant_not_found" });
  });

  it("a tela da demo não abre a mesma tela de outro restaurante", async () => {
    let counter = 0;
    const data = newRestaurantData({
      id: "rest-http",
      slug: "cantina-teste-http",
      name: "Cantina Teste",
      ownerUserId: "user-http",
      owner: { staffId: "dono-http", name: "Dono", pin: "717171" },
      createdAt: "2026-11-19T00:00:00.000Z",
      newId: () => `http-${++counter}`,
    });
    expect(await getRegistry().create(data)).toBe(true);
    const cookie = await cookieWith({ "demo:kitchen": { id: "staff-demo-kitchen", name: "Cozinha da demo" } });
    const response = await handleStaff(
      new NextRequest("http://localhost/api/teste?role=kitchen&r=cantina-teste-http", { headers: { cookie } }),
      () => success({}),
    );
    expect(response.status).toBe(401);
  });
});
