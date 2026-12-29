import type { Page } from "@playwright/test";
import { expectNoA11yViolations } from "./axe";
import {
  PASSWORD,
  collectErrors,
  confirmByEmail,
  expect,
  fillSignUp,
  json,
  signUpByApi,
  test,
  title,
  uniqueEmail,
} from "./fixtures";
import { SUBJECTS, emailTo } from "./outbox";

/** Entra pela tela de entrar. */
const signIn = async (page: Page, email: string, password = PASSWORD) => {
  await page.getByRole("textbox", { name: "E-mail" }).fill(email);
  await page.getByLabel("Senha", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Entrar na conta" }).click();
};

test("sem login, a conta manda para entrar e volta para a página pedida", async ({ page, baseURL }) => {
  const email = await signUpByApi(page.request, baseURL!);
  await page.context().clearCookies();

  await page.goto("/conta");
  await expect(page).toHaveURL("/entrar");
  await expect(title(page, "Entrar na sua conta")).toBeVisible();

  await page.goto("/conta?aba=restaurantes");
  await expect(page).toHaveURL("/entrar?de=%2Fconta%3Faba%3Drestaurantes");
  await signIn(page, email);
  await expect(page).toHaveURL("/conta?aba=restaurantes");
});

test("o ?de= não leva para fora da conta", async ({ page, baseURL }) => {
  const email = await signUpByApi(page.request, baseURL!);
  await page.context().clearCookies();
  await page.goto("/entrar?de=https%3A%2F%2Fexemplo.com");
  await signIn(page, email);
  await expect(page).toHaveURL("/conta");
});

test("o dono cria a conta, confirma pelo e-mail, sai e entra de novo", async ({ page }) => {
  const email = uniqueEmail();
  const errors = collectErrors(page);

  await page.goto("/entrar");
  await fillSignUp(page, "Diego", email);
  // sem confirmar, não entra: a tela pede para abrir o e-mail
  await expect(title(page, "Confira seu e-mail")).toBeVisible();
  await expect(page.getByRole("main")).toContainText(email);
  await expectNoA11yViolations(page);
  await page.goto("/conta");
  await expect(page).toHaveURL("/entrar");

  // o link do e-mail confirma e já entra
  await page.goto((await emailTo(email, SUBJECTS.confirm)).link);
  await expect(page).toHaveURL("/confirmar-email");
  await expect(title(page, "E-mail confirmado")).toBeVisible();
  await page.getByRole("link", { name: "Abrir o app", exact: true }).click();
  await expect(page).toHaveURL("/conta");
  await expect(title(page, "Olá, Diego")).toBeVisible();
  await expect(page.getByText(email)).toBeVisible();

  // A sessão continua depois de recarregar (cookie do login).
  await page.reload();
  await expect(title(page, "Olá, Diego")).toBeVisible();

  await page.getByRole("button", { name: "Sair", exact: true }).click();
  await expect(page).toHaveURL("/entrar");
  await page.goto("/conta");
  await expect(page).toHaveURL("/entrar");

  await signIn(page, email);
  await expect(page).toHaveURL("/conta");
  await expect(title(page, "Olá, Diego")).toBeVisible();

  expect(errors).toEqual([]);
});

test("só cria a conta depois de aceitar os termos", async ({ page }) => {
  await page.goto("/entrar");
  await page.getByRole("button", { name: "Criar conta" }).click();
  await page.getByRole("textbox", { name: "Seu nome" }).fill("Rita");
  const email = uniqueEmail();
  await page.getByRole("textbox", { name: "E-mail" }).fill(email);
  await page.getByLabel("Senha", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Criar minha conta" }).click();
  // O navegador barra o envio: a caixa é obrigatória.
  await expect(title(page, "Criar sua conta")).toBeVisible();
  await page.getByRole("checkbox", { name: /Li e aceito/ }).check();
  await page.getByRole("button", { name: "Criar minha conta" }).click();
  await confirmByEmail(page, email);
  await expect(title(page, "Olá, Rita")).toBeVisible();
});

test("a conta não é criada pela API sem o aceite dos termos", async ({ request, baseURL }) => {
  const response = await request.post("/api/auth/sign-up/email", {
    data: { name: "Sem aceite", email: uniqueEmail(), password: PASSWORD },
    headers: { "content-type": "application/json", origin: baseURL ?? "" },
  });
  expect(response.status()).toBe(400);
  expect((await response.json()).code).toBe("TERMS_NOT_ACCEPTED");
});

test("senha errada mostra o motivo e não entra", async ({ page, baseURL }) => {
  const email = await signUpByApi(page.request, baseURL!);
  await page.context().clearCookies();
  await page.goto("/entrar");
  await signIn(page, email, "errada-123");
  await expect(page.getByRole("main").getByRole("alert")).toHaveText("E-mail ou senha errados.");
  await expect(page).toHaveURL("/entrar");
});

test("não cria duas contas com o mesmo e-mail e avisa a dona da conta por e-mail", async ({ page, baseURL }) => {
  const email = await signUpByApi(page.request, baseURL!);
  await page.context().clearCookies();
  await page.goto("/entrar");
  await fillSignUp(page, "Outra pessoa", email, "outra-senha-123");
  // a tela responde igual a um cadastro novo, para não revelar quem tem conta
  await expect(title(page, "Confira seu e-mail")).toBeVisible();
  const { link } = await emailTo(email, SUBJECTS.existing);
  expect(new URL(link).pathname).toBe("/recuperar-senha");

  // a senha da conta continua a de antes
  await page.goto("/entrar");
  await signIn(page, email, "outra-senha-123");
  await expect(page.getByRole("main").getByRole("alert")).toHaveText("E-mail ou senha errados.");
});

test("uma conta não vê nem mexe nos restaurantes de outra", async ({ browser, baseURL, restaurant }) => {
  // `restaurant` é de outra conta, criada pelo fixture.
  const other = await browser.newContext({ baseURL });
  const page = await other.newPage();
  await signUpByApi(page.request, baseURL!, { name: "Bia" });

  await page.goto("/conta");
  await expect(title(page, "Olá, Bia")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Cadastre o seu restaurante" })).toBeVisible();
  await expect(page.getByText(`/r/${restaurant.slug}`)).toHaveCount(0);
  expect(await (await page.request.get("/api/account/restaurants")).text()).not.toContain(restaurant.slug);

  // Entrar como dono ou excluir o restaurante dos outros responde como se ele não existisse.
  const enter = await page.request.post("/api/account/restaurants/enter", json({ slug: restaurant.slug }));
  expect(enter.status()).toBe(404);
  const removed = await page.request.post(
    "/api/account/restaurants/delete",
    json({ slug: restaurant.slug, confirm: restaurant.slug }),
  );
  expect(removed.status()).toBe(404);
  expect((await page.request.get(restaurant.api("/api/menu"))).status()).toBe(200);
  await other.close();
});

test("o dono exclui a conta com a senha e não consegue mais entrar", async ({ page, baseURL }) => {
  const email = await signUpByApi(page.request, baseURL!, { name: "Caio" });
  await page.goto("/conta");
  await page.getByRole("button", { name: "Excluir minha conta" }).click();
  const form = page.getByRole("form", { name: "Excluir minha conta" });
  await form.getByLabel("Sua senha").fill(PASSWORD);
  await form.getByRole("button", { name: "Excluir conta para sempre" }).click();
  await expect(page).toHaveURL("/entrar");

  await page.goto("/conta");
  await expect(page).toHaveURL("/entrar");
  await signIn(page, email);
  await expect(page.getByRole("main").getByRole("alert")).toHaveText("E-mail ou senha errados.");
});

test("sair de todos os aparelhos encerra as sessões de outros navegadores", async ({ page, browser, baseURL }) => {
  const email = await signUpByApi(page.request, baseURL!);
  // outro aparelho, com a mesma conta
  const other = await browser.newContext({ baseURL });
  const otherPage = await other.newPage();
  await otherPage.goto("/entrar");
  await signIn(otherPage, email);
  await expect(otherPage).toHaveURL("/conta");

  await page.goto("/conta");
  await page.getByRole("button", { name: "Sair de todos os aparelhos" }).click();
  await expect(page).toHaveURL("/entrar");
  await otherPage.goto("/conta");
  await expect(otherPage).toHaveURL("/entrar");
  await other.close();
});

test("o que a pessoa digita antes de a página carregar não se perde", async ({ page, baseURL }) => {
  const email = await signUpByApi(page.request, baseURL!);
  await page.context().clearCookies();
  // Internet lenta: o HTML chega antes do JavaScript.
  let release = () => {};
  const loaded = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(/\.js(\?|$)/, async (route) => {
    await loaded;
    await route.continue();
  });

  await page.goto("/entrar", { waitUntil: "commit" });
  const field = page.getByRole("textbox", { name: "E-mail" });
  await field.fill(email);
  release();
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Senha", { exact: true }).fill(PASSWORD);
  await expect(field).toHaveValue(email);
  await page.getByRole("button", { name: "Entrar na conta" }).click();
  await expect(page).toHaveURL("/conta");
});
