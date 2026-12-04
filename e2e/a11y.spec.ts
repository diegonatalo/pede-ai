import type { Page } from "@playwright/test";
import { expectNoA11yViolations } from "./axe";
import { expect, joinAndOpenTab, json, openTable, signUpByApi, staffLogin, tabsOf, test, uniqueId } from "./fixtures";

type Scheme = "light" | "dark";

/** Espera o título da tela e confere o tema antes de rodar o axe. */
const check = async (page: Page, heading: string | RegExp, colorScheme: Scheme) => {
  await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
  // o tema segue só o sistema (media query no CSS, sem classe no <html>)
  const dark = await page.evaluate(() => window.matchMedia("(prefers-color-scheme: dark)").matches);
  expect(dark).toBe(colorScheme === "dark");
  await expectNoA11yViolations(page);
};

const PUBLIC = [
  { path: "/", heading: "O pedido sai da mesa e chega na cozinha. A conta sai certa para cada um." },
  { path: "/entrar", heading: "Entrar na sua conta" },
  { path: "/privacidade", heading: "Privacidade" },
  { path: "/termos", heading: "Termos de uso" },
  { path: "/nao-existe", heading: "Página não encontrada" },
];

// Sem escolha salva, o tema segue o sistema: o colorScheme do navegador escolhe o tema.
for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`tema ${colorScheme === "dark" ? "escuro" : "claro"}`, () => {
    test.use({ colorScheme });

    for (const { path, heading } of PUBLIC) {
      test(`${path} sem violações de acessibilidade`, async ({ page }) => {
        await page.goto(path);
        await check(page, heading, colorScheme);
      });
    }

    test("a conta do dono sem violações de acessibilidade", async ({ page, baseURL }) => {
      await signUpByApi(page.request, baseURL as string);
      // com um restaurante, para a lista e os botões de cada tela aparecerem
      const created = await page.request.post("/api/account/restaurants", json({ name: "Casa Teste", slug: `teste-${uniqueId()}` }));
      expect(created.ok(), await created.text()).toBe(true);
      await page.goto("/conta");
      await check(page, /^Olá,/, colorScheme);
    });

    test("a mesa do cliente sem violações de acessibilidade", async ({ page, playwright, baseURL, restaurant }) => {
      await test.step("mesa fechada", async () => {
        await page.goto(restaurant.screen(`mesa/${restaurant.table("Mesa 1")}`));
        await check(page, "A mesa ainda não foi aberta", colorScheme);
      });
      await test.step("mesa que não existe", async () => {
        await page.goto(restaurant.screen("mesa/nao-existe"));
        await check(page, "Mesa não encontrada", colorScheme);
      });

      const waiter = await playwright.request.newContext({ baseURL });
      await staffLogin(waiter, restaurant, "waiter");
      const { joinCode } = await openTable(waiter, restaurant, "Mesa 2");
      await waiter.dispose();

      await test.step("código da mesa", async () => {
        await page.goto(restaurant.screen(`mesa/${restaurant.table("Mesa 2")}`));
        await check(page, "Bem-vindo! Digite o código da mesa", colorScheme);
      });
      await test.step("abrir a comanda", async () => {
        await page.getByRole("textbox", { name: "Código da mesa" }).fill(joinCode);
        await page.getByRole("button", { name: "Entrar na mesa" }).click();
        await check(page, "Abra a sua comanda", colorScheme);
      });
      await page.getByRole("textbox", { name: "Como podemos te chamar?" }).fill("Bruno");
      await page.getByRole("button", { name: "Abrir comanda" }).click();
      await test.step("cardápio", async () => {
        await page.getByRole("button", { name: "Adicionar Chope" }).click();
        await check(page, "Mesa 2", colorScheme);
      });
      await test.step("carrinho", async () => {
        await page.getByRole("button", { name: /Ver pedido/ }).click();
        await expect(page.getByRole("button", { name: "Enviar pedido" })).toBeVisible();
        await check(page, "Mesa 2", colorScheme);
      });
      await test.step("pedidos", async () => {
        await page.getByRole("button", { name: "Enviar pedido" }).click();
        await expect(page.getByText("Aguardando o garçom")).toBeVisible();
        await check(page, "Mesa 2", colorScheme);
      });
      for (const tab of ["Conta", "Chamar"]) {
        await test.step(tab, async () => {
          await page.getByRole("button", { name: tab, exact: true }).click();
          await check(page, "Mesa 2", colorScheme);
        });
      }
    });

    test("as telas da equipe sem violações de acessibilidade", async ({ page, browser, playwright, baseURL, restaurant }) => {
      // Uma mesa com pedido, para as filas do garçom e da cozinha não ficarem vazias.
      const waiter = await playwright.request.newContext({ baseURL });
      await staffLogin(waiter, restaurant, "waiter");
      const { session, joinCode } = await openTable(waiter, restaurant, "Mesa 3");
      const customer = await (await browser.newContext({ colorScheme })).newPage();
      await joinAndOpenTab(customer, restaurant, "Mesa 3", joinCode, "Lia");
      for (const item of ["Chope", "Caipirinha"]) await customer.getByRole("button", { name: `Adicionar ${item}` }).click();
      await customer.getByRole("button", { name: /Ver pedido/ }).click();
      await customer.getByRole("button", { name: "Enviar pedido" }).click();
      await expect(customer.getByText("Aguardando o garçom").first()).toBeVisible();
      await customer.context().close();
      // a comanda confirmada vai para a fila da cozinha
      const [lia] = await tabsOf(waiter, restaurant, session.id);
      expect((await waiter.post(restaurant.api(`/api/staff/tabs/${lia.id}/approve?role=waiter`), json({}))).ok()).toBe(true);
      await waiter.dispose();

      await test.step("entrada da equipe", async () => {
        await page.goto(restaurant.screen("garcom"));
        await check(page, "Garçom", colorScheme);
      });

      for (const role of ["waiter", "kitchen", "manager"] as const) await staffLogin(page.request, restaurant, role);

      await page.goto(restaurant.screen("garcom"));
      for (const tab of ["Agora", "Mesas"]) {
        await test.step(`garçom: ${tab}`, async () => {
          await page.getByRole("button", { name: tab }).click();
          await check(page, /^Garçom/, colorScheme);
        });
      }

      await test.step("cozinha", async () => {
        await page.goto(restaurant.screen("cozinha"));
        await expect(page.getByRole("heading", { name: /^Novos/ })).toBeVisible();
        await check(page, /^Cozinha e bar/, colorScheme);
      });
      await test.step("cozinha: em preparo e pronto", async () => {
        await page.getByRole("button", { name: "Começar Chope da Mesa 3" }).click();
        await page.getByRole("button", { name: "Começar Caipirinha da Mesa 3" }).click();
        await page.getByRole("button", { name: "Caipirinha da Mesa 3 está pronto" }).click();
        await expect(page.getByRole("button", { name: "Não estava pronto: Caipirinha da Mesa 3" })).toBeVisible();
        await check(page, /^Cozinha e bar/, colorScheme);
      });

      await page.goto(restaurant.screen("gerente"));
      for (const tab of ["Salão", "Números", "Cardápio", "Equipe", "Ajustes"]) {
        await test.step(`gerente: ${tab}`, async () => {
          await page.getByRole("button", { name: tab, exact: true }).click();
          await check(page, /^Gerente/, colorScheme);
        });
      }
    });
  });
}
