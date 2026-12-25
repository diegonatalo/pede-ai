import { collectErrors, expect, joinAndOpenTab, json, openTable, staffLogin, tabsOf, test } from "./fixtures";

test("dois aparelhos na mesma mesa, cada um com a sua comanda", async ({ browser, playwright, baseURL, restaurant }) => {
  const staff = await playwright.request.newContext({ baseURL });
  await staffLogin(staff, restaurant, "waiter");
  await staffLogin(staff, restaurant, "kitchen");
  const { session, joinCode } = await openTable(staff, restaurant, "Mesa 4");

  const couple = await (await browser.newContext()).newPage();
  const friend = await (await browser.newContext()).newPage();
  const errors = collectErrors(couple);

  await joinAndOpenTab(couple, restaurant, "Mesa 4", joinCode, "Ana e Rui", 2);
  await couple.getByRole("button", { name: "Adicionar Burrata" }).click();
  await couple.getByRole("button", { name: "Adicionar Chope" }).click();
  await couple.getByRole("button", { name: "Mais um Chope" }).click();
  await couple.getByRole("button", { name: /Ver pedido \(3\)/ }).click();
  await couple.getByRole("textbox", { name: "Observação (opcional)" }).first().fill("com pão extra");
  await couple.getByRole("button", { name: "Enviar pedido" }).click();

  await expect(couple.getByText("Pedido enviado!")).toBeVisible();
  await expect(couple.getByText("com pão extra")).toBeVisible();
  await expect(couple.getByText("Aguardando o garçom")).toHaveCount(2);

  await joinAndOpenTab(friend, restaurant, "Mesa 4", joinCode, "Lia");
  await friend.getByRole("button", { name: "Adicionar Risoto de cogumelos" }).click();
  await friend.getByRole("button", { name: /Ver pedido/ }).click();
  await friend.getByRole("button", { name: "Enviar pedido" }).click();
  await expect(friend.getByText("1× Risoto de cogumelos")).toBeVisible();
  // Cada um vê só os próprios pedidos.
  await expect(friend.getByText("Burrata")).toHaveCount(0);
  await expect(couple.getByText("Risoto de cogumelos")).toHaveCount(0);

  // A comanda e o item vêm do próprio celular (page.request usa os cookies dele).
  const coupleView = await (await couple.request.get(restaurant.api("/api/customer"))).json();
  const coupleTab = coupleView.tabs.find((tab: { mine: boolean }) => tab.mine);
  const burrata = coupleView.items.find((item: { menuItemId: string }) => item.menuItemId === restaurant.item("Burrata"));
  expect(coupleTab.customerName).toBe("Ana e Rui");
  expect((await tabsOf(staff, restaurant, session.id)).map((tab) => tab.id)).toContain(coupleTab.id);

  // O garçom confirma a comanda do casal e a cozinha começa um item: o celular atualiza sozinho.
  expect((await staff.post(restaurant.api(`/api/staff/tabs/${coupleTab.id}/approve?role=waiter`), json({}))).ok()).toBe(true);
  await expect(couple.getByText("Na fila")).toHaveCount(2, { timeout: 10_000 });
  await staff.post(restaurant.api(`/api/staff/items/${burrata.id}/status?role=kitchen`), json({ to: "preparing" }));
  await expect(couple.getByText("Em preparo")).toBeVisible({ timeout: 10_000 });

  // Recarregar não perde nada: a mesa e a comanda ficam no cookie, os pedidos no servidor.
  await couple.reload();
  await couple.getByRole("button", { name: "Pedidos" }).click();
  await expect(couple.getByText("Em preparo")).toBeVisible();
  await expect(couple.getByRole("combobox", { name: "Comanda" })).toHaveValue(coupleTab.id);

  expect(errors).toEqual([]);
});

test("reenviar depois de uma queda de rede não duplica o pedido", async ({ page, playwright, baseURL, restaurant }) => {
  const staff = await playwright.request.newContext({ baseURL });
  await staffLogin(staff, restaurant, "waiter");
  const { joinCode } = await openTable(staff, restaurant, "Mesa 5");
  await joinAndOpenTab(page, restaurant, "Mesa 5", joinCode, "Duda");
  await page.getByRole("button", { name: "Adicionar Chope" }).click();
  await page.getByRole("button", { name: /Ver pedido/ }).click();

  // O pedido chega ao servidor, mas a resposta se perde no caminho.
  await page.route(
    "**/api/customer/orders?*",
    async (route) => {
      expect((await route.fetch()).ok()).toBe(true);
      await route.abort();
    },
    { times: 1 },
  );
  await page.getByRole("button", { name: "Enviar pedido" }).click();
  await expect(page.getByText("Sem conexão. Confira a internet e tente de novo.")).toBeVisible();
  await page.getByRole("button", { name: "Enviar pedido" }).click();
  await expect(page.getByText("Pedido enviado!")).toBeVisible();

  const view = await (await page.request.get(restaurant.api("/api/customer"))).json();
  expect(view.orders).toHaveLength(1);
  expect(view.items).toHaveLength(1);
});

test("quem muda de mesa e volta, com o código, encontra a comanda de antes", async ({ page, playwright, baseURL, restaurant }) => {
  const staff = await playwright.request.newContext({ baseURL });
  await staffLogin(staff, restaurant, "waiter");
  const first = await openTable(staff, restaurant, "Mesa 2");
  const second = await openTable(staff, restaurant, "Mesa 6");
  await joinAndOpenTab(page, restaurant, "Mesa 2", first.joinCode, "Nina");
  await joinAndOpenTab(page, restaurant, "Mesa 6", second.joinCode, "Nina");

  await page.goto(restaurant.screen(`mesa/${restaurant.table("Mesa 2")}`));
  await page.getByRole("textbox", { name: "Código da mesa" }).fill(first.joinCode);
  await page.getByRole("button", { name: "Entrar na mesa" }).click();
  // Direto no cardápio, sem pedir para abrir outra comanda.
  await expect(page.getByRole("searchbox", { name: "Buscar no cardápio" })).toBeVisible();
  expect(await tabsOf(staff, restaurant, first.session.id)).toHaveLength(1);
});

test("cancela um item antes do preparo", async ({ page, playwright, baseURL, restaurant }) => {
  const staff = await playwright.request.newContext({ baseURL });
  await staffLogin(staff, restaurant, "waiter");
  const { joinCode } = await openTable(staff, restaurant, "Mesa 7");

  await joinAndOpenTab(page, restaurant, "Mesa 7", joinCode, "Caio");
  await page.getByRole("button", { name: "Adicionar Café espresso" }).click();
  await page.getByRole("button", { name: /Ver pedido/ }).click();
  await page.getByRole("button", { name: "Enviar pedido" }).click();
  await page.getByRole("button", { name: "Cancelar Café espresso" }).click();
  await expect(page.getByText("Cancelado", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Cancelar Café espresso" })).toHaveCount(0);
});

test("código errado não entra na mesa", async ({ page, playwright, baseURL, restaurant }) => {
  const staff = await playwright.request.newContext({ baseURL });
  await staffLogin(staff, restaurant, "waiter");
  const { joinCode } = await openTable(staff, restaurant, "Mesa 8");
  const wrong = joinCode === "000000" ? "111111" : "000000";

  await page.goto(restaurant.screen(`mesa/${restaurant.table("Mesa 8")}`));
  await page.getByRole("textbox", { name: "Código da mesa" }).fill(wrong);
  await page.getByRole("button", { name: "Entrar na mesa" }).click();
  // Por texto: o Next também põe um role="alert" na página (o anunciador de rotas).
  await expect(page.getByText("Código errado. Confira com o garçom.")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Como podemos te chamar?" })).toHaveCount(0);
});

test("o cliente acha a mesa, o banheiro e o caixa no mapa", async ({ page, playwright, baseURL, restaurant }) => {
  const staff = await playwright.request.newContext({ baseURL });
  await staffLogin(staff, restaurant, "waiter");
  const { joinCode } = await openTable(staff, restaurant, "Mesa 7");

  await joinAndOpenTab(page, restaurant, "Mesa 7", joinCode, "Gabi");
  await page.getByRole("button", { name: "Onde fica?" }).click();
  await expect(page.getByRole("heading", { name: "Mapa do salão" })).toBeVisible();
  await expect(page.getByText("Sua mesa: Mesa 7, no meio do salão, à direita.")).toBeVisible();
  await expect(page.getByText("Banheiros:").locator("..")).toHaveText("Banheiros: ao fundo, à direita.");
  await expect(page.getByText("Caixa:").locator("..")).toHaveText("Caixa: perto da entrada, à esquerda.");
});
