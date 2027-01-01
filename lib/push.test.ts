import { describe, expect, it } from "vitest";
import { parseSubscription } from "@/lib/api/schema";
import { approvalMessage, callMessage, decodeBase64Url, isPushEndpoint, itemMessage, readyMessage, refusedMessage } from "@/lib/push";
import { TABLES } from "@/lib/seed-data";
import type { OrderItem } from "@/types/domain";
import type { SessionSnapshot } from "@/types/store";

const AT = "2026-11-20T20:00:00.000Z";
const snapshot: SessionSnapshot = {
  session: { id: "s1", restaurantId: "r", tableId: "mesa-3", status: "open", openedAt: AT },
  table: TABLES[2],
  tabs: [{ id: "t1", sessionId: "s1", customerName: "Ana", peopleCount: 2, status: "open", approved: false, createdAt: AT }],
  orders: [],
  items: [],
  calls: [],
} as unknown as SessionSnapshot;

describe("parseSubscription", () => {
  it("aceita a inscrição do navegador e recusa o resto", () => {
    const ok = { endpoint: "https://fcm.googleapis.com/fcm/send/abc", keys: { p256dh: "chave", auth: "segredo" } };
    expect(parseSubscription(ok)).toEqual({ endpoint: ok.endpoint, p256dh: "chave", auth: "segredo" });
    expect(parseSubscription({ ...ok, endpoint: "http://fcm.googleapis.com/fcm/send/abc" })).toBeNull();
    expect(parseSubscription({ ...ok, endpoint: "https://push.example/abc" })).toBeNull();
    expect(parseSubscription({ endpoint: ok.endpoint, keys: { p256dh: "chave" } })).toBeNull();
    expect(parseSubscription(null)).toBeNull();
    expect(parseSubscription({ ...ok, endpoint: `https://fcm.googleapis.com/${"a".repeat(3000)}` })).toBeNull();
  });
});

describe("isPushEndpoint", () => {
  it("aceita os serviços de push dos navegadores", () => {
    expect(isPushEndpoint("https://fcm.googleapis.com/fcm/send/abc")).toBe(true);
    expect(isPushEndpoint("https://updates.push.services.mozilla.com/wpush/v2/abc")).toBe(true);
    expect(isPushEndpoint("https://web.push.apple.com/QGx")).toBe(true);
    expect(isPushEndpoint("https://wns2-bn3p.notify.windows.com/w/?token=abc")).toBe(true);
  });

  it("recusa outros hosts, outro esquema, outra porta e truques de host", () => {
    for (const endpoint of [
      "https://example.com/push",
      "http://fcm.googleapis.com/fcm/send/abc",
      "https://fcm.googleapis.com:8443/fcm/send/abc",
      "https://fcm.googleapis.com.evil.com/x",
      "https://evilfcm.googleapis.com/x",
      "https://push.apple.com.evil.com/x",
      "https://evil.com/.push.apple.com",
      "https://fcm.googleapis.com@evil.com/x",
      "https://user:pass@fcm.googleapis.com/x",
      "https://169.254.169.254/latest",
      "não é URL",
    ]) {
      expect(isPushEndpoint(endpoint), endpoint).toBe(false);
    }
  });
});

describe("itemMessage", () => {
  const withStatus = (status: OrderItem["status"]) => ({ status }) as OrderItem;

  it("avisa o que ficou pronto, e não o que o garçom devolveu ao balcão", () => {
    expect(itemMessage(withStatus("ready"), "kitchen")).toBe(readyMessage);
    expect(itemMessage(withStatus("ready"), "manager")).toBe(readyMessage);
    expect(itemMessage(withStatus("ready"), "waiter")).toBeNull();
    expect(itemMessage(withStatus("delivered"), "waiter")).toBeNull();
  });
});

describe("mensagens", () => {
  it("dizem o que fazer, em qual mesa, e levam para a tela do garçom", () => {
    expect(approvalMessage(snapshot, "t1", "cantina")).toEqual({
      title: "Pedido para confirmar",
      body: "Mesa 3 · Ana",
      tag: "aprovar-t1",
      url: "/r/cantina/garcom",
    });
    expect(approvalMessage(snapshot, "outra", "cantina")).toBeNull();
    const item = { id: "i1", quantity: 2, nameSnapshot: "Chope" } as never;
    expect(readyMessage(snapshot, item, "cantina")).toMatchObject({ title: "Pronto para levar", body: "2× Chope · Mesa 3" });
    expect(refusedMessage(snapshot, item, "cantina")).toEqual({
      title: "Acabou: avise a mesa",
      body: "2× Chope · Mesa 3",
      tag: "recusado-i1",
      url: "/r/cantina/garcom",
    });
    const bill = { id: "c1", sessionId: "s1", tabId: "t1", reason: "bill", status: "open", createdAt: AT } as never;
    expect(callMessage(snapshot, bill, "cantina")).toMatchObject({ title: "Pediram a conta", body: "Mesa 3 · Ana · Pedir a conta" });
    const question = { id: "c2", sessionId: "s1", reason: "question", message: "tem sem glúten?", status: "open", createdAt: AT } as never;
    expect(callMessage(snapshot, question, "cantina")).toMatchObject({ title: "Chamaram o garçom", body: "Mesa 3: tem sem glúten?" });
  });
});

describe("decodeBase64Url", () => {
  it("lê base64url sem padding", () => {
    expect([...decodeBase64Url("AQID_w")]).toEqual([1, 2, 3, 255]);
  });
});
