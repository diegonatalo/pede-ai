import type { APIRequestContext, Page } from "@playwright/test";
import { expectNoA11yViolations, expectNoHorizontalScroll } from "./axe";
import {
  collectErrors,
  expect,
  fillStaffLogin,
  joinAndOpenTab,
  json,
  openTable,
  staffLogin,
  tabsOf,
  test,
  type TestRestaurant,
} from "./fixtures";

/** Preparos que bastam para o restaurante ter números (MIN_SAMPLES em lib/kitchen-eta.ts). */
const HISTORY = 5;

/** Cada preparo do histórico: as estatísticas arredondam em centésimos de minuto (0,6 s). */
const PREP_MS = 1_500;

/**
 * Histórico da cozinha pela API: o garçom lança chopes numa mesa e a cozinha começa e termina
 * todos. Os preparos duram segundos, então qualquer pedido novo "sai em ~1 min".
 */
const cookHistory = async (waiter: APIRequestContext, kitchen: APIRequestContext, restaurant: TestRestaurant) => {
  const { session } = await openTable(waiter, restaurant, "Mesa 1");
  const tab = await (
    await waiter.post(restaurant.api("/api/staff/tabs?role=waiter"), json({ sessionId: session.id, customerName: "Histórico", peopleCount: 1 }))
  ).json();
  const lines = Array.from({ length: HISTORY }, () => ({ menuItemId: restaurant.item("Chope"), quantity: 1 }));
  const placed = await waiter.post(restaurant.api("/api/staff/orders?role=waiter"), json({ tabId: tab.id, lines }));
  expect(placed.ok(), await placed.text()).toBe(true);
  const { items } = (await placed.json()) as { items: { id: string }[] };
  const move = async (to: string) => {
    for (const item of items) {
      const moved = await kitchen.post(restaurant.api(`/api/staff/items/${item.id}/status?role=kitchen`), json({ to }));
      expect(moved.ok(), await moved.text()).toBe(true);
    }
  };
  await move("preparing");
  await new Promise((resolve) => setTimeout(resolve, PREP_MS));
  await move("ready");
};

/** Axe nos dois temas, na tela como está. */
const checkBothThemes = async (page: Page) => {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await expectNoA11yViolations(page);
  }
  await page.emulateMedia({ colorScheme: null });
};

test("previsão para o cliente, atraso na cozinha e gargalos para o gerente", async ({ browser, playwright, baseURL, restaurant }) => {
  const waiter = await playwright.request.newContext({ baseURL });
  const kitchenApi = await playwright.request.newContext({ baseURL });
  await staffLogin(waiter, restaurant, "waiter");
  await staffLogin(kitchenApi, restaurant, "kitchen");
  await cookHistory(waiter, kitchenApi, restaurant);

  // O cliente pede um chope; com o pedido aguardando o garçom, ainda não há previsão.
  const { session, joinCode } = await openTable(waiter, restaurant, "Mesa 2");
  const customer = await (await browser.newContext()).newPage();
  const customerErrors = collectErrors(customer);
  await joinAndOpenTab(customer, restaurant, "Mesa 2", joinCode, "Dani");
  await customer.getByRole("button", { name: "Adicionar Chope" }).click();
  await customer.getByRole("button", { name: /Ver pedido/ }).click();
  await customer.getByRole("button", { name: "Enviar pedido" }).click();
  await customer.getByRole("button", { name: "Pedidos", exact: true }).click();
  await expect(customer.getByText("Aguardando o garçom").first()).toBeVisible();
  await expect(customer.getByText(/Sai em/)).toHaveCount(0);

  // Confirmado, o pedido vai para a fila e o cliente vê quando deve sair.
  const [dani] = await tabsOf(waiter, restaurant, session.id);
  expect((await waiter.post(restaurant.api(`/api/staff/tabs/${dani.id}/approve?role=waiter`), json({}))).ok()).toBe(true);
  await expect(customer.getByText("Sai em ~1 min")).toBeVisible({ timeout: 10_000 });
  await checkBothThemes(customer);
  expect(customerErrors).toEqual([]);

  // A cozinha começa o chope: passa logo do tempo de 9 em cada 10 preparos e fica marcado.
  const kitchen = await (await browser.newContext()).newPage();
  await kitchen.goto(restaurant.screen("cozinha"));
  await fillStaffLogin(kitchen, restaurant.staffNames.kitchen, restaurant.pins.kitchen);
  const kitchenErrors = collectErrors(kitchen);
  await kitchen.getByRole("button", { name: "Começar Chope da Mesa 2" }).click();
  await expect(kitchen.getByRole("button", { name: "Chope da Mesa 2 está pronto" })).toBeVisible();
  // A hora da tela anda de 30 em 30 s; ao abrir de novo, ela já é a de agora.
  await kitchen.waitForTimeout(PREP_MS * 2);
  await kitchen.reload();
  // Os chopes do histórico também estão na tela, prontos na Mesa 1.
  const ticket = kitchen
    .getByRole("listitem")
    .filter({ has: kitchen.getByRole("heading", { name: "1× Chope" }) })
    .filter({ hasText: "Mesa 2 ·" });
  await expect(ticket.getByText("Atrasado", { exact: true })).toBeVisible();
  await expect(ticket.getByText(/Passou de 1 min/)).toBeVisible();
  await checkBothThemes(kitchen);
  expect(kitchenErrors).toEqual([]);

  // O gerente vê os gargalos, com quantos preparos sustentam cada número.
  const manager = await (await browser.newContext()).newPage();
  await staffLogin(manager.request, restaurant, "manager");
  await manager.goto(restaurant.screen("gerente"));
  const managerErrors = collectErrors(manager);
  await manager.getByRole("button", { name: "Números", exact: true }).click();
  const panel = manager.getByRole("region", { name: "Gargalos da cozinha" });
  await expect(panel).toBeVisible();
  const items = panel.getByRole("region", { name: "Itens mais demorados" });
  await expect(items.getByRole("row", { name: /Chope/ })).toContainText(`${HISTORY} preparos`);
  await expect(panel.getByRole("region", { name: "Estações" }).getByRole("rowheader", { name: "Bar" })).toBeVisible();
  await checkBothThemes(manager);
  await manager.setViewportSize({ width: 320, height: 640 });
  await expectNoHorizontalScroll(manager);
  expect(managerErrors).toEqual([]);

  await waiter.dispose();
  await kitchenApi.dispose();
});

test("sem histórico, o cliente não vê previsão e o gerente vê o aviso", async ({ browser, playwright, baseURL, restaurant }) => {
  const waiter = await playwright.request.newContext({ baseURL });
  await staffLogin(waiter, restaurant, "waiter");
  const { session, joinCode } = await openTable(waiter, restaurant, "Mesa 4");
  const customer = await (await browser.newContext()).newPage();
  await joinAndOpenTab(customer, restaurant, "Mesa 4", joinCode, "Rui");
  await customer.getByRole("button", { name: "Adicionar Chope" }).click();
  await customer.getByRole("button", { name: /Ver pedido/ }).click();
  await customer.getByRole("button", { name: "Enviar pedido" }).click();
  await customer.getByRole("button", { name: "Pedidos", exact: true }).click();
  const [rui] = await tabsOf(waiter, restaurant, session.id);
  expect((await waiter.post(restaurant.api(`/api/staff/tabs/${rui.id}/approve?role=waiter`), json({}))).ok()).toBe(true);
  await expect(customer.getByText("Na fila")).toBeVisible({ timeout: 10_000 });
  await expect(customer.getByText(/Sai em/)).toHaveCount(0);
  await waiter.dispose();

  const manager = await (await browser.newContext()).newPage();
  await staffLogin(manager.request, restaurant, "manager");
  await manager.goto(restaurant.screen("gerente"));
  await manager.getByRole("button", { name: "Números", exact: true }).click();
  await expect(manager.getByText(/Ainda sem dados suficientes/)).toBeVisible();
});
