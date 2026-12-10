import { readFile } from "node:fs/promises";
import { collectErrors, expect, openOwnRestaurant, staffLogin, test } from "./fixtures";

test("o gerente muda o nome do restaurante", async ({ page, restaurant }) => {
  await staffLogin(page.request, restaurant, "manager");
  await page.goto(restaurant.screen("gerente"));
  const errors = collectErrors(page);
  await page.getByRole("button", { name: "Ajustes" }).click();
  await page.getByRole("textbox", { name: "Nome do restaurante" }).fill("Cantina da Esquina");
  await page.getByRole("button", { name: "Salvar ajustes" }).click();
  await expect(page.getByText("Ajustes salvos.")).toBeVisible();
  await expect(page.getByRole("banner").getByText("Cantina da Esquina")).toBeVisible();
  // O endereço continua o mesmo.
  expect((await (await page.request.get(restaurant.api("/api/menu"))).status())).toBe(200);
  expect(errors).toEqual([]);
});

test("o dono exclui um restaurante, que some de vez", async ({ page }) => {
  const { slug } = await openOwnRestaurant(page);
  await page.goto("/conta");
  await page.getByRole("button", { name: "Excluir restaurante Casa Teste" }).click();
  const form = page.getByRole("form", { name: "Excluir Casa Teste para sempre" });
  await expect(form.getByRole("button", { name: "Excluir para sempre" })).toBeDisabled();
  await form.getByRole("textbox", { name: /Para confirmar, digite/ }).fill(slug);
  await form.getByRole("button", { name: "Excluir para sempre" }).click();
  await expect(page.getByRole("heading", { name: "Cadastre o seu restaurante" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Seus restaurantes" })).toHaveCount(0);
  expect((await page.request.get(`/api/menu?r=${slug}`)).status()).toBe(404);
});

test("o dono exclui a conta com a senha, e os restaurantes vão junto", async ({ page }) => {
  const { slug, email, password } = await openOwnRestaurant(page);
  await page.goto("/conta");
  await page.getByRole("button", { name: "Excluir minha conta" }).click();
  const form = page.getByRole("form", { name: "Excluir minha conta" });

  // Senha errada não apaga nada.
  await form.getByLabel("Sua senha").fill("senha-errada-1");
  await form.getByRole("button", { name: "Excluir conta para sempre" }).click();
  await expect(form.getByRole("alert")).toHaveText("Senha errada.");
  expect((await page.request.get(`/api/menu?r=${slug}`)).status()).toBe(200);

  await form.getByLabel("Sua senha").fill(password);
  await form.getByRole("button", { name: "Excluir conta para sempre" }).click();
  await expect(page).toHaveURL("/entrar");
  expect((await page.request.get(`/api/menu?r=${slug}`)).status()).toBe(404);

  // A conta não existe mais.
  await page.getByRole("textbox", { name: "E-mail" }).fill(email);
  await page.getByLabel("Senha", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Entrar na conta" }).click();
  await expect(page.getByText("E-mail ou senha errados.")).toBeVisible();
});

test("o dono corrige o nome e baixa os próprios dados", async ({ page }) => {
  const { slug, email } = await openOwnRestaurant(page);
  await page.goto("/conta");
  const errors = collectErrors(page);

  await page.getByRole("textbox", { name: "Seu nome" }).fill("Dona Maria");
  await page.getByRole("button", { name: "Salvar nome" }).click();
  await expect(page.getByRole("main").getByRole("status").getByText("Nome salvo.")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: "Olá, Dona Maria" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Olá, Dona Maria" })).toBeVisible();

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Baixar meus dados" }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^pede-ai-meus-dados-\d{4}-\d{2}-\d{2}\.json$/);
  const data = JSON.parse(await readFile(await download.path(), "utf8"));
  expect(data.account).toMatchObject({ name: "Dona Maria", email });
  expect(data.restaurants.map((entry: { slug: string }) => entry.slug)).toEqual([slug]);
  expect(JSON.stringify(data)).not.toMatch(/pinKey|joinCode|password/);
  expect(errors).toEqual([]);
});
