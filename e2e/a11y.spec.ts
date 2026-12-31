import type { Page } from "@playwright/test";
import { expectNoA11yViolations, expectNoHorizontalScroll } from "./axe";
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
      // muitas telas, cada uma com o axe: passa dos 30 s com o resto dos testes rodando junto
      test.slow();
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
      // muitas telas, cada uma com o axe: passa dos 30 s com o resto dos testes rodando junto
      test.slow();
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
      // a comanda confirmada vai para a fila da cozinha
      const [lia] = await tabsOf(waiter, restaurant, session.id);
      expect((await waiter.post(restaurant.api(`/api/staff/tabs/${lia.id}/approve?role=waiter`), json({}))).ok()).toBe(true);
      // um item recusado pela cozinha, para o aviso do garçom e o motivo no celular do cliente
      const placed = await waiter.post(
        restaurant.api("/api/staff/orders?role=waiter"),
        json({ tabId: lia.id, lines: [{ menuItemId: restaurant.item("Tiramisù"), quantity: 1 }] }),
      );
      const [tiramisu] = (await placed.json()).items as { id: string }[];
      const cook = await playwright.request.newContext({ baseURL });
      await staffLogin(cook, restaurant, "kitchen");
      const refused = await cook.post(
        restaurant.api(`/api/staff/items/${tiramisu.id}/status?role=kitchen`),
        json({ to: "canceled", reason: "out_of_stock" }),
      );
      expect(refused.ok(), await refused.text()).toBe(true);
      await cook.dispose();
      await test.step("cliente: item recusado", async () => {
        await expect(customer.getByText("Este item acabou.")).toBeVisible({ timeout: 10_000 });
        await check(customer, "Mesa 3", colorScheme);
      });
      await customer.context().close();
      // outra comanda esperando a confirmação, para o "Recusar"
      const other = await (await browser.newContext({ colorScheme })).newPage();
      await joinAndOpenTab(other, restaurant, "Mesa 3", joinCode, "Rui");
      await other.getByRole("button", { name: "Adicionar Chope" }).click();
      await other.getByRole("button", { name: /Ver pedido/ }).click();
      await other.getByRole("button", { name: "Enviar pedido" }).click();
      await expect(other.getByText("Aguardando o garçom")).toBeVisible();
      await other.context().close();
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

      await test.step("garçom: cancelar item e comanda", async () => {
        await page.getByRole("button", { name: "Ver comanda de Lia (Mesa 3)" }).click();
        await page.getByRole("button", { name: "Cancelar: Chope de Lia (Mesa 3)" }).click();
        await page.getByRole("button", { name: "Cancelar comanda de Lia (Mesa 3)" }).click();
        await expect(page.getByRole("group", { name: /^Por que cancelar/ })).toHaveCount(2);
        await check(page, /^Garçom/, colorScheme);
      });
      await test.step("garçom: dividir ou passar um item", async () => {
        await page.getByRole("button", { name: "Dividir ou passar: Chope de Lia (Mesa 3)" }).click();
        await expect(page.getByRole("checkbox", { name: "Lia" })).toBeFocused();
        await check(page, /^Garçom/, colorScheme);
      });
      await test.step("garçom: abrir comanda", async () => {
        await page.getByRole("button", { name: "Abrir comanda na Mesa 3" }).click();
        await expect(page.getByLabel("Nome da pessoa")).toBeFocused();
        await check(page, /^Garçom/, colorScheme);
      });
      await test.step("garçom: lançar pedido", async () => {
        await page.getByRole("button", { name: "Lançar pedido de Lia (Mesa 3)" }).click();
        await page.getByRole("button", { name: "Adicionar Chope" }).click();
        await check(page, /^Garçom/, colorScheme);
        await page.getByRole("button", { name: /Ver pedido/ }).click();
        await expect(page.getByRole("heading", { name: "Confira o pedido" })).toBeFocused();
        await check(page, /^Garçom/, colorScheme);
        await page.getByRole("button", { name: /Voltar às mesas/ }).click();
        await check(page, /^Garçom/, colorScheme);
      });
      await test.step("garçom: recusar o pedido", async () => {
        await page.getByRole("button", { name: "Agora" }).click();
        await page.getByRole("button", { name: "Recusar o pedido de Rui (Mesa 3)" }).click();
        await expect(page.getByRole("heading", { name: "Acabou: 1× Tiramisù" })).toBeVisible();
        await check(page, /^Garçom/, colorScheme);
      });

      await test.step("cozinha", async () => {
        await page.goto(restaurant.screen("cozinha"));
        await expect(page.getByRole("heading", { name: /^Novos/ })).toBeVisible();
        await check(page, /^Cozinha e bar/, colorScheme);
      });
      await test.step("cozinha: recusar", async () => {
        await page.getByRole("button", { name: "Acabou Chope: recusar o pedido da Mesa 3" }).click();
        await expect(page.getByRole("button", { name: "Recusar e tirar do cardápio" })).toBeVisible();
        await check(page, /^Cozinha e bar/, colorScheme);
        await page.getByRole("button", { name: "Voltar", exact: true }).click();
      });
      await test.step("cozinha: em preparo e pronto", async () => {
        await page.getByRole("button", { name: "Começar Chope da Mesa 3" }).click();
        await page.getByRole("button", { name: "Começar Caipirinha da Mesa 3" }).click();
        await page.getByRole("button", { name: "Caipirinha da Mesa 3 está pronto" }).click();
        await expect(page.getByRole("button", { name: "Não estava pronto: Caipirinha da Mesa 3" })).toBeVisible();
        await check(page, /^Cozinha e bar/, colorScheme);
      });
      await test.step("cozinha: cancelado no meio do preparo", async () => {
        const { sessions } = await (await page.request.get(restaurant.api("/api/staff/overview?role=manager"))).json();
        const chope = sessions[0].items.find((item: { status: string }) => item.status === "preparing");
        const canceled = await page.request.post(
          restaurant.api(`/api/staff/items/${chope.id}/status?role=manager`),
          json({ to: "canceled", reason: "changed_mind" }),
        );
        expect(canceled.ok(), await canceled.text()).toBe(true);
        await expect(page.getByRole("region", { name: "Cancelados: pode parar" })).toBeVisible({ timeout: 10_000 });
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

// Reflow (WCAG 1.4.10): em 320 px de largura (zoom de 400%), nenhuma tela rola para o lado.
test.describe("em 320 × 640", () => {
  test.use({ viewport: { width: 320, height: 640 } });

  for (const { path, heading } of PUBLIC) {
    test(`${path} sem rolagem horizontal`, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
      await expectNoHorizontalScroll(page);
    });
  }

  test("a conta do dono sem rolagem horizontal", async ({ page, baseURL }) => {
    await signUpByApi(page.request, baseURL as string);
    const created = await page.request.post("/api/account/restaurants", json({ name: "Casa Teste", slug: `teste-${uniqueId()}` }));
    expect(created.ok(), await created.text()).toBe(true);
    await page.goto("/conta");
    await expect(page.getByRole("heading", { level: 1, name: /^Olá,/ })).toBeVisible();
    await expectNoHorizontalScroll(page);
  });

  test("a mesa do cliente sem rolagem horizontal", async ({ page, playwright, baseURL, restaurant }) => {
    const waiter = await playwright.request.newContext({ baseURL });
    await staffLogin(waiter, restaurant, "waiter");
    const { joinCode } = await openTable(waiter, restaurant, "Mesa 4");
    await waiter.dispose();
    await page.goto(restaurant.screen(`mesa/${restaurant.table("Mesa 4")}`));
    await expectNoHorizontalScroll(page);
    await joinAndOpenTab(page, restaurant, "Mesa 4", joinCode, "Bruno");
    await expectNoHorizontalScroll(page);
    await page.getByRole("button", { name: "Adicionar Chope" }).click();
    await page.getByRole("button", { name: /Ver pedido/ }).click();
    await expect(page.getByRole("button", { name: "Enviar pedido" })).toBeVisible();
    await expectNoHorizontalScroll(page);
    for (const tab of ["Conta", "Chamar"]) {
      await page.getByRole("button", { name: tab, exact: true }).click();
      await expectNoHorizontalScroll(page);
    }
  });

  test("as telas da equipe sem rolagem horizontal", async ({ page, restaurant }) => {
    for (const role of ["waiter", "kitchen", "manager"] as const) await staffLogin(page.request, restaurant, role);
    // Uma comanda com item na fila, para os motivos de cancelar aparecerem.
    const { session } = await openTable(page.request, restaurant, "Mesa 1");
    const post = async (path: string, data: unknown) => {
      const response = await page.request.post(restaurant.api(path), json(data));
      expect(response.ok(), await response.text()).toBe(true);
      return response.json();
    };
    const name = "Maximiliano de Albuquerque";
    const tab = await post("/api/staff/tabs?role=waiter", { sessionId: session.id, customerName: name, peopleCount: 2 });
    await post("/api/staff/orders?role=waiter", {
      tabId: tab.id,
      lines: [{ menuItemId: restaurant.item("Lasanha à bolonhesa"), quantity: 1 }],
    });
    await page.goto(restaurant.screen("garcom"));
    for (const tab of ["Agora", "Mesas"]) {
      await page.getByRole("button", { name: tab }).click();
      await expect(page.getByRole("heading", { level: 1, name: /^Garçom/ })).toBeVisible();
      await expectNoHorizontalScroll(page);
    }
    await page.getByRole("button", { name: `Ver comanda de ${name} (Mesa 1)` }).click();
    await page.getByRole("button", { name: `Cancelar: Lasanha à bolonhesa de ${name} (Mesa 1)` }).click();
    await page.getByRole("button", { name: `Cancelar comanda de ${name} (Mesa 1)` }).click();
    await page.getByRole("button", { name: "Abrir comanda na Mesa 1" }).click();
    await expectNoHorizontalScroll(page);
    await page.getByRole("button", { name: `Lançar pedido de ${name} (Mesa 1)` }).click();
    await page.getByRole("button", { name: "Adicionar Chope" }).click();
    await expectNoHorizontalScroll(page);
    await page.getByRole("button", { name: /Ver pedido/ }).click();
    await expect(page.getByRole("heading", { name: "Confira o pedido" })).toBeVisible();
    await expectNoHorizontalScroll(page);
    await page.goto(restaurant.screen("cozinha"));
    await expect(page.getByRole("heading", { level: 1, name: /^Cozinha e bar/ })).toBeVisible();
    await expectNoHorizontalScroll(page);
    await page.getByRole("button", { name: "Acabou Lasanha à bolonhesa: recusar o pedido da Mesa 1" }).click();
    await expectNoHorizontalScroll(page);
    await page.goto(restaurant.screen("gerente"));
    for (const tab of ["Salão", "Números", "Cardápio", "Equipe", "Ajustes"]) {
      await page.getByRole("button", { name: tab, exact: true }).click();
      await expect(page.getByRole("heading", { level: 1, name: /^Gerente/ })).toBeVisible();
      await expectNoHorizontalScroll(page);
    }
  });
});

// Foco (WCAG 2.4.3): nos fluxos fixos, o foco nunca cai no <body>.
test.describe("foco", () => {
  test("no cardápio, o foco segue o item e a troca de aba leva ao título", async ({ page, playwright, baseURL, restaurant }) => {
    const waiter = await playwright.request.newContext({ baseURL });
    await staffLogin(waiter, restaurant, "waiter");
    const { joinCode } = await openTable(waiter, restaurant, "Mesa 5");
    await waiter.dispose();
    await joinAndOpenTab(page, restaurant, "Mesa 5", joinCode, "Rui");

    await page.getByRole("button", { name: "Adicionar Chope" }).click();
    await expect(page.getByRole("button", { name: "Mais um Chope" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: "Mais um Chope" })).toBeFocused();
    await page.getByRole("button", { name: "Tirar um Chope" }).click();
    await page.getByRole("button", { name: "Tirar um Chope" }).click();
    await expect(page.getByRole("button", { name: "Adicionar Chope" })).toBeFocused();

    await page.getByRole("button", { name: "Adicionar Chope" }).click();
    await page.getByRole("button", { name: /Ver pedido/ }).click();
    await expect(page.getByRole("button", { name: "Enviar pedido" })).toBeVisible();
    await page.getByRole("button", { name: "Enviar pedido" }).click();
    await expect(page.getByText("Aguardando o garçom")).toBeVisible();
    // a tela trocou: o foco está num título dela, não no <body>
    expect(await page.evaluate(() => document.activeElement?.tagName)).toMatch(/^H[12]$/);
  });

  test("ao errar o PIN, o foco volta ao campo do PIN", async ({ page, restaurant }) => {
    await page.goto(restaurant.screen("garcom"));
    await page.getByRole("combobox", { name: "Quem é você?" }).selectOption({ label: restaurant.staffNames.waiter });
    await page.getByLabel("PIN").fill("123456");
    await page.getByRole("button", { name: "Entrar" }).click();
    await expect(page.getByText(/^PIN errado/)).toBeVisible();
    await expect(page.getByLabel("PIN")).toBeFocused();
  });
});
