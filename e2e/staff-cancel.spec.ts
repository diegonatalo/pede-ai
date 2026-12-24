import type { APIRequestContext, Page } from "@playwright/test";
import {
  collectErrors,
  expect,
  joinAndOpenTab,
  json,
  openTable,
  staffLogin,
  tabsOf,
  test,
  type TestRestaurant,
} from "./fixtures";

/** O cliente manda um pedido pela tela, com um de cada item. */
const orderOnScreen = async (customer: Page, items: string[]) => {
  await customer.getByRole("button", { name: "Cardápio", exact: true }).click();
  for (const name of items) await customer.getByRole("button", { name: `Adicionar ${name}` }).click();
  await customer.getByRole("button", { name: /Ver pedido/ }).click();
  await customer.getByRole("button", { name: "Enviar pedido" }).click();
  await expect(customer.getByText("Pedido enviado!")).toBeVisible();
};

/** Uma página logada numa tela da equipe. */
const staffPage = async (page: Page, restaurant: TestRestaurant, role: "waiter" | "kitchen" | "manager", path: string) => {
  await staffLogin(page.request, restaurant, role);
  await page.goto(restaurant.screen(path));
};

const setup = async (staff: APIRequestContext, customer: Page, restaurant: TestRestaurant, table: string, name: string) => {
  await staffLogin(staff, restaurant, "waiter");
  const { session, joinCode } = await openTable(staff, restaurant, table);
  await joinAndOpenTab(customer, restaurant, table, joinCode, name);
  return session.id;
};

test("o garçom recusa o primeiro pedido, e o cliente vê o motivo e pede de novo", async ({ browser, playwright, baseURL, restaurant }) => {
  const staff = await playwright.request.newContext({ baseURL });
  const customer = await (await browser.newContext()).newPage();
  await setup(staff, customer, restaurant, "Mesa 2", "Bruno");
  await orderOnScreen(customer, ["Chope"]);

  const waiter = await (await browser.newContext()).newPage();
  await staffPage(waiter, restaurant, "waiter", "garcom");
  const errors = collectErrors(waiter);
  await waiter.getByRole("button", { name: "Recusar o pedido de Bruno (Mesa 2)" }).click();
  await waiter.getByRole("button", { name: "Não encontrei na mesa" }).click();
  await expect(waiter.getByRole("heading", { name: "Mesa 2 · Bruno" })).toHaveCount(0);
  // o cartão sumiu: o foco fica no título da seção, e não no <body>
  await expect(waiter.getByRole("heading", { name: /^Confirmar pedidos/ })).toBeFocused();

  await expect(customer.getByText(/O garçom não encontrou você na mesa/)).toBeVisible({ timeout: 10_000 });
  // A comanda continua aberta, e o próximo pedido também espera a confirmação.
  await orderOnScreen(customer, ["Caipirinha"]);
  await expect(customer.getByText("Aguardando o garçom")).toBeVisible();
  await expect(waiter.getByRole("button", { name: "Confirmar comanda de Bruno" })).toBeVisible({ timeout: 10_000 });
  expect(errors).toEqual([]);
});

test("a cozinha recusa o que acabou, tira do cardápio, e o garçom avisa a mesa", async ({ browser, playwright, baseURL, restaurant }) => {
  const staff = await playwright.request.newContext({ baseURL });
  const customer = await (await browser.newContext()).newPage();
  const sessionId = await setup(staff, customer, restaurant, "Mesa 3", "Lia");
  await orderOnScreen(customer, ["Tiramisù"]);
  const [lia] = await tabsOf(staff, restaurant, sessionId);
  expect((await staff.post(restaurant.api(`/api/staff/tabs/${lia.id}/approve?role=waiter`), json({}))).ok()).toBe(true);

  const kitchen = await (await browser.newContext()).newPage();
  await staffPage(kitchen, restaurant, "kitchen", "cozinha");
  const errors = collectErrors(kitchen);
  await kitchen.getByRole("button", { name: "Acabou Tiramisù: recusar o pedido da Mesa 3" }).click();
  await kitchen.getByRole("button", { name: "Recusar e tirar do cardápio" }).click();
  await expect(kitchen.getByText("Tiramisù recusado e fora do cardápio. O garçom vai avisar a mesa.")).toBeVisible();

  await expect(customer.getByText("Este item acabou.")).toBeVisible({ timeout: 10_000 });
  await customer.getByRole("button", { name: "Cardápio", exact: true }).click();
  await expect(customer.getByRole("button", { name: "Adicionar Tiramisù" })).toHaveCount(0);

  const waiter = await (await browser.newContext()).newPage();
  await staffPage(waiter, restaurant, "waiter", "garcom");
  await expect(waiter.getByRole("heading", { name: "Acabou: 1× Tiramisù" })).toBeVisible();
  await waiter.getByRole("button", { name: "Avisei a Mesa 3 que acabou Tiramisù" }).click();
  await expect(waiter.getByRole("heading", { name: /^Avisar a mesa/ })).toHaveCount(0);
  await waiter.reload();
  await expect(waiter.getByRole("heading", { name: /^Confirmar pedidos/ })).toBeVisible();
  await expect(waiter.getByRole("heading", { name: /^Avisar a mesa/ })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("com o preparo começado, só o gerente cancela; a cozinha é avisada e os números contam o motivo", async ({
  browser,
  playwright,
  baseURL,
  restaurant,
}) => {
  const staff = await playwright.request.newContext({ baseURL });
  const customer = await (await browser.newContext()).newPage();
  const sessionId = await setup(staff, customer, restaurant, "Mesa 4", "Caio");
  await orderOnScreen(customer, ["Lasanha à bolonhesa", "Chope"]);
  const [caio] = await tabsOf(staff, restaurant, sessionId);
  expect((await staff.post(restaurant.api(`/api/staff/tabs/${caio.id}/approve?role=waiter`), json({}))).ok()).toBe(true);

  const kitchen = await (await browser.newContext()).newPage();
  await staffPage(kitchen, restaurant, "kitchen", "cozinha");
  await kitchen.getByRole("button", { name: "Começar Lasanha à bolonhesa da Mesa 4" }).click();
  await expect(kitchen.getByRole("button", { name: "Lasanha à bolonhesa da Mesa 4 está pronto" })).toBeVisible();

  // O garçom ainda cancela o chope, que não começou, mas não a lasanha nem a comanda.
  const waiter = await (await browser.newContext()).newPage();
  await staffPage(waiter, restaurant, "waiter", "garcom");
  await waiter.getByRole("button", { name: "Mesas" }).click();
  await waiter.getByRole("button", { name: "Ver comanda de Caio (Mesa 4)" }).click();
  await expect(waiter.getByText(/Em preparo · Só o gerente cancela/)).toBeVisible();
  await expect(waiter.getByRole("button", { name: "Cancelar comanda de Caio (Mesa 4)" })).toHaveCount(0);
  await waiter.getByRole("button", { name: "Cancelar: Chope de Caio (Mesa 4)" }).click();
  await waiter.getByRole("button", { name: "Pedido errado" }).click();
  await expect(waiter.getByText("Cancelado · Pedido errado")).toBeVisible();
  expect(await waiter.evaluate(() => document.activeElement?.tagName)).not.toBe("BODY");

  const manager = await (await browser.newContext()).newPage();
  await staffPage(manager, restaurant, "manager", "gerente");
  const errors = collectErrors(manager);
  await manager.getByRole("button", { name: "Ver comanda de Caio (Mesa 4)" }).click();
  await manager.getByRole("button", { name: "Cancelar comanda de Caio (Mesa 4)" }).click();
  await manager.getByRole("button", { name: "Cliente desistiu" }).click();
  await expect(manager.getByText("Cancelada", { exact: true })).toBeVisible();

  await expect(kitchen.getByRole("region", { name: "Cancelados: pode parar" })).toContainText("1× Lasanha à bolonhesa", {
    timeout: 10_000,
  });
  await customer.getByRole("button", { name: "Conta", exact: true }).click();
  await expect(customer.getByText("Comanda cancelada pelo restaurante. Não há nada a pagar.")).toBeVisible({ timeout: 10_000 });

  // Sem nada a receber, a mesa fecha; e o motivo aparece nos números.
  await manager.getByRole("button", { name: "Fechar a Mesa 4" }).click();
  await expect(manager.getByRole("button", { name: "Abrir a Mesa 4" })).toBeVisible();
  await manager.getByRole("button", { name: "Números" }).click();
  const reasons = manager.getByRole("region", { name: "Cancelamentos" });
  await expect(reasons).toContainText("Cliente desistiu1");
  await expect(reasons).toContainText("Pedido errado1");
  expect(errors).toEqual([]);
});
