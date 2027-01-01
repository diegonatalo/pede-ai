import type { Page } from "@playwright/test";
import { collectErrors, expect, fillStaffLogin, joinAndOpenTab, json, staffLogin, test, title } from "./fixtures";

/** Abre a mesa pela tela do garçom e lê o código mostrado. */
const openTableOnScreen = async (waiter: Page, label: string) => {
  await waiter.getByRole("button", { name: "Mesas" }).click();
  await waiter.getByRole("button", { name: `Abrir a ${label}` }).click();
  // o código vem escrito dígito por dígito para o leitor de tela ("Código da Mesa 1: 0 0 6 6")
  const code = waiter.getByText(new RegExp(`^Código da ${label}:`));
  await expect(code).toBeAttached();
  return ((await code.textContent()) ?? "").split(":")[1].replace(/\s/g, "");
};

test("o garçom abre a mesa, confirma, entrega, recebe e fecha", async ({ browser, playwright, baseURL, restaurant }) => {
  const waiter = await (await browser.newContext()).newPage();
  const customer = await (await browser.newContext()).newPage();

  // Login: PIN errado é recusado; o certo abre a tela.
  await waiter.goto(restaurant.screen("garcom"));
  await expect(title(waiter, "Garçom")).toBeVisible();
  await fillStaffLogin(waiter, restaurant.staffNames.waiter, "999999");
  await expect(waiter.getByText("PIN errado.")).toBeVisible();
  await fillStaffLogin(waiter, restaurant.staffNames.waiter, restaurant.pins.waiter);
  await expect(waiter.getByRole("button", { name: "Agora" })).toBeVisible();
  // Daqui em diante, nenhum erro no console (o 401 do PIN errado acima é esperado).
  const errors = collectErrors(waiter);

  const code = await openTableOnScreen(waiter, "Mesa 2");
  expect(code).toMatch(/^\d{6}$/);

  await joinAndOpenTab(customer, restaurant, "Mesa 2", code, "Bruno");
  await customer.getByRole("button", { name: "Adicionar Chope" }).click();
  await customer.getByRole("button", { name: /Ver pedido/ }).click();
  await customer.getByRole("button", { name: "Enviar pedido" }).click();
  await expect(customer.getByText("Aguardando o garçom")).toBeVisible();

  // O pedido aparece sozinho na aba Agora.
  await waiter.getByRole("button", { name: "Agora" }).click();
  await waiter.getByRole("button", { name: "Confirmar comanda de Bruno" }).click({ timeout: 10_000 });
  await expect(customer.getByText("Na fila")).toBeVisible({ timeout: 10_000 });

  // A cozinha (ainda sem tela) prepara pela API.
  const kitchen = await playwright.request.newContext({ baseURL });
  await staffLogin(kitchen, restaurant, "kitchen");
  const view = await (await customer.request.get(restaurant.api("/api/customer"))).json();
  const chope = view.items.find((item: { menuItemId: string }) => item.menuItemId === restaurant.item("Chope"));
  for (const to of ["preparing", "ready"]) {
    expect((await kitchen.post(restaurant.api(`/api/staff/items/${chope.id}/status?role=kitchen`), json({ to }))).ok()).toBe(true);
  }

  await waiter.getByRole("button", { name: "Retirei Chope da Mesa 2" }).click({ timeout: 10_000 });
  // Tocou por engano: devolve ao balcão, e o foco fica no mesmo cartão.
  await waiter.getByRole("button", { name: "Devolver ao balcão: Chope da Mesa 2" }).click();
  await expect(waiter.getByRole("button", { name: "Retirei Chope da Mesa 2" })).toBeFocused();
  await waiter.getByRole("button", { name: "Retirei Chope da Mesa 2" }).click();
  await waiter.getByRole("button", { name: "Entreguei Chope da Mesa 2" }).click();
  await expect(customer.getByText("Entregue", { exact: true })).toBeVisible({ timeout: 10_000 });

  // Recebe e fecha a mesa; o celular do cliente fica sabendo.
  await waiter.getByRole("button", { name: "Mesas" }).click();
  // O Bruno não quer pagar o serviço: a conta dele fica só com o Chope.
  await customer.getByRole("button", { name: "Conta", exact: true }).click();
  await expect(customer.getByText("Taxa de serviço (10%)")).toBeVisible();
  await waiter.getByRole("button", { name: "Ver comanda de Bruno (Mesa 2)" }).click();
  await waiter.getByRole("button", { name: "Tirar a taxa de serviço: comanda de Bruno (Mesa 2)" }).click();
  await expect(waiter.getByRole("button", { name: "Cobrar a taxa de serviço: comanda de Bruno (Mesa 2)" })).toBeFocused();
  await expect(customer.getByText(/Taxa de serviço/)).toHaveCount(0, { timeout: 10_000 });
  // São duas pessoas na comanda, e não uma: o garçom corrige, e o celular acompanha.
  await expect(customer.getByText("1 pessoa", { exact: true })).toBeVisible();
  await waiter.getByRole("button", { name: "Corrigir pessoas: comanda de Bruno (Mesa 2)" }).click();
  await waiter.getByRole("button", { name: "Uma pessoa a mais" }).click();
  await waiter.getByRole("button", { name: "Salvar pessoas" }).click();
  await expect(waiter.getByRole("button", { name: "Corrigir pessoas: comanda de Bruno (Mesa 2)" })).toBeFocused();
  await expect(customer.getByText("2 pessoas", { exact: true })).toBeVisible({ timeout: 10_000 });
  await waiter.getByRole("button", { name: "Marcar como paga a comanda de Bruno (Mesa 2)" }).click();
  await expect(waiter.getByText(/^Recebeu R\$\s13,00 de Bruno\?$/)).toBeVisible();
  await waiter.getByRole("button", { name: "Confirmar: marcar como paga a comanda de Bruno (Mesa 2)" }).click();
  await waiter.getByRole("button", { name: "Fechar a Mesa 2" }).click();
  await expect(waiter.getByRole("button", { name: "Abrir a Mesa 2" })).toBeVisible();
  await expect(customer.getByRole("heading", { name: "Mesa fechada. Obrigado pela visita!" })).toBeVisible({
    timeout: 10_000,
  });

  expect(errors).toEqual([]);
});

test("o login vale para o navegador até sair", async ({ page, restaurant }) => {
  await staffLogin(page.request, restaurant, "waiter");
  await page.goto(restaurant.screen("garcom"));
  await expect(page.getByRole("button", { name: "Agora" })).toBeVisible();
  await page.getByRole("button", { name: "Sair" }).click();
  await expect(page.getByLabel("PIN")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("PIN")).toBeVisible();
});

test("sem as chaves de aviso no servidor, a tela do garçom não oferece avisos", async ({ page, restaurant }) => {
  const { api } = restaurant;
  await staffLogin(page.request, restaurant, "waiter");
  expect(await (await page.request.get(api("/api/staff/push?role=waiter"))).json()).toEqual({ publicKey: null });
  // Sem as chaves no servidor, a inscrição é recusada antes de olhar o conteúdo.
  const subscription = { endpoint: "aparelho-de-teste", keys: { p256dh: "chave", auth: "segredo" } };
  expect((await page.request.post(api("/api/staff/push?role=waiter"), json({ subscription }))).status()).toBe(400);
  await page.goto(restaurant.screen("garcom"));
  await expect(page.getByRole("button", { name: "Agora" })).toBeVisible();
  await expect(page.getByRole("button", { name: /avisos/i })).toHaveCount(0);
});

test("a cozinha não se inscreve para avisos do garçom", async ({ request, restaurant }) => {
  await staffLogin(request, restaurant, "kitchen");
  expect((await request.get(restaurant.api("/api/staff/push?role=kitchen"))).status()).toBe(403);
});
