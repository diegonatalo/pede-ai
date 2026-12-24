import { collectErrors, expect, staffLogin, test } from "./fixtures";

test("o garçom abre uma comanda, lança o pedido, e ele vai direto para a cozinha", async ({ browser, page, restaurant }) => {
  await staffLogin(page.request, restaurant, "waiter");
  await page.goto(restaurant.screen("garcom"));
  const errors = collectErrors(page);
  await page.getByRole("button", { name: "Mesas" }).click();
  await page.getByRole("button", { name: "Abrir a Mesa 6" }).click();

  // A pessoa não tem celular: o garçom abre a comanda, e o foco já vai para "Lançar pedido".
  await page.getByRole("button", { name: "Abrir comanda na Mesa 6" }).click();
  await page.getByLabel("Nome da pessoa").fill("Vó Lúcia");
  await page.keyboard.press("Enter");
  const launch = page.getByRole("button", { name: "Lançar pedido de Vó Lúcia (Mesa 6)" });
  await expect(launch).toBeFocused();
  await launch.click();
  await expect(page.getByRole("heading", { name: "Pedido de Vó Lúcia · Mesa 6" })).toBeFocused();
  await page.getByRole("searchbox", { name: "Buscar no cardápio" }).fill("lasanha");
  await page.getByRole("button", { name: "Adicionar Lasanha à bolonhesa" }).click();

  // Interrompido no meio: atende em Agora, volta, e o pedido continua lá.
  await page.getByRole("button", { name: "Agora" }).click();
  await expect(page.getByRole("heading", { name: /^Confirmar pedidos/ })).toBeVisible();
  await page.getByRole("button", { name: "Mesas" }).click();
  await page.getByRole("button", { name: /Ver pedido \(1\)/ }).click();
  await page.getByLabel("Observação (opcional)").fill("sem pimenta");
  await page.getByRole("button", { name: "Enviar pedido" }).click();
  await expect(page.getByText("Pedido de Vó Lúcia (Mesa 6) enviado para o preparo.")).toBeVisible();
  await expect(launch).toBeFocused();

  // Sem passar por "Confirmar pedidos": já está na fila da cozinha, com a observação.
  const kitchen = await (await browser.newContext()).newPage();
  await staffLogin(kitchen.request, restaurant, "kitchen");
  await kitchen.goto(restaurant.screen("cozinha"));
  await expect(kitchen.getByRole("button", { name: "Começar Lasanha à bolonhesa da Mesa 6" })).toBeVisible();
  await expect(kitchen.getByText("sem pimenta")).toBeVisible();
  await page.getByRole("button", { name: "Agora" }).click();
  await expect(page.getByRole("button", { name: /^Confirmar comanda/ })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("o gerente reabre a comanda com a conta pedida e lança mais um item", async ({ page, restaurant }) => {
  await staffLogin(page.request, restaurant, "manager");
  await page.goto(restaurant.screen("gerente"));
  const errors = collectErrors(page);
  await page.getByRole("button", { name: "Abrir a Mesa 7" }).click();
  await page.getByRole("button", { name: "Abrir comanda na Mesa 7" }).click();
  await page.getByLabel("Nome da pessoa").fill("Leo");
  await page.getByRole("button", { name: "Abrir comanda", exact: true }).click();
  await expect(page.getByRole("button", { name: "Lançar pedido de Leo (Mesa 7)" })).toBeFocused();

  const { sessions } = await (await page.request.get(restaurant.api("/api/staff/overview?role=manager"))).json();
  const asked = await page.request.post(restaurant.api(`/api/staff/tabs/${sessions[0].tabs[0].id}/status?role=manager`), {
    data: { to: "bill_requested" },
  });
  expect(asked.ok(), await asked.text()).toBe(true);
  await expect(page.getByText(/^Conta pedida/)).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole("button", { name: "Lançar pedido de Leo (Mesa 7)" })).toHaveCount(0);

  await page.getByRole("button", { name: "Ver comanda de Leo (Mesa 7)" }).click();
  await page.getByRole("button", { name: "Reabrir para pedir mais: comanda de Leo (Mesa 7)" }).click();
  await page.getByRole("button", { name: "Lançar pedido de Leo (Mesa 7)" }).click();
  await page.getByRole("button", { name: "Adicionar Chope" }).click();
  await page.getByRole("button", { name: /Ver pedido/ }).click();
  await page.getByRole("button", { name: "Enviar pedido" }).click();
  await expect(page.getByRole("list", { name: "Itens de Leo (Mesa 7)" })).toHaveCount(0);
  await page.getByRole("button", { name: "Ver comanda de Leo (Mesa 7)" }).click();
  await expect(page.getByRole("list", { name: "Itens de Leo (Mesa 7)" })).toContainText("Na fila");
  expect(errors).toEqual([]);
});
