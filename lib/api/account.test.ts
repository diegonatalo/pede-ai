import { describe, expect, it, vi } from "vitest";
import {
  createOwnRestaurant,
  deleteOwnedRestaurants,
  deleteOwnRestaurant,
  enterAsOwner,
  exportAccountData,
  leaveOwnerSeats,
  listOwnRestaurants,
  type AccountDeps,
} from "@/lib/api/account";
import { IDENTITY_TTL_MS } from "@/lib/api/identity";
import type { ApiResult } from "@/lib/api/result";
import { setTeamActive } from "@/lib/api/staff";
import { MAX_RESTAURANTS_PER_OWNER } from "@/lib/restaurant-template";
import { createStore, SESSIONS_PER_BATCH } from "@/lib/store/engine";
import { createMemoryPushStore, createMemoryRegistry, createMemoryRepository, createMemoryWorld } from "@/lib/store/memory";
import type { Store } from "@/types/store";

const NOW = Date.parse("2026-11-19T20:00:00.000Z");
const errorOf = (result: ApiResult) => (result.body as { error?: string }).error ?? "ok";

/** O texto inteiro de uma resposta em partes. */
const textOf = async ({ stream }: ApiResult) => {
  let text = "";
  for await (const chunk of stream!) text += chunk;
  return text;
};

const ANA = { id: "user-ana", name: "Ana" };
const RUI = { id: "user-rui", name: "Rui" };

const setup = () => {
  const world = createMemoryWorld();
  const registry = createMemoryRegistry(world);
  let counter = 0;
  const deps: AccountDeps = {
    registry,
    now: () => new Date(NOW).toISOString(),
    newId: () => `id-${++counter}`,
    newPin: () => "818181",
  };
  const storeFor = (restaurantId: string) =>
    createStore(createMemoryRepository(world, restaurantId), { pinKey: world.pinKey });
  return { registry, deps, storeFor };
};

describe("cadastro do restaurante", () => {
  it("cria o restaurante da conta, com o dono como gerente e o PIN mostrado uma vez", async () => {
    const { deps, registry, storeFor } = setup();
    const created = await createOwnRestaurant(deps, ANA, { name: "  Cantina da Ana ", slug: "cantina-da-ana" });
    expect(created.status).toBe(200);
    const { restaurant, pin } = created.body as { restaurant: { id: string; slug: string; name: string }; pin: string };
    expect(restaurant).toMatchObject({ slug: "cantina-da-ana", name: "Cantina da Ana", ownerUserId: "user-ana" });
    expect(pin).toBe("818181");

    const store = storeFor(restaurant.id);
    expect((await store.getRestaurant()).name).toBe("Cantina da Ana");
    const owner = await store.verifyStaffPin(`${restaurant.id}-owner`, "818181");
    expect(owner.ok && owner.value).toMatchObject({ id: `${restaurant.id}-owner`, name: "Ana", role: "manager" });
    expect((await listOwnRestaurants(registry, ANA)).body).toEqual({ restaurants: [restaurant] });
    expect((await listOwnRestaurants(registry, RUI)).body).toEqual({ restaurants: [] });
  });

  it("recusa nome e endereço inválidos, reservados ou já usados", async () => {
    const { deps } = setup();
    expect(errorOf(await createOwnRestaurant(deps, ANA, { name: "A", slug: "cantina" }))).toBe("invalid_input");
    expect(errorOf(await createOwnRestaurant(deps, ANA, { name: "Cantina" }))).toBe("invalid_input");
    expect(errorOf(await createOwnRestaurant(deps, ANA, { name: "Cantina", slug: "Cantina Zé" }))).toBe("invalid_slug");
    expect(errorOf(await createOwnRestaurant(deps, ANA, { name: "Cantina", slug: "demo" }))).toBe("slug_taken");
    expect(errorOf(await createOwnRestaurant(deps, ANA, { name: "Cantina", slug: "cantina" }))).toBe("ok");
    expect(errorOf(await createOwnRestaurant(deps, RUI, { name: "Outra", slug: "cantina" }))).toBe("slug_taken");
  });

  it(`limita a ${MAX_RESTAURANTS_PER_OWNER} restaurantes por conta`, async () => {
    const { deps } = setup();
    for (let index = 0; index < MAX_RESTAURANTS_PER_OWNER; index++) {
      expect(errorOf(await createOwnRestaurant(deps, ANA, { name: `Casa ${index}`, slug: `casa-${index}` }))).toBe("ok");
    }
    expect(errorOf(await createOwnRestaurant(deps, ANA, { name: "Mais uma", slug: "mais-uma" }))).toBe(
      "too_many_restaurants",
    );
  });
});

describe("dono entra como gerente", () => {
  const withRestaurant = async () => {
    const context = setup();
    const created = await createOwnRestaurant(context.deps, ANA, { name: "Cantina", slug: "cantina" });
    const { restaurant } = created.body as { restaurant: { id: string } };
    return { ...context, restaurantId: restaurant.id };
  };

  it("grava a tela do gerente no cookie, sem PIN, e mantém as outras telas", async () => {
    const { registry, storeFor, restaurantId } = await withRestaurant();
    const before = { seats: { "demo:waiter": { id: "staff-demo-waiter", name: "Garçom da demo" } }, exp: NOW };
    const result = await enterAsOwner(registry, storeFor, ANA, before, { slug: "cantina" }, NOW);
    expect(result.body).toEqual({ slug: "cantina" });
    expect(result.staff?.seats).toEqual({
      // a outra tela fica com a validade que tinha
      "demo:waiter": { id: "staff-demo-waiter", name: "Garçom da demo", exp: NOW },
      [`${restaurantId}:manager`]: { id: `${restaurantId}-owner`, name: "Ana", pinVersion: 0, exp: NOW + IDENTITY_TTL_MS },
    });
    expect(result.staff?.exp).toBe(NOW + IDENTITY_TTL_MS);
  });

  it("não deixa outra conta entrar, nem num restaurante que não existe", async () => {
    const { registry, storeFor } = await withRestaurant();
    expect(errorOf(await enterAsOwner(registry, storeFor, RUI, null, { slug: "cantina" }, NOW))).toBe(
      "restaurant_not_found",
    );
    expect(errorOf(await enterAsOwner(registry, storeFor, ANA, null, { slug: "nao-existe" }, NOW))).toBe(
      "restaurant_not_found",
    );
    expect(errorOf(await enterAsOwner(registry, storeFor, ANA, null, { slug: "demo" }, NOW))).toBe(
      "restaurant_not_found",
    );
    expect(errorOf(await enterAsOwner(registry, storeFor, ANA, null, {}, NOW))).toBe("restaurant_not_found");
  });

  describe("ao sair da conta", () => {
    const entered = async () => {
      const context = await withRestaurant();
      const { registry, storeFor, restaurantId } = context;
      const before = {
        seats: {
          "demo:waiter": { id: "staff-demo-waiter", name: "Garçom da demo", exp: NOW },
          "demo:manager": { id: "staff-demo-manager", name: "Gerente da demo", exp: NOW },
        },
        exp: NOW,
      };
      const { staff } = await enterAsOwner(registry, storeFor, ANA, before, { slug: "cantina" }, NOW);
      return { ...context, before, identity: staff ?? null, key: `${restaurantId}:manager` };
    };
    const versionOf = async (store: Store, restaurantId: string) =>
      (await store.getStaffMember(`${restaurantId}-owner`))?.pinVersion;

    it("tira deste aparelho só a tela do gerente do dono", async () => {
      const { registry, storeFor, restaurantId, identity, before, key } = await entered();
      expect(identity?.seats).toHaveProperty([key]);
      const left = await leaveOwnerSeats(registry, storeFor, ANA, identity, {});
      expect(left.staff?.seats).toEqual(before.seats);
      expect(await versionOf(storeFor(restaurantId), restaurantId)).toBe(0);

      // sem mais nenhuma tela, o cookie é apagado; sem cookie, não há o que mudar
      const seat = { [key]: { id: `${restaurantId}-owner`, name: "Ana" } };
      expect((await leaveOwnerSeats(registry, storeFor, ANA, { seats: seat, exp: NOW }, {})).staff).toBeNull();
      expect((await leaveOwnerSeats(registry, storeFor, ANA, null, {})).staff).toBeUndefined();
    });

    it("não mexe na tela de outro gerente, nem na de outra conta", async () => {
      const { registry, storeFor, identity, key } = await entered();
      const other = { seats: { [key]: { id: "gerente-contratado", name: "Rui" } }, exp: NOW };
      expect((await leaveOwnerSeats(registry, storeFor, ANA, other, {})).staff).toEqual(other);
      expect((await leaveOwnerSeats(registry, storeFor, RUI, identity, { everywhere: true })).staff).toEqual(identity);
    });

    it("de todos os aparelhos, derruba a tela do dono também nos outros", async () => {
      const { registry, storeFor, restaurantId, identity } = await entered();
      await leaveOwnerSeats(registry, storeFor, ANA, identity, { everywhere: true });
      expect(await versionOf(storeFor(restaurantId), restaurantId)).toBe(1);
      expect(errorOf(await leaveOwnerSeats(registry, storeFor, ANA, identity, { everywhere: "sim" }))).toBe("invalid_input");
    });
  });

  it("sair de todos os aparelhos para os avisos do dono; sair só deste não mexe neles", async () => {
    const { registry, storeFor, restaurantId } = await withRestaurant();
    const pushStore = createMemoryPushStore();
    const device = { restaurantId, p256dh: "chave", auth: "segredo", createdAt: new Date(NOW).toISOString() };
    await pushStore.save({ ...device, endpoint: "dono", staffId: `${restaurantId}-owner` });
    await pushStore.save({ ...device, endpoint: "garcom", staffId: "garcom" });
    const devices = async () => (await pushStore.listForRestaurant(restaurantId)).map((entry) => entry.endpoint);
    await leaveOwnerSeats(registry, storeFor, ANA, null, {}, pushStore);
    expect(await devices()).toEqual(["dono", "garcom"]);
    await leaveOwnerSeats(registry, storeFor, ANA, null, { everywhere: true }, pushStore);
    expect(await devices()).toEqual(["garcom"]);
  });

  it("o dono não pode ser desativado pela equipe", async () => {
    const { storeFor, restaurantId } = await withRestaurant();
    const store = storeFor(restaurantId);
    const owner = { role: "manager" as const, staffId: `${restaurantId}-owner`, name: "Ana" };
    expect(errorOf(await setTeamActive(store, owner, `${restaurantId}-owner`, { active: false }))).toBe("forbidden");
  });
});

describe("excluir restaurante", () => {
  it("só o dono apaga, e só com o endereço digitado de novo", async () => {
    const { deps, registry } = setup();
    await createOwnRestaurant(deps, ANA, { name: "Cantina", slug: "cantina" });
    expect(errorOf(await deleteOwnRestaurant(registry, RUI, { slug: "cantina", confirm: "cantina" }))).toBe(
      "restaurant_not_found",
    );
    expect(errorOf(await deleteOwnRestaurant(registry, ANA, { slug: "cantina", confirm: "Cantina" }))).toBe("invalid_input");
    expect(errorOf(await deleteOwnRestaurant(registry, ANA, { slug: "cantina" }))).toBe("invalid_input");
    expect(await registry.findBySlug("cantina")).not.toBeNull();

    expect((await deleteOwnRestaurant(registry, ANA, { slug: "cantina", confirm: "cantina" })).body).toEqual({
      deleted: "cantina",
    });
    expect(await registry.findBySlug("cantina")).toBeNull();
    expect(errorOf(await deleteOwnRestaurant(registry, ANA, { slug: "cantina", confirm: "cantina" }))).toBe(
      "restaurant_not_found",
    );
  });

  it("ao apagar a conta, vão todos os restaurantes dela e só os dela", async () => {
    const { deps, registry } = setup();
    await createOwnRestaurant(deps, ANA, { name: "Um", slug: "um-da-ana" });
    await createOwnRestaurant(deps, ANA, { name: "Dois", slug: "dois-da-ana" });
    await createOwnRestaurant(deps, RUI, { name: "Do Rui", slug: "do-rui" });
    await deleteOwnedRestaurants(registry, ANA.id);
    expect(await registry.listByOwner(ANA.id)).toEqual([]);
    expect((await registry.listByOwner(RUI.id)).map((record) => record.slug)).toEqual(["do-rui"]);
  });
});

describe("baixar meus dados", () => {
  it("traz a conta e os restaurantes dela, sem senha, PIN nem código de mesa", async () => {
    const { deps, registry, storeFor } = setup();
    await createOwnRestaurant(deps, ANA, { name: "Cantina da Ana", slug: "cantina-da-ana" });
    await createOwnRestaurant(deps, RUI, { name: "Bar do Rui", slug: "bar-do-rui" });
    const [record] = (await registry.listByOwner(ANA.id)) as { id: string }[];
    const store = storeFor(record.id);
    const [table] = await store.listTables();
    const opened = await store.openSession(table.id, "432165", "manager");
    if (!opened.ok) throw new Error(opened.error);
    await store.createTab({ sessionId: opened.value.id, customerName: "Bia", peopleCount: 2 }, "manager");

    const profile = {
      ...ANA,
      email: "ana@exemplo.com",
      createdAt: new Date("2026-11-01T10:00:00.000Z"),
      termsVersion: "2026-11-01",
      termsAcceptedAt: new Date("2026-11-01T10:00:00.000Z"),
    };
    const result = await exportAccountData(registry, storeFor, profile, new Date(NOW));
    expect(result.status).toBe(200);
    const file = await textOf(result);
    const data = JSON.parse(file) as {
      app: string;
      version: number;
      account: Record<string, unknown>;
      restaurants: { slug: string; team: Record<string, unknown>[]; sessions: { tabs: { customerName: string }[] }[] }[];
    };
    expect(data).toMatchObject({ app: "pede-ai", version: 1, exportedAt: new Date(NOW).toISOString() });
    expect(data.account).toEqual({
      name: "Ana",
      email: "ana@exemplo.com",
      createdAt: "2026-11-01T10:00:00.000Z",
      termsVersion: "2026-11-01",
      termsAcceptedAt: "2026-11-01T10:00:00.000Z",
    });
    // só os restaurantes da conta
    expect(data.restaurants.map((entry) => entry.slug)).toEqual(["cantina-da-ana"]);
    expect(data.restaurants[0].team).toEqual([
      { name: "Ana", role: "manager", active: true, createdAt: new Date(NOW).toISOString() },
    ]);
    expect(data.restaurants[0].sessions[0].tabs.map((tab) => tab.customerName)).toEqual(["Bia"]);
    for (const secret of ["818181", "4321", "pinKey", "joinCode", "password"]) expect(file).not.toContain(secret);
  });

  it("se o banco falha na primeira leitura, nenhum pedaço do arquivo sai antes do erro", async () => {
    const { deps, registry, storeFor } = setup();
    await createOwnRestaurant(deps, ANA, { name: "Cantina", slug: "cantina" });
    const broken = async function* (): AsyncGenerator<never[]> {
      throw new Error("banco fora do ar");
    };
    const failing: Partial<Store>[] = [
      { listTables: () => Promise.reject(new Error("banco fora do ar")) },
      { streamSessions: () => ({ ok: true, value: broken() }) },
    ];
    for (const fail of failing) {
      const result = await exportAccountData(
        registry, (id) => ({ ...storeFor(id), ...fail }), { ...ANA, email: "ana@exemplo.com" }, new Date(NOW),
      );
      await expect(result.stream![Symbol.asyncIterator]().next()).rejects.toThrow("banco fora do ar");
    }
  });

  it("lê o histórico em lotes, sem carregar todas as mesas de uma vez", async () => {
    const { deps, registry, storeFor } = setup();
    for (const slug of ["um-da-ana", "dois-da-ana"]) await createOwnRestaurant(deps, ANA, { name: slug, slug });
    const total = SESSIONS_PER_BATCH * 2 + 1;
    const [first] = await registry.listByOwner(ANA.id);
    const [table] = await storeFor(first.id).listTables();
    for (let index = 0; index < total; index += 1) {
      const opened = await storeFor(first.id).openSession(table.id, "432165", "manager");
      if (!opened.ok) throw new Error(opened.error);
      await storeFor(first.id).closeSession(opened.value.id, "manager");
    }
    const listSessionsSince = vi.fn();
    const result = await exportAccountData(
      registry,
      (id) => ({ ...storeFor(id), listSessionsSince }),
      { ...ANA, email: "ana@exemplo.com" },
      new Date(NOW),
    );
    let chunks = 0;
    let text = "";
    for await (const chunk of result.stream!) {
      if (chunk.includes('"openedAt"')) chunks += 1;
      text += chunk;
    }
    expect(chunks).toBe(3);
    const { restaurants } = JSON.parse(text) as { restaurants: { sessions: unknown[] }[] };
    expect(restaurants.map(({ sessions }) => sessions.length)).toEqual([total, 0]);
    expect(listSessionsSince).not.toHaveBeenCalled();
  });
});
