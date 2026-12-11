import { expect, json, openTable, staffLogin, test } from "./fixtures";

/** Endereço de internet inventado e único: o limite é por endereço, e os testes rodam em paralelo. */
const fakeIp = () => `203.0.113.${Math.floor(Math.random() * 250) + 1}-${Date.now() % 1e6}`;

test("quem erra o código em várias mesas é barrado; quem sabe o código, na mesma rede ou em outra, entra", async ({
  playwright,
  baseURL,
  restaurant,
}) => {
  const staff = await playwright.request.newContext({ baseURL });
  await staffLogin(staff, restaurant, "waiter");
  const codes: string[] = [];
  for (const label of ["Mesa 1", "Mesa 2", "Mesa 3", "Mesa 4", "Mesa 5", "Mesa 6"]) {
    codes.push((await openTable(staff, restaurant, label)).joinCode);
  }

  const attacker = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { "x-forwarded-for": fakeIp() } });
  const join = (device: typeof attacker, label: string, code: string) =>
    device.post(restaurant.api(`/api/tables/${restaurant.table(label)}/join`), json({ code }));
  const wrong = (code: string) => (code === "000000" ? "111111" : "000000");

  // 3 erros em cada uma de 5 mesas: somam 15 no endereço.
  for (const [index, label] of ["Mesa 1", "Mesa 2", "Mesa 3", "Mesa 4", "Mesa 5"].entries()) {
    for (let attempt = 0; attempt < 3; attempt++) {
      expect((await join(attacker, label, wrong(codes[index]))).status()).toBe(401);
    }
  }
  // Passou do limite: código errado responde `locked`, em qualquer mesa…
  const blocked = await join(attacker, "Mesa 6", wrong(codes[5]));
  expect(blocked.status()).toBe(429);
  expect(await blocked.json()).toMatchObject({ error: "locked" });
  // …mas quem sabe o código, na mesma rede (Wi-Fi do restaurante), entra.
  expect((await join(attacker, "Mesa 6", codes[5])).ok()).toBe(true);

  // Outro aparelho, em outro endereço, entra normalmente.
  const customer = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { "x-forwarded-for": fakeIp() } });
  expect((await join(customer, "Mesa 6", codes[5])).ok()).toBe(true);
});

// SEG-PED-02: 5 códigos errados de 5 endereços travavam a mesa, e o código certo recebia `locked`.
test("erros de vários endereços não travam a mesa: o código certo entra", async ({ playwright, baseURL, restaurant }) => {
  const staff = await playwright.request.newContext({ baseURL });
  await staffLogin(staff, restaurant, "waiter");
  const { joinCode } = await openTable(staff, restaurant, "Mesa 7");
  const wrong = joinCode === "000000" ? "111111" : "000000";
  const join = async (code: string) => {
    const device = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { "x-forwarded-for": fakeIp() } });
    return device.post(restaurant.api(`/api/tables/${restaurant.table("Mesa 7")}/join`), json({ code }));
  };
  for (let attempt = 0; attempt < 5; attempt++) expect((await join(wrong)).status()).toBe(401);
  expect((await join(joinCode)).ok()).toBe(true);
});

// SEG-PED-03: 5 PINs errados de 5 endereços travavam a pessoa (até o dono), e o PIN certo recebia `locked`.
test("PINs errados de vários endereços não travam a pessoa: o PIN certo entra", async ({ playwright, baseURL, restaurant }) => {
  const login = async (pin: string) => {
    const device = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { "x-forwarded-for": fakeIp() } });
    return device.post(
      restaurant.api("/api/staff/login"),
      json({ role: "manager", staffId: restaurant.staffIds.manager, pin }),
    );
  };
  const wrong = restaurant.pins.manager === "000000" ? "111111" : "000000";
  for (let attempt = 0; attempt < 5; attempt++) expect((await login(wrong)).status()).toBe(401);
  expect((await login(restaurant.pins.manager)).ok()).toBe(true);
});
