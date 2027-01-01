// @vitest-environment node
import { existsSync } from "node:fs";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { purgeExpiredAuthData, UNCONFIRMED_ACCOUNT_DAYS } from "@/lib/auth-cleanup";
import { AUTH_SCHEMA, withAuthModelsOnly } from "@/lib/auth/cleanup";
import type { Db } from "@/lib/db";
import * as schema from "@/lib/db/schema";
import { assertDevDatabase } from "@/lib/dev-database";
import { computeDayReport } from "@/lib/metrics";
import { newRestaurantData, sampleRestaurantData } from "@/lib/restaurant-template";
import { RESTAURANT } from "@/lib/seed-data";
import { createStore } from "@/lib/store/engine";
import { describeIsolationContract } from "@/lib/store/isolation-contract";
import {
  createPostgresAttemptCounter,
  createPostgresPushStore,
  createPostgresRateLimiter,
  createPostgresRegistry,
  createPostgresRepository,
} from "@/lib/store/postgres";
import { describePushStoreContract } from "@/lib/store/push-contract";
import { describeRateLimiterContract } from "@/lib/store/rate-limit-contract";
import { describeStoreContract } from "@/lib/store/store-contract";

// Fora do Next, o `server-only` sempre lança: aqui ele não faz nada, como no servidor.
vi.mock("server-only", () => ({}));
vi.mock("@vercel/functions", () => ({ waitUntil: vi.fn() }));

// Banco de TESTE, nunca o de produção: cada teste apaga todas as tabelas.
// No Neon, use um banco separado (ex.: CREATE DATABASE pede_ai_dev_test, com as migrações aplicadas)
// ou um branch, e ponha a URL dele em TEST_DATABASE_URL no .env.local.
// No CI, TEST_DATABASE_URL é o Postgres descartável do ci.yml (o mesmo do build e do E2E, que vêm depois).
if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const url = process.env.TEST_DATABASE_URL;
if (url) assertDevDatabase(process.env, ["TEST_DATABASE_URL"]);
const sameAsApp = url === process.env.DATABASE_URL && !process.env.CI;

// Uma conexão (pool) por banco aberto nos testes; todas fecham no fim.
const pools: Pool[] = [];
const openDb = (): Db => {
  const pool = new Pool({ connectionString: url, max: 5 });
  pools.push(pool);
  return drizzle(pool, { schema });
};

describe.skipIf(!url || sameAsApp)("store no Postgres", () => {
  let db: Db;
  const SAMPLE = () => ({ restaurantId: RESTAURANT.id, db });

  beforeAll(async () => {
    db = openDb();
    // o mesmo `drizzle/` do deploy: o teste roda contra o schema de verdade
    await migrate(db, { migrationsFolder: "drizzle" });
  });

  afterAll(async () => {
    await Promise.all(pools.map((pool) => pool.end()));
  });

  beforeEach(async () => {
    await db.execute(
      `TRUNCATE push_subscriptions, rate_limits, events, waiter_calls, order_items, orders, tabs, table_sessions, staff_members,
      menu_items, menu_categories, map_spots, dining_tables, restaurants RESTART IDENTITY CASCADE`,
    );
    // O app não cria restaurante sozinho: cada teste começa com o restaurante de exemplo.
    expect(await createPostgresRegistry({ db }).create(sampleRestaurantData())).toBe(true);
  });

  describeStoreContract((options) => createStore(createPostgresRepository(SAMPLE()), options));

  describe("contador de tentativas do login", () => {
    const attempt = { key: "auth:teste", nowMs: 1_000_000, windowMs: 10_000, max: 3 };

    it("tentativas ao mesmo tempo, em conexões separadas, recebem números diferentes", async () => {
      const counters = [createPostgresAttemptCounter(openDb()), createPostgresAttemptCounter(openDb())];
      const results = await Promise.all(Array.from({ length: 12 }, (_, i) => counters[i % 2](attempt)));
      expect(results.filter((result) => result.count <= attempt.max).map((result) => result.count).sort()).toEqual([1, 2, 3]);
      expect(Math.max(...results.map((result) => result.count))).toBe(attempt.max + 1);
    });

    it("insistir não estica a janela, e ela recomeça quando vence", async () => {
      const count = createPostgresAttemptCounter(db);
      await count(attempt);
      expect(await count({ ...attempt, nowMs: attempt.nowMs + 9999 })).toEqual({ count: 2, windowStart: attempt.nowMs });
      const later = attempt.nowMs + attempt.windowMs;
      expect(await count({ ...attempt, nowMs: later })).toEqual({ count: 1, windowStart: later });
    });
  });

  describeRateLimiterContract((config) => createPostgresRateLimiter({ db, ...config }));

  // A limpeza do login (lib/auth-cleanup.ts) pelo adaptador de verdade, com os nomes do pede-ai.
  describe("limpeza do login", () => {
    beforeEach(async () => {
      await db.execute("TRUNCATE auth_verifications, auth_sessions, auth_accounts, auth_users CASCADE");
    });

    it("apaga sessões e links vencidos e cadastros nunca confirmados há 7 dias, e só eles", async () => {
      const auth = betterAuth({
        secret: "segredo-de-teste-com-tamanho-suficiente",
        database: drizzleAdapter(db, { provider: "pg", schema: AUTH_SCHEMA }),
      });
      const now = Date.UTC(2026, 0, 20);
      const daysAgo = (days: number) => new Date(now - days * 24 * 60 * 60 * 1000);
      const user = (id: string, emailVerified: boolean, createdAt: Date) => ({
        id,
        name: id,
        email: `${id}@exemplo.com`,
        emailVerified,
        createdAt,
        updatedAt: createdAt,
      });
      await db.insert(schema.authUsers).values([
        user("confirmado-antigo", true, daysAgo(30)),
        user("sem-confirmar-antigo", false, daysAgo(UNCONFIRMED_ACCOUNT_DAYS + 1)),
        user("sem-confirmar-recente", false, daysAgo(1)),
      ]);
      const session = (id: string, expiresAt: Date) => ({
        id,
        token: id,
        userId: "confirmado-antigo",
        expiresAt,
        ipAddress: "203.0.113.9",
      });
      await db.insert(schema.authSessions).values([session("vencida", daysAgo(1)), session("valendo", daysAgo(-1))]);
      await db.insert(schema.authVerifications).values([
        { id: "link-vencido", identifier: "reset", value: "confirmado-antigo", expiresAt: daysAgo(1) },
        { id: "link-valendo", identifier: "reset", value: "confirmado-antigo", expiresAt: daysAgo(-1) },
      ]);

      const ctx = withAuthModelsOnly({ context: await auth.$context });
      await purgeExpiredAuthData(ctx!.context.adapter, now);

      const ids = async (table: typeof schema.authUsers | typeof schema.authSessions | typeof schema.authVerifications) =>
        (await db.select({ id: table.id }).from(table)).map((row) => row.id).sort();
      expect(await ids(schema.authUsers)).toEqual(["confirmado-antigo", "sem-confirmar-recente"]);
      expect(await ids(schema.authSessions)).toEqual(["valendo"]);
      expect(await ids(schema.authVerifications)).toEqual(["link-valendo"]);
    });
  });

  describe("com um segundo restaurante", () => {
    beforeEach(async () => {
      let counter = 0;
      const second = newRestaurantData({
        id: "rest-b",
        slug: "cantina-b",
        name: "Cantina B",
        ownerUserId: "user-b",
        owner: { staffId: "dono-b", name: "Dono B", pin: "707070" },
        createdAt: "2026-11-20T00:00:00.000Z",
        newId: () => `push-b-${++counter}`,
      });
      expect(await createPostgresRegistry({ db }).create(second)).toBe(true);
    });
    describePushStoreContract(() => createPostgresPushStore({ db }));

    it("a inscrição de push gravada pelo código anterior, só com o endereço, continua valendo e sai", async () => {
      const store = createPostgresPushStore({ db });
      const endpoint = "https://push.example/antiga";
      const old = { endpoint, restaurantId: "demo", staffId: "s1", p256dh: "chave", auth: "segredo", createdAt: "2026-11-20T20:00:00.000Z" };
      await db.insert(schema.pushSubscriptions).values(old);
      expect(await store.listForRestaurant("demo")).toEqual([old]);
      expect(await store.isUsed(endpoint)).toBe(true);
      // o aparelho poupado também é reconhecido no formato antigo
      await store.removeForStaff("s1", "demo", endpoint);
      expect(await store.listForRestaurant("demo")).toHaveLength(1);
      // gravar de novo (a entrada renovou) troca a linha, sem deixar duas
      await store.save({ ...old, createdAt: "2026-11-21T20:00:00.000Z" });
      expect(await store.listForRestaurant("demo")).toEqual([{ ...old, createdAt: "2026-11-21T20:00:00.000Z" }]);

      await db.insert(schema.pushSubscriptions).values({ ...old, restaurantId: "rest-b" });
      await store.remove(endpoint, "demo");
      expect(await store.listForRestaurant("demo")).toEqual([]);
      await store.remove(endpoint, "rest-b");
      expect(await store.isUsed(endpoint)).toBe(false);
    });
  });

  // Dois restaurantes no mesmo banco, numa conexão só (como no app).
  describeIsolationContract(() => {
    return {
      registry: createPostgresRegistry({ db }),
      storeFor: (restaurantId) => createStore(createPostgresRepository({ restaurantId, db })),
    };
  });

  describe("comanda paga pelo código anterior às colunas da conta paga", () => {
    it("continua sem os valores gravados e é calculada com a configuração atual", async () => {
      const store = createStore(createPostgresRepository(SAMPLE()));
      const opened = await store.openSession("mesa-2", "123456", "waiter");
      if (!opened.ok) throw new Error(opened.error);
      const sessionId = opened.value.id;
      // Um INSERT só com as colunas antigas, como o do código que ainda está no ar durante o deploy.
      await db.execute(sql`insert into tabs (id, session_id, customer_name, people_count, status, approved, created_at)
        values ('antiga', ${sessionId}, 'Ana', 2, 'paid', true, '2026-11-18T20:00:00.000Z')`);
      const snapshot = async () => {
        const result = await store.getSessionSnapshot(sessionId);
        if (!result.ok) throw new Error(result.error);
        return result.value;
      };
      const [tab] = (await snapshot()).tabs;
      expect(tab.status).toBe("paid");
      expect(tab).not.toHaveProperty("paidBill");
      expect(tab).not.toHaveProperty("serviceFeeWaived");
      expect(computeDayReport([await snapshot()], { serviceFeePercent: 10, couvertCents: 700 }).revenueCents).toBe(1400);
    });

    it("o upsert do código anterior não apaga os valores já gravados", async () => {
      const store = createStore(createPostgresRepository(SAMPLE()));
      const opened = await store.openSession("mesa-2", "123456", "waiter");
      if (!opened.ok) throw new Error(opened.error);
      const created = await store.createTab({ sessionId: opened.value.id, customerName: "Ana", peopleCount: 1 }, "waiter");
      if (!created.ok) throw new Error(created.error);
      await store.setServiceFeeWaived(created.value.id, true, "waiter");
      const paid = await store.setTabStatus(created.value.id, "paid", "waiter");
      if (!paid.ok) throw new Error(paid.error);
      expect(paid.value.paidBill).toBeDefined();
      expect(paid.value.serviceFeeWaived).toBe(true);
      await db.execute(sql`insert into tabs (id, session_id, customer_name, people_count, status, approved, created_at)
        values (${created.value.id}, ${opened.value.id}, 'Ana', 1, 'paid', true, ${created.value.createdAt})
        on conflict (id) do update set status = excluded.status, approved = excluded.approved`);
      const after = await store.getSessionSnapshot(opened.value.id);
      expect(after.ok && after.value.tabs[0]).toEqual(paid.value);
    });
  });

  it("o banco não aceita dois pedidos com o mesmo id do celular na mesma mesa", async () => {
    const store = createStore(createPostgresRepository(SAMPLE()));
    const opened = await store.openSession("mesa-2", "123456", "waiter");
    if (!opened.ok) throw new Error(opened.error);
    const sessionId = opened.value.id;
    const tab = await store.createTab({ sessionId, customerName: "Ana", peopleCount: 1 }, "waiter");
    if (!tab.ok) throw new Error(tab.error);
    const insert = (id: string, requestId: string | null) =>
      db.insert(schema.orders).values({ id, sessionId, tabId: tab.value.id, createdAt: "2026-11-18T20:00:00.000Z", requestId });
    await insert("p1", "0123456789abcdef0123456789abcdef");
    await expect(insert("p2", "0123456789abcdef0123456789abcdef")).rejects.toMatchObject({ cause: { code: "23505" } });
    // pedidos da equipe e os antigos não têm id do celular
    await insert("p3", null);
    await insert("p4", null);
  });

  describe("gravações ao mesmo tempo", () => {
    const setup = async () => {
      const repo = createPostgresRepository(SAMPLE());
      const store = createStore(repo);
      const opened = await store.openSession("mesa-2", "123456", "waiter");
      if (!opened.ok) throw new Error(opened.error);
      return { repo, store, sessionId: opened.value.id };
    };

    it("recusa gravar com a versão velha e desfaz a transação inteira", async () => {
      const { repo, store, sessionId } = await setup();
      const record = await repo.loadSession(sessionId);
      if (!record) throw new Error("mesa não carregou");
      expect(await repo.saveSession(sessionId, record.version, {}, null)).toBe(true);

      const tab = {
        id: "comanda-atrasada",
        sessionId,
        customerName: "Atrasada",
        peopleCount: 1,
        status: "open" as const,
        approved: true,
        createdAt: new Date().toISOString(),
      };
      const event = { type: "tab_created" as const, at: tab.createdAt, actor: "customer" as const, entityId: tab.id, sessionId };
      const { lastSeq } = await store.getEvents(0);
      expect(await repo.saveSession(sessionId, record.version, { tabs: [tab] }, event)).toBe(false);

      expect((await repo.loadSession(sessionId))?.tabs).toEqual([]);
      expect((await store.getEvents(0)).lastSeq).toBe(lastSeq);
    });

    it("não perde nenhuma comanda quando várias pessoas abrem ao mesmo tempo", async () => {
      const { store, sessionId } = await setup();
      const results = await Promise.all(
        ["Ana", "Bia", "Caio", "Dani"].map((customerName) =>
          store.createTab({ sessionId, customerName, peopleCount: 1 }, "customer"),
        ),
      );
      for (const result of results) expect(result.ok || result.error === "conflict").toBe(true);
      const snapshot = await store.getSessionSnapshot(sessionId);
      const names = snapshot.ok ? snapshot.value.tabs.map((tab) => tab.customerName).sort() : [];
      const accepted = results.flatMap((result) => (result.ok ? [result.value.customerName] : [])).sort();
      // Cada "ok" foi gravado, e nada além deles.
      expect(names).toEqual(accepted);
      expect(accepted.length).toBeGreaterThan(0);
    });

    it("quem grava depois só aparece depois: o feed nunca passa de um evento ainda não confirmado", async () => {
      const repo = createPostgresRepository(SAMPLE());
      const store = createStore(repo);
      // A gravação lenta já reservou o `seq` e segura a transação aberta; a rápida chega nesse meio.
      await db.execute(sql`create or replace function pede_ai_test_slow_event() returns trigger language plpgsql as $$
        begin if new.entity_id = 'lenta' then perform pg_sleep(1); end if; return null; end $$`);
      await db.execute(sql`create trigger pede_ai_test_slow_event after insert on events
        for each row execute function pede_ai_test_slow_event()`);
      try {
        const at = "2026-11-18T20:00:00.000Z";
        const slow = repo.saveRestaurant({ serviceFeePercent: 11 }, { type: "restaurant_updated", at, actor: "manager", entityId: "lenta" });
        await new Promise((resolve) => setTimeout(resolve, 300));
        const opened = await store.openSession("mesa-2", "123456", "waiter");
        if (!opened.ok) throw new Error(opened.error);
        // Quem lê agora guarda este `lastSeq`: tudo até ele precisa estar visível.
        const seen = await store.getEvents(0);
        await slow;
        expect(seen.events.map((event) => event.entityId)).toEqual(["lenta", opened.value.id]);
        expect((await store.getEvents(seen.lastSeq)).events).toEqual([]);
        expect((await store.getEvents(0)).events).toEqual(seen.events);
      } finally {
        await db.execute(sql`drop trigger pede_ai_test_slow_event on events`);
        await db.execute(sql`drop function pede_ai_test_slow_event()`);
      }
    });

    it("quem leu o cardápio ou o salão antes de outra gravação não grava por cima", async () => {
      const repo = createPostgresRepository(SAMPLE());
      const store = createStore(repo);
      const [menu, tables, mapSpots] = [await repo.getMenu(), await repo.listTables(), await repo.listMapSpots()];
      const [menuSeq, floorSeq] = [await repo.setupSeq("menu"), await repo.setupSeq("floor")];
      const added = await store.editMenu({ type: "save_category", name: "Vinhos" }, "manager");
      const opened = await store.openSession("mesa-2", "123456", "waiter");
      expect(added.ok && opened.ok).toBe(true);
      const { lastSeq } = await store.getEvents(0);
      const event = { type: "menu_updated" as const, at: "2026-11-18T20:00:00.000Z", actor: "manager" as const, entityId: "x" };
      expect(await repo.saveMenu(menu, event, menuSeq)).toBe(false);
      expect(await repo.saveFloor({ tables, mapSpots }, { ...event, type: "floor_updated" }, floorSeq)).toBe(false);
      expect((await repo.getMenu()).categories.map((category) => category.name)).toContain("Vinhos");
      expect((await store.getEvents(0)).lastSeq).toBe(lastSeq);
    });

    it("a consulta periódica faz uma leitura só no banco", async () => {
      const { sessionId } = await setup();
      const queries: string[] = [];
      const pool = new Pool({ connectionString: url, max: 1 });
      pools.push(pool);
      const counted = drizzle(pool, { schema, logger: { logQuery: (query) => queries.push(query) } });
      const store = createStore(createPostgresRepository({ restaurantId: RESTAURANT.id, db: counted }));
      const { lastSeq } = await store.getFeed(0, sessionId);
      expect(await store.getFeed(lastSeq, sessionId)).toEqual({ changed: false, lastSeq, sessionOpen: true });
      expect(queries).toHaveLength(2);
    });

    it("deixa só um garçom abrir a mesma mesa", async () => {
      const store = createStore(createPostgresRepository(SAMPLE()));
      const results = await Promise.all([
        store.openSession("mesa-5", "111111", "waiter"),
        store.openSession("mesa-5", "222222", "waiter"),
      ]);
      expect(results.filter((result) => result.ok)).toHaveLength(1);
      expect(results.filter((result) => !result.ok && result.error === "already_open")).toHaveLength(1);
    });
  });
}, 60_000);
