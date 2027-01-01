import { STAFF_PIN_PERSON_LIMIT, addressGuardFor, guardFor, staffPinPersonScope } from "@/lib/rate-limit";
import { describe, expect, it } from "vitest";
import { IDENTITY_TTL_MS, rolesOf, signedInAt, type StaffIdentity } from "@/lib/api/identity";
import type { ApiResult } from "@/lib/api/result";
import { parseStaffIdentity } from "@/lib/api/schema";
import {
  approveTab,
  closeTable,
  createTeamMember,
  createStaffTab,
  getManagerReport,
  getReportSheet,
  getStaffFeed,
  getStaffOverview,
  getTeam,
  openTable,
  ITEM_STARTED_MESSAGE,
  markStaffTableTold,
  placeStaffOrder,
  refuseStaffOrder,
  resetTeamPin,
  resolveStaffActor,
  setAvailability,
  STAFF_ORDER_MESSAGES,
  setStaffCallStatus,
  setStaffItemShares,
  setStaffItemStatus,
  setStaffPeopleCount,
  setStaffServiceFee,
  setStaffTabStatus,
  removeTeamMember,
  setTeamActive,
  staffLogin,
  unlockTeamMember,
  staffLoginOptions,
  staffLogout,
  STAFF_CANCEL_PAID_MESSAGE,
  STAFF_LAST_TRY_MESSAGE,
  TAB_STARTED_MESSAGE,
  staffLockedMessage,
  updateSettings,
} from "@/lib/api/staff";
import type { DayReport } from "@/lib/metrics";
import type { TabRow } from "@/lib/report-rows";
import { SAMPLE_PINS } from "@/lib/seed-data";
import { tableBoard } from "@/lib/selectors";
import { createMemoryPushStore, createMemoryRateLimiter, createMemoryStore } from "@/lib/store/memory";
import type { OrderItem, Restaurant, Tab, TableSession } from "@/types/domain";
import type { SessionSnapshot, Store } from "@/types/store";

const NOW = Date.parse("2026-11-18T20:00:00.000Z");
/** As linhas de uma planilha, que vem em partes. */
const rowsOf = async <Row>({ stream }: ApiResult): Promise<Row[]> => {
  let text = "";
  for await (const chunk of stream!) text += chunk;
  return (JSON.parse(text) as { rows: Row[] }).rows;
};
const errorOf = (result: ApiResult) => (result.body as { error?: string }).error ?? "ok";
const ID = { kitchen: "staff-demo-kitchen", waiter: "staff-demo-waiter", manager: "staff-demo-manager" } as const;

describe("login da equipe", () => {
  const seatsOf = (result: ApiResult) => (result.staff as StaffIdentity).seats;

  it("entra com o PIN pessoal e guarda quem entrou em cada tela do restaurante", async () => {
    const store = createMemoryStore();
    const waiter = await staffLogin(store, null, { role: "waiter", staffId: ID.waiter, pin: SAMPLE_PINS.waiter }, NOW, "demo");
    expect(waiter.body).toEqual({ roles: ["waiter"], name: "Garçom da demo" });
    expect(seatsOf(waiter)).toEqual({ "demo:waiter": { id: "staff-demo-waiter", name: "Garçom da demo", pinVersion: 0, exp: NOW + IDENTITY_TTL_MS } });
    const both = await staffLogin(store, waiter.staff as StaffIdentity, { role: "kitchen", staffId: ID.kitchen, pin: SAMPLE_PINS.kitchen }, NOW, "demo");
    expect(Object.keys(seatsOf(both)).sort()).toEqual(["demo:kitchen", "demo:waiter"]);
  });

  it("uma entrada nova não renova a das outras telas do aparelho", async () => {
    const store = createMemoryStore();
    const HOUR = 60 * 60 * 1000;
    const manager = await staffLogin(store, null, { role: "manager", staffId: ID.manager, pin: SAMPLE_PINS.manager }, NOW, "demo");
    const later = NOW + 11 * HOUR;
    const both = await staffLogin(store, manager.staff as StaffIdentity, { role: "waiter", staffId: ID.waiter, pin: SAMPLE_PINS.waiter }, later, "demo");
    const screensAt = (at: number) => rolesOf(parseStaffIdentity(both.staff, at), "demo");
    expect(screensAt(later)).toEqual(["waiter", "manager"]);
    expect(screensAt(NOW + 12 * HOUR)).toEqual(["waiter"]);
    expect(screensAt(later + 12 * HOUR)).toEqual([]);
    expect(signedInAt(both.staff as StaffIdentity, "demo:manager")).toBe(new Date(NOW).toISOString());
    expect(signedInAt(both.staff as StaffIdentity, "demo:waiter")).toBe(new Date(later).toISOString());
  });

  it("deixa o gerente usar a tela do garçom, mas não o garçom usar a do gerente", async () => {
    const store = createMemoryStore();
    const manager = await staffLogin(store, null, { role: "waiter", staffId: ID.manager, pin: SAMPLE_PINS.manager }, NOW, "demo");
    expect(seatsOf(manager)["demo:waiter"]).toEqual({ id: "staff-demo-manager", name: "Gerente da demo", pinVersion: 0, exp: NOW + IDENTITY_TTL_MS });
    expect(errorOf(await staffLogin(store, null, { role: "manager", staffId: ID.waiter, pin: SAMPLE_PINS.waiter }, NOW, "demo"))).toBe(
      "wrong_screen",
    );
  });

  it("conta os PINs errados de quem tenta; passou do limite, só o certo entra; no teto, nem confere", async () => {
    const store = createMemoryStore();
    const soft = createMemoryRateLimiter({ failures: 2, windowMs: 60_000 });
    const hard = createMemoryRateLimiter({ failures: 4, windowMs: 60_000 });
    const guard = addressGuardFor(guardFor(soft, "staff-pin:x", () => NOW), guardFor(hard, "staff-pin-hard:x", () => NOW));
    const login = (pin: string, staffId: string = ID.waiter) =>
      staffLogin(store, null, { role: "waiter", staffId, pin }, NOW, "demo", guard);
    // PIN certo não conta como erro.
    expect(errorOf(await login(SAMPLE_PINS.waiter))).toBe("ok");
    expect(errorOf(await login("9999"))).toBe("wrong_pin");
    expect(errorOf(await login("9998"))).toBe("wrong_pin");
    // Passou do limite: o erro responde `locked`, mas o PIN certo (outra pessoa na mesma rede) entra.
    const over = await login("9997", ID.manager);
    expect(over.status).toBe(429);
    expect(over.body).toEqual({ error: "locked", message: staffLockedMessage("1 minuto"), retryAfter: 60 });
    expect(errorOf(await login(SAMPLE_PINS.manager, ID.manager))).toBe("ok");
    expect(errorOf(await login("9996", ID.manager))).toBe("locked");
    // No teto, nem o PIN certo é conferido.
    expect(errorOf(await login(SAMPLE_PINS.waiter))).toBe("locked");
    // Barrado pelo endereço, nem chega a gastar as tentativas da pessoa: de outro aparelho ela entra.
    expect(
      errorOf(await staffLogin(store, null, { role: "waiter", staffId: ID.waiter, pin: SAMPLE_PINS.waiter }, NOW, "demo")),
    ).toBe("ok");
  });

  it("um endereço só soma 5 PINs errados contra a mesma pessoa, e o gerente apaga a contagem", async () => {
    const store = createMemoryStore();
    const boss = { role: "manager" as const, staffId: ID.manager, name: "Gerente da demo" };
    const network = createMemoryRateLimiter({ failures: 1000, windowMs: 60_000 });
    const perPerson = createMemoryRateLimiter(STAFF_PIN_PERSON_LIMIT);
    const from = (ip: string) => ({
      guard: addressGuardFor(guardFor(network, `staff-pin:${ip}`, () => NOW), guardFor(network, `staff-pin-hard:${ip}`, () => NOW)),
      person: (staffId: string) => guardFor(perPerson, `${staffPinPersonScope(staffId)}:${ip}`, () => NOW),
    });
    const login = (ip: string, staffId: string, pin: string) => {
      const { guard, person } = from(ip);
      return staffLogin(store, null, { role: "waiter", staffId, pin }, NOW, "demo", guard, person);
    };
    for (let attempt = 1; attempt <= 3; attempt += 1) expect(errorOf(await login("x", ID.waiter, "9999"))).toBe("wrong_pin");
    // O 4º avisa que o próximo bloqueia; o 5º já responde com o bloqueio deste endereço e quanto esperar.
    expect((await login("x", ID.waiter, "9999")).body).toEqual({ error: "wrong_pin", message: STAFF_LAST_TRY_MESSAGE });
    const fifth = await login("x", ID.waiter, "9999");
    expect(fifth.body).toEqual({ error: "locked", message: staffLockedMessage("15 minutos"), retryAfter: 15 * 60 });
    // Deste endereço, nem o PIN certo é conferido para ela.
    expect(errorOf(await login("x", ID.waiter, SAMPLE_PINS.waiter))).toBe("locked");
    // O gerente vê os erros na lista da equipe.
    const team = (await getTeam(store, boss)).body as { id: string; failedPinAttempts: number }[];
    expect(team.find((member) => member.id === ID.waiter)?.failedPinAttempts).toBe(5);
    // As outras pessoas e os outros endereços continuam.
    expect(errorOf(await login("x", ID.manager, SAMPLE_PINS.manager))).toBe("ok");
    expect(errorOf(await login("y", ID.waiter, SAMPLE_PINS.waiter))).toBe("ok");
    // Destravar pela API apaga a contagem de cada endereço contra a pessoa.
    expect(errorOf(await login("x", ID.waiter, "9999"))).toBe("locked");
    expect(errorOf(await unlockTeamMember(store, "waiter", ID.waiter, perPerson))).toBe("forbidden");
    expect(errorOf(await unlockTeamMember(store, boss, ID.waiter, perPerson))).toBe("ok");
    expect(errorOf(await login("x", ID.waiter, SAMPLE_PINS.waiter))).toBe("ok");
  });

  // SEG-PED-03: 5 PINs errados de 5 endereços travavam a pessoa, e o PIN certo recebia `locked`.
  it("PINs errados de outros endereços nunca impedem o PIN certo de entrar, nem o do dono", async () => {
    const store = createMemoryStore({ now: () => new Date(NOW) });
    const network = createMemoryRateLimiter({ failures: 15, windowMs: 600_000 });
    const hard = createMemoryRateLimiter({ failures: 30, windowMs: 600_000 });
    const perPerson = createMemoryRateLimiter(STAFF_PIN_PERSON_LIMIT);
    const login = (ip: string, pin: string) =>
      staffLogin(
        store,
        null,
        { role: "manager", staffId: ID.manager, pin },
        NOW,
        "demo",
        addressGuardFor(guardFor(network, `staff-pin:${ip}`, () => NOW), guardFor(hard, `staff-pin-hard:${ip}`, () => NOW)),
        (staffId) => guardFor(perPerson, `${staffPinPersonScope(staffId)}:${ip}`, () => NOW),
      );
    for (let ip = 1; ip <= 5; ip += 1) expect(errorOf(await login(`ip-${ip}`, "999999"))).toBe("wrong_pin");
    // Uma onda maior, de muitos endereços, também não trava.
    for (let ip = 0; ip < 50; ip += 1) await login(`onda-${ip}`, "999999");
    expect(errorOf(await login("gerente", SAMPLE_PINS.manager))).toBe("ok");
  });

  it("PIN certo não gasta a contagem do endereço contra a pessoa", async () => {
    const store = createMemoryStore();
    const perPerson = createMemoryRateLimiter(STAFF_PIN_PERSON_LIMIT);
    const person = (staffId: string) => guardFor(perPerson, `${staffPinPersonScope(staffId)}:x`, () => NOW);
    const login = (pin: string) => staffLogin(store, null, { role: "waiter", staffId: ID.waiter, pin }, NOW, "demo", undefined, person);
    for (let attempt = 1; attempt <= 10; attempt += 1) expect(errorOf(await login(SAMPLE_PINS.waiter))).toBe("ok");
    for (let attempt = 1; attempt <= 4; attempt += 1) expect(errorOf(await login("9999"))).toBe("wrong_pin");
    expect(errorOf(await login(SAMPLE_PINS.waiter))).toBe("ok");
  });

  it("recusa id de pessoa grande demais antes de gastar qualquer tentativa", async () => {
    const store = createMemoryStore();
    const limiter = createMemoryRateLimiter({ failures: 1, windowMs: 60_000 });
    const guard = addressGuardFor(guardFor(limiter, "staff-pin:x", () => NOW), guardFor(limiter, "staff-pin-hard:x", () => NOW));
    const body = { role: "waiter", staffId: "a".repeat(101), pin: "9999" };
    expect(errorOf(await staffLogin(store, null, body, NOW, "demo", guard))).toBe("invalid_input");
    expect(await limiter.claim("staff-pin:x", NOW)).toBe(true);
  });

  it("recusa PIN errado, papel de cliente e login sem a pessoa", async () => {
    const store = createMemoryStore();
    expect(errorOf(await staffLogin(store, null, { role: "waiter", staffId: ID.waiter, pin: "9999" }, NOW, "demo"))).toBe(
      "wrong_pin",
    );
    expect(errorOf(await staffLogin(store, null, { role: "customer", staffId: ID.waiter, pin: "2222" }, NOW, "demo"))).toBe(
      "invalid_input",
    );
    expect(errorOf(await staffLogin(store, null, { role: "waiter", pin: "2222" }, NOW, "demo"))).toBe("invalid_input");
  });

  it("mostra na entrada de cada tela só quem pode usá-la, sem papel nem PIN", async () => {
    const store = createMemoryStore();
    expect((await staffLoginOptions(store, "waiter")).body).toEqual({
      members: [
        { id: ID.waiter, name: "Garçom da demo" },
        { id: ID.manager, name: "Gerente da demo" },
      ],
    });
    expect((await staffLoginOptions(store, "manager")).body).toEqual({ members: [{ id: ID.manager, name: "Gerente da demo" }] });
    expect(errorOf(await staffLoginOptions(store, "customer"))).toBe("invalid_input");
    expect(errorOf(await staffLoginOptions(store, null))).toBe("invalid_input");
  });

  it("sai de uma tela ou de todas as do restaurante, sem mexer nas de outro", async () => {
    const identity: StaffIdentity = {
      seats: {
        "demo:waiter": { id: "a", name: "Ana" },
        "demo:kitchen": { id: "b", name: "Bia" },
        "outro:manager": { id: "c", name: "Caio" },
      },
      exp: NOW + 1000,
    };
    expect((await staffLogout(identity, { role: "kitchen" }, "demo")).staff).toEqual({
      seats: { "demo:waiter": { id: "a", name: "Ana" }, "outro:manager": { id: "c", name: "Caio" } },
      exp: NOW + 1000,
    });
    expect((await staffLogout(identity, {}, "demo")).staff).toEqual({ seats: { "outro:manager": { id: "c", name: "Caio" } }, exp: NOW + 1000 });
    expect((await staffLogout({ seats: { "demo:waiter": { id: "a", name: "Ana" } }, exp: NOW + 1000 }, {}, "demo")).staff).toBeNull();
  });

  it("sair leva junto os avisos do aparelho, só de quem está na tela", async () => {
    const pushStore = createMemoryPushStore();
    const endpoint = "https://fcm.googleapis.com/fcm/send/1";
    await pushStore.save({ endpoint, restaurantId: "demo", staffId: "a", p256dh: "k", auth: "a", createdAt: new Date(NOW).toISOString() });
    const identity: StaffIdentity = { seats: { "demo:waiter": { id: "a", name: "Ana" } }, exp: NOW + 1000 };
    await staffLogout(identity, { role: "kitchen", endpoint }, "demo", pushStore);
    expect(await pushStore.listForRestaurant("demo")).toHaveLength(1);
    const left = await staffLogout(identity, { role: "waiter", endpoint }, "demo", pushStore);
    expect(await pushStore.listForRestaurant("demo")).toEqual([]);
    expect(left.body).toEqual({ roles: [], pushElsewhere: false });
  });

  it("confere a tela pedida contra o cookie, só no restaurante dela", () => {
    const identity: StaffIdentity = { seats: { "demo:kitchen": { id: "c1", name: "Caio" } }, exp: NOW + 1000 };
    expect(resolveStaffActor(identity, "kitchen", "demo")).toEqual({ role: "kitchen", staffId: "c1", name: "Caio" });
    expect(errorOf(resolveStaffActor(identity, "kitchen", "outro") as ApiResult)).toBe("not_logged_in");
    expect(errorOf(resolveStaffActor(identity, "manager", "demo") as ApiResult)).toBe("not_logged_in");
    expect(errorOf(resolveStaffActor(null, "kitchen", "demo") as ApiResult)).toBe("not_logged_in");
    expect(errorOf(resolveStaffActor(identity, "customer", "demo") as ApiResult)).toBe("invalid_input");
  });
});

describe("equipe", () => {
  const manager = { role: "manager" as const, staffId: "staff-demo-manager", name: "Gerente da demo" };

  it("o gerente cadastra, troca o PIN e desativa; o garçom não", async () => {
    const store = createMemoryStore();
    expect(errorOf(await getTeam(store, "waiter"))).toBe("forbidden");
    const created = await createTeamMember(store, manager, { name: "Bruno", role: "waiter" });
    const { member, pin } = created.body as { member: { id: string }; pin: string };
    expect(pin).toMatch(/^\d{6}$/);
    expect(errorOf(await createTeamMember(store, manager, { name: "Bruno" }))).toBe("invalid_input");

    const login = await staffLogin(store, null, { role: "waiter", staffId: member.id, pin }, NOW, "demo");
    expect((login.body as { name: string }).name).toBe("Bruno");

    const reset = await resetTeamPin(store, manager, member.id);
    expect((reset.body as { pin: string }).pin).not.toBe(pin);
    expect(errorOf(await setTeamActive(store, manager, member.id, { active: "não" }))).toBe("invalid_input");
    expect((await setTeamActive(store, manager, member.id, { active: false })).status).toBe(200);
    expect(((await getTeam(store, manager)).body as { active: boolean }[]).filter((entry) => !entry.active)).toHaveLength(1);
  });

  it("desativar apaga na hora os avisos no celular da pessoa; remover tira o nome da equipe", async () => {
    const store = createMemoryStore();
    const pushStore = createMemoryPushStore();
    const { member } = (await createTeamMember(store, manager, { name: "Bruno", role: "waiter" })).body as { member: { id: string } };
    const device = (endpoint: string, staffId: string) => ({
      endpoint,
      restaurantId: "demo",
      staffId,
      p256dh: "chave",
      auth: "segredo",
      createdAt: "2026-12-10T12:00:00.000Z",
    });
    await pushStore.save(device("https://push.example/bruno", member.id));
    await pushStore.save(device("https://push.example/gerente", manager.staffId));

    // ativa ainda não sai: primeiro desativa
    expect(errorOf(await removeTeamMember(store, manager, member.id, pushStore))).toBe("forbidden");
    expect((await setTeamActive(store, manager, member.id, { active: false }, pushStore)).status).toBe(200);
    expect((await pushStore.listForRestaurant("demo")).map((entry) => entry.staffId)).toEqual([manager.staffId]);

    expect(errorOf(await removeTeamMember(store, "waiter", member.id, pushStore))).toBe("forbidden");
    expect((await removeTeamMember(store, manager, member.id, pushStore)).status).toBe(200);
    const team = (await getTeam(store, manager)).body as { id: string; name: string }[];
    expect(team.some((entry) => entry.id === member.id || entry.name === "Bruno")).toBe(false);
    expect(errorOf(await removeTeamMember(store, manager, member.id, pushStore))).toBe("not_found");
    // o dono nunca sai da equipe do próprio restaurante
    expect(errorOf(await removeTeamMember(store, manager, "demo-owner", pushStore))).toBe("forbidden");
  });

  it("o PIN novo de outra pessoa não mexe no cookie de quem trocou", async () => {
    const store = createMemoryStore();
    const { member } = (await createTeamMember(store, manager, { name: "Bruno", role: "waiter" })).body as { member: { id: string } };
    const identity: StaffIdentity = { seats: { "demo:manager": { id: manager.staffId, name: "Gerente", pinVersion: 0 } }, exp: NOW + 1000 };
    const reset = await resetTeamPin(store, manager, member.id, identity);
    expect((reset.body as { member: { pinVersion: number } }).member.pinVersion).toBe(1);
    expect(reset.staff).toBeUndefined();
  });

  it("quem troca o próprio PIN continua dentro neste aparelho, com a versão nova", async () => {
    const store = createMemoryStore();
    const created = (await createTeamMember(store, manager, { name: "Dona", role: "manager" })).body as { member: { id: string } };
    const boss = { role: "manager" as const, staffId: created.member.id, name: "Dona" };
    const identity: StaffIdentity = {
      seats: {
        "demo:manager": { id: boss.staffId, name: "Dona", pinVersion: 0 },
        "demo:waiter": { id: boss.staffId, name: "Dona", pinVersion: 0 },
        "demo:kitchen": { id: "staff-demo-kitchen", name: "Cozinha da demo", pinVersion: 0 },
      },
      exp: NOW + 1000,
    };
    const reset = await resetTeamPin(store, boss, boss.staffId, identity);
    expect(reset.status).toBe(200);
    expect(reset.staff).toEqual({
      seats: {
        "demo:manager": { id: boss.staffId, name: "Dona", pinVersion: 1 },
        "demo:waiter": { id: boss.staffId, name: "Dona", pinVersion: 1 },
        "demo:kitchen": { id: "staff-demo-kitchen", name: "Cozinha da demo", pinVersion: 0 },
      },
      exp: NOW + 1000,
    });
  });

  it("PIN novo para os avisos nos aparelhos da pessoa; o de quem troca o próprio continua", async () => {
    const store = createMemoryStore();
    const pushStore = createMemoryPushStore();
    const add = async (name: string, role: "waiter" | "manager") =>
      ((await createTeamMember(store, manager, { name, role })).body as { member: { id: string } }).member.id;
    const [bruno, dona] = [await add("Bruno", "waiter"), await add("Dona", "manager")];
    const device = (endpoint: string, staffId: string) =>
      pushStore.save({ endpoint, restaurantId: "demo", staffId, p256dh: "chave", auth: "segredo", createdAt: "2026-12-10T12:00:00.000Z" });
    const devices = async () => (await pushStore.listForRestaurant("demo")).map((entry) => entry.endpoint);
    for (const [endpoint, staffId] of [["bruno-perdido", bruno], ["dona-aqui", dona], ["dona-perdido", dona]]) await device(endpoint, staffId);
    const boss = { role: "manager" as const, staffId: dona, name: "Dona" };
    const identity: StaffIdentity = { seats: { "demo:manager": { id: dona, name: "Dona", pinVersion: 0 } }, exp: NOW + 1000 };

    // sem permissão, nada muda; o endereço informado só poupa o aparelho de quem troca o próprio PIN
    expect(errorOf(await resetTeamPin(store, "waiter", bruno, null, undefined, pushStore))).toBe("forbidden");
    expect(await devices()).toHaveLength(3);
    expect((await resetTeamPin(store, boss, bruno, identity, undefined, pushStore, { endpoint: "bruno-perdido" })).status).toBe(200);
    expect(await devices()).toEqual(["dona-aqui", "dona-perdido"]);
    expect((await resetTeamPin(store, boss, dona, identity, undefined, pushStore, { endpoint: "dona-aqui" })).status).toBe(200);
    expect(await devices()).toEqual(["dona-aqui"]);
    // sem dizer o aparelho, todos param
    expect((await resetTeamPin(store, boss, dona, identity, undefined, pushStore, {})).status).toBe(200);
    expect(await devices()).toEqual([]);
  });

  it("mostra no painel quem está na tela", async () => {
    const store = createMemoryStore();
    const overview = await getStaffOverview(store, { role: "waiter", staffId: "s1", name: "Bruno" });
    expect((overview.body as { me: unknown }).me).toEqual({ name: "Bruno", role: "waiter", staffId: "s1" });
  });
});

describe("mesas", () => {
  it("abre a mesa com um código novo, que a cozinha não vê", async () => {
    const store = createMemoryStore();
    const opened = await openTable(store, "waiter", { tableId: "mesa-2" });
    const { session, joinCode } = opened.body as { session: TableSession; joinCode: string };
    expect(joinCode).toMatch(/^\d{6}$/);

    const forWaiter = (await getStaffOverview(store, "waiter")).body as { joinCodes: Record<string, string> };
    expect(forWaiter.joinCodes[session.id]).toBe(joinCode);
    const forKitchen = (await getStaffOverview(store, "kitchen")).body as {
      joinCodes: Record<string, string>;
      sessions: SessionSnapshot[];
    };
    expect(forKitchen.joinCodes).toEqual({});
    expect(forKitchen.sessions).toHaveLength(1);
  });

  it("não deixa a cozinha abrir mesa", async () => {
    const store = createMemoryStore();
    expect(errorOf(await openTable(store, "kitchen", { tableId: "mesa-2" }))).toBe("forbidden");
    expect(errorOf(await openTable(store, "waiter", {}))).toBe("invalid_input");
  });
});

describe("fluxo da equipe", () => {
  it("confirma, prepara, entrega, recebe e fecha a mesa", async () => {
    const store = createMemoryStore();
    const { session } = (await openTable(store, "waiter", { tableId: "mesa-4" })).body as { session: TableSession };
    const tabResult = await store.createTab({ sessionId: session.id, customerName: "Ana", peopleCount: 1 }, "customer");
    if (!tabResult.ok) throw new Error(tabResult.error);
    const tab = tabResult.value;
    const placed = await store.placeOrder({ tabId: tab.id, lines: [{ menuItemId: "chope", quantity: 1 }] }, "customer");
    if (!placed.ok) throw new Error(placed.error);
    const [item] = placed.value.items;

    expect(errorOf(await approveTab(store, "kitchen", tab.id))).toBe("forbidden");
    expect((await approveTab(store, "waiter", tab.id)).status).toBe(200);
    for (const [role, to] of [
      ["kitchen", "preparing"],
      ["kitchen", "ready"],
      ["waiter", "picked_up"],
      ["waiter", "delivered"],
    ] as const) {
      expect((await setStaffItemStatus(store, role, item.id, { to })).status).toBe(200);
    }
    expect(errorOf(await closeTable(store, "waiter", session.id, {}))).toBe("cannot_close");
    expect((await setStaffTabStatus(store, "waiter", tab.id, { to: "paid" })).status).toBe(200);
    expect((await closeTable(store, "waiter", session.id, {})).status).toBe(200);
  });

  it("recusa fechar a mesa com item não entregue sem a confirmação", async () => {
    const store = createMemoryStore();
    const { session } = (await openTable(store, "waiter", { tableId: "mesa-4" })).body as { session: TableSession };
    const tab = (await createStaffTab(store, "waiter", { sessionId: session.id, customerName: "Ana", peopleCount: 1 })).body as Tab;
    await placeStaffOrder(store, "waiter", { tabId: tab.id, lines: [{ menuItemId: "risoto", quantity: 1 }] });
    await setStaffTabStatus(store, "waiter", tab.id, { to: "paid" });
    const refused = await closeTable(store, "waiter", session.id, {});
    expect(refused.status).toBe(409);
    expect(errorOf(refused)).toBe("items_undelivered");
    for (const body of [null, { confirmUndelivered: "sim" }])
      expect(errorOf(await closeTable(store, "waiter", session.id, body))).toBe("invalid_input");
    expect((await closeTable(store, "waiter", session.id, { confirmUndelivered: true })).status).toBe(200);
  });

  it("abre comanda e lança pedido direto para a cozinha", async () => {
    const store = createMemoryStore();
    const { session } = (await openTable(store, "waiter", { tableId: "mesa-4" })).body as { session: TableSession };
    const tab = (await createStaffTab(store, "waiter", { sessionId: session.id, customerName: "Vó", peopleCount: 1 }))
      .body as Tab;
    const placed = await placeStaffOrder(store, "waiter", {
      tabId: tab.id,
      lines: [{ menuItemId: "nhoque", quantity: 1, note: "sem queijo" }],
    });
    const [item] = (placed.body as { items: OrderItem[] }).items;
    expect(item).toMatchObject({ status: "sent", note: "sem queijo" });

    const other = (await createStaffTab(store, "waiter", { sessionId: session.id, customerName: "Leo", peopleCount: 1 }))
      .body as Tab;
    const shares = [
      { tabId: tab.id, parts: 1 },
      { tabId: other.id, parts: 1 },
    ];
    expect((await setStaffItemShares(store, "waiter", item.id, { shares })).status).toBe(200);
  });

  it("ao lançar numa comanda com a conta pedida, diz à equipe para reabrir; reaberta, aceita", async () => {
    const store = createMemoryStore();
    const { session } = (await openTable(store, "waiter", { tableId: "mesa-4" })).body as { session: TableSession };
    const tab = (await createStaffTab(store, "waiter", { sessionId: session.id, customerName: "Vó", peopleCount: 1 }))
      .body as Tab;
    const place = () => placeStaffOrder(store, "waiter", { tabId: tab.id, lines: [{ menuItemId: "chope", quantity: 1 }] });
    expect((await setStaffTabStatus(store, "waiter", tab.id, { to: "bill_requested" })).status).toBe(200);
    const refused = await place();
    expect(refused).toMatchObject({ status: 409, body: { error: "tab_closed", message: STAFF_ORDER_MESSAGES.tab_closed } });
    expect((await setStaffTabStatus(store, "waiter", tab.id, { to: "open" })).status).toBe(200);
    expect((await place()).status).toBe(200);
  });

  it("valida o corpo dos comandos", async () => {
    const store = createMemoryStore();
    expect(errorOf(await setStaffItemStatus(store, "kitchen", "x", {}))).toBe("invalid_input");
    expect(errorOf(await setStaffCallStatus(store, "waiter", "x", { to: 1 }))).toBe("invalid_input");
    expect(errorOf(await createStaffTab(store, "waiter", { sessionId: "s" }))).toBe("invalid_input");
    expect(errorOf(await setAvailability(store, "kitchen", "chope", { available: "não" }))).toBe("invalid_input");
  });
});

describe("cardápio, configuração e feed", () => {
  it("esgota item pela cozinha e muda a taxa pelo gerente", async () => {
    const store = createMemoryStore();
    expect((await setAvailability(store, "kitchen", "chope", { available: false })).status).toBe(200);
    expect(errorOf(await updateSettings(store, "waiter", { serviceFeePercent: 12 }))).toBe("forbidden");
    expect(errorOf(await updateSettings(store, "manager", { serviceFeePercent: "12" }))).toBe("invalid_input");
    const updated = await updateSettings(store, "manager", { serviceFeePercent: 12, requireFirstOrderApproval: false });
    expect(updated.body).toMatchObject({ serviceFeePercent: 12, requireFirstOrderApproval: false });
  });

  it("monta o relatório do dia só para o gerente", async () => {
    const store = createMemoryStore();
    const { session } = (await openTable(store, "waiter", { tableId: "mesa-4" })).body as { session: TableSession };
    const tab = (await createStaffTab(store, "waiter", { sessionId: session.id, customerName: "Ana", peopleCount: 2 }))
      .body as Tab;
    await placeStaffOrder(store, "waiter", { tabId: tab.id, lines: [{ menuItemId: "chope", quantity: 2 }] });
    await setStaffTabStatus(store, "waiter", tab.id, { to: "paid" });

    // Sem `until`, o período vai até MAX_PERIOD_DAYS dias depois de `since`.
    const since = new Date(Date.now() - 86_400_000).toISOString();
    const result = await getManagerReport(store, "manager", since);
    expect(result.body).toMatchObject({ since, report: { revenueCents: 2860, paidTabs: 1, peopleServed: 2, itemsSold: 2 } });
    expect(errorOf(await getManagerReport(store, "waiter", since))).toBe("forbidden");
    expect(errorOf(await getManagerReport(store, "manager", null))).toBe("invalid_input");
    // Começo antigo sem fim não carrega o histórico inteiro: a mesa de hoje fica fora do período.
    const old = await getManagerReport(store, "manager", "2000-01-01T00:00:00.000Z");
    expect(old.body).toMatchObject({ report: { revenueCents: 0, paidTabs: 0 } });
    expect(errorOf(await getManagerReport(store, "manager", "+275760-09-13T00:00:00.000Z"))).toBe("invalid_input");
  });

  it("recebe só pelo total que a tela mostrava, e o gerente desfaz o pagamento", async () => {
    const store = createMemoryStore();
    const { session } = (await openTable(store, "waiter", { tableId: "mesa-4" })).body as { session: TableSession };
    const tab = (await createStaffTab(store, "waiter", { sessionId: session.id, customerName: "Ana", peopleCount: 1 })).body as Tab;
    await placeStaffOrder(store, "waiter", { tabId: tab.id, lines: [{ menuItemId: "chope", quantity: 2 }] });
    const changed = await setStaffTabStatus(store, "waiter", tab.id, { to: "paid", totalCents: 1430 });
    expect(changed.status).toBe(409);
    expect(errorOf(changed)).toBe("bill_changed");
    expect(errorOf(await setStaffTabStatus(store, "waiter", tab.id, { to: "paid", totalCents: "2860" }))).toBe("invalid_input");
    expect((await setStaffTabStatus(store, "waiter", tab.id, { to: "paid", totalCents: 2860 })).status).toBe(200);

    const since = new Date(Date.now() - 86_400_000).toISOString();
    const revenue = async () => ((await getManagerReport(store, "manager", since)).body as { report: DayReport }).report.revenueCents;
    expect(await revenue()).toBe(2860);
    expect(errorOf(await setStaffTabStatus(store, "waiter", tab.id, { to: "bill_requested" }))).toBe("forbidden");
    expect((await setStaffTabStatus(store, "manager", tab.id, { to: "bill_requested" })).status).toBe(200);
    expect(await revenue()).toBe(0);
  });

  it("corrige as pessoas de uma comanda, e o couvert, os números e a planilha seguem", async () => {
    const store = createMemoryStore({ now: () => new Date(NOW) });
    await updateSettings(store, "manager", { couvertCents: 500 });
    const { session } = (await openTable(store, "waiter", { tableId: "mesa-4" })).body as { session: TableSession };
    const tab = (await createStaffTab(store, "waiter", { sessionId: session.id, customerName: "Ana", peopleCount: 1 })).body as Tab;
    for (const body of [null, {}, { peopleCount: "2" }, { peopleCount: 0 }, { peopleCount: 21 }])
      expect(errorOf(await setStaffPeopleCount(store, "waiter", tab.id, body))).toBe("invalid_input");
    expect(errorOf(await setStaffPeopleCount(store, "kitchen", tab.id, { peopleCount: 2 }))).toBe("forbidden");
    expect((await setStaffPeopleCount(store, "waiter", tab.id, { peopleCount: 2 })).status).toBe(200);
    expect((await setStaffTabStatus(store, "waiter", tab.id, { to: "paid", totalCents: 1000 })).status).toBe(200);
    expect(errorOf(await setStaffPeopleCount(store, "manager", tab.id, { peopleCount: 3 }))).toBe("invalid_transition");
    const { report } = (await getManagerReport(store, "manager", "2026-11-18T00:00:00.000Z")).body as { report: DayReport };
    expect([report.revenueCents, report.peopleServed, report.averagePerPersonCents]).toEqual([1000, 2, 500]);
    const tabRows = await rowsOf<TabRow>(await getReportSheet(store, "manager", "tabs", "2026-11-18T00:00:00.000Z", null));
    expect(tabRows.map((row) => [row.people, row.couvertCents])).toEqual([[2, 1000]]);
  });

  it("se o banco falha na primeira leitura da planilha, nenhum pedaço sai antes do erro", async () => {
    const store = createMemoryStore();
    const broken = async function* (): AsyncGenerator<never[]> {
      throw new Error("banco fora do ar");
    };
    const sheet = await getReportSheet(
      { ...store, streamSessions: () => ({ ok: true, value: broken() }) }, "manager", "tabs", "2026-11-18T00:00:00.000Z", null,
    );
    await expect(sheet.stream![Symbol.asyncIterator]().next()).rejects.toThrow("banco fora do ar");
  });

  it("tira a taxa de serviço de uma comanda, nas mesas, nos números e na planilha", async () => {
    const store = createMemoryStore({ now: () => new Date(NOW) });
    const { session } = (await openTable(store, "waiter", { tableId: "mesa-4" })).body as { session: TableSession };
    const tab = (await createStaffTab(store, "waiter", { sessionId: session.id, customerName: "Ana", peopleCount: 1 })).body as Tab;
    await placeStaffOrder(store, "waiter", { tabId: tab.id, lines: [{ menuItemId: "risoto", quantity: 1 }] });
    for (const body of [null, {}, { waived: "sim" }]) expect(errorOf(await setStaffServiceFee(store, "waiter", tab.id, body))).toBe("invalid_input");
    expect(errorOf(await setStaffServiceFee(store, "kitchen", tab.id, { waived: true }))).toBe("forbidden");
    expect((await setStaffServiceFee(store, "waiter", tab.id, { waived: true })).status).toBe(200);
    expect((await setStaffTabStatus(store, "waiter", tab.id, { to: "paid", totalCents: 6400 })).status).toBe(200);
    expect(errorOf(await setStaffServiceFee(store, "manager", tab.id, { waived: false }))).toBe("invalid_transition");
    const report = (await getManagerReport(store, "manager", "2026-11-18T00:00:00.000Z")).body as { report: DayReport };
    const tabRows = await rowsOf<TabRow>(await getReportSheet(store, "manager", "tabs", "2026-11-18T00:00:00.000Z", null));
    expect(report.report.revenueCents).toBe(6400);
    expect(tabRows.map((row) => [row.serviceFeeCents, row.totalCents])).toEqual([[0, 6400]]);
  });

  it("mudar a taxa ou o couvert não muda a conta paga, e o item pago não se cancela, nas mesas, nos números e na planilha", async () => {
    let minute = 0;
    const store = createMemoryStore({ now: () => new Date(NOW + minute++ * 60_000) });
    const { session } = (await openTable(store, "waiter", { tableId: "mesa-4" })).body as { session: TableSession };
    const newTab = async (customerName: string) =>
      (await createStaffTab(store, "waiter", { sessionId: session.id, customerName, peopleCount: 2 })).body as Tab;
    const ana = await newTab("Ana");
    const bia = await newTab("Bia");
    const placed = await placeStaffOrder(store, "waiter", { tabId: ana.id, lines: [{ menuItemId: "risoto", quantity: 1 }] });
    const [risoto] = (placed.body as { items: OrderItem[] }).items;
    const shares = [{ tabId: ana.id, parts: 1 }, { tabId: bia.id, parts: 1 }];
    expect((await setStaffItemShares(store, "waiter", risoto.id, { shares })).status).toBe(200);
    expect((await setStaffTabStatus(store, "waiter", ana.id, { to: "paid" })).status).toBe(200);
    expect((await updateSettings(store, "manager", { serviceFeePercent: 30, couvertCents: 1500 })).status).toBe(200);
    expect(await setStaffItemStatus(store, "manager", risoto.id, { to: "canceled", reason: "other" })).toMatchObject({
      status: 409,
      body: { error: "cancel_paid", message: STAFF_CANCEL_PAID_MESSAGE },
    });

    // 6400 / 2 + 10%, sem couvert; a Bia, em aberto, já segue a configuração nova (30% e couvert).
    const overview = (await getStaffOverview(store, "waiter")).body as { sessions: SessionSnapshot[]; restaurant: Restaurant };
    const [summary] = tableBoard([overview.sessions[0].table], overview.sessions, overview.restaurant, {});
    expect(summary.bills.map((bill) => bill.totalCents)).toEqual([3520, 7160]);
    const report = (await getManagerReport(store, "manager", "2026-11-18T00:00:00.000Z")).body as { report: DayReport };
    const tabRows = await rowsOf<TabRow>(await getReportSheet(store, "manager", "tabs", "2026-11-18T00:00:00.000Z", null));
    expect(report.report.revenueCents).toBe(3520);
    expect(tabRows.map((row) => [row.tab, row.serviceFeeCents, row.couvertCents, row.totalCents])).toEqual([
      ["Ana", 320, 0, 3520],
      ["Bia", 960, 3000, 7160],
    ]);
  });

  it("cancela e recusa com motivo, e explica quando o preparo começou com a tela aberta", async () => {
    const store = createMemoryStore();
    const { session } = (await openTable(store, "waiter", { tableId: "mesa-4" })).body as { session: TableSession };
    const tab = (await createStaffTab(store, "waiter", { sessionId: session.id, customerName: "Ana", peopleCount: 1 })).body as Tab;
    const lines = ["risoto", "chope", "cafe"].map((menuItemId) => ({ menuItemId, quantity: 1 }));
    const { items } = (await placeStaffOrder(store, "waiter", { tabId: tab.id, lines })).body as { items: OrderItem[] };
    const [risoto, chope, cafe] = items;
    const cancel = (actor: "waiter" | "kitchen" | "manager", id: string, reason?: unknown) =>
      setStaffItemStatus(store, actor, id, { to: "canceled", ...(reason !== undefined && { reason }) });

    for (const reason of [undefined, 7, "sumiu"]) expect(errorOf(await cancel("waiter", chope.id, reason))).toBe("invalid_input");
    expect((await cancel("waiter", chope.id, "wrong_order")).body).toMatchObject({ status: "canceled" });
    expect((await cancel("kitchen", cafe.id, "out_of_stock")).status).toBe(200);
    expect((await markStaffTableTold(store, "waiter", cafe.id)).status).toBe(200);

    expect((await setStaffItemStatus(store, "kitchen", risoto.id, { to: "preparing" })).status).toBe(200);
    expect(await cancel("waiter", risoto.id, "changed_mind")).toMatchObject({ status: 403, body: { message: ITEM_STARTED_MESSAGE } });
    const cancelTab = (actor: "waiter" | "manager", reason?: string) =>
      setStaffTabStatus(store, actor, tab.id, { to: "canceled", reason });
    expect(await cancelTab("waiter", "changed_mind")).toMatchObject({ status: 403, body: { message: TAB_STARTED_MESSAGE } });
    expect(errorOf(await cancelTab("manager"))).toBe("invalid_input");
    expect((await cancelTab("manager", "changed_mind")).body).toMatchObject({ status: "canceled" });
  });

  it("recusa o primeiro pedido, que ainda espera a confirmação", async () => {
    const store = createMemoryStore();
    const { session } = (await openTable(store, "waiter", { tableId: "mesa-4" })).body as { session: TableSession };
    const created = await store.createTab({ sessionId: session.id, customerName: "Ana", peopleCount: 1 }, "customer");
    if (!created.ok) throw new Error(created.error);
    const tabId = created.value.id;
    await store.placeOrder({ tabId, lines: [{ menuItemId: "chope", quantity: 1 }] }, "customer");
    expect(errorOf(await refuseStaffOrder(store, "waiter", tabId, {}))).toBe("invalid_input");
    expect(errorOf(await refuseStaffOrder(store, "kitchen", tabId, { reason: "other" }))).toBe("forbidden");
    expect((await refuseStaffOrder(store, "waiter", tabId, { reason: "not_at_table" })).body).toMatchObject({ status: "open" });
    // Outra pessoa da equipe chegou antes.
    expect(errorOf(await refuseStaffOrder(store, "waiter", tabId, { reason: "other" }))).toBe("invalid_transition");
  });

  it("filtra o relatório pelo período e devolve as linhas das planilhas", async () => {
    let minute = 0;
    // Uma mesa aberta em 10/11 e outra em 20/11.
    const times = [Date.UTC(2026, 10, 10, 22), Date.UTC(2026, 10, 20, 22)];
    let current = times[0];
    const store = createMemoryStore({ now: () => new Date(current + minute++ * 60_000) });
    for (const [index, tableId] of ["mesa-1", "mesa-2"].entries()) {
      current = times[index];
      const { session } = (await openTable(store, "waiter", { tableId })).body as { session: TableSession };
      const tab = (await createStaffTab(store, "waiter", { sessionId: session.id, customerName: `C${index}`, peopleCount: 1 }))
        .body as Tab;
      await placeStaffOrder(store, "waiter", { tabId: tab.id, lines: [{ menuItemId: "chope", quantity: 1 }] });
    }
    const day: [string, string] = ["2026-11-20T00:00:00.000Z", "2026-11-21T00:00:00.000Z"];
    const { body } = await getManagerReport(store, "manager", ...day);
    expect((body as { report: DayReport }).report.openTables).toBe(1);
    // as linhas não vão junto dos números, que a tela relê a cada pedido
    expect(body).not.toHaveProperty("rows");
    const sheet = async (kind: string) => rowsOf<{ tab: string }>(await getReportSheet(store, "manager", kind, ...day));
    expect((await sheet("items")).map((row) => row.tab)).toEqual(["C1"]);
    expect(await sheet("tabs")).toHaveLength(1);
    expect(errorOf(await getReportSheet(store, "manager", "tudo", ...day))).toBe("invalid_input");
    expect(errorOf(await getReportSheet(store, "waiter", "items", ...day))).toBe("forbidden");
    // Período sem mesas, invertido, inválido ou longo demais.
    const empty = await getReportSheet(store, "manager", "items", "2026-11-11T00:00:00.000Z", "2026-11-12T00:00:00.000Z");
    expect(await rowsOf(empty)).toEqual([]);
    expect(errorOf(await getReportSheet(store, "manager", "items", "2020-01-01T00:00:00.000Z", "2026-01-01T00:00:00.000Z"))).toBe(
      "invalid_input",
    );
    expect(errorOf(await getManagerReport(store, "manager", "2026-11-21T00:00:00.000Z", "2026-11-20T00:00:00.000Z"))).toBe(
      "invalid_input",
    );
    expect(errorOf(await getManagerReport(store, "manager", "ontem"))).toBe("invalid_input");
    expect(errorOf(await getManagerReport(store, "manager", "2020-01-01T00:00:00.000Z", "2026-01-01T00:00:00.000Z"))).toBe(
      "invalid_input",
    );
  });

  it("não perde uma mesa aberta enquanto a tela era lida", async () => {
    const store = createMemoryStore();
    // A gravação chega logo depois da leitura das mesas; uma leitura do feed feita junto termina por último.
    let sessionsRead: Promise<unknown> = Promise.resolve();
    const racing: Store = {
      ...store,
      listOpenSessions() {
        const read = store.listOpenSessions().then(async (sessions) => {
          await openTable(store, "waiter", { tableId: "mesa-1" });
          return sessions;
        });
        sessionsRead = read;
        return read;
      },
      async getEvents(afterSeq, sessionId) {
        await sessionsRead;
        return store.getEvents(afterSeq, sessionId);
      },
    };
    const overview = (await getStaffOverview(racing, "waiter")).body as { sessions: SessionSnapshot[]; lastSeq: number };
    expect(overview.sessions).toEqual([]);
    expect((await getStaffFeed(store, overview.lastSeq)).body).toMatchObject({ changed: true });
  });

  it("avisa quando algo mudou em qualquer mesa", async () => {
    const store = createMemoryStore();
    const start = (await getStaffFeed(store, 0)).body as { lastSeq: number; changed: boolean };
    expect(start).toEqual({ lastSeq: 0, changed: false });
    await openTable(store, "waiter", { tableId: "mesa-1" });
    expect((await getStaffFeed(store, 0)).body).toEqual({ lastSeq: 1, changed: true });
  });
});
