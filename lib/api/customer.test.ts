import { addressGuardFor, guardFor } from "@/lib/rate-limit";
import { describe, expect, it } from "vitest";
import {
  createCustomerCall,
  createCustomerTab,
  getCustomerFeed,
  getCustomerView,
  getTableStatus,
  joinTable,
  placeCustomerOrder,
  setCustomerCallStatus,
  setCustomerItemShares,
  CUSTOMER_ITEM_STARTED_MESSAGE,
  setCustomerItemStatus,
  setCustomerTabStatus,
} from "@/lib/api/customer";
import { enterTable, MAX_PREVIOUS_TABLES, type CustomerIdentity } from "@/lib/api/identity";
import type { ApiResult } from "@/lib/api/result";
import { parseCustomerIdentity } from "@/lib/api/schema";
import { LIMITS } from "@/lib/store/input";
import type { EngineOptions } from "@/lib/store/engine";
import { createMemoryRateLimiter, createMemoryStore } from "@/lib/store/memory";
import type { CustomerView } from "@/lib/views";
import type { Order, OrderItem, Tab, WaiterCall } from "@/types/domain";
import type { Menu, Store } from "@/types/store";

const NOW = Date.parse("2026-11-18T20:00:00.000Z");

const errorOf = (result: ApiResult) => (result.body as { error?: string }).error ?? "ok";

/** Mesa 3 aberta com o código 123456 e dois celulares: o casal e a amiga. */
const setup = async (options: EngineOptions = {}) => {
  const store: Store = createMemoryStore(options);
  const opened = await store.openSession("mesa-3", "123456", "waiter");
  if (!opened.ok) throw new Error(opened.error);

  const join = async () => {
    const result = await joinTable(store, null, "mesa-3", { code: "123456" }, NOW);
    return result.customer as CustomerIdentity;
  };
  const openTab = async (identity: CustomerIdentity, customerName: string, peopleCount = 1) => {
    const result = await createCustomerTab(store, identity, { customerName, peopleCount }, NOW);
    return { identity: result.customer as CustomerIdentity, tab: result.body as Tab };
  };

  const couple = await openTab(await join(), "Ana e Rui", 2);
  const friend = await openTab(await join(), "Lia");
  return { store, sessionId: opened.value.id, couple, friend, join, openTab };
};

const order = async (store: Store, identity: CustomerIdentity, tabId: string, menuItemId = "risoto") => {
  const result = await placeCustomerOrder(store, identity, { tabId, lines: [{ menuItemId, quantity: 1 }] });
  return (result.body as { items: OrderItem[] }).items[0];
};

describe("entrada na mesa", () => {
  it("diz se a mesa está aberta, sem mostrar o código", async () => {
    const { store } = await setup();
    const open = await getTableStatus(store, "mesa-3");
    expect(open.body).toMatchObject({ open: true, table: { id: "mesa-3" } });
    expect(JSON.stringify(open.body)).not.toContain("123456");
    expect((await getTableStatus(store, "mesa-1")).body).toMatchObject({ open: false });
    expect((await getTableStatus(store, "mesa-99")).body).toEqual({ table: null, open: false });
  });

  it("entra com o código certo e grava o cookie", async () => {
    const { store, sessionId } = await setup();
    const result = await joinTable(store, null, "mesa-3", { code: " 123456 " }, NOW);
    expect(result.status).toBe(200);
    expect(result.customer).toMatchObject({ sessionId, tabIds: [] });
    expect(result.customer?.exp).toBeGreaterThan(NOW);
  });

  // SEG-PED-02: 5 códigos errados de 5 endereços travavam a mesa, e o código certo recebia `locked`.
  it("erros de outros endereços nunca impedem o código certo de entrar", async () => {
    const { store } = await setup({ now: () => new Date(NOW) });
    const soft = createMemoryRateLimiter({ failures: 15, windowMs: 600_000 });
    const hard = createMemoryRateLimiter({ failures: 30, windowMs: 600_000 });
    const guardOf = (ip: string) =>
      addressGuardFor(guardFor(soft, `join:${ip}`, () => NOW), guardFor(hard, `join-hard:${ip}`, () => NOW));
    for (let ip = 1; ip <= 5; ip += 1) {
      const wrong = await joinTable(store, null, "mesa-3", { code: `00000${ip}` }, NOW, guardOf(`ip-${ip}`));
      expect(errorOf(wrong)).toBe("wrong_code");
    }
    // Nem uma onda maior trava a mesa.
    for (let attempt = 0; attempt < 50; attempt += 1) {
      await joinTable(store, null, "mesa-3", { code: "999999" }, NOW, guardOf(`onda-${attempt}`));
    }
    expect((await joinTable(store, null, "mesa-3", { code: "123456" }, NOW, guardOf("cliente"))).status).toBe(200);
  });

  it("conta os códigos errados de quem tenta; passou do limite, só o certo entra; no teto, nem confere", async () => {
    const { store } = await setup();
    const soft = createMemoryRateLimiter({ failures: 2, windowMs: 60_000 });
    const hard = createMemoryRateLimiter({ failures: 4, windowMs: 60_000 });
    const guardOf = (key: string) => addressGuardFor(guardFor(soft, key, () => NOW), guardFor(hard, `${key}-hard`, () => NOW));
    const guard = guardOf("join:x");
    const join = (code: string, tableId = "mesa-3") => joinTable(store, null, tableId, { code }, NOW, guard);
    // Código certo não conta como falha.
    expect(errorOf(await join("123456"))).toBe("ok");
    expect(errorOf(await join("000000"))).toBe("wrong_code");
    expect(errorOf(await join("000001"))).toBe("wrong_code");
    // Passou do limite: o erro responde `locked` (com o fim da janela do endereço), mas quem sabe o
    // código (outra pessoa na mesma rede) entra.
    expect((await join("000002")).body).toMatchObject({ error: "locked", retryAfter: 60 });
    expect(errorOf(await join("123456"))).toBe("ok");
    expect(errorOf(await join("000003"))).toBe("locked");
    // No teto, nem o código certo é conferido.
    expect(errorOf(await join("123456"))).toBe("locked");
    // Mesa fechada não conta (não é tentativa de código).
    const other = guardOf("join:y");
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect(errorOf(await joinTable(store, null, "mesa-1", { code: "123456" }, NOW, other))).toBe("session_closed");
    }
    expect(errorOf(await joinTable(store, null, "mesa-3", { code: "123456" }, NOW, other))).toBe("ok");
  });

  it("recusa código errado, mesa fechada e corpo inválido", async () => {
    const { store } = await setup();
    expect(await joinTable(store, null, "mesa-3", { code: "000000" }, NOW)).toMatchObject({ status: 401 });
    expect(errorOf(await joinTable(store, null, "mesa-1", { code: "123456" }, NOW))).toBe("session_closed");
    expect(errorOf(await joinTable(store, null, "mesa-3", { codigo: "123456" }, NOW))).toBe("invalid_input");
  });

  it("mantém as comandas ao entrar de novo na mesma mesa", async () => {
    const { store, couple } = await setup();
    const again = await joinTable(store, couple.identity, "mesa-3", { code: "123456" }, NOW);
    expect(again.customer?.tabIds).toEqual(couple.identity.tabIds);
  });

  describe("trocar de mesa", () => {
    /** O casal da mesa 3 entra também na mesa 4 (código 654321). */
    const moveToTable4 = async () => {
      const context = await setup();
      const { store, couple } = context;
      const table4 = await store.openSession("mesa-4", "654321", "waiter");
      if (!table4.ok) throw new Error(table4.error);
      const moved = (await joinTable(store, couple.identity, "mesa-4", { code: "654321" }, NOW)).customer as CustomerIdentity;
      return { ...context, table4: table4.value, moved };
    };

    it("ir a outra mesa e voltar, com o código, mantém a comanda", async () => {
      const { store, sessionId, couple, table4, moved, openTab } = await moveToTable4();
      expect(moved).toMatchObject({ sessionId: table4.id, tabIds: [] });
      // na mesa nova, a comanda antiga não é dela: não aparece nem aceita pedido por aqui
      const view = (await getCustomerView(store, moved)).body as CustomerView;
      expect(view.tabs).toEqual([]);
      expect(errorOf(await setCustomerTabStatus(store, moved, couple.tab.id, { to: "bill_requested" }))).toBe("forbidden");

      const atTable4 = await openTab(moved, "Ana e Rui");
      const back = (await joinTable(store, atTable4.identity, "mesa-3", { code: "123456" }, NOW)).customer as CustomerIdentity;
      expect(back).toMatchObject({ sessionId, tabIds: [couple.tab.id] });
      expect(back.previous).toEqual([{ sessionId: table4.id, tabIds: [atTable4.tab.id] }]);
      expect(parseCustomerIdentity(back, NOW)).toEqual(back);
    });

    it("voltar continua pedindo o código da mesa", async () => {
      const { store, moved } = await moveToTable4();
      const wrong = await joinTable(store, moved, "mesa-3", { code: "000000" }, NOW);
      expect(errorOf(wrong)).toBe("wrong_code");
      expect(wrong.customer).toBeUndefined();
    });

    it("quando a mesa nova fecha, o aparelho volta para a comanda da anterior", async () => {
      const { store, sessionId, couple, table4, moved } = await moveToTable4();
      await store.closeSession(table4.id, "waiter");
      const closed = await getCustomerView(store, moved);
      expect(closed.body).toEqual({ state: "closed" });
      expect(closed.customer).toEqual({ sessionId, tabIds: [couple.tab.id], exp: moved.exp });
    });

    it("guarda só as últimas mesas com comanda", () => {
      let identity: CustomerIdentity | null = null;
      for (let table = 1; table <= 6; table += 1) {
        identity = { ...enterTable(identity, `s${table}`), exp: NOW };
        // na mesa 5 ninguém abriu comanda: não há o que guardar
        if (table !== 5) identity.tabIds = [`t${table}`];
      }
      expect(identity?.previous?.map((entry) => entry.sessionId)).toEqual(["s4", "s3", "s2"]);
      expect(identity?.previous).toHaveLength(MAX_PREVIOUS_TABLES);
    });

    it("abrir a mesa de outro restaurante não apaga a comanda daqui", async () => {
      const { couple } = await setup();
      const elsewhere = createMemoryStore();
      const guest = await getCustomerView(elsewhere, couple.identity);
      expect(guest.body).toEqual({ state: "guest" });
      expect(guest.customer).toBeUndefined();
    });
  });
});

describe("comanda e visão do cliente", () => {
  it("exige ter entrado na mesa", async () => {
    const { store } = await setup();
    // A leitura responde 200 com o estado; só os comandos respondem 401.
    const guest = await getCustomerView(store, null);
    expect(guest).toMatchObject({ status: 200, body: { state: "guest" } });
    expect(errorOf(await createCustomerTab(store, null, { customerName: "Zé", peopleCount: 1 }, NOW))).toBe(
      "not_joined",
    );
  });

  it("guarda a comanda nova no cookie, sem perder as anteriores", async () => {
    const { couple, openTab } = await setup();
    const forGrandma = await openTab(couple.identity, "Vó");
    expect(forGrandma.identity.tabIds).toEqual([couple.tab.id, forGrandma.tab.id]);
  });

  it("reenviar a criação com o cookie de antes devolve a mesma comanda, uma vez só no cookie", async () => {
    const { store, sessionId, join } = await setup();
    const before = await join();
    const body = { customerName: "Zé", peopleCount: 1, requestId: "0123456789abcdef0123456789abcdef" };
    const first = await createCustomerTab(store, before, body, NOW);
    const again = await createCustomerTab(store, before, body, NOW);
    expect(again.body).toEqual(first.body);
    expect(again.customer?.tabIds).toEqual([(first.body as Tab).id]);
    const withCookie = await createCustomerTab(store, first.customer as CustomerIdentity, body, NOW);
    expect(withCookie.customer?.tabIds).toEqual([(first.body as Tab).id]);
    const snapshot = await store.getSessionSnapshot(sessionId);
    expect(snapshot.ok && snapshot.value.tabs.filter((tab) => tab.customerName === "Zé")).toHaveLength(1);
    expect(errorOf(await createCustomerTab(store, before, { ...body, requestId: "curto" }, NOW))).toBe("invalid_input");
  });

  it("mostra os nomes da mesa, mas só os próprios pedidos", async () => {
    const { store, couple, friend } = await setup();
    await order(store, couple.identity, couple.tab.id, "parmegiana");
    await order(store, friend.identity, friend.tab.id, "risoto");
    const view = (await getCustomerView(store, friend.identity)).body as CustomerView & {
      lastSeq: number;
      state: string;
    };
    expect(view.state).toBe("ready");
    expect(view.tabs.map((tab) => [tab.customerName, tab.mine])).toEqual([
      ["Ana e Rui", false],
      ["Lia", true],
    ]);
    expect(view.items.map((item) => item.menuItemId)).toEqual(["risoto"]);
    expect(view.restaurant.serviceFeePercent).toBe(10);
    expect(view.lastSeq).toBeGreaterThan(0);
  });

  it("apaga o cookie quando a mesa fecha", async () => {
    const { store, sessionId, couple, friend } = await setup();
    await store.setTabStatus(couple.tab.id, "paid", "waiter");
    await store.setTabStatus(friend.tab.id, "paid", "waiter");
    await store.closeSession(sessionId, "waiter");
    const result = await getCustomerView(store, couple.identity);
    expect(result).toMatchObject({ status: 200, body: { state: "closed" } });
    expect(result.customer).toBeNull();
  });

  it("pede para reler a visão quando a mesa fecha, sem mexer no cookie", async () => {
    const { store, sessionId, couple, friend } = await setup();
    await store.setTabStatus(couple.tab.id, "paid", "waiter");
    await store.setTabStatus(friend.tab.id, "paid", "waiter");
    await store.closeSession(sessionId, "waiter");
    const feed = await getCustomerFeed(store, couple.identity, 3);
    expect(feed).toMatchObject({ status: 200, body: { lastSeq: 3, changed: true } });
    expect(feed.customer).toBeUndefined();
  });
});

describe("pedidos e itens", () => {
  it("só pede na própria comanda", async () => {
    const { store, couple, friend } = await setup();
    const result = await placeCustomerOrder(store, friend.identity, {
      tabId: couple.tab.id,
      lines: [{ menuItemId: "chope", quantity: 1 }],
    });
    expect(errorOf(result)).toBe("forbidden");
  });

  it("valida a forma do pedido", async () => {
    const { store, couple } = await setup();
    const send = (body: unknown) => placeCustomerOrder(store, couple.identity, body);
    expect(errorOf(await send({ tabId: couple.tab.id }))).toBe("invalid_input");
    expect(errorOf(await send({ tabId: couple.tab.id, lines: [{ menuItemId: "chope" }] }))).toBe("invalid_input");
    expect(
      errorOf(await send({ tabId: couple.tab.id, lines: [{ menuItemId: "chope", quantity: 1, note: 5 }] })),
    ).toBe("invalid_input");
  });

  it("cancela o próprio item, mas não o dos outros", async () => {
    const { store, couple, friend } = await setup();
    const item = await order(store, couple.identity, couple.tab.id);
    expect(errorOf(await setCustomerItemStatus(store, friend.identity, item.id, { to: "canceled" }))).toBe(
      "forbidden",
    );
    expect((await setCustomerItemStatus(store, couple.identity, item.id, { to: "canceled" })).status).toBe(200);
  });

  it("se o preparo começou com a tela aberta, diz isso em vez de só recusar", async () => {
    const { store, couple } = await setup();
    const item = await order(store, couple.identity, couple.tab.id);
    await store.approveTab(couple.tab.id, "waiter");
    expect((await store.setItemStatus(item.id, "preparing", "kitchen")).ok).toBe(true);
    const cancel = await setCustomerItemStatus(store, couple.identity, item.id, { to: "canceled" });
    expect(cancel).toMatchObject({ status: 403, body: { error: "forbidden", message: CUSTOMER_ITEM_STARTED_MESSAGE } });
  });

  it("não cancela nem redivide o item depois de pago, com mensagem clara", async () => {
    const { store, couple } = await setup();
    const item = await order(store, couple.identity, couple.tab.id);
    expect((await store.setTabStatus(couple.tab.id, "paid", "waiter")).ok).toBe(true);
    const cancel = await setCustomerItemStatus(store, couple.identity, item.id, { to: "canceled" });
    expect(cancel).toMatchObject({ status: 409, body: { error: "cancel_paid", message: expect.stringContaining("garçom") } });
    const shares = [{ tabId: couple.tab.id, parts: 2 }];
    const split = await setCustomerItemShares(store, couple.identity, item.id, { shares });
    expect(split).toMatchObject({ status: 409, body: { error: "split_paid", message: expect.stringContaining("já foi paga") } });
  });

  it("não deixa o cliente avançar o preparo", async () => {
    const { store, couple } = await setup();
    const item = await order(store, couple.identity, couple.tab.id);
    expect(errorOf(await setCustomerItemStatus(store, couple.identity, item.id, { to: "sent" }))).toBe("forbidden");
  });

  it("divide o próprio item com a amiga, que passa a ver a parte dela", async () => {
    const { store, couple, friend } = await setup();
    const item = await order(store, couple.identity, couple.tab.id, "burrata");
    const shares = [
      { tabId: couple.tab.id, parts: 2 },
      { tabId: friend.tab.id, parts: 1 },
    ];
    expect(errorOf(await setCustomerItemShares(store, friend.identity, item.id, { shares }))).toBe("forbidden");
    expect((await setCustomerItemShares(store, couple.identity, item.id, { shares })).status).toBe(200);
    const view = (await getCustomerView(store, friend.identity)).body as CustomerView;
    expect(view.items.map((entry) => entry.id)).toEqual([item.id]);
  });

  it("pede a conta só da própria comanda", async () => {
    const { store, couple, friend } = await setup();
    expect(errorOf(await setCustomerTabStatus(store, friend.identity, couple.tab.id, { to: "bill_requested" }))).toBe(
      "forbidden",
    );
    expect((await setCustomerTabStatus(store, couple.identity, couple.tab.id, { to: "bill_requested" })).status).toBe(
      200,
    );
  });
});

describe("limite de comandas", () => {
  it("recusa comanda nova pelo celular quando a mesa chegou ao limite", async () => {
    const { store, join, openTab } = await setup();
    // O casal e a amiga já abriram 2 comandas; cada celular novo abre uma.
    for (let index = 2; index < LIMITS.openTabsPerSession; index += 1) await openTab(await join(), `Pessoa ${index}`);
    const refused = await createCustomerTab(store, await join(), { customerName: "Mais um", peopleCount: 1 }, NOW);
    expect(refused.status).toBe(409);
    expect(refused.body).toMatchObject({ error: "too_many_tabs", message: expect.stringContaining("Chame o garçom") });
    expect(refused.customer).toBeUndefined();
  });

  it("limita as comandas abertas de um mesmo celular, sem barrar os outros", async () => {
    const { store, couple, join, openTab } = await setup();
    let identity = couple.identity;
    for (let index = 1; index < LIMITS.openTabsPerDevice; index += 1) {
      identity = (await openTab(identity, `Pessoa ${index}`)).identity;
    }
    const refused = await createCustomerTab(store, identity, { customerName: "Mais um", peopleCount: 1 }, NOW);
    expect(refused.status).toBe(409);
    expect(refused.body).toMatchObject({ error: "too_many_device_tabs", message: expect.stringContaining("chame o garçom") });
    expect(refused.customer).toBeUndefined();
    // Outro celular na mesma mesa abre normalmente.
    expect((await openTab(await join(), "Outra pessoa")).tab.customerName).toBe("Outra pessoa");
    // Comanda paga deixa de contar.
    expect((await store.setTabStatus(couple.tab.id, "paid", "waiter")).ok).toBe(true);
    expect((await createCustomerTab(store, identity, { customerName: "Mais um", peopleCount: 1 }, NOW)).status).toBe(200);
  });
});

describe("chamados e feed", () => {
  it("chama o garçom pela própria comanda e desiste do chamado", async () => {
    const { store, couple, friend } = await setup();
    const created = await createCustomerCall(store, couple.identity, { tabId: couple.tab.id, reason: "question" });
    const call = created.body as WaiterCall;
    expect(call.status).toBe("open");
    expect(errorOf(await createCustomerCall(store, friend.identity, { tabId: couple.tab.id, reason: "bill" }))).toBe(
      "forbidden",
    );
    expect(errorOf(await setCustomerCallStatus(store, friend.identity, call.id, { to: "resolved" }))).toBe(
      "forbidden",
    );
    expect((await setCustomerCallStatus(store, couple.identity, call.id, { to: "resolved" })).status).toBe(200);
  });

  it("recusa chamado repetido com status e mensagem claros", async () => {
    const { store, couple } = await setup();
    expect((await createCustomerCall(store, couple.identity, { tabId: couple.tab.id, reason: "question" })).status).toBe(200);
    const again = await createCustomerCall(store, couple.identity, { tabId: couple.tab.id, reason: "bill" });
    expect(again.status).toBe(429);
    expect(again.body).toMatchObject({ error: "call_too_soon", message: expect.stringContaining("Espere") });
  });

  it("encerrar o próprio chamado não libera chamar de novo sem parar", async () => {
    let time = NOW;
    const { store, couple } = await setup({ now: () => new Date(time) });
    const callAndCancel = async () => {
      const created = await createCustomerCall(store, couple.identity, { tabId: couple.tab.id, reason: "question" });
      expect(created.status).toBe(200);
      const call = created.body as WaiterCall;
      expect((await setCustomerCallStatus(store, couple.identity, call.id, { to: "resolved" })).status).toBe(200);
      time += LIMITS.callIntervalSeconds * 1000;
    };
    for (let index = 0; index < LIMITS.callsPerTabWindow; index += 1) await callAndCancel();
    const blocked = await createCustomerCall(store, couple.identity, { tabId: couple.tab.id, reason: "bill" });
    expect(blocked.status).toBe(429);
    expect(blocked.body).toMatchObject({ error: "too_many_recent_calls", message: expect.stringContaining("Espere") });
    time = NOW + LIMITS.callWindowMinutes * 60_000;
    expect((await createCustomerCall(store, couple.identity, { tabId: couple.tab.id, reason: "bill" })).status).toBe(200);
  });

  it("avisa quando algo mudou na mesa", async () => {
    const { store, couple } = await setup();
    const first = (await getCustomerFeed(store, couple.identity, 0)).body as { lastSeq: number; changed: boolean };
    expect(first.changed).toBe(true);
    const idle = (await getCustomerFeed(store, couple.identity, first.lastSeq)).body as { changed: boolean };
    expect(idle.changed).toBe(false);
    await order(store, couple.identity, couple.tab.id);
    const after = (await getCustomerFeed(store, couple.identity, first.lastSeq)).body as { changed: boolean };
    expect(after.changed).toBe(true);
  });

  it("não perde um pedido gravado enquanto a tela era lida", async () => {
    const { store, couple } = await setup();
    // Grava o pedido logo depois da leitura da mesa, antes do resto da resposta.
    let written = false;
    const racing: Store = {
      ...store,
      async getSessionSnapshot(sessionId) {
        const snapshot = await store.getSessionSnapshot(sessionId);
        if (!written) {
          written = true;
          await order(store, couple.identity, couple.tab.id);
        }
        return snapshot;
      },
    };
    const view = (await getCustomerView(racing, couple.identity)).body as CustomerView & { lastSeq: number };
    expect(view.items).toEqual([]);
    const feed = (await getCustomerFeed(store, couple.identity, view.lastSeq)).body as { changed: boolean };
    expect(feed.changed).toBe(true);
  });

  it("manda o cardápio na primeira leitura e depois só quando ele muda", async () => {
    const { store, couple } = await setup();
    const read = async (menuAfter?: number) =>
      (await getCustomerView(store, couple.identity, Date.now(), menuAfter)).body as { lastSeq: number; menu?: Menu };
    const first = await read();
    expect(first.menu).toEqual(await store.getMenu());

    await order(store, couple.identity, couple.tab.id);
    const second = await read(first.lastSeq);
    expect(second.lastSeq).toBeGreaterThan(first.lastSeq);
    expect(second.menu).toBeUndefined();

    await store.setItemAvailability("chope", false, "kitchen");
    const third = await read(second.lastSeq);
    expect(third.menu?.items.find((item) => item.id === "chope")?.available).toBe(false);
    expect((await read(third.lastSeq)).menu).toBeUndefined();
    // eventos reiniciados (restauração do banco): na dúvida, manda
    expect((await read(third.lastSeq + 1000)).menu).toBeDefined();
  });

  it("acorda quando um item do cardápio esgota", async () => {
    const { store, couple } = await setup();
    const { lastSeq } = (await getCustomerFeed(store, couple.identity, 0)).body as { lastSeq: number };
    await store.setItemAvailability("tiramisu", false, "kitchen");
    const feed = (await getCustomerFeed(store, couple.identity, lastSeq)).body as { changed: boolean };
    expect(feed.changed).toBe(true);
  });

  it("sem novidade, não carrega a mesa nem os eventos", async () => {
    const { store, couple } = await setup();
    const { lastSeq } = await store.getFeed(0);
    const refuse = () => {
      throw new Error("a consulta periódica não deveria ler isto");
    };
    const light: Store = { ...store, getSessionSnapshot: refuse, getEvents: refuse };
    expect((await getCustomerFeed(light, couple.identity, lastSeq)).body).toEqual({ lastSeq, changed: false });
  });

  it("não acorda com mudanças de outra mesa", async () => {
    const { store, couple } = await setup();
    const { lastSeq } = (await getCustomerFeed(store, couple.identity, 0)).body as { lastSeq: number };
    await store.openSession("mesa-5", "432165", "waiter");
    const feed = (await getCustomerFeed(store, couple.identity, lastSeq)).body as { changed: boolean };
    expect(feed.changed).toBe(false);
  });
});

describe("pedido reenviado", () => {
  const requestId = "0123456789abcdef0123456789abcdef";

  it("com o mesmo id responde 200 com o mesmo pedido, mesmo no limite de pedidos da janela", async () => {
    const { store, sessionId, couple } = await setup();
    const send = (id?: string) =>
      placeCustomerOrder(store, couple.identity, {
        tabId: couple.tab.id,
        lines: [{ menuItemId: "chope", quantity: 1 }],
        ...(id && { requestId: id }),
      });
    const first = await send(requestId);
    expect(first.status).toBe(200);
    for (let index = 1; index < LIMITS.ordersPerTabWindow; index += 1) expect((await send()).status).toBe(200);
    expect(errorOf(await send())).toBe("too_many_recent_orders");
    const again = await send(requestId);
    expect(again.status).toBe(200);
    expect((again.body as { order: Order }).order).toEqual((first.body as { order: Order }).order);
    const snapshot = await store.getSessionSnapshot(sessionId);
    expect(snapshot.ok && snapshot.value.orders).toHaveLength(LIMITS.ordersPerTabWindow);
  });

  it("recusa um id fora do formato", async () => {
    const { store, couple } = await setup();
    const body = { tabId: couple.tab.id, lines: [{ menuItemId: "chope", quantity: 1 }] };
    for (const wrong of ["", "curto", "x".repeat(32), "0".repeat(500), 7]) {
      expect(errorOf(await placeCustomerOrder(store, couple.identity, { ...body, requestId: wrong }))).toBe("invalid_input");
    }
  });
});
