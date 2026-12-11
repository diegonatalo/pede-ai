import type { Page } from "@playwright/test";
import { collectErrors, expect, fillStaffLogin, test } from "./fixtures";

const loginOnScreen = async (page: Page, path: string, name: string, pin: string) => {
  await page.goto(path);
  await fillStaffLogin(page, name, pin);
};

/** Os nomes que a tela de entrada oferece. */
const loginNames = (page: Page) => page.getByRole("combobox", { name: "Quem é você?" }).getByRole("option").allTextContents();

test("o gerente cadastra um garçom, que entra com o próprio PIN e perde o acesso ao ser desativado", async ({
  browser,
  restaurant,
}) => {
  const name = "Bruno";
  const manager = await (await browser.newContext()).newPage();
  await loginOnScreen(manager, restaurant.screen("gerente"), restaurant.ownerName, restaurant.pins.manager);
  await expect(manager.getByRole("heading", { level: 1, name: `Gerente · ${restaurant.ownerName}` })).toBeVisible();
  const errors = collectErrors(manager);

  await manager.getByRole("button", { name: "Equipe" }).click();
  await manager.getByRole("textbox", { name: "Nome" }).fill(name);
  await manager.getByRole("combobox", { name: "Papel" }).selectOption("waiter");
  await manager.getByRole("button", { name: "Cadastrar" }).click();
  const pinBox = manager.getByRole("status", { name: `PIN de ${name}` });
  await expect(pinBox).toBeVisible();
  const pin = (await pinBox.locator("p.font-mono [aria-hidden=true]").textContent())?.trim() ?? "";
  expect(pin).toMatch(/^\d{6}$/);
  await manager.getByRole("button", { name: "Já anotei" }).click();
  await expect(pinBox).toHaveCount(0);

  // O garçom novo entra no próprio aparelho e aparece pelo nome.
  const waiter = await (await browser.newContext()).newPage();
  await loginOnScreen(waiter, restaurant.screen("garcom"), name, pin);
  await expect(waiter.getByRole("heading", { level: 1, name: `Garçom · ${name}` })).toBeVisible();

  // Desativado: perde o acesso na hora, mesmo com o cookie ainda válido, e some da entrada.
  await manager.getByRole("button", { name: `Desativar ${name}` }).click();
  await expect(manager.getByText(`Garçom · desativado`).first()).toBeVisible();
  await waiter.reload();
  await expect(waiter.getByLabel("PIN")).toBeVisible();
  expect(await loginNames(waiter)).not.toContain(name);

  // Remover de vez: pede confirmação, e o nome sai da lista da equipe.
  const team = manager.getByRole("list", { name: "Equipe" });
  await manager.getByRole("button", { name: `Remover ${name} da equipe` }).click();
  await manager.getByRole("button", { name: "Cancelar" }).click();
  await expect(manager.getByRole("button", { name: `Remover ${name} da equipe` })).toBeFocused();
  await manager.getByRole("button", { name: `Remover ${name} da equipe` }).click();
  await manager.getByRole("button", { name: "Remover de vez" }).click();
  await expect(manager.getByRole("status").getByText(`${name} saiu da equipe.`)).toBeVisible();
  await expect(team.getByText(name, { exact: true })).toHaveCount(0);

  expect(errors).toEqual([]);
});

test("o PIN novo derruba quem entrou com o anterior; o gerente que troca o próprio PIN continua", async ({
  browser,
  restaurant,
}) => {
  const name = "Dora";
  const manager = await (await browser.newContext()).newPage();
  await loginOnScreen(manager, restaurant.screen("gerente"), restaurant.ownerName, restaurant.pins.manager);
  await expect(manager.getByRole("heading", { level: 1, name: `Gerente · ${restaurant.ownerName}` })).toBeVisible();
  const errors = collectErrors(manager);

  await manager.getByRole("button", { name: "Equipe" }).click();
  await manager.getByRole("textbox", { name: "Nome" }).fill(name);
  await manager.getByRole("combobox", { name: "Papel" }).selectOption("waiter");
  await manager.getByRole("button", { name: "Cadastrar" }).click();
  const readPin = async (who: string) => {
    const box = manager.getByRole("status", { name: `PIN de ${who}` });
    await expect(box).toBeVisible();
    const pin = (await box.locator("p.font-mono [aria-hidden=true]").textContent())?.trim() ?? "";
    await manager.getByRole("button", { name: "Já anotei" }).click();
    return pin;
  };
  const oldPin = await readPin(name);

  const waiter = await (await browser.newContext()).newPage();
  await loginOnScreen(waiter, restaurant.screen("garcom"), name, oldPin);
  await expect(waiter.getByRole("heading", { level: 1, name: `Garçom · ${name}` })).toBeVisible();

  // PIN trocado (por suspeita de vazamento): quem entrou com o anterior sai na hora.
  await manager.getByRole("button", { name: `Novo PIN para ${name}` }).click();
  const newPin = await readPin(name);
  expect(newPin).not.toBe(oldPin);
  await waiter.reload();
  await expect(waiter.getByLabel("PIN")).toBeVisible();
  await fillStaffLogin(waiter, name, newPin);
  await expect(waiter.getByRole("heading", { level: 1, name: `Garçom · ${name}` })).toBeVisible();

  // O gerente troca o próprio PIN e continua neste aparelho.
  await manager.getByRole("button", { name: `Novo PIN para ${restaurant.ownerName}` }).click();
  await readPin(restaurant.ownerName);
  await manager.reload();
  await expect(manager.getByRole("heading", { level: 1, name: `Gerente · ${restaurant.ownerName}` })).toBeVisible();

  expect(errors).toEqual([]);
});

test("a entrada do gerente só oferece quem é gerente", async ({ page, restaurant }) => {
  await page.goto(restaurant.screen("gerente"));
  await expect(page.getByLabel("PIN")).toBeVisible();
  expect(await loginNames(page)).toEqual(["Escolha o seu nome", restaurant.ownerName]);
});

test("PINs errados bloqueiam só a pessoa neste aparelho, e o resto da equipe continua entrando", async ({ browser, restaurant }) => {
  const attacker = await (await browser.newContext()).newPage();
  await attacker.goto(restaurant.screen("garcom"));
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    await fillStaffLogin(attacker, restaurant.staffNames.waiter, String(100000 + attempt));
    // a resposta chegou quando o campo do PIN se apaga
    await expect(attacker.getByLabel("PIN")).toHaveValue("");
    await expect(attacker.getByText(/^PIN errado|^Muitos/)).toHaveText("PIN errado.");
  }
  // o 4º avisa que o próximo bloqueia; o 5º já diz que bloqueou e quanto esperar (só deste
  // endereço: de outro, o PIN certo entra)
  await fillStaffLogin(attacker, restaurant.staffNames.waiter, "100004");
  await expect(attacker.getByText(/^PIN errado|^Muitos/)).toHaveText("PIN errado. Mais um erro bloqueia o login desta pessoa neste aparelho.");
  await fillStaffLogin(attacker, restaurant.staffNames.waiter, "100005");
  await expect(attacker.getByText(/^PIN errado|^Muitos/)).toHaveText(
    /^Muitos PINs errados para esta pessoa neste aparelho\. Espere \d+ (minutos?|horas?)( e \d+ minutos?)? e confira o seu PIN com o gerente\. Libera (amanhã )?às \d\d:\d\d\.$/,
  );
  // o foco volta ao campo do PIN, que foi apagado
  await expect(attacker.getByLabel("PIN")).toBeFocused();
  await fillStaffLogin(attacker, restaurant.staffNames.waiter, restaurant.pins.waiter);
  await expect(attacker.getByText("Muitos PINs errados para esta pessoa neste aparelho.", { exact: false })).toBeVisible();

  const kitchen = await (await browser.newContext()).newPage();
  await loginOnScreen(kitchen, restaurant.screen("cozinha"), restaurant.staffNames.kitchen, restaurant.pins.kitchen);
  await expect(kitchen.getByRole("heading", { name: /^Novos/ })).toBeVisible();
});

test("o gerente vê os PINs errados e destrava a pessoa, que entra com o PIN de sempre", async ({ browser, restaurant }) => {
  const waiterName = restaurant.staffNames.waiter;
  // Endereço próprio: o limite por endereço é dividido com os outros testes.
  const ip = `198.51.100.${Math.floor(Math.random() * 250) + 1}-${Date.now() % 1e6}`;
  const device = await (await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": ip } })).newPage();
  await device.goto(restaurant.screen("garcom"));
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    await fillStaffLogin(device, waiterName, String(200000 + attempt));
    await expect(device.getByLabel("PIN")).toHaveValue("");
    await expect(device.getByText(/^PIN errado/)).toBeVisible();
  }
  await fillStaffLogin(device, waiterName, "200005");
  await expect(device.getByText("Muitos PINs errados para esta pessoa neste aparelho.", { exact: false })).toBeVisible();
  await fillStaffLogin(device, waiterName, restaurant.pins.waiter);
  await expect(device.getByText("Muitos PINs errados para esta pessoa neste aparelho.", { exact: false })).toBeVisible();

  const manager = await (await browser.newContext()).newPage();
  await loginOnScreen(manager, restaurant.screen("gerente"), restaurant.ownerName, restaurant.pins.manager);
  await expect(manager.getByRole("heading", { level: 1, name: `Gerente · ${restaurant.ownerName}` })).toBeVisible();
  const errors = collectErrors(manager);
  await manager.getByRole("button", { name: "Equipe" }).click();
  await expect(manager.getByText("Garçom · 5 PINs errados")).toBeVisible();
  await manager.getByRole("button", { name: `Destravar PIN de ${waiterName}` }).click();
  await expect(manager.getByRole("status").filter({ hasText: `${waiterName} pode entrar de novo` })).toBeVisible();
  await expect(manager.getByRole("button", { name: `Destravar PIN de ${waiterName}` })).toHaveCount(0);

  // Do mesmo aparelho e endereço, o PIN de sempre volta a funcionar na hora.
  await fillStaffLogin(device, waiterName, restaurant.pins.waiter);
  await expect(device.getByRole("heading", { level: 1, name: `Garçom · ${waiterName}` })).toBeVisible();
  expect(errors).toEqual([]);
});

test("o gerente pode usar a tela do garçom com o próprio PIN", async ({ page, restaurant }) => {
  await loginOnScreen(page, restaurant.screen("garcom"), restaurant.ownerName, restaurant.pins.manager);
  await expect(page.getByRole("heading", { level: 1, name: `Garçom · ${restaurant.ownerName}` })).toBeVisible();
});
