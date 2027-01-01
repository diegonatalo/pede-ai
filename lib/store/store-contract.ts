import { describe, expect, it } from "vitest";
import { MAX_PARTS } from "@/lib/billing";
import { SESSIONS_PER_BATCH, type EngineOptions } from "@/lib/store/engine";
import { kitchenQueue } from "@/lib/selectors";
import { LIMITS } from "@/lib/store/input";
import type { Result, Store } from "@/types/store";

/**
 * Contrato do store: o mesmo conjunto de testes roda contra cada repositório
 * (memória sempre; Postgres quando há banco de teste). Cada teste espera um banco vazio.
 */
export const describeStoreContract = (makeStore: (options: EngineOptions) => Store) => {
  const unwrap = <T>(result: Result<T>): T => {
    if (!result.ok) throw new Error(`esperava ok, veio ${result.error}`);
    return result.value;
  };

  const errorOf = <T>(result: Result<T>) => (result.ok ? "ok" : result.error);

  /** Store com relógio controlado, ids previsíveis e, se pedido, PINs da equipe em sequência. */
  const setup = (pins: string[] = []) => {
    let time = new Date("2026-11-18T20:00:00.000Z").getTime();
    let counter = 0;
    let pinIndex = 0;
    const store = makeStore({
      now: () => new Date(time),
      newId: () => `id-${++counter}`,
      ...(pins.length > 0 && { newPin: () => pins[Math.min(pinIndex++, pins.length - 1)] }),
    });
    const advance = (minutes: number) => {
      time += minutes * 60_000;
    };
    return { store, advance };
  };

  /** Mesa 3 aberta pelo garçom, com a comanda de um casal e a de uma amiga. */
  const openTable = async () => {
    const context = setup();
    const { store } = context;
    const session = unwrap(await store.openSession("mesa-3", "123456", "waiter"));
    const couple = unwrap(
      await store.createTab({ sessionId: session.id, customerName: "Ana e Rui", peopleCount: 2 }, "customer"),
    );
    const friend = unwrap(
      await store.createTab({ sessionId: session.id, customerName: "Lia", peopleCount: 1 }, "customer"),
    );
    return { ...context, session, couple, friend };
  };

  describe("cardápio e configuração", () => {
    it("começa com os dados de demonstração", async () => {
      const { store } = setup();
      const menu = await store.getMenu();
      expect(menu.items.length).toBeGreaterThan(0);
      expect((await store.listTables()).length).toBe(8);
      expect((await store.getRestaurant()).requireFirstOrderApproval).toBe(true);
    });

    it("devolve cópias: mexer no resultado não muda o store", async () => {
      const { store } = setup();
      const menu = await store.getMenu();
      menu.items[0].priceCents = 1;
      expect((await store.getMenu()).items[0].priceCents).not.toBe(1);
    });

    it("deixa só a cozinha e o gerente esgotarem um item", async () => {
      const { store } = setup();
      expect(errorOf(await store.setItemAvailability("tiramisu", false, "customer"))).toBe("forbidden");
      expect(unwrap(await store.setItemAvailability("tiramisu", false, "kitchen")).available).toBe(false);
      expect(errorOf(await store.setItemAvailability("nao-existe", false, "kitchen"))).toBe("not_found");
    });

    it("deixa só o gerente editar o cardápio, que continua igual ao ler de novo", async () => {
      const { store } = setup();
      expect(errorOf(await store.editMenu({ type: "save_category", name: "Petiscos" }, "waiter"))).toBe("forbidden");
      unwrap(await store.editMenu({ type: "save_category", name: "Petiscos" }, "manager"));
      const before = await store.getMenu();
      const petiscos = before.categories.at(-1);
      expect(petiscos?.name).toBe("Petiscos");
      const id = petiscos?.id as string;

      unwrap(
        await store.editMenu(
          { type: "save_item", categoryId: id, name: "Batata frita", description: "Porção", priceCents: 2800, station: "kitchen" },
          "manager",
        ),
      );
      unwrap(await store.editMenu({ type: "move_category", id, direction: "up" }, "manager"));
      unwrap(await store.editMenu({ type: "save_item", id: "chope", categoryId: id, name: "Chope", description: "", priceCents: 1300, station: "bar" }, "manager"));
      unwrap(await store.editMenu({ type: "move_item", id: "chope", direction: "up" }, "manager"));
      unwrap(await store.editMenu({ type: "delete_item", id: "tiramisu" }, "manager"));

      const after = await store.getMenu();
      const order = after.categories.map((category) => category.name);
      expect(order.at(-2)).toBe("Petiscos");
      expect(after.categories.map((category) => category.position)).toEqual(after.categories.map((_, index) => index));
      expect(after.items.filter((item) => item.categoryId === id).map((item) => item.name)).toEqual(["Chope", "Batata frita"]);
      expect(after.items.find((item) => item.id === "chope")?.priceCents).toBe(1300);
      expect(after.items.some((item) => item.id === "tiramisu")).toBe(false);
      expect(errorOf(await store.editMenu({ type: "delete_category", id }, "manager"))).toBe("category_not_empty");
      expect((await store.getEvents(0)).events.filter((event) => event.type === "menu_updated")).toHaveLength(6);
      const { lastSeq } = await store.getEvents(0);
      expect([await store.hasMenuChanged(0), await store.hasMenuChanged(lastSeq - 1), await store.hasMenuChanged(lastSeq)]).toEqual([true, true, false]);
    });

    it("deixa só o gerente editar mesas e mapa, guardando a mesa arquivada para o histórico", async () => {
      const { store } = setup();
      expect(errorOf(await store.editFloor({ type: "save_table", label: "Varanda" }, "waiter"))).toBe("forbidden");
      const created = unwrap(await store.editFloor({ type: "save_table", label: "Varanda" }, "manager"));
      const varanda = created.tables.at(-1);
      expect(varanda?.label).toBe("Varanda");
      unwrap(await store.editFloor({ type: "move_table", id: varanda?.id as string, direction: "up" }, "manager"));
      unwrap(await store.editFloor({ type: "save_table", id: "mesa-2", label: "Mesa 20" }, "manager"));
      expect((await store.listTables()).map((table) => table.label).slice(-3)).toEqual(["Mesa 7", "Varanda", "Mesa 8"]);
      expect((await store.listMapSpots()).find((spot) => spot.tableId === "mesa-2")?.label).toBe("20");

      // Mesa aberta não sai do salão; fechada, sai, mas a sessão antiga continua no histórico.
      const session = unwrap(await store.openSession("mesa-3", "123456", "waiter"));
      expect(errorOf(await store.editFloor({ type: "archive_table", id: "mesa-3" }, "manager"))).toBe("table_in_use");
      unwrap(await store.closeSession(session.id, "waiter"));
      unwrap(await store.editFloor({ type: "archive_table", id: "mesa-3" }, "manager"));
      expect((await store.listTables()).some((table) => table.id === "mesa-3")).toBe(false);
      expect((await store.listMapSpots()).some((spot) => spot.tableId === "mesa-3")).toBe(false);
      expect(errorOf(await store.openSession("mesa-3", "123456", "waiter"))).toBe("not_found");
      const history = unwrap(await store.listSessionsSince("2000-01-01T00:00:00.000Z", "manager"));
      expect(history.find((entry) => entry.session.id === session.id)?.table.label).toBe("Mesa 3");

      // O mapa é trocado de uma vez; sem pontos, o mapa some.
      const map = unwrap(
        await store.editFloor(
          { type: "save_map", spots: [{ kind: "table", tableId: "mesa-1", x: 0, y: 0, w: 10, h: 10 }, { kind: "cashier", x: 0, y: 90, w: 20, h: 10 }] },
          "manager",
        ),
      );
      expect(map.mapSpots.map((spot) => [spot.kind, spot.label])).toEqual([["table", "1"], ["cashier", "Caixa"]]);
      expect((await store.listMapSpots()).map((spot) => spot.label)).toEqual(["1", "Caixa"]);
      unwrap(await store.editFloor({ type: "save_map", spots: [] }, "manager"));
      expect(await store.listMapSpots()).toEqual([]);
      expect((await store.getEvents(0)).events.filter((event) => event.type === "floor_updated")).toHaveLength(6);
    });

    describe("edições ao mesmo tempo", () => {
      it("dois itens, ou duas mesas, criados juntos ficam os dois", async () => {
        const { store } = setup();
        const category = (await store.getMenu()).categories[0].id;
        const saveItem = (name: string) =>
          store.editMenu({ type: "save_item", categoryId: category, name, description: "", priceCents: 1000, station: "kitchen" }, "manager");
        for (const result of await Promise.all([saveItem("Pastel"), saveItem("Coxinha")])) unwrap(result);
        expect((await store.getMenu()).items.map((item) => item.name)).toEqual(expect.arrayContaining(["Pastel", "Coxinha"]));

        const saveTable = (label: string) => store.editFloor({ type: "save_table", label }, "manager");
        for (const result of await Promise.all([saveTable("Varanda"), saveTable("Jardim")])) unwrap(result);
        expect((await store.listTables()).map((table) => table.label)).toEqual(expect.arrayContaining(["Varanda", "Jardim"]));
      });

      it("a cozinha marca que esgotou enquanto o gerente edita: ficam as duas mudanças", async () => {
        const { store } = setup();
        const [soldOut, edited] = await Promise.all([
          store.setItemAvailability("tiramisu", false, "kitchen"),
          store.editMenu({ type: "save_item", id: "chope", categoryId: "bebidas", name: "Chope", description: "", priceCents: 1300, station: "bar" }, "manager"),
        ]);
        unwrap(soldOut);
        unwrap(edited);
        const { items } = await store.getMenu();
        expect(items.find((item) => item.id === "tiramisu")?.available).toBe(false);
        expect(items.find((item) => item.id === "chope")?.priceCents).toBe(1300);
      });

      it("a mesa não fica arquivada e aberta: só uma das duas ações passa", async () => {
        const { store } = setup();
        const [opened, archived] = await Promise.all([
          store.openSession("mesa-5", "432165", "waiter"),
          store.editFloor({ type: "archive_table", id: "mesa-5" }, "manager"),
        ]);
        expect([opened.ok, archived.ok].filter(Boolean)).toHaveLength(1);
        if (!opened.ok) expect(opened.error).toBe("not_found");
        if (!archived.ok) expect(archived.error).toBe("table_in_use");
        expect((await store.listTables()).some((table) => table.id === "mesa-5")).toBe(opened.ok);
      });
    });

    it("deixa só o gerente mudar taxa e couvert, dentro dos limites", async () => {
      const { store } = setup();
      expect(errorOf(await store.updateRestaurant({ serviceFeePercent: 12 }, "waiter"))).toBe("forbidden");
      expect(errorOf(await store.updateRestaurant({ serviceFeePercent: 12.5 }, "manager"))).toBe("invalid_input");
      expect(errorOf(await store.updateRestaurant({ couvertCents: -1 }, "manager"))).toBe("invalid_input");
      expect(errorOf(await store.updateRestaurant({ name: " x " }, "manager"))).toBe("invalid_input");
      expect(unwrap(await store.updateRestaurant({ name: "  Cantina   Nova " }, "manager")).name).toBe("Cantina Nova");
      const updated = unwrap(await store.updateRestaurant({ couvertCents: 1500 }, "manager"));
      expect(updated).toMatchObject({ serviceFeePercent: 10, couvertCents: 1500 });
    });
  });

  it("ajustes diferentes mudados ao mesmo tempo ficam os dois, e sem mudança não registra evento", async () => {
    const { store } = setup();
    const results = await Promise.all([
      store.updateRestaurant({ serviceFeePercent: 13 }, "manager"),
      store.updateRestaurant({ couvertCents: 900 }, "manager"),
      store.updateRestaurant({ requireFirstOrderApproval: false }, "manager"),
    ]);
    expect(results.every((result) => result.ok)).toBe(true);
    const saved = await store.getRestaurant();
    expect(saved).toMatchObject({ serviceFeePercent: 13, couvertCents: 900, requireFirstOrderApproval: false });
    const { lastSeq } = await store.getEvents(0);
    expect(unwrap(await store.updateRestaurant({}, "manager"))).toEqual(saved);
    expect((await store.getEvents(0)).lastSeq).toBe(lastSeq);
  });

  describe("sessão da mesa", () => {
    it("é aberta só pela equipe, com código de 6 dígitos, uma por mesa", async () => {
      const { store } = setup();
      expect(errorOf(await store.openSession("mesa-1", "123456", "customer"))).toBe("forbidden");
      expect(errorOf(await store.openSession("mesa-1", "12", "waiter"))).toBe("invalid_input");
      expect(errorOf(await store.openSession("mesa-99", "123456", "waiter"))).toBe("not_found");
      unwrap(await store.openSession("mesa-1", "123456", "waiter"));
      expect(errorOf(await store.openSession("mesa-1", "567890", "waiter"))).toBe("already_open");
      expect((await store.getOpenSessionByTable("mesa-1"))?.tableId).toBe("mesa-1");
      expect(await store.getOpenSessionByTable("mesa-2")).toBeNull();
    });

    it("mostra o código só para a equipe", async () => {
      const { store, session } = await openTable();
      expect(errorOf(await store.getJoinCode(session.id, "customer"))).toBe("forbidden");
      expect(unwrap(await store.getJoinCode(session.id, "waiter"))).toBe("123456");
    });

    it("lista os códigos das mesas abertas numa leitura só, só para a equipe", async () => {
      const { store, session } = await openTable();
      const other = unwrap(await store.openSession("mesa-1", "567890", "waiter"));
      expect(errorOf(await store.listJoinCodes("customer"))).toBe("forbidden");
      expect(unwrap(await store.listJoinCodes("waiter"))).toEqual({ [session.id]: "123456", [other.id]: "567890" });
      // Mesa fechada sai da lista.
      unwrap(await store.closeSession(other.id, "waiter"));
      expect(unwrap(await store.listJoinCodes("manager"))).toEqual({ [session.id]: "123456" });
    });

    // SEG-PED-02: a mesa travava com 5 erros de qualquer lugar e recusava até o código certo.
    it("erros não travam a mesa: o código certo sempre entra", async () => {
      const { store, session } = await openTable();
      for (let attempt = 1; attempt <= 20; attempt += 1) {
        expect(errorOf(await store.verifyJoinCode(session.id, "000000"))).toBe("wrong_code");
      }
      expect(unwrap(await store.verifyJoinCode(session.id, "123456"))).toBe(true);
    });

    it("só fecha com todas as comandas pagas ou canceladas, e depois recusa tudo", async () => {
      const { store, session, couple, friend } = await openTable();
      expect(errorOf(await store.closeSession(session.id, "waiter"))).toBe("cannot_close");
      unwrap(await store.setTabStatus(couple.id, "paid", "waiter"));
      unwrap(await store.cancelTab(friend.id, undefined, "waiter"));
      expect(errorOf(await store.closeSession(session.id, "customer"))).toBe("forbidden");
      expect(unwrap(await store.closeSession(session.id, "waiter")).status).toBe("closed");

      expect(errorOf(await store.verifyJoinCode(session.id, "123456"))).toBe("session_closed");
      expect(
        errorOf(await store.createTab({ sessionId: session.id, customerName: "Zé", peopleCount: 1 }, "customer")),
      ).toBe("session_closed");
      expect(await store.listOpenSessions()).toEqual([]);
      // A mesa pode ser aberta de novo.
      unwrap(await store.openSession("mesa-3", "999999", "waiter"));
    });

    it("com item não entregue, só fecha com a confirmação", async () => {
      const { store, session, couple, friend } = await openTable();
      // a amiga paga um pedido que o garçom ainda não confirmou; o casal, um que está no preparo
      unwrap(await store.placeOrder({ tabId: friend.id, lines: [{ menuItemId: "chope", quantity: 1 }] }, "customer"));
      const { items } = unwrap(await store.placeOrder({ tabId: couple.id, lines: [{ menuItemId: "risoto", quantity: 1 }] }, "waiter"));
      unwrap(await store.setItemStatus(items[0].id, "preparing", "kitchen"));
      // a confirmação não passa por cima da conta em aberto
      expect(errorOf(await store.closeSession(session.id, "waiter", true))).toBe("cannot_close");
      for (const { id } of [couple, friend]) unwrap(await store.setTabStatus(id, "paid", "waiter"));

      expect(errorOf(await store.closeSession(session.id, "waiter"))).toBe("items_undelivered");
      expect(errorOf(await store.closeSession(session.id, "manager", false))).toBe("items_undelivered");
      expect(unwrap(await store.getSessionSnapshot(session.id)).session.status).toBe("open");
      expect(errorOf(await store.closeSession(session.id, "customer", true))).toBe("forbidden");
      expect(unwrap(await store.closeSession(session.id, "waiter", true)).status).toBe("closed");
    });
  });

  describe("comandas", () => {
    it("valida nome e número de pessoas", async () => {
      const { store, session } = await openTable();
      const create = (customerName: string, peopleCount: number) =>
        store.createTab({ sessionId: session.id, customerName, peopleCount }, "customer");
      expect(errorOf(await create("   ", 1))).toBe("invalid_input");
      expect(errorOf(await create("a".repeat(41), 1))).toBe("invalid_input");
      expect(errorOf(await create("Bia", 0))).toBe("invalid_input");
      expect(unwrap(await create("  Bia  ", 1)).customerName).toBe("Bia");
    });

    it("nasce sem confirmação quando o cliente abre, e confirmada quando a equipe abre", async () => {
      const { store, session, couple } = await openTable();
      expect(couple.approved).toBe(false);
      const forGrandma = unwrap(
        await store.createTab({ sessionId: session.id, customerName: "Vó", peopleCount: 1 }, "waiter"),
      );
      expect(forGrandma.approved).toBe(true);
    });

    describe("comanda reenviada pelo celular", () => {
      const requestId = "0123456789abcdef0123456789abcdef";
      const tabsNamed = async (store: Store, sessionId: string, name: string) =>
        unwrap(await store.getSessionSnapshot(sessionId)).tabs.filter((tab) => tab.customerName === name);

      it("devolve a mesma comanda, também com dois envios ao mesmo tempo, sem registrar outro evento", async () => {
        const { store, session } = await openTable();
        const input = { sessionId: session.id, customerName: "Bia", peopleCount: 2, requestId };
        const [first, twin] = await Promise.all([store.createTab(input, "customer"), store.createTab(input, "customer")]);
        const created = unwrap(first);
        expect(unwrap(twin)).toEqual(created);
        const { lastSeq } = await store.getEvents(0);
        expect(unwrap(await store.createTab(input, "customer"))).toEqual(created);
        expect((await store.getEvents(0)).lastSeq).toBe(lastSeq);
        expect(await tabsNamed(store, session.id, "Bia")).toHaveLength(1);
        // o id não é o que o celular mandou: ninguém escolhe o id de uma comanda
        expect(created.id).not.toContain(requestId);
      });

      it("fica com o nome e as pessoas do último envio, até ter pedido", async () => {
        const { store, session } = await openTable();
        const send = async (customerName: string, peopleCount: number) =>
          unwrap(await store.createTab({ sessionId: session.id, customerName, peopleCount, requestId }, "customer"));
        const first = await send("Bia", 1);
        const fixed = await send("Bia e Leo", 2);
        expect(fixed).toEqual({ ...first, customerName: "Bia e Leo", peopleCount: 2 });
        unwrap(await store.placeOrder({ tabId: first.id, lines: [{ menuItemId: "chope", quantity: 1 }] }, "customer"));
        expect(await send("Outro nome", 5)).toEqual(fixed);
        expect(unwrap(await store.getSessionSnapshot(session.id)).tabs).toHaveLength(3);
      });

      it("o mesmo id em outra mesa, ou ids diferentes, são comandas diferentes", async () => {
        const { store, session } = await openTable();
        const other = unwrap(await store.openSession("mesa-5", "654321", "waiter"));
        const create = async (sessionId: string, id: string) =>
          unwrap(await store.createTab({ sessionId, customerName: "Bia", peopleCount: 1, requestId: id }, "customer")).id;
        const ids = [await create(session.id, requestId), await create(other.id, requestId), await create(session.id, "f".repeat(32))];
        expect(new Set(ids).size).toBe(3);
      });
    });
  });

  describe("pedidos", () => {
    it("guarda nome e preço do momento e espera a confirmação no primeiro pedido", async () => {
      const { store, couple } = await openTable();
      const { order, items } = unwrap(
        await store.placeOrder(
          { tabId: couple.id, lines: [{ menuItemId: "carbonara", quantity: 2, note: " sem pimenta " }] },
          "customer",
        ),
      );
      expect(order.tabId).toBe(couple.id);
      expect(items[0]).toMatchObject({
        nameSnapshot: "Espaguete à carbonara",
        unitPriceCents: 5900,
        quantity: 2,
        note: "sem pimenta",
        station: "kitchen",
        status: "awaiting_approval",
        shares: [{ tabId: couple.id, parts: 1 }],
      });
    });

    it("libera os itens ao confirmar a comanda, e os próximos pedidos vão direto", async () => {
      const { store, session, couple } = await openTable();
      unwrap(await store.placeOrder({ tabId: couple.id, lines: [{ menuItemId: "chope", quantity: 2 }] }, "customer"));
      expect(errorOf(await store.approveTab(couple.id, "kitchen"))).toBe("forbidden");
      unwrap(await store.approveTab(couple.id, "waiter"));

      const snapshot = unwrap(await store.getSessionSnapshot(session.id));
      expect(snapshot.items.map((item) => item.status)).toEqual(["sent"]);

      const next = unwrap(
        await store.placeOrder({ tabId: couple.id, lines: [{ menuItemId: "agua", quantity: 1 }] }, "customer"),
      );
      expect(next.items[0]).toMatchObject({ status: "sent", station: "bar" });
    });

    it("manda direto quando a regra de confirmação está desligada", async () => {
      const { store } = setup();
      unwrap(await store.updateRestaurant({ requireFirstOrderApproval: false }, "manager"));
      const session = unwrap(await store.openSession("mesa-1", "123456", "waiter"));
      const tab = unwrap(
        await store.createTab({ sessionId: session.id, customerName: "Ana", peopleCount: 1 }, "customer"),
      );
      const { items } = unwrap(
        await store.placeOrder({ tabId: tab.id, lines: [{ menuItemId: "cafe", quantity: 1 }] }, "customer"),
      );
      expect(items[0].status).toBe("sent");
    });

    it("recusa item esgotado, inexistente, quantidade inválida, pedido vazio e comanda fechada", async () => {
      const { store, couple } = await openTable();
      const order = (lines: { menuItemId: string; quantity: number; note?: string }[]) =>
        store.placeOrder({ tabId: couple.id, lines }, "customer");
      unwrap(await store.setItemAvailability("burrata", false, "kitchen"));
      expect(errorOf(await order([{ menuItemId: "burrata", quantity: 1 }]))).toBe("item_unavailable");
      expect(errorOf(await order([{ menuItemId: "pizza", quantity: 1 }]))).toBe("not_found");
      expect(errorOf(await order([{ menuItemId: "chope", quantity: 0 }]))).toBe("invalid_input");
      expect(errorOf(await order([{ menuItemId: "chope", quantity: 21 }]))).toBe("invalid_input");
      expect(errorOf(await order([{ menuItemId: "chope", quantity: 1, note: "a".repeat(141) }]))).toBe(
        "invalid_input",
      );
      expect(errorOf(await order([]))).toBe("invalid_input");
      expect(errorOf(await store.placeOrder({ tabId: couple.id, lines: [] }, "kitchen"))).toBe("forbidden");

      unwrap(await store.setTabStatus(couple.id, "bill_requested", "customer"));
      expect(errorOf(await order([{ menuItemId: "chope", quantity: 1 }]))).toBe("tab_closed");
    });

    // SEG-PED-07: sem limite, quem está na mesa enchia a fila da cozinha de pedidos.
    it("limita os pedidos do cliente por comanda numa janela; a equipe continua lançando", async () => {
      const { store, couple, friend, advance } = await openTable();
      const order = (tabId: string, actor: "customer" | "waiter" = "customer") =>
        store.placeOrder({ tabId, lines: [{ menuItemId: "agua", quantity: 1 }] }, actor);
      for (let index = 0; index < LIMITS.ordersPerTabWindow; index += 1) unwrap(await order(couple.id));
      expect(errorOf(await order(couple.id))).toBe("too_many_recent_orders");
      // Outra comanda e a equipe não são afetadas.
      unwrap(await order(friend.id));
      unwrap(await order(couple.id, "waiter"));
      advance(LIMITS.orderWindowMinutes);
      unwrap(await order(couple.id));
    });

    describe("pedido reenviado pelo celular", () => {
      const requestId = "0123456789abcdef0123456789abcdef";
      const lines = [{ menuItemId: "chope", quantity: 2 }, { menuItemId: "carbonara", quantity: 1, note: " sem pimenta " }];

      it("devolve o mesmo pedido, sem gravar outro nem registrar evento", async () => {
        const { store, session, couple } = await openTable();
        const first = unwrap(await store.placeOrder({ tabId: couple.id, lines, requestId }, "customer"));
        expect(first).not.toHaveProperty("repeated");
        const { lastSeq } = await store.getEvents(0);
        const again = unwrap(await store.placeOrder({ tabId: couple.id, lines, requestId }, "customer"));
        expect(again).toEqual({ ...first, repeated: true });
        const snapshot = unwrap(await store.getSessionSnapshot(session.id));
        expect(snapshot.orders).toEqual([first.order]);
        expect(snapshot.items).toEqual(first.items);
        expect((await store.getEvents(0)).lastSeq).toBe(lastSeq);
      });

      it("duas chamadas ao mesmo tempo gravam um pedido só", async () => {
        const { store, session, couple } = await openTable();
        const send = () => store.placeOrder({ tabId: couple.id, lines, requestId }, "customer");
        const results = (await Promise.all([send(), send()])).map(unwrap);
        expect(results[0].order).toEqual(results[1].order);
        expect(results.filter((result) => result.repeated)).toHaveLength(1);
        expect(unwrap(await store.getSessionSnapshot(session.id)).orders).toHaveLength(1);
      });

      it("ainda responde com o pedido quando a comanda já não aceita outro", async () => {
        const { store, couple } = await openTable();
        const first = unwrap(await store.placeOrder({ tabId: couple.id, lines, requestId }, "customer"));
        unwrap(await store.setItemAvailability("chope", false, "kitchen"));
        unwrap(await store.setTabStatus(couple.id, "bill_requested", "customer"));
        expect(unwrap(await store.placeOrder({ tabId: couple.id, lines, requestId }, "customer")).order).toEqual(first.order);
      });

      it("recusa o mesmo id com outros itens ou em outra comanda, sem descartar nem duplicar em silêncio", async () => {
        const { store, session, couple, friend } = await openTable();
        unwrap(await store.placeOrder({ tabId: couple.id, lines, requestId }, "customer"));
        const send = (tabId: string, changed: typeof lines) => store.placeOrder({ tabId, lines: changed, requestId }, "customer");
        expect(errorOf(await send(couple.id, [...lines, { menuItemId: "agua", quantity: 1 }]))).toBe("order_already_sent");
        expect(errorOf(await send(couple.id, [{ ...lines[0], quantity: 3 }, lines[1]]))).toBe("order_already_sent");
        expect(errorOf(await send(couple.id, [lines[0], { menuItemId: "carbonara", quantity: 1 }]))).toBe("order_already_sent");
        expect(errorOf(await send(friend.id, lines))).toBe("order_already_sent");
        expect(unwrap(await store.getSessionSnapshot(session.id)).orders).toHaveLength(1);
      });

      it("ids diferentes, ou sem id, são pedidos diferentes", async () => {
        const { store, session, couple } = await openTable();
        unwrap(await store.placeOrder({ tabId: couple.id, lines, requestId }, "customer"));
        unwrap(await store.placeOrder({ tabId: couple.id, lines, requestId: requestId.replace("0", "f") }, "customer"));
        unwrap(await store.placeOrder({ tabId: couple.id, lines }, "customer"));
        unwrap(await store.placeOrder({ tabId: couple.id, lines }, "customer"));
        expect(unwrap(await store.getSessionSnapshot(session.id)).orders).toHaveLength(4);
      });
    });

    it("não grava nada quando uma linha do pedido é inválida", async () => {
      const { store, session, couple } = await openTable();
      await store.placeOrder(
        { tabId: couple.id, lines: [{ menuItemId: "chope", quantity: 1 }, { menuItemId: "pizza", quantity: 1 }] },
        "customer",
      );
      expect(unwrap(await store.getSessionSnapshot(session.id)).items).toEqual([]);
    });
  });

  describe("itens", () => {
    const orderOne = async () => {
      const context = await openTable();
      const { store, couple } = context;
      unwrap(await store.approveTab(couple.id, "waiter"));
      const { items } = unwrap(
        await store.placeOrder({ tabId: couple.id, lines: [{ menuItemId: "risoto", quantity: 1 }] }, "customer"),
      );
      return { ...context, item: items[0] };
    };

    it("percorre o caminho da cozinha até a mesa", async () => {
      const { store, item } = await orderOne();
      unwrap(await store.setItemStatus(item.id, "preparing", "kitchen"));
      unwrap(await store.setItemStatus(item.id, "ready", "kitchen"));
      unwrap(await store.setItemStatus(item.id, "picked_up", "waiter"));
      const delivered = unwrap(await store.setItemStatus(item.id, "delivered", "waiter"));
      expect(delivered.status).toBe("delivered");
    });

    it("aplica as permissões de cada papel", async () => {
      const { store, item } = await orderOne();
      expect(errorOf(await store.setItemStatus(item.id, "preparing", "waiter"))).toBe("forbidden");
      expect(errorOf(await store.setItemStatus(item.id, "ready", "kitchen"))).toBe("invalid_transition");
      expect(errorOf(await store.setItemStatus("nao-existe", "ready", "kitchen"))).toBe("not_found");
    });

    it("divide um item entre comandas da mesa", async () => {
      const { store, item, couple, friend } = await orderOne();
      const shares = [
        { tabId: couple.id, parts: 2 },
        { tabId: friend.id, parts: 1 },
      ];
      expect(unwrap(await store.setItemShares(item.id, shares, "customer")).shares).toEqual(shares);
      expect(errorOf(await store.setItemShares(item.id, shares, "kitchen"))).toBe("forbidden");
      expect(errorOf(await store.setItemShares(item.id, [{ tabId: "outra-mesa", parts: 1 }], "customer"))).toBe(
        "unknown_tab",
      );
      expect(errorOf(await store.setItemShares(item.id, [], "customer"))).toBe("empty");
    });

    it("recusa partes fora do limite da tela (1 a 10), de qualquer papel", async () => {
      const { store, session, item, couple, friend } = await orderOne();
      for (const parts of [MAX_PARTS + 1, 1_000_000, 1e308]) {
        const shares = [
          { tabId: couple.id, parts: 1 },
          { tabId: friend.id, parts },
        ];
        expect(errorOf(await store.setItemShares(item.id, shares, "customer"))).toBe("invalid_parts");
        expect(errorOf(await store.setItemShares(item.id, shares, "waiter"))).toBe("invalid_parts");
      }
      // A divisão anterior continua: nada foi gravado.
      expect(unwrap(await store.getSessionSnapshot(session.id)).items.find((entry) => entry.id === item.id)?.shares).toEqual([
        { tabId: couple.id, parts: 1 },
      ]);
      const limit = [
        { tabId: couple.id, parts: 1 },
        { tabId: friend.id, parts: MAX_PARTS },
      ];
      expect(unwrap(await store.setItemShares(item.id, limit, "customer")).shares).toEqual(limit);
    });

    it("o cliente não passa o próprio item inteiro para a comanda de outra pessoa; a equipe passa", async () => {
      const { store, item, couple, friend } = await orderOne();
      expect(errorOf(await store.setItemShares(item.id, [{ tabId: friend.id, parts: 1 }], "customer"))).toBe(
        "owner_required",
      );
      expect(unwrap(await store.setItemShares(item.id, [{ tabId: couple.id, parts: 1 }], "customer")).shares).toEqual([
        { tabId: couple.id, parts: 1 },
      ]);
      expect(unwrap(await store.setItemShares(item.id, [{ tabId: friend.id, parts: 1 }], "waiter")).shares).toEqual([
        { tabId: friend.id, parts: 1 },
      ]);
    });

    it("não refaz a divisão de um item com parte já paga, de nenhum papel", async () => {
      const { store, session, item, couple, friend } = await orderOne();
      const half = [
        { tabId: couple.id, parts: 1 },
        { tabId: friend.id, parts: 1 },
      ];
      unwrap(await store.setItemShares(item.id, half, "customer"));
      unwrap(await store.setTabStatus(friend.id, "paid", "waiter"));
      const onlyCouple = [{ tabId: couple.id, parts: 1 }];
      for (const actor of ["customer", "waiter", "manager"] as const) {
        expect(errorOf(await store.setItemShares(item.id, onlyCouple, actor))).toBe("split_paid");
      }
      expect(unwrap(await store.getSessionSnapshot(session.id)).items[0].shares).toEqual(half);
    });

    it("ninguém cancela um item com parte já paga, até o gerente desfazer o pagamento", async () => {
      const { store, session, item, couple, friend } = await orderOne();
      const half = [
        { tabId: couple.id, parts: 1 },
        { tabId: friend.id, parts: 1 },
      ];
      unwrap(await store.setItemShares(item.id, half, "customer"));
      unwrap(await store.setTabStatus(friend.id, "paid", "waiter"));
      expect(errorOf(await store.setItemStatus(item.id, "canceled", "customer"))).toBe("cancel_paid");
      expect(errorOf(await store.setItemStatus(item.id, "canceled", "waiter", "wrong_order"))).toBe("cancel_paid");
      expect(errorOf(await store.setItemStatus(item.id, "canceled", "manager", "wrong_order"))).toBe("cancel_paid");
      expect(unwrap(await store.getSessionSnapshot(session.id)).items[0].status).toBe("sent");
      unwrap(await store.setTabStatus(friend.id, "bill_requested", "manager"));
      expect(unwrap(await store.setItemStatus(item.id, "canceled", "waiter", "wrong_order")).status).toBe("canceled");
    });

    it("cancelar guarda quem, por quê e de onde, e pede o motivo à equipe", async () => {
      const { store, session, item } = await orderOne();
      expect(errorOf(await store.setItemStatus(item.id, "canceled", "waiter"))).toBe("invalid_input");
      expect(errorOf(await store.setItemStatus(item.id, "canceled", "waiter", "not_at_table"))).toBe("invalid_input");
      unwrap(await store.setItemStatus(item.id, "preparing", "kitchen"));
      expect(errorOf(await store.setItemStatus(item.id, "canceled", "waiter", "changed_mind"))).toBe("forbidden");
      for (const [to, actor] of [["ready", "kitchen"], ["picked_up", "waiter"], ["delivered", "waiter"]] as const) {
        unwrap(await store.setItemStatus(item.id, to, actor));
      }
      expect(errorOf(await store.setItemStatus(item.id, "canceled", "waiter", "dish_problem"))).toBe("forbidden");
      const canceled = unwrap(await store.setItemStatus(item.id, "canceled", "manager", "dish_problem"));
      expect(canceled.cancellation).toEqual({ by: "manager", from: "delivered", reason: "dish_problem" });
      expect(unwrap(await store.getSessionSnapshot(session.id)).items[0]).toEqual(canceled);
    });

    it("a cozinha recusa o que acabou, e o aviso fica até o garçom falar com a mesa", async () => {
      const { store, advance, session, item } = await orderOne();
      expect(errorOf(await store.setItemStatus(item.id, "canceled", "kitchen", "other"))).toBe("invalid_input");
      expect(errorOf(await store.markTableTold(item.id, "waiter"))).toBe("invalid_transition");
      const refused = unwrap(await store.setItemStatus(item.id, "canceled", "kitchen", "out_of_stock"));
      expect(refused.cancellation).toEqual({ by: "kitchen", from: "sent", reason: "out_of_stock" });
      expect(errorOf(await store.markTableTold(item.id, "kitchen"))).toBe("forbidden");
      expect(errorOf(await store.markTableTold("nao-existe", "waiter"))).toBe("not_found");
      const told = unwrap(await store.markTableTold(item.id, "waiter"));
      expect(told.cancellation?.toldAt).toBe("2026-11-18T20:00:00.000Z");
      // Outro garçom tocou também: vale o primeiro.
      advance(1);
      expect(unwrap(await store.markTableTold(item.id, "manager"))).toEqual(told);
      expect(unwrap(await store.getSessionSnapshot(session.id)).items[0]).toEqual(told);
    });

    it("recusar o primeiro pedido mantém a comanda aberta, e o próximo também espera", async () => {
      const { store, session, couple } = await openTable();
      const send = async () =>
        unwrap(await store.placeOrder({ tabId: couple.id, lines: [{ menuItemId: "chope", quantity: 1 }] }, "customer")).items[0];
      expect(errorOf(await store.refuseOrder(couple.id, "not_at_table", "waiter"))).toBe("invalid_transition");
      const first = await send();
      expect(errorOf(await store.refuseOrder(couple.id, "not_at_table", "customer"))).toBe("forbidden");
      expect(errorOf(await store.refuseOrder(couple.id, "dish_problem", "waiter"))).toBe("invalid_input");
      expect(unwrap(await store.refuseOrder(couple.id, "not_at_table", "waiter"))).toMatchObject({ status: "open", approved: false });
      const [refused] = unwrap(await store.getSessionSnapshot(session.id)).items;
      expect(refused).toMatchObject({
        id: first.id,
        status: "canceled",
        cancellation: { by: "waiter", from: "awaiting_approval", reason: "not_at_table" },
      });
      expect((await send()).status).toBe("awaiting_approval");
      expect((await store.getEvents(0)).events.filter((event) => event.type === "order_refused")).toHaveLength(1);

      // Só o que espera sai: depois de confirmada, não há mais o que recusar.
      unwrap(await store.approveTab(couple.id, "waiter"));
      expect(errorOf(await store.refuseOrder(couple.id, "other", "waiter"))).toBe("invalid_transition");
    });

    it("cancelar a comanda cancela os itens dela; com o preparo começado, só o gerente", async () => {
      const { store, session, item, couple, friend } = await orderOne();
      const [other] = unwrap(
        await store.placeOrder({ tabId: friend.id, lines: [{ menuItemId: "chope", quantity: 1 }] }, "waiter"),
      ).items;
      expect(errorOf(await store.cancelTab(couple.id, "changed_mind", "customer"))).toBe("forbidden");
      expect(errorOf(await store.cancelTab(couple.id, undefined, "waiter"))).toBe("invalid_input");
      unwrap(await store.setItemStatus(item.id, "preparing", "kitchen"));
      expect(errorOf(await store.cancelTab(couple.id, "changed_mind", "waiter"))).toBe("forbidden");
      expect(unwrap(await store.cancelTab(couple.id, "changed_mind", "manager")).status).toBe("canceled");
      expect(errorOf(await store.cancelTab(couple.id, "changed_mind", "manager"))).toBe("invalid_transition");
      const snapshot = unwrap(await store.getSessionSnapshot(session.id));
      expect(snapshot.tabs.map((tab) => tab.status)).toEqual(["canceled", "open"]);
      expect(snapshot.items.find((entry) => entry.id === item.id)).toMatchObject({
        status: "canceled",
        cancellation: { by: "manager", from: "preparing", reason: "changed_mind" },
      });
      expect(snapshot.items.find((entry) => entry.id === other.id)?.status).toBe("sent");
      // O caminho antigo não cancela sem mexer nos itens.
      expect(errorOf(await store.setTabStatus(friend.id, "canceled" as "open", "manager"))).toBe("invalid_input");
    });

    it("não cancela comanda com item dividido antes de refazer a divisão", async () => {
      const { store, item, couple, friend } = await orderOne();
      const half = [
        { tabId: couple.id, parts: 1 },
        { tabId: friend.id, parts: 1 },
      ];
      unwrap(await store.setItemShares(item.id, half, "customer"));
      for (const { id } of [couple, friend]) {
        expect(errorOf(await store.cancelTab(id, "changed_mind", "manager"))).toBe("tab_shared");
      }
      unwrap(await store.setItemShares(item.id, [half[0]], "customer"));
      expect(unwrap(await store.cancelTab(friend.id, undefined, "waiter")).status).toBe("canceled");
      expect(unwrap(await store.cancelTab(couple.id, "changed_mind", "waiter")).status).toBe("canceled");
    });

    it("não divide com comanda paga nem item cancelado", async () => {
      const { store, item, couple, friend } = await orderOne();
      unwrap(await store.setTabStatus(friend.id, "paid", "waiter"));
      expect(
        errorOf(
          await store.setItemShares(
            item.id,
            [
              { tabId: couple.id, parts: 1 },
              { tabId: friend.id, parts: 1 },
            ],
            "customer",
          ),
        ),
      ).toBe("unknown_tab");
      unwrap(await store.setItemStatus(item.id, "canceled", "customer"));
      expect(errorOf(await store.setItemShares(item.id, [{ tabId: couple.id, parts: 1 }], "waiter"))).toBe(
        "invalid_transition",
      );
    });
  });

  describe("conta paga", () => {
    it("grava a taxa, o couvert e o total no pagamento, e nada muda depois", async () => {
      const { store, session, couple, friend, advance } = await openTable();
      unwrap(await store.updateRestaurant({ couvertCents: 500 }, "manager"));
      unwrap(await store.placeOrder({ tabId: couple.id, lines: [{ menuItemId: "risoto", quantity: 1 }] }, "waiter"));
      const requested = unwrap(await store.setTabStatus(couple.id, "bill_requested", "customer"));
      expect(requested.paidBill).toBeUndefined();
      advance(5);
      const paid = unwrap(await store.setTabStatus(couple.id, "paid", "waiter"));
      // 6400 + 10% + couvert de 2 pessoas.
      const paidBill = {
        at: "2026-11-18T20:05:00.000Z",
        subtotalCents: 6400,
        serviceFeePercent: 10,
        serviceFeeCents: 640,
        couvertCents: 1000,
        totalCents: 8040,
      };
      expect(paid.paidBill).toEqual(paidBill);

      unwrap(await store.updateRestaurant({ serviceFeePercent: 30, couvertCents: 2000 }, "manager"));
      // Regravar a comanda por outro motivo não perde os valores.
      unwrap(await store.approveTab(couple.id, "waiter"));
      const tabs = unwrap(await store.getSessionSnapshot(session.id)).tabs;
      expect(tabs.find((tab) => tab.id === couple.id)?.paidBill).toEqual(paidBill);
      expect(tabs.find((tab) => tab.id === friend.id)).not.toHaveProperty("paidBill");
      const [history] = unwrap(await store.listSessionsSince("2026-11-18T00:00:00.000Z", "manager"));
      expect(history.tabs.find((tab) => tab.id === couple.id)?.paidBill).toEqual(paidBill);
    });

    it("recusa o pagamento quando a conta não é mais a que a pessoa viu", async () => {
      const { store, session, couple } = await openTable();
      const order = () => store.placeOrder({ tabId: couple.id, lines: [{ menuItemId: "risoto", quantity: 1 }] }, "waiter");
      unwrap(await order());
      // 6400 + 10%; enquanto o garçom recebe, entra mais um item.
      const seen = 7040;
      unwrap(await order());
      expect(errorOf(await store.setTabStatus(couple.id, "paid", "waiter", seen))).toBe("bill_changed");
      const [tab] = unwrap(await store.getSessionSnapshot(session.id)).tabs;
      expect(tab.status).toBe("open");
      expect(tab).not.toHaveProperty("paidBill");
      expect(unwrap(await store.setTabStatus(couple.id, "paid", "waiter", 14080)).paidBill?.totalCents).toBe(14080);
    });

    it("mudar a taxa entre ver a conta e receber também recusa", async () => {
      const { store, couple } = await openTable();
      unwrap(await store.placeOrder({ tabId: couple.id, lines: [{ menuItemId: "risoto", quantity: 1 }] }, "waiter"));
      unwrap(await store.updateRestaurant({ serviceFeePercent: 12 }, "manager"));
      expect(errorOf(await store.setTabStatus(couple.id, "paid", "waiter", 7040))).toBe("bill_changed");
    });

    it("a equipe tira a taxa de serviço de uma comanda e volta a cobrar, e o registro diz quem fez", async () => {
      const { store, session, couple, friend } = await openTable();
      unwrap(await store.placeOrder({ tabId: couple.id, lines: [{ menuItemId: "risoto", quantity: 1 }] }, "waiter"));
      const { lastSeq } = await store.getEvents(0);
      for (const actor of ["customer", "kitchen"] as const)
        expect(errorOf(await store.setServiceFeeWaived(couple.id, true, actor))).toBe("forbidden");
      expect(errorOf(await store.setServiceFeeWaived("ninguem", true, "waiter"))).toBe("not_found");

      const bruno = { role: "waiter", staffId: "staff-demo-waiter" } as const;
      expect(unwrap(await store.setServiceFeeWaived(couple.id, true, bruno)).serviceFeeWaived).toBe(true);
      // repetir não grava nem registra de novo
      unwrap(await store.setServiceFeeWaived(couple.id, true, bruno));
      const tabs = unwrap(await store.getSessionSnapshot(session.id)).tabs;
      expect(tabs.find((tab) => tab.id === couple.id)?.serviceFeeWaived).toBe(true);
      expect(tabs.find((tab) => tab.id === friend.id)).not.toHaveProperty("serviceFeeWaived");
      expect((await store.getEvents(lastSeq)).events).toEqual([
        expect.objectContaining({ type: "tab_service_fee_waived", actor: "waiter", actorStaffId: "staff-demo-waiter", entityId: couple.id }),
      ]);

      // o total de antes, com a taxa, não vale mais; e a opção continua com a conta pedida
      expect(errorOf(await store.setTabStatus(couple.id, "paid", "waiter", 7040))).toBe("bill_changed");
      expect(unwrap(await store.setTabStatus(couple.id, "bill_requested", "customer")).serviceFeeWaived).toBe(true);
      expect(unwrap(await store.setServiceFeeWaived(couple.id, false, "manager"))).not.toHaveProperty("serviceFeeWaived");
      expect(unwrap(await store.getSessionSnapshot(session.id)).tabs[0]).not.toHaveProperty("serviceFeeWaived");
      expect((await store.getEvents(0)).events.at(-1)).toMatchObject({ type: "tab_service_fee_restored", actor: "manager" });
    });

    it("sem a taxa, a conta paga guarda 0% e o total dos itens, e não muda mais", async () => {
      const { store, session, couple } = await openTable();
      unwrap(await store.placeOrder({ tabId: couple.id, lines: [{ menuItemId: "risoto", quantity: 1 }] }, "waiter"));
      unwrap(await store.setServiceFeeWaived(couple.id, true, "waiter"));
      const paid = unwrap(await store.setTabStatus(couple.id, "paid", "waiter", 6400));
      expect(paid).toMatchObject({
        serviceFeeWaived: true,
        paidBill: { subtotalCents: 6400, serviceFeePercent: 0, serviceFeeCents: 0, totalCents: 6400 },
      });
      for (const actor of ["waiter", "manager"] as const)
        expect(errorOf(await store.setServiceFeeWaived(couple.id, false, actor))).toBe("invalid_transition");
      expect(unwrap(await store.getSessionSnapshot(session.id)).tabs.find((tab) => tab.id === couple.id)).toEqual(paid);
    });

    it("a equipe corrige quantas pessoas a comanda cobre, e o couvert e o registro acompanham", async () => {
      const { store, session, couple, friend } = await openTable();
      unwrap(await store.updateRestaurant({ couvertCents: 500 }, "manager"));
      const { lastSeq } = await store.getEvents(0);
      for (const actor of ["customer", "kitchen"] as const)
        expect(errorOf(await store.setPeopleCount(friend.id, 2, actor))).toBe("forbidden");
      for (const people of [0, -1, 1.5, LIMITS.peopleCount + 1, Number.NaN])
        expect(errorOf(await store.setPeopleCount(friend.id, people, "waiter"))).toBe("invalid_input");
      expect(errorOf(await store.setPeopleCount("ninguem", 2, "waiter"))).toBe("not_found");

      const bruno = { role: "waiter", staffId: "staff-demo-waiter" } as const;
      expect(unwrap(await store.setPeopleCount(friend.id, 3, bruno)).peopleCount).toBe(3);
      // repetir não grava nem registra de novo
      unwrap(await store.setPeopleCount(friend.id, 3, bruno));
      const tabs = unwrap(await store.getSessionSnapshot(session.id)).tabs;
      expect(tabs).toEqual([couple, { ...friend, peopleCount: 3 }]);
      expect((await store.getEvents(lastSeq)).events).toEqual([
        expect.objectContaining({ type: "tab_people_changed", actor: "waiter", actorStaffId: "staff-demo-waiter", entityId: friend.id }),
      ]);

      // com a conta pedida ainda dá; o total que a outra tela mostrava não vale mais
      unwrap(await store.setTabStatus(friend.id, "bill_requested", "customer"));
      expect(unwrap(await store.setPeopleCount(friend.id, 2, "manager")).status).toBe("bill_requested");
      expect(errorOf(await store.setTabStatus(friend.id, "paid", "waiter", 1500))).toBe("bill_changed");
      expect(unwrap(await store.setTabStatus(friend.id, "paid", "waiter", 1000)).paidBill?.couvertCents).toBe(1000);
    });

    it("comanda paga ou cancelada, ou mesa fechada, não muda de pessoas", async () => {
      const { store, session, couple, friend } = await openTable();
      const paid = unwrap(await store.setTabStatus(couple.id, "paid", "waiter"));
      unwrap(await store.cancelTab(friend.id, undefined, "waiter"));
      for (const { id } of [couple, friend])
        expect(errorOf(await store.setPeopleCount(id, 5, "manager"))).toBe("invalid_transition");
      expect(unwrap(await store.getSessionSnapshot(session.id)).tabs[0]).toEqual(paid);
      unwrap(await store.closeSession(session.id, "waiter"));
      expect(errorOf(await store.setPeopleCount(couple.id, 5, "manager"))).toBe("session_closed");
    });

    it("corrigir as pessoas e receber ao mesmo tempo: a conta paga nunca fica com o couvert de outra conta", async () => {
      const { store, session, couple } = await openTable();
      unwrap(await store.updateRestaurant({ couvertCents: 500 }, "manager"));
      const [people, paid] = await Promise.all([
        store.setPeopleCount(couple.id, 4, "waiter"),
        store.setTabStatus(couple.id, "paid", "waiter", 1000),
      ]);
      const tab = unwrap(await store.getSessionSnapshot(session.id)).tabs[0];
      // vale quem gravou primeiro; o outro é recusado
      if (people.ok) expect([errorOf(paid), tab.status, tab.peopleCount]).toEqual(["bill_changed", "open", 4]);
      else expect([people.error, tab.peopleCount, tab.paidBill?.couvertCents]).toEqual(["invalid_transition", 2, 1000]);
    });

    it("só o gerente desfaz o pagamento: a comanda volta a esperar a conta, sem os valores gravados", async () => {
      const { store, session, couple } = await openTable();
      const { items } = unwrap(await store.placeOrder({ tabId: couple.id, lines: [{ menuItemId: "risoto", quantity: 1 }] }, "waiter"));
      unwrap(await store.setTabStatus(couple.id, "paid", "waiter", 7040));
      const { lastSeq } = await store.getEvents(0);
      expect(errorOf(await store.setTabStatus(couple.id, "bill_requested", "waiter"))).toBe("forbidden");
      expect(errorOf(await store.setTabStatus(couple.id, "bill_requested", "customer"))).toBe("forbidden");

      const undone = unwrap(await store.setTabStatus(couple.id, "bill_requested", "manager"));
      expect(undone.status).toBe("bill_requested");
      expect(undone).not.toHaveProperty("paidBill");
      const [tab] = unwrap(await store.getSessionSnapshot(session.id)).tabs;
      expect(tab).toEqual(undone);
      // O pagamento e o desfazer continuam no registro.
      const events = (await store.getEvents(0)).events.filter((event) => event.entityId === couple.id);
      expect(events.map((event) => event.type)).toEqual(["tab_created", "tab_status_changed", "tab_payment_undone"]);
      expect(events[2]).toMatchObject({ seq: lastSeq + 1, actor: "manager" });

      // Sem o pagamento, a conta volta a seguir os itens e a configuração.
      unwrap(await store.setItemStatus(items[0].id, "canceled", "customer"));
      expect(unwrap(await store.setTabStatus(couple.id, "paid", "waiter", 0)).paidBill?.totalCents).toBe(0);
    });

    it("com a mesa fechada, o pagamento não se desfaz", async () => {
      const { store, session, couple, friend } = await openTable();
      for (const { id } of [couple, friend]) unwrap(await store.setTabStatus(id, "paid", "waiter"));
      unwrap(await store.closeSession(session.id, "waiter"));
      expect(errorOf(await store.setTabStatus(couple.id, "bill_requested", "manager"))).toBe("session_closed");
    });

    it("comanda paga sem consumo também guarda a conta, zerada", async () => {
      const { store, friend } = await openTable();
      expect(unwrap(await store.setTabStatus(friend.id, "paid", "waiter")).paidBill).toMatchObject({
        subtotalCents: 0,
        serviceFeePercent: 10,
        totalCents: 0,
      });
    });
  });

  describe("linha do tempo e relatório", () => {
    it("guarda quando o item entrou em cada estado", async () => {
      const { store, couple, advance } = await openTable();
      const { items } = unwrap(
        await store.placeOrder({ tabId: couple.id, lines: [{ menuItemId: "risoto", quantity: 1 }] }, "customer"),
      );
      expect(Object.keys(items[0].timeline)).toEqual(["awaiting_approval"]);
      advance(1);
      unwrap(await store.approveTab(couple.id, "waiter"));
      advance(2);
      unwrap(await store.setItemStatus(items[0].id, "preparing", "kitchen"));
      advance(12);
      const ready = unwrap(await store.setItemStatus(items[0].id, "ready", "kitchen"));
      expect(ready.timeline).toEqual({
        awaiting_approval: "2026-11-18T20:00:00.000Z",
        sent: "2026-11-18T20:01:00.000Z",
        preparing: "2026-11-18T20:03:00.000Z",
        ready: "2026-11-18T20:15:00.000Z",
      });
    });

    it("\"não estava pronto\" continua o mesmo preparo, contado desde o começo", async () => {
      const { store, couple, advance } = await openTable();
      const { items } = unwrap(await store.placeOrder({ tabId: couple.id, lines: [{ menuItemId: "risoto", quantity: 1 }] }, "waiter"));
      const [{ id }] = items;
      unwrap(await store.setItemStatus(id, "preparing", "kitchen"));
      advance(20);
      unwrap(await store.setItemStatus(id, "ready", "kitchen"));
      const undone = unwrap(await store.setItemStatus(id, "preparing", "kitchen"));
      // Voltou ao preparo: o horário de pronto anterior não vale mais.
      expect(undone.timeline).toEqual({ sent: "2026-11-18T20:00:00.000Z", preparing: "2026-11-18T20:00:00.000Z" });
      advance(1);
      unwrap(await store.setItemStatus(id, "ready", "kitchen"));
      expect((await store.getPrepStats()).overall).toEqual({ count: 1, p50: 21, p90: 21 });
    });

    it("devolver ao balcão mantém o horário em que ficou pronto", async () => {
      const { store, couple, advance } = await openTable();
      const { items } = unwrap(await store.placeOrder({ tabId: couple.id, lines: [{ menuItemId: "risoto", quantity: 1 }] }, "waiter"));
      const [{ id }] = items;
      unwrap(await store.setItemStatus(id, "preparing", "kitchen"));
      advance(10);
      unwrap(await store.setItemStatus(id, "ready", "kitchen"));
      advance(5);
      unwrap(await store.setItemStatus(id, "picked_up", "waiter"));
      advance(3);
      const returned = unwrap(await store.setItemStatus(id, "ready", "waiter"));
      expect(returned.timeline).toEqual({
        sent: "2026-11-18T20:00:00.000Z",
        preparing: "2026-11-18T20:00:00.000Z",
        ready: "2026-11-18T20:10:00.000Z",
      });
      expect((await store.getPrepStats()).overall).toEqual({ count: 1, p50: 10, p90: 10 });
    });

    it("voltar para a fila recomeça o preparo", async () => {
      const { store, couple, advance } = await openTable();
      const { items } = unwrap(await store.placeOrder({ tabId: couple.id, lines: [{ menuItemId: "risoto", quantity: 1 }] }, "waiter"));
      const [{ id }] = items;
      unwrap(await store.setItemStatus(id, "preparing", "kitchen"));
      advance(15);
      unwrap(await store.setItemStatus(id, "sent", "kitchen"));
      unwrap(await store.setItemStatus(id, "preparing", "kitchen"));
      advance(6);
      unwrap(await store.setItemStatus(id, "ready", "kitchen"));
      expect((await store.getPrepStats()).overall).toEqual({ count: 1, p50: 6, p90: 6 });
    });

    it("o começo por engano, desfeito, devolve o item ao lugar dele na fila", async () => {
      const { store, couple, advance } = await openTable();
      const lines = [{ menuItemId: "risoto", quantity: 1 }];
      const [first] = unwrap(await store.placeOrder({ tabId: couple.id, lines }, "waiter")).items;
      advance(12);
      const [second] = unwrap(await store.placeOrder({ tabId: couple.id, lines }, "waiter")).items;
      unwrap(await store.setItemStatus(first.id, "preparing", "kitchen"));
      advance(1);
      const back = unwrap(await store.setItemStatus(first.id, "sent", "kitchen"));
      expect(back.timeline).toEqual({ sent: "2026-11-18T20:00:00.000Z" });
      const queue = kitchenQueue(await store.listOpenSessions(), "all");
      expect(queue.sent.map(({ item }) => item.id)).toEqual([first.id, second.id]);
    });

    it("lista para o gerente as mesas abertas e as fechadas desde o início do dia", async () => {
      const { store, session, couple, friend, advance } = await openTable();
      unwrap(await store.setTabStatus(couple.id, "paid", "waiter"));
      unwrap(await store.setTabStatus(friend.id, "paid", "waiter"));
      unwrap(await store.closeSession(session.id, "waiter"));
      advance(60);
      unwrap(await store.openSession("mesa-1", "111111", "waiter"));

      const today = unwrap(await store.listSessionsSince("2026-11-18T03:00:00.000Z", "manager"));
      expect(today.map((entry) => [entry.table.id, entry.session.status])).toEqual([
        ["mesa-3", "closed"],
        ["mesa-1", "open"],
      ]);
      // A mesa fechada antes do período fica de fora; a aberta aparece sempre.
      const later = unwrap(await store.listSessionsSince("2026-11-18T20:30:00.000Z", "manager"));
      expect(later.map((entry) => entry.table.id)).toEqual(["mesa-1"]);
      // Com `until`, a fechada depois do fim também sai; a aberta agora continua.
      const before = unwrap(await store.listSessionsSince("2026-11-18T03:00:00.000Z", "manager", "2026-11-18T19:00:00.000Z"));
      expect(before.map((entry) => entry.table.id)).toEqual(["mesa-1"]);
      const until = unwrap(await store.listSessionsSince("2026-11-18T03:00:00.000Z", "manager", "2026-11-18T21:00:00.000Z"));
      expect(until.map((entry) => entry.table.id)).toEqual(["mesa-3", "mesa-1"]);
      expect(errorOf(await store.listSessionsSince("2026-11-18T03:00:00.000Z", "manager", "amanhã"))).toBe("invalid_input");

      expect(errorOf(await store.listSessionsSince("2026-11-18T03:00:00.000Z", "waiter"))).toBe("forbidden");
      expect(errorOf(await store.listSessionsSince("ontem", "manager"))).toBe("invalid_input");
    });
  });

  describe("mesas em lotes", () => {
    it("percorre todas as mesas do período, em ordem e com tudo dentro, só para o gerente", async () => {
      const { store, session, couple, friend, advance } = await openTable();
      unwrap(await store.placeOrder({ tabId: couple.id, lines: [{ menuItemId: "chope", quantity: 2 }] }, "waiter"));
      unwrap(await store.createCall({ sessionId: session.id, tabId: friend.id, reason: "question" }, "customer"));
      unwrap(await store.setTabStatus(couple.id, "paid", "waiter"));
      unwrap(await store.setTabStatus(friend.id, "paid", "waiter"));
      unwrap(await store.closeSession(session.id, "waiter", true));
      // mais do que um lote, contando a mesa de cima
      for (let index = 0; index < SESSIONS_PER_BATCH; index += 1) {
        advance(1);
        const opened = unwrap(await store.openSession("mesa-1", "111111", "waiter"));
        unwrap(await store.closeSession(opened.id, "waiter"));
      }
      const collect = async (period: { since: string; until?: string }) => {
        const sizes: number[] = [];
        const sessions = [];
        for await (const batch of unwrap(store.streamSessions(period, "manager"))) {
          sizes.push(batch.length);
          sessions.push(...batch);
        }
        return { sizes, sessions };
      };
      const since = "2026-11-18T20:00:00.000Z";
      const all = await collect({ since });
      expect(all.sizes).toEqual([SESSIONS_PER_BATCH, 1]);
      expect(all.sessions).toEqual(unwrap(await store.listSessionsSince(since, "manager")));
      expect(all.sessions[0]).toMatchObject({ session: { id: session.id }, table: { id: "mesa-3" } });
      expect([all.sessions[0].tabs.length, all.sessions[0].items.length, all.sessions[0].calls.length]).toEqual([2, 1, 1]);

      expect((await collect({ since, until: "2026-11-18T20:02:00.000Z" })).sessions).toHaveLength(2);
      expect((await collect({ since: "2026-11-20T00:00:00.000Z" })).sizes).toEqual([]);
      expect(errorOf(store.streamSessions({ since }, "waiter"))).toBe("forbidden");
      expect(errorOf(store.streamSessions({ since: "ontem" }, "manager"))).toBe("invalid_input");
    });
  });

  describe("tempos de preparo", () => {
    it("sem itens prontos, não há números", async () => {
      const { store } = setup();
      expect(await store.getPrepStats()).toEqual({ overall: null, items: [], stations: [], hours: [] });
    });

    it("agrega p50 e p90 por item, estação e hora, só com preparos que terminaram, dentro da janela", async () => {
      const { store, advance, couple } = await openTable();
      const order = (menuItemIds: string[]) =>
        store.placeOrder({ tabId: couple.id, lines: menuItemIds.map((menuItemId) => ({ menuItemId, quantity: 1 })) }, "waiter");
      const cook = async (itemId: string, minutes: number) => {
        unwrap(await store.setItemStatus(itemId, "preparing", "kitchen"));
        advance(minutes);
        unwrap(await store.setItemStatus(itemId, "ready", "kitchen"));
      };

      // 20:00 UTC = 17h em São Paulo
      const [lasanha1, lasanha2, chope, risoto, nhoque] = unwrap(
        await order(["lasanha", "lasanha", "chope", "risoto", "nhoque"]),
      ).items;
      await cook(lasanha1.id, 10);
      await cook(lasanha2.id, 20);
      await cook(chope.id, 2);
      unwrap(await store.setItemStatus(chope.id, "picked_up", "waiter"));
      unwrap(await store.setItemStatus(chope.id, "delivered", "waiter"));
      // Cancelado no preparo e "não estava pronto" não contam.
      unwrap(await store.setItemStatus(risoto.id, "preparing", "kitchen"));
      advance(5);
      unwrap(await store.setItemStatus(risoto.id, "canceled", "manager", "other"));
      await cook(nhoque.id, 5);
      unwrap(await store.setItemStatus(nhoque.id, "preparing", "kitchen"));
      // 21:42 UTC = 18h
      advance(60);
      const [bruschetta] = unwrap(await order(["bruschetta"])).items;
      await cook(bruschetta.id, 8);

      const stats = await store.getPrepStats();
      expect(stats).toEqual({
        overall: { count: 4, p50: 9, p90: 17 },
        items: [
          { menuItemId: "bruschetta", name: "Bruschetta", station: "kitchen", count: 1, p50: 8, p90: 8 },
          { menuItemId: "chope", name: "Chope", station: "bar", count: 1, p50: 2, p90: 2 },
          { menuItemId: "lasanha", name: "Lasanha à bolonhesa", station: "kitchen", count: 2, p50: 15, p90: 19 },
        ],
        stations: [
          { station: "bar", count: 1, p50: 2, p90: 2 },
          { station: "kitchen", count: 3, p50: 10, p90: 18 },
        ],
        hours: [
          { hour: 17, count: 3, p50: 10, p90: 18 },
          { hour: 18, count: 1, p50: 8, p90: 8 },
        ],
      });

      // 30 dias depois, só o que ficou pronto no limite da janela ainda conta; um minuto depois, nada.
      advance(30 * 24 * 60);
      expect((await store.getPrepStats()).items.map((entry) => entry.menuItemId)).toEqual(["bruschetta"]);
      advance(1);
      expect((await store.getPrepStats()).overall).toBeNull();
    });
  });

  describe("chamados", () => {
    it("cria e resolve um chamado da comanda", async () => {
      const { store, session, couple } = await openTable();
      const call = unwrap(
        await store.createCall({ sessionId: session.id, tabId: couple.id, reason: "bill" }, "customer"),
      );
      expect(call).toMatchObject({ status: "open", reason: "bill", tabId: couple.id });
      unwrap(await store.setCallStatus(call.id, "acknowledged", "waiter"));
      expect(unwrap(await store.setCallStatus(call.id, "resolved", "waiter")).status).toBe("resolved");
    });

    it("recusa motivo inválido, mensagem longa e comanda de outra mesa", async () => {
      const { store, session } = await openTable();
      const other = unwrap(await store.openSession("mesa-5", "432165", "waiter"));
      const stranger = unwrap(
        await store.createTab({ sessionId: other.id, customerName: "Zé", peopleCount: 1 }, "customer"),
      );
      expect(
        errorOf(await store.createCall({ sessionId: session.id, reason: "pizza" as "bill" }, "customer")),
      ).toBe("invalid_input");
      expect(
        errorOf(
          await store.createCall({ sessionId: session.id, reason: "other", message: "a".repeat(281) }, "customer"),
        ),
      ).toBe("invalid_input");
      expect(
        errorOf(await store.createCall({ sessionId: session.id, tabId: stranger.id, reason: "question" }, "customer")),
      ).toBe("not_found");
    });
  });

  describe("limites contra spam do cliente", () => {
    it("recusa comanda nova do cliente com a mesa no limite, e libera quando uma fecha", async () => {
      const { store, session, couple } = await openTable();
      // A mesa já tem 2 comandas abertas.
      for (let index = 2; index < LIMITS.openTabsPerSession; index += 1) {
        unwrap(await store.createTab({ sessionId: session.id, customerName: `Pessoa ${index}`, peopleCount: 1 }, "customer"));
      }
      expect(
        errorOf(await store.createTab({ sessionId: session.id, customerName: "Mais um", peopleCount: 1 }, "customer")),
      ).toBe("too_many_tabs");
      // Comanda paga deixa de contar.
      unwrap(await store.setTabStatus(couple.id, "paid", "waiter"));
      unwrap(await store.createTab({ sessionId: session.id, customerName: "Mais um", peopleCount: 1 }, "customer"));
    });

    it("deixa a equipe abrir comanda depois do limite do cliente, até o teto da mesa", async () => {
      const { store, session } = await openTable();
      const create = (actor: "customer" | "waiter" | "manager", customerName: string) =>
        store.createTab({ sessionId: session.id, customerName, peopleCount: 1 }, actor);
      for (let index = 2; index < LIMITS.openTabsPerSession; index += 1) unwrap(await create("customer", `Pessoa ${index}`));
      expect(errorOf(await create("customer", "Mais um"))).toBe("too_many_tabs");
      // O cliente esgotou as vagas dos celulares, mas o garçom ainda abre (e a mesa grande passa das 20).
      for (let index = LIMITS.openTabsPerSession; index < LIMITS.openTabsPerSessionStaff; index += 1) {
        unwrap(await create(index % 2 === 0 ? "waiter" : "manager", `Pessoa ${index}`));
      }
      expect(errorOf(await create("waiter", "Mais um"))).toBe("table_full");
      expect(errorOf(await create("customer", "Mais um"))).toBe("too_many_tabs");
    });

    it("limita os chamados abertos por comanda e o intervalo entre eles", async () => {
      const { store, session, couple, friend, advance } = await openTable();
      const call = (tabId?: string) =>
        store.createCall({ sessionId: session.id, ...(tabId !== undefined && { tabId }), reason: "question" }, "customer");
      const first = unwrap(await call(couple.id));
      // Logo em seguida, da mesma comanda: espera o intervalo. Outra comanda chama na hora.
      expect(errorOf(await call(couple.id))).toBe("call_too_soon");
      unwrap(await call(friend.id));
      advance(LIMITS.callIntervalSeconds / 60);
      const second = unwrap(await call(couple.id));
      advance(1);
      // Dois chamados abertos: o terceiro só depois que um for resolvido.
      expect(errorOf(await call(couple.id))).toBe("too_many_calls");
      unwrap(await store.setCallStatus(first.id, "acknowledged", "waiter"));
      expect(errorOf(await call(couple.id))).toBe("too_many_calls");
      unwrap(await store.setCallStatus(second.id, "resolved", "customer"));
      unwrap(await call(couple.id));
      // Chamado da mesa, sem comanda, conta à parte com as mesmas regras.
      unwrap(await call());
      expect(errorOf(await call())).toBe("call_too_soon");
    });

    it("não deixa o cliente encerrar o próprio chamado e chamar de novo sem parar", async () => {
      const { store, session, couple, friend, advance } = await openTable();
      const call = (tabId: string) => store.createCall({ sessionId: session.id, tabId, reason: "question" }, "customer");
      const callAndCancel = async (tabId: string) => {
        const created = unwrap(await call(tabId));
        unwrap(await store.setCallStatus(created.id, "resolved", "customer"));
      };
      const step = LIMITS.callIntervalSeconds / 60;
      // Chamar, desistir e chamar de novo cabe; a partir daí a comanda espera a janela.
      for (let index = 0; index < LIMITS.callsPerTabWindow; index += 1) {
        await callAndCancel(couple.id);
        advance(step);
      }
      expect(errorOf(await call(couple.id))).toBe("too_many_recent_calls");
      // Quando o chamado mais antigo sai da janela, a comanda chama de novo.
      advance(LIMITS.callWindowMinutes - LIMITS.callsPerTabWindow * step);
      await callAndCancel(couple.id);
      expect(errorOf(await call(couple.id))).toBe("call_too_soon");

      // A mesa toda também tem teto, somando as comandas (inclusive as abertas para isso).
      advance(LIMITS.callWindowMinutes);
      const extra = [];
      for (let index = 0; index < LIMITS.callsPerSessionWindow; index += 1) {
        extra.push(unwrap(await store.createTab({ sessionId: session.id, customerName: `Pessoa ${index}`, peopleCount: 1 }, "customer")));
      }
      for (const tab of extra) await callAndCancel(tab.id);
      expect(errorOf(await call(friend.id))).toBe("table_calls_limit");
      advance(LIMITS.callWindowMinutes);
      unwrap(await call(friend.id));
    });
  });

  describe("equipe", () => {
    const manager = { role: "manager" as const, staffId: "staff-demo-manager" };

    it("começa com a equipe da demonstração, que só o gerente lista", async () => {
      const { store } = setup();
      const team = unwrap(await store.listStaff("manager"));
      expect(team.map((member) => [member.role, member.system, member.active])).toEqual([
        ["kitchen", true, true],
        ["waiter", true, true],
        ["manager", true, true],
      ]);
      expect(JSON.stringify(team)).not.toMatch(/1111|2222|3333/);
      expect(errorOf(await store.listStaff("waiter"))).toBe("forbidden");
    });

    const WAITER = "staff-demo-waiter";
    const KITCHEN = "staff-demo-kitchen";

    it("entra com a pessoa e o PIN dela e recusa PIN errado, de outra pessoa ou de quem não existe", async () => {
      const { store } = setup();
      expect(unwrap(await store.verifyStaffPin(WAITER, "2222"))).toMatchObject({ role: "waiter", name: "Garçom da demo" });
      expect(errorOf(await store.verifyStaffPin(WAITER, "9999"))).toBe("wrong_pin");
      expect(errorOf(await store.verifyStaffPin(WAITER, "abc"))).toBe("wrong_pin");
      // O PIN certo de outra pessoa não serve para entrar como esta.
      expect(errorOf(await store.verifyStaffPin(WAITER, "1111"))).toBe("wrong_pin");
      expect(errorOf(await store.verifyStaffPin("ninguem", "2222"))).toBe("wrong_pin");
    });

    it("lista quem pode entrar, sem PIN e sem quem foi desativado", async () => {
      const { store } = setup(["555666"]);
      const { member } = unwrap(await store.createStaff({ name: "Bruno", role: "waiter" }, manager));
      unwrap(await store.setStaffActive(member.id, false, manager));
      const options = await store.listStaffForLogin();
      expect(options).toEqual([
        { id: KITCHEN, name: "Cozinha da demo", role: "kitchen" },
        { id: WAITER, name: "Garçom da demo", role: "waiter" },
        { id: "staff-demo-manager", name: "Gerente da demo", role: "manager" },
      ]);
    });

    // SEG-PED-03: a trava era por pessoa, e 5 PINs errados de qualquer lugar barravam o PIN certo.
    it("PINs errados não travam a pessoa: o PIN certo sempre entra, e o erro fica anotado", async () => {
      const { store } = setup();
      for (let attempt = 1; attempt <= 40; attempt += 1) {
        expect(await store.verifyStaffPin(WAITER, "9999")).toEqual({ ok: false, error: "wrong_pin" });
      }
      expect(unwrap(await store.verifyStaffPin(WAITER, "2222")).role).toBe("waiter");
      expect(unwrap(await store.verifyStaffPin(KITCHEN, "1111")).role).toBe("kitchen");
    });

    const attemptsOf = async (store: Store, staffId: string) =>
      unwrap(await store.listStaff("manager")).find((member) => member.id === staffId)?.failedPinAttempts;

    it("conta os PINs errados de cada pessoa, inclusive ao mesmo tempo, e um PIN certo zera", async () => {
      const { store } = setup();
      const pins = Array.from({ length: 50 }, (_, i) => String(900000 + i));
      const results = await Promise.all(pins.map((pin) => store.verifyStaffPin(WAITER, pin)));
      expect(results.every((result) => errorOf(result) === "wrong_pin")).toBe(true);
      expect(await attemptsOf(store, WAITER)).toBe(50);
      expect(await attemptsOf(store, KITCHEN)).toBe(0);
      unwrap(await store.verifyStaffPin(WAITER, "2222"));
      expect(await attemptsOf(store, WAITER)).toBe(0);
    });

    it("o gerente vê quem errou o PIN e zera a contagem sem trocar o PIN", async () => {
      const { store } = setup();
      for (let attempt = 1; attempt <= 5; attempt += 1) await store.verifyStaffPin(WAITER, "9999");
      expect(await attemptsOf(store, WAITER)).toBe(5);
      expect(errorOf(await store.unlockStaff(WAITER, "waiter"))).toBe("forbidden");
      expect(errorOf(await store.unlockStaff("ninguem", manager))).toBe("not_found");
      expect(unwrap(await store.unlockStaff(WAITER, manager)).id).toBe(WAITER);
      expect(await attemptsOf(store, WAITER)).toBe(0);
      expect(unwrap(await store.verifyStaffPin(WAITER, "2222")).role).toBe("waiter");
    });

    it("gerar um PIN novo também zera a contagem", async () => {
      const { store } = setup(["111222", "333444"]);
      const { member } = unwrap(await store.createStaff({ name: "Bruno", role: "waiter" }, manager));
      for (let attempt = 1; attempt <= 5; attempt += 1) await store.verifyStaffPin(member.id, "999999");
      expect(await attemptsOf(store, member.id)).toBe(5);
      unwrap(await store.resetStaffPin(member.id, manager));
      expect(await attemptsOf(store, member.id)).toBe(0);
      expect(unwrap(await store.verifyStaffPin(member.id, "333444")).id).toBe(member.id);
    });

    it("cadastra a pessoa com um PIN novo, sorteando outro se o primeiro já for de alguém", async () => {
      const { store } = setup(["482913", "482913", "650127"]);
      const first = unwrap(await store.createStaff({ name: " Bruno ", role: "waiter" }, manager));
      expect(first).toMatchObject({ pin: "482913", member: { name: "Bruno", role: "waiter", active: true, system: false } });
      const second = unwrap(await store.createStaff({ name: "Carla", role: "kitchen" }, manager));
      expect(second.pin).toBe("650127");
      expect(unwrap(await store.verifyStaffPin(first.member.id, "482913")).name).toBe("Bruno");
      expect(unwrap(await store.verifyStaffPin(second.member.id, "650127")).name).toBe("Carla");
    });

    it("só o gerente cadastra, com nome e papel válidos", async () => {
      const { store } = setup();
      expect(errorOf(await store.createStaff({ name: "Zé", role: "waiter" }, "waiter"))).toBe("forbidden");
      expect(errorOf(await store.createStaff({ name: "  ", role: "waiter" }, manager))).toBe("invalid_input");
      expect(errorOf(await store.createStaff({ name: "Zé", role: "customer" as "waiter" }, manager))).toBe("invalid_input");
    });

    it("encerra as próprias telas em todos os aparelhos sem trocar o PIN", async () => {
      const { store } = setup();
      const manager = { role: "manager" as const, staffId: "staff-demo-manager" };
      const { member, pin } = unwrap(await store.createStaff({ name: "Dona", role: "manager" }, manager));
      const self = { role: "manager" as const, staffId: member.id };
      expect(unwrap(await store.endOwnSeats(self)).pinVersion).toBe(1);
      expect((await store.getStaffMember(member.id))?.pinVersion).toBe(1);
      expect(unwrap(await store.verifyStaffPin(member.id, pin)).pinVersion).toBe(1);
      expect((await store.getStaffMember("staff-demo-manager"))?.pinVersion).toBe(0);
      expect(errorOf(await store.endOwnSeats("manager"))).toBe("not_found");
    });

    it("troca o PIN: o antigo para de funcionar e a versão do PIN sobe", async () => {
      const { store } = setup(["111222", "333444", "555666"]);
      const { member } = unwrap(await store.createStaff({ name: "Bruno", role: "waiter" }, manager));
      expect(member.pinVersion).toBe(0);
      const reset = unwrap(await store.resetStaffPin(member.id, manager));
      expect(reset.pin).toBe("333444");
      expect(reset.member.pinVersion).toBe(1);
      expect((await store.getStaffMember(member.id))?.pinVersion).toBe(1);
      // Desativar e reativar não mexe no PIN; outro PIN novo sobe de novo.
      unwrap(await store.setStaffActive(member.id, false, manager));
      unwrap(await store.setStaffActive(member.id, true, manager));
      expect((await store.getStaffMember(member.id))?.pinVersion).toBe(1);
      expect(unwrap(await store.resetStaffPin(member.id, manager)).member.pinVersion).toBe(2);
      expect(unwrap(await store.verifyStaffPin(member.id, "555666")).pinVersion).toBe(2);
      expect(errorOf(await store.verifyStaffPin(member.id, "333444"))).toBe("wrong_pin");
      expect(errorOf(await store.verifyStaffPin(member.id, "111222"))).toBe("wrong_pin");
      expect(errorOf(await store.resetStaffPin("staff-demo-waiter", manager))).toBe("forbidden");
    });

    it("desativa e reativa quem saiu, mas não a equipe da demo nem a si mesmo", async () => {
      const { store } = setup(["555666", "777888"]);
      const { member } = unwrap(await store.createStaff({ name: "Bruno", role: "waiter" }, manager));
      expect(unwrap(await store.setStaffActive(member.id, false, manager)).active).toBe(false);
      expect(errorOf(await store.verifyStaffPin(member.id, "555666"))).toBe("wrong_pin");
      unwrap(await store.setStaffActive(member.id, true, manager));
      expect(unwrap(await store.verifyStaffPin(member.id, "555666")).id).toBe(member.id);

      expect(errorOf(await store.setStaffActive("staff-demo-waiter", false, manager))).toBe("forbidden");
      unwrap(await store.setStaffActive(member.id, false, manager));
      expect((await store.getStaffMember(member.id))?.active).toBe(false);
      expect(await store.getStaffMember("ninguem")).toBeNull();
      const { member: boss } = unwrap(await store.createStaff({ name: "Dona", role: "manager" }, manager));
      expect(errorOf(await store.setStaffActive(boss.id, false, { role: "manager", staffId: boss.id }))).toBe("forbidden");
    });

    it("PIN novo no mesmo instante da desativação não devolve o acesso", async () => {
      const { store } = setup(["555666", "777888", "999000"]);
      const { member } = unwrap(await store.createStaff({ name: "Bruno", role: "waiter" }, manager));
      const [deactivated, reset] = await Promise.all([
        store.setStaffActive(member.id, false, manager),
        store.resetStaffPin(member.id, manager),
      ]);
      expect(reset.ok && deactivated.ok).toBe(true);
      expect(await store.getStaffMember(member.id)).toMatchObject({ active: false, pinVersion: 1 });
      expect(errorOf(await store.verifyStaffPin(member.id, "777888"))).toBe("wrong_pin");
    });

    it("a equipe tem teto, contando quem foi desativado; remover abre vaga", async () => {
      const { store } = setup();
      const add = () => store.createStaff({ name: "Pessoa", role: "waiter" }, manager);
      const { member } = unwrap(await add());
      const total = unwrap(await store.listStaff("manager")).length;
      for (let index = total; index < LIMITS.staffMembers; index += 1) unwrap(await add());
      expect(errorOf(await add())).toBe("team_full");
      unwrap(await store.setStaffActive(member.id, false, manager));
      expect(errorOf(await add())).toBe("team_full");
      unwrap(await store.removeStaff(member.id, manager));
      unwrap(await add());
    });

    it("remove de vez quem já foi desativado, e só essa pessoa", async () => {
      const { store } = setup();
      const manager = { role: "manager" as const, staffId: "staff-demo-manager" };
      const { member, pin } = unwrap(await store.createStaff({ name: "Bruno", role: "waiter" }, manager));
      expect(errorOf(await store.removeStaff(member.id, "waiter"))).toBe("forbidden");
      expect(errorOf(await store.removeStaff(member.id, manager))).toBe("forbidden");
      expect(errorOf(await store.removeStaff("staff-demo-waiter", manager))).toBe("forbidden");
      expect(errorOf(await store.removeStaff("ninguem", manager))).toBe("not_found");

      unwrap(await store.setStaffActive(member.id, false, manager));
      const before = (await store.getEvents(0)).lastSeq;
      expect(unwrap(await store.removeStaff(member.id, manager))).toEqual({ id: member.id });
      expect(await store.getStaffMember(member.id)).toBeNull();
      expect(unwrap(await store.listStaff(manager)).some((entry) => entry.name === "Bruno")).toBe(false);
      expect(errorOf(await store.verifyStaffPin(member.id, pin))).toBe("wrong_pin");
      // o registro guarda quem fez e o id de quem saiu, sem o nome
      const { events } = await store.getEvents(before);
      expect(events.map((entry) => [entry.type, entry.entityId, entry.actorStaffId])).toEqual([
        ["staff_updated", member.id, "staff-demo-manager"],
      ]);
      expect(unwrap(await store.listStaff(manager)).length).toBeGreaterThan(0);
    });

    it("grava quem da equipe fez cada ação", async () => {
      const { store } = setup();
      const waiter = { role: "waiter" as const, staffId: "staff-demo-waiter" };
      const session = unwrap(await store.openSession("mesa-2", "123456", waiter));
      unwrap(await store.createTab({ sessionId: session.id, customerName: "Ana", peopleCount: 1 }, "customer"));
      const { events } = await store.getEvents(0);
      expect(events.map((entry) => [entry.type, entry.actor, entry.actorStaffId])).toEqual([
        ["session_opened", "waiter", "staff-demo-waiter"],
        ["tab_created", "customer", undefined],
      ]);
    });
  });

  describe("eventos", () => {
    it("registra cada mudança em ordem e filtra por sessão", async () => {
      const { store, session, couple } = await openTable();
      const other = unwrap(await store.openSession("mesa-5", "432165", "waiter"));
      unwrap(await store.placeOrder({ tabId: couple.id, lines: [{ menuItemId: "cafe", quantity: 1 }] }, "customer"));

      const all = await store.getEvents(0);
      expect(all.events.map((event) => event.type)).toEqual([
        "session_opened",
        "tab_created",
        "tab_created",
        "session_opened",
        "order_placed",
      ]);
      expect(all.lastSeq).toBe(5);

      const mine = await store.getEvents(0, session.id);
      expect(mine.events.every((event) => event.sessionId === session.id)).toBe(true);
      expect((await store.getEvents(0, other.id)).events).toHaveLength(1);

      const newer = await store.getEvents(3);
      expect(newer.events.map((event) => event.seq)).toEqual([4, 5]);
    });

    it("a consulta periódica diz se algo mudou e se a mesa continua aberta, com o mesmo resultado dos eventos", async () => {
      const { store, session, couple, friend } = await openTable();
      const { lastSeq } = await store.getEvents(0);
      expect(await store.getFeed(0, session.id)).toEqual({ changed: true, lastSeq, sessionOpen: true });
      expect(await store.getFeed(lastSeq, session.id)).toEqual({ changed: false, lastSeq, sessionOpen: true });
      expect(await store.getFeed(lastSeq)).toEqual({ changed: false, lastSeq, sessionOpen: false });

      // outra mesa não acorda esta, mas acorda a equipe
      unwrap(await store.openSession("mesa-5", "432165", "waiter"));
      expect(await store.getFeed(lastSeq, session.id)).toEqual({ changed: false, lastSeq: lastSeq + 1, sessionOpen: true });
      expect(await store.getFeed(lastSeq)).toMatchObject({ changed: true, lastSeq: lastSeq + 1 });

      // evento geral (cardápio) acorda todas
      unwrap(await store.setItemAvailability("tiramisu", false, "kitchen"));
      expect(await store.getFeed(lastSeq + 1, session.id)).toMatchObject({ changed: true });

      for (const tab of [couple, friend]) unwrap(await store.setTabStatus(tab.id, "paid", "waiter"));
      unwrap(await store.closeSession(session.id, "waiter"));
      expect(await store.getFeed(0, session.id)).toMatchObject({ sessionOpen: false });
      expect(await store.getFeed(0, "ninguem")).toMatchObject({ sessionOpen: false });
    });

    it("sem nenhum evento, a consulta periódica responde zero", async () => {
      const { store } = setup();
      expect(await store.getFeed(0)).toEqual({ changed: false, lastSeq: 0, sessionOpen: false });
      expect(await store.getFeed(Number.NaN, "ninguem")).toEqual({ changed: false, lastSeq: 0, sessionOpen: false });
    });

    it("não registra evento quando o comando falha", async () => {
      const { store } = setup();
      await store.openSession("mesa-1", "1", "waiter");
      expect((await store.getEvents(0)).lastSeq).toBe(0);
    });
  });
};
