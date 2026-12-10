import { collectErrors, expect, openOwnRestaurant, staffLogin, test } from "./fixtures";

type PublicMenu = {
  categories: { id: string; name: string; position: number }[];
  items: { name: string; priceCents: number; categoryId: string }[];
};

test("o gerente monta o cardápio e o cliente vê na hora", async ({ page }) => {
  // Restaurante criado pela tela, como um dono faria.
  const { slug } = await openOwnRestaurant(page);
  const errors = collectErrors(page);
  const publicMenu = async (): Promise<PublicMenu> => (await page.request.get(`/api/menu?r=${slug}`)).json();

  await page.getByRole("button", { name: "Cardápio" }).click();
  await page.getByRole("form", { name: "Nova categoria" }).getByRole("textbox", { name: "Nova categoria" }).fill("Petiscos");
  await page.getByRole("button", { name: "Criar categoria" }).click();
  const petiscos = page.getByRole("region", { name: "Petiscos" });
  await expect(petiscos).toBeVisible();

  await petiscos.getByRole("button", { name: "Novo item em Petiscos" }).click();
  const form = petiscos.getByRole("form", { name: "Novo item" });
  await form.getByRole("textbox", { name: "Nome" }).fill("Batata frita");
  await form.getByRole("textbox", { name: "Descrição" }).fill("Porção com alecrim");
  await form.getByRole("textbox", { name: "Preço (R$)" }).fill("28");
  await form.getByRole("button", { name: "Adicionar item" }).click();
  await expect(petiscos.getByText(/R\$\s28,00 · Cozinha/)).toBeVisible();
  await expect(petiscos.getByText("Porção com alecrim")).toBeVisible();

  // Sobe a categoria nova para o topo. Enquanto uma mudança é salva, o botão fica com
  // `aria-disabled` e ignora o clique (sem `disabled`, para o foco não sumir): clica de novo
  // até ela chegar ao topo.
  const up = page.getByRole("button", { name: "Subir a categoria Petiscos" });
  const firstUp = page.locator('[data-move-category^="up:"]').first();
  await expect(async () => {
    if ((await firstUp.getAttribute("aria-label")) !== "Subir a categoria Petiscos") await up.click();
    await expect(firstUp).toHaveAttribute("aria-label", "Subir a categoria Petiscos", { timeout: 1_000 });
  }).toPass({ timeout: 20_000 });
  await expect(up).toHaveAttribute("aria-disabled", "true");
  // no topo, o foco passa para a outra seta da mesma categoria (e não para o <body>)
  await expect(page.getByRole("button", { name: "Descer a categoria Petiscos" })).toBeFocused();

  await petiscos.getByRole("button", { name: "Editar Batata frita" }).click();
  await petiscos.getByRole("textbox", { name: "Preço (R$)" }).fill("31,50");
  await petiscos.getByRole("button", { name: "Salvar item" }).click();
  await expect(petiscos.getByText(/R\$\s31,50/)).toBeVisible();

  // O cardápio do cliente (a mesma API da tela da mesa) já mudou.
  const menu = await publicMenu();
  const first = [...menu.categories].sort((a, b) => a.position - b.position)[0];
  expect(first.name).toBe("Petiscos");
  expect(menu.items.find((item) => item.name === "Batata frita")).toMatchObject({ priceCents: 3150, categoryId: first.id });

  // Excluir pede confirmação; categoria com itens não oferece excluir.
  await expect(petiscos.getByRole("button", { name: "Excluir a categoria Petiscos" })).toHaveCount(0);
  await petiscos.getByRole("button", { name: "Excluir Batata frita" }).click();
  await petiscos.getByRole("button", { name: "Confirmar exclusão de Batata frita" }).click();
  await expect(petiscos.getByText("Nenhum item nesta categoria.")).toBeVisible();
  await petiscos.getByRole("button", { name: "Excluir a categoria Petiscos" }).click();
  await petiscos.getByRole("button", { name: "Confirmar exclusão de a categoria Petiscos" }).click();
  await expect(page.getByRole("region", { name: "Petiscos" })).toHaveCount(0);
  expect((await publicMenu()).categories.some((category) => category.name === "Petiscos")).toBe(false);

  expect(errors).toEqual([]);
});

test("só o gerente edita o cardápio", async ({ request, restaurant }) => {
  const body = { data: { type: "delete_item", id: restaurant.item("Chope") }, headers: { "content-type": "application/json" } };
  // Sem PIN, nada; com o PIN do garçom, a tela do gerente não abre.
  expect((await request.post(restaurant.api("/api/staff/menu?role=manager"), body)).status()).toBe(401);
  await staffLogin(request, restaurant, "waiter");
  expect((await request.post(restaurant.api("/api/staff/menu?role=waiter"), body)).status()).toBe(403);
});
