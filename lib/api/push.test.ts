import { describe, expect, it } from "vitest";
import { checkPush, getPushConfig, subscribePush, unsubscribePush } from "@/lib/api/push";
import type { ApiResult } from "@/lib/api/result";
import { createMemoryPushStore } from "@/lib/store/memory";

const errorOf = (result: ApiResult) => (result.body as { error?: string }).error ?? "ok";
const waiter = { role: "waiter" as const, staffId: "w1", name: "Bruno" };
const kitchen = { role: "kitchen" as const, staffId: "k1", name: "Caio" };
const subscription = { endpoint: "https://fcm.googleapis.com/fcm/send/1", keys: { p256dh: "chave", auth: "segredo" } };
const NOW = "2026-11-20T20:00:00.000Z";

describe("avisos da equipe", () => {
  it("dá a chave pública para o garçom e o gerente, não para a cozinha", () => {
    expect(getPushConfig(waiter, "pub").body).toEqual({ publicKey: "pub" });
    expect(getPushConfig({ ...waiter, role: "manager" }, null).body).toEqual({ publicKey: null });
    expect(errorOf(getPushConfig(kitchen, "pub"))).toBe("forbidden");
  });

  it("inscreve o aparelho em nome de quem entrou, e desinscreve", async () => {
    const pushStore = createMemoryPushStore();
    expect(errorOf(await subscribePush(pushStore, waiter, "demo", { subscription }, NOW, true))).toBe("ok");
    expect(await pushStore.listForRestaurant("demo")).toEqual([
      { endpoint: subscription.endpoint, p256dh: "chave", auth: "segredo", restaurantId: "demo", staffId: "w1", createdAt: NOW },
    ]);
    expect(errorOf(await unsubscribePush(pushStore, waiter, "demo", { endpoint: subscription.endpoint }))).toBe("ok");
    expect(await pushStore.listForRestaurant("demo")).toEqual([]);
  });

  it("só desinscreve o aparelho no restaurante em que ele se inscreveu", async () => {
    const pushStore = createMemoryPushStore();
    await subscribePush(pushStore, waiter, "rest-b", { subscription }, NOW, true);
    expect(errorOf(await unsubscribePush(pushStore, waiter, "demo", { endpoint: subscription.endpoint }))).toBe("ok");
    expect(await pushStore.listForRestaurant("rest-b")).toHaveLength(1);
  });

  it("o mesmo aparelho recebe os avisos de dois restaurantes, e desligar um diz que o outro continua", async () => {
    const pushStore = createMemoryPushStore();
    const body = { endpoint: subscription.endpoint };
    await subscribePush(pushStore, waiter, "demo", { subscription }, NOW, true);
    await subscribePush(pushStore, { ...waiter, staffId: "w9" }, "rest-b", { subscription }, NOW, true);
    expect((await checkPush(pushStore, waiter, "demo", body, NOW)).body).toEqual({ subscribed: true });
    expect((await unsubscribePush(pushStore, waiter, "demo", body)).body).toEqual({ subscribed: false, pushElsewhere: true });
    expect((await unsubscribePush(pushStore, waiter, "rest-b", body)).body).toEqual({ subscribed: false, pushElsewhere: false });
  });

  it("diz se a inscrição do aparelho é de quem entrou, e tira a de quem usou o aparelho antes", async () => {
    const pushStore = createMemoryPushStore();
    const body = { endpoint: subscription.endpoint };
    const next = { ...waiter, staffId: "w2", name: "Dora" };
    expect((await checkPush(pushStore, waiter, "demo", body, NOW)).body).toEqual({ subscribed: false });
    await subscribePush(pushStore, waiter, "demo", { subscription }, NOW, true);
    expect((await checkPush(pushStore, waiter, "demo", body, NOW)).body).toEqual({ subscribed: true });
    expect(await pushStore.listForRestaurant("demo")).toHaveLength(1);

    expect((await checkPush(pushStore, next, "demo", body, NOW)).body).toEqual({ subscribed: false });
    expect(await pushStore.listForRestaurant("demo")).toEqual([]);
    expect(errorOf(await checkPush(pushStore, kitchen, "demo", body, NOW))).toBe("forbidden");
    expect(errorOf(await checkPush(pushStore, waiter, "demo", {}, NOW))).toBe("invalid_input");
  });

  it("entrar de novo renova os avisos do aparelho; abrir a tela com o acesso de antes não", async () => {
    const pushStore = createMemoryPushStore();
    const body = { endpoint: subscription.endpoint };
    const LATER = "2026-11-21T18:00:00.000Z";
    const since = async () => (await pushStore.listForRestaurant("demo")).map((entry) => entry.createdAt);
    await subscribePush(pushStore, waiter, "demo", { subscription }, NOW, true);
    expect((await checkPush(pushStore, waiter, "demo", body, LATER)).body).toEqual({ subscribed: true });
    expect(await since()).toEqual([LATER]);
    await checkPush(pushStore, waiter, "demo", body, NOW);
    expect(await since()).toEqual([LATER]);
  });

  it("não mexe na inscrição do mesmo aparelho em outro restaurante", async () => {
    const pushStore = createMemoryPushStore();
    await subscribePush(pushStore, waiter, "rest-b", { subscription }, NOW, true);
    expect((await checkPush(pushStore, { ...waiter, staffId: "w2" }, "demo", { endpoint: subscription.endpoint }, NOW)).body).toEqual({
      subscribed: false,
    });
    expect(await pushStore.listForRestaurant("rest-b")).toHaveLength(1);
  });

  it("recusa endereço fora dos serviços de push", async () => {
    const pushStore = createMemoryPushStore();
    const elsewhere = { ...subscription, endpoint: "https://interno.example/hook" };
    expect(errorOf(await subscribePush(pushStore, waiter, "demo", { subscription: elsewhere }, NOW, true))).toBe(
      "invalid_input",
    );
    expect(await pushStore.listForRestaurant("demo")).toEqual([]);
  });

  it("recusa a cozinha, inscrição inválida e servidor sem chaves", async () => {
    const pushStore = createMemoryPushStore();
    expect(errorOf(await subscribePush(pushStore, kitchen, "demo", { subscription }, NOW, true))).toBe("forbidden");
    expect(errorOf(await subscribePush(pushStore, waiter, "demo", { subscription: { endpoint: "x" } }, NOW, true))).toBe(
      "invalid_input",
    );
    expect(errorOf(await subscribePush(pushStore, waiter, "demo", { subscription }, NOW, false))).toBe("invalid_input");
    expect(errorOf(await unsubscribePush(pushStore, waiter, "demo", {}))).toBe("invalid_input");
  });
});
