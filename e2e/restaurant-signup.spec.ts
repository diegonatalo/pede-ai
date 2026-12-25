import { collectErrors, confirmByEmail, expect, fillSignUp, fillStaffLogin, test, title } from "./fixtures";

// Conta e endereço novos a cada execução: os testes podem rodar de novo contra o mesmo servidor.
const unique = () => `${Date.now() % 1e8}${Math.floor(Math.random() * 1e3)}`;

test("o dono cadastra o restaurante, entra como gerente pela conta e a equipe usa o PIN dele", async ({
  page,
  browser,
  restaurant,
}) => {
  const id = unique();
  const slug = `cantina-${id}`;
  const errors = collectErrors(page);

  const email = `dono-${id}@exemplo.com`;
  await page.goto("/entrar");
  await fillSignUp(page, "Diego", email);
  await confirmByEmail(page, email);
  await expect(title(page, "Olá, Diego")).toBeVisible();

  await expect(page.getByRole("heading", { name: "Cadastre o seu restaurante" })).toBeVisible();
  await page.getByRole("textbox", { name: "Nome do restaurante" }).fill("Cantina Teste");
  await page.getByRole("textbox", { name: "Endereço" }).fill(slug);
  await page.getByRole("button", { name: "Criar restaurante" }).click();

  const pinBox = page.getByRole("status", { name: "PIN de gerente de Cantina Teste" });
  await expect(pinBox).toBeVisible();
  const pin = (await pinBox.locator("p.font-mono [aria-hidden=true]").textContent())?.trim() ?? "";
  expect(pin).toMatch(/^\d{6}$/);
  await page.getByRole("button", { name: "Já anotei" }).click();
  await expect(page.getByRole("list", { name: "Seus restaurantes" })).toContainText(`/r/${slug}`);

  // Endereço já usado: o servidor explica.
  await page.getByRole("textbox", { name: "Nome do restaurante" }).fill("Outra Cantina");
  await page.getByRole("textbox", { name: "Endereço" }).fill(slug);
  await page.getByRole("button", { name: "Criar restaurante" }).click();
  await expect(page.getByRole("form", { name: "Cadastrar restaurante" }).getByRole("alert")).toHaveText(
    "Esse endereço já está em uso. Escolha outro.",
  );

  // Pela conta, o dono entra como gerente sem digitar o PIN.
  await page.getByRole("button", { name: "Abrir a tela do gerente de Cantina Teste" }).click();
  await expect(page).toHaveURL(`/r/${slug}/gerente`);
  await expect(page.getByRole("heading", { level: 1, name: "Gerente · Diego" })).toBeVisible();
  // Há erro esperado no console: o 409 do endereço repetido.
  expect(errors.filter((message) => !message.includes("409"))).toEqual([]);

  // Num aparelho do restaurante: o PIN de outro restaurante não entra; o do dono, sim.
  const device = await (await browser.newContext()).newPage();
  await device.goto(`/r/${slug}/garcom`);
  await fillStaffLogin(device, "Diego", restaurant.pins.waiter);
  await expect(device.getByText("PIN errado.")).toBeVisible();
  await fillStaffLogin(device, "Diego", pin);
  await expect(device.getByRole("heading", { level: 1, name: "Garçom · Diego" })).toBeVisible();

  // Sair da conta fecha a tela do gerente neste aparelho; a do garçom, no outro, continua.
  await page.goto("/conta");
  await page.getByRole("button", { name: "Sair", exact: true }).click();
  await expect(page).toHaveURL("/entrar");
  await page.goto(`/r/${slug}/gerente`);
  await expect(page.getByRole("combobox", { name: "Quem é você?" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: "Gerente · Diego" })).toHaveCount(0);
  await device.reload();
  await expect(device.getByRole("heading", { level: 1, name: "Garçom · Diego" })).toBeVisible();
});
