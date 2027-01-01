import { describe, expect, it } from "vitest";
import type { PushStore } from "@/lib/push";

const record = (endpoint: string, restaurantId: string, staffId = "s1") => ({
  endpoint,
  restaurantId,
  staffId,
  p256dh: "chave",
  auth: "segredo",
  createdAt: "2026-11-20T20:00:00.000Z",
});

/** Contrato das inscrições de push (memória e Postgres). Os restaurantes "demo" e "rest-b" precisam existir. */
export const describePushStoreContract = (makeStore: () => PushStore) => {
  describe("inscrições de push", () => {
    it("guarda por restaurante, troca a do mesmo aparelho e apaga", async () => {
      const store = makeStore();
      await store.save(record("https://push.example/1", "demo"));
      await store.save(record("https://push.example/2", "rest-b"));
      // O mesmo aparelho com outra pessoa: troca, não duplica.
      await store.save(record("https://push.example/1", "demo", "s2"));
      expect((await store.listForRestaurant("demo")).map((entry) => [entry.endpoint, entry.staffId])).toEqual([
        ["https://push.example/1", "s2"],
      ]);
      expect((await store.listForRestaurant("rest-b")).map((entry) => entry.endpoint)).toEqual(["https://push.example/2"]);
      await store.remove("https://push.example/1", "demo");
      expect(await store.listForRestaurant("demo")).toEqual([]);
    });

    it("o mesmo aparelho fica em dois restaurantes, e sair de um não mexe no outro", async () => {
      const store = makeStore();
      const phone = "https://push.example/celular";
      const staffOf = async (restaurantId: string) =>
        (await store.listForRestaurant(restaurantId)).map((entry) => [entry.endpoint, entry.staffId]);
      await store.save(record(phone, "demo", "s1"));
      await store.save(record(phone, "rest-b", "s9"));
      expect(await staffOf("demo")).toEqual([[phone, "s1"]]);
      expect(await staffOf("rest-b")).toEqual([[phone, "s9"]]);

      await store.remove(phone, "demo");
      expect(await staffOf("demo")).toEqual([]);
      expect(await staffOf("rest-b")).toEqual([[phone, "s9"]]);
      expect(await store.isUsed(phone)).toBe(true);
      await store.removeForStaff("s9", "rest-b");
      expect(await store.isUsed(phone)).toBe(false);
    });

    it("não apaga a inscrição de outro restaurante", async () => {
      const store = makeStore();
      await store.save(record("https://push.example/b", "rest-b"));
      await store.remove("https://push.example/b", "demo");
      expect((await store.listForRestaurant("rest-b")).map((entry) => entry.endpoint)).toEqual(["https://push.example/b"]);
      await store.remove("https://push.example/b", "rest-b");
      expect(await store.listForRestaurant("rest-b")).toEqual([]);
    });

    it("apaga todos os aparelhos de uma pessoa, só naquele restaurante", async () => {
      const store = makeStore();
      await store.save(record("https://push.example/celular", "demo", "s1"));
      await store.save(record("https://push.example/tablet", "demo", "s1"));
      await store.save(record("https://push.example/outra", "demo", "s2"));
      await store.save(record("https://push.example/b", "rest-b", "s1"));
      await store.removeForStaff("s1", "demo");
      expect((await store.listForRestaurant("demo")).map((entry) => entry.endpoint)).toEqual(["https://push.example/outra"]);
      expect((await store.listForRestaurant("rest-b")).map((entry) => entry.endpoint)).toEqual(["https://push.example/b"]);
    });

    it("pode poupar o aparelho que continua com o acesso, só se ele for da pessoa", async () => {
      const store = makeStore();
      await store.save(record("https://push.example/celular", "demo", "s1"));
      await store.save(record("https://push.example/tablet", "demo", "s1"));
      await store.save(record("https://push.example/outra", "demo", "s2"));
      const left = async () => (await store.listForRestaurant("demo")).map((entry) => entry.endpoint).sort();
      await store.removeForStaff("s1", "demo", "https://push.example/tablet");
      expect(await left()).toEqual(["https://push.example/outra", "https://push.example/tablet"]);
      await store.removeForStaff("s1", "demo", "https://push.example/outra");
      expect(await left()).toEqual(["https://push.example/outra"]);
    });
  });
};
