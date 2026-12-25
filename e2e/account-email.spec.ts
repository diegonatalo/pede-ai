import { test, type APIRequestContext, type Page } from "@playwright/test";
import { expectNoA11yViolations } from "./axe";
import { HOME, PASSWORD, expect, signInByForm, signUpByApi, signUpUnconfirmed, uniqueEmail } from "./fixtures";
import { SUBJECTS, countEmailsTo, emailTo } from "./outbox";

/*
 * Os e-mails da conta (confirmação obrigatória e "esqueci minha senha"), iguais em
 * todos os projetos com contas (standard-kit/templates/db/e2e/). O que muda de um app
 * para outro fica em e2e/fixtures.ts: HOME, signUpUnconfirmed, signUpByApi e signInByForm.
 */

const heading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name });
const main = (page: Page) => page.getByRole("main");

/** A sessão aberta neste contexto, ou null. */
const sessionOf = async (request: APIRequestContext) =>
  (await (await request.get("/api/auth/get-session")).json()) as { user: { email: string } } | null;

const signInByApi = (request: APIRequestContext, baseURL: string, email: string, password: string) =>
  request.post("/api/auth/sign-in/email", {
    // como a tela: o link novo, mandado ao entrar sem confirmar, volta para /confirmar-email
    data: { email, password, callbackURL: "/confirmar-email" },
    headers: { origin: baseURL },
  });

/** Erros no console e na página, para conferir no fim. */
const collectErrors = (page: Page) => {
  const errors: string[] = [];
  page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
};

test("o link de confirmação confirma o e-mail e já entra", async ({ page, baseURL }) => {
  const email = await signUpUnconfirmed(page.request, baseURL!);
  // sem confirmar, o login é recusado
  expect((await signInByApi(page.request, baseURL!, email, PASSWORD)).status()).toBe(403);
  expect(await sessionOf(page.request)).toBeNull();

  await page.goto((await emailTo(email, SUBJECTS.confirm)).link);
  await expect(page).toHaveURL("/confirmar-email");
  await expect(heading(page, "E-mail confirmado")).toBeVisible();
  expect((await sessionOf(page.request))?.user.email).toBe(email);
  await page.getByRole("link", { name: "Abrir o app", exact: true }).click();
  await expect(page).toHaveURL(HOME);
});

test("link de confirmação inventado mostra o aviso e não entra", async ({ page }) => {
  await page.goto("/api/auth/verify-email?token=inventado&callbackURL=%2Fconfirmar-email");
  await expect(page).toHaveURL(/\/confirmar-email\?error=/);
  await expect(heading(page, "Link vencido")).toBeVisible();
  expect(await sessionOf(page.request)).toBeNull();
});

test("entrar sem confirmar manda um link novo, e o reenviar também", async ({ page, baseURL }) => {
  const email = await signUpUnconfirmed(page.request, baseURL!);
  await signInByForm(page, email, PASSWORD);
  await expect(heading(page, "Confira seu e-mail")).toBeVisible();
  // a tela troca sem navegação: o foco vai ao título (o leitor de tela lê) e o <title> acompanha
  await expect(heading(page, "Confira seu e-mail")).toBeFocused();
  await expect(page).toHaveTitle(/Confira seu e-mail/);
  await expect(main(page)).toContainText("ainda não foi confirmada");
  await expect(main(page)).toContainText(email);
  // um do cadastro e um do login
  await expect.poll(() => countEmailsTo(email)).toBe(2);

  await page.getByRole("button", { name: "Reenviar e-mail" }).click();
  await expect(main(page).getByRole("status")).toHaveText(/Enviamos outro link/);
  // o botão não fica `disabled` durante o envio, então o foco continua nele
  await expect(page.getByRole("button", { name: "Reenviar e-mail" })).toBeFocused();
  await expect.poll(() => countEmailsTo(email)).toBe(3);

  // o link mais novo confirma e entra
  await page.goto((await emailTo(email, SUBJECTS.confirm)).link);
  await page.getByRole("link", { name: "Abrir o app", exact: true }).click();
  await expect(page).toHaveURL(HOME);
});

test("esqueci minha senha: o link troca a senha, vale uma vez e tira os outros aparelhos", async ({
  browser,
  page,
  baseURL,
}) => {
  // outro aparelho com a conta aberta
  const other = await browser.newContext({ baseURL });
  const email = await signUpByApi(other.request, baseURL!);
  expect(await sessionOf(other.request)).not.toBeNull();

  await page.goto("/entrar");
  await page.getByRole("link", { name: "Esqueci minha senha" }).click();
  await expect(page).toHaveURL("/recuperar-senha");
  await page.getByRole("textbox", { name: "E-mail" }).fill(email);
  await page.getByRole("button", { name: "Enviar link" }).click();
  await expect(main(page).getByRole("status")).toContainText(email);

  const { link } = await emailTo(email, SUBJECTS.reset);
  await page.goto(link);
  await expect(page).toHaveURL(/\/redefinir-senha\?token=/);
  const NEW = "senha-nova-456789";
  await page.getByLabel("Senha nova", { exact: true }).fill(NEW);
  await page.getByRole("button", { name: "Salvar senha" }).click();
  await expect(main(page).getByRole("status")).toContainText("Senha alterada");

  // o link só vale uma vez
  await page.goto(link);
  await expect(page).toHaveURL(/\/redefinir-senha\?error=INVALID_TOKEN/);
  await expect(main(page).getByRole("alert")).toHaveText("Esse link venceu ou já foi usado.");

  // a senha antiga não entra mais; a nova entra
  expect((await signInByApi(page.request, baseURL!, email, PASSWORD)).status()).toBe(401);
  expect((await signInByApi(page.request, baseURL!, email, NEW)).ok()).toBe(true);

  // o outro aparelho saiu (o cache da sessão no cookie pode durar até 1 minuto)
  await other.clearCookies({ name: /session_data/ });
  expect(await sessionOf(other.request)).toBeNull();
  await other.close();
});

test("esqueci minha senha com e-mail sem conta responde igual e não manda nada", async ({ page }) => {
  const email = uniqueEmail();
  await page.goto("/recuperar-senha");
  await page.getByRole("textbox", { name: "E-mail" }).fill(email);
  await page.getByRole("button", { name: "Enviar link" }).click();
  await expect(main(page).getByRole("status")).toContainText(email);
  expect(await countEmailsTo(email)).toBe(0);
});

test("cadastro com e-mail que já tem conta responde igual e avisa a dona da conta", async ({ page, baseURL }) => {
  const email = await signUpByApi(page.request, baseURL!);
  await signUpUnconfirmed(page.request, baseURL!, email);
  const { link } = await emailTo(email, SUBJECTS.existing);
  expect(new URL(link).pathname).toBe("/recuperar-senha");
});

const PAGES = [
  { path: "/recuperar-senha", heading: "Esqueci minha senha" },
  { path: "/redefinir-senha?token=qualquer", heading: "Senha nova" },
  { path: "/redefinir-senha?error=INVALID_TOKEN", heading: "Senha nova" },
  { path: "/confirmar-email", heading: "Já está com o e-mail confirmado?" },
  { path: "/confirmar-email?error=INVALID_TOKEN", heading: "Link vencido" },
];

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`telas da conta, tema ${colorScheme === "dark" ? "escuro" : "claro"}`, () => {
    test.use({ colorScheme });
    for (const { path, heading: name } of PAGES) {
      test(`${path} sem erros no console e sem violações de acessibilidade`, async ({ page }) => {
        const errors = collectErrors(page);
        await page.goto(path);
        await expect(heading(page, name)).toBeVisible();
        await expectNoA11yViolations(page);
        expect(errors).toEqual([]);
      });
    }
  });
}
