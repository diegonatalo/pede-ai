import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TeamPanel } from "@/components/manager/team-panel";
import type { TeamMember } from "@/types/domain";

const member = (id: string, name: string, role: TeamMember["role"], extra: Partial<TeamMember> = {}): TeamMember => ({
  id,
  restaurantId: "demo",
  name,
  role,
  active: true,
  system: false,
  pinVersion: 0,
  createdAt: "2026-11-19T00:00:00.000Z",
  failedPinAttempts: 0,
  ...extra,
});

let team: TeamMember[] = [];

/** Simula a API da equipe; guarda as chamadas para conferir o corpo. */
const mockApi = () =>
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    if (method === "GET" && url.startsWith("/api/staff/team")) return Response.json(team);
    if (method === "POST" && url === "/api/staff/team?role=manager") {
      const body = JSON.parse(String(init?.body));
      const created = member("novo", body.name, body.role);
      team = [...team, created];
      return Response.json({ member: created, pin: "482913" });
    }
    if (url.includes("/pin")) return Response.json({ member: team[0], pin: "650127" });
    if (url.includes("/active")) return Response.json({});
    if (url.includes("/unlock")) {
      const id = url.split("/")[4];
      team = team.map((entry) => (entry.id === id ? { ...entry, failedPinAttempts: 0 } : entry));
      return Response.json(team.find((entry) => entry.id === id));
    }
    throw new Error(`rota não simulada: ${method} ${url}`);
  });

afterEach(() => {
  vi.restoreAllMocks();
});

describe("TeamPanel", () => {
  it("cadastra a pessoa e mostra o PIN uma vez só", async () => {
    team = [member("demo-g", "Garçom da demo", "waiter", { system: true })];
    const spy = mockApi();
    render(<TeamPanel meId="eu" />);
    await screen.findByText("Garçom da demo");
    expect(screen.getByText("PIN fixo; não pode ser alterado.")).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText("Nome"), "Bruno");
    await userEvent.selectOptions(screen.getByLabelText("Papel"), "kitchen");
    await userEvent.click(screen.getByRole("button", { name: "Cadastrar" }));

    const pinBox = await screen.findByRole("status", { name: "PIN de Bruno" });
    expect(within(pinBox).getByText("482913")).toBeInTheDocument();
    const post = spy.mock.calls.find(([, init]) => init?.method === "POST");
    expect(post?.[1]?.body).toBe(JSON.stringify({ name: "Bruno", role: "kitchen" }));

    await userEvent.click(screen.getByRole("button", { name: "Já anotei" }));
    expect(screen.queryByText("482913")).not.toBeInTheDocument();
    expect(await screen.findByText("Bruno")).toBeInTheDocument();
  });

  it("gera outro PIN e desativa, mas não oferece desativar a si mesmo", async () => {
    team = [member("ana", "Ana", "waiter"), member("eu", "Dona", "manager")];
    const spy = mockApi();
    render(<TeamPanel meId="eu" />);
    await screen.findByText("Ana");

    await userEvent.click(screen.getByRole("button", { name: "Novo PIN para Ana" }));
    expect(within(await screen.findByRole("status", { name: "PIN de Ana" })).getByText("650127")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Desativar Ana" }));
    const active = spy.mock.calls.find(([url]) => String(url).includes("/active"));
    expect(active?.[1]?.body).toBe(JSON.stringify({ active: false }));
    expect(screen.queryByRole("button", { name: "Desativar Dona" })).not.toBeInTheDocument();
  });

  it("ao trocar o próprio PIN, diz qual aparelho continua com os avisos; no de outra pessoa, não", async () => {
    team = [member("ana", "Ana", "waiter"), member("eu", "Dona", "manager")];
    const spy = mockApi();
    vi.stubGlobal("PushManager", class {});
    vi.stubGlobal("Notification", class {});
    const pushManager = { getSubscription: async () => ({ endpoint: "https://push.example/aqui" }) };
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: { getRegistration: async () => ({ pushManager }) },
    });
    try {
      render(<TeamPanel meId="eu" />);
      for (const name of ["Dona", "Ana"]) {
        await userEvent.click(await screen.findByRole("button", { name: `Novo PIN para ${name}` }));
        await screen.findByRole("status", { name: `PIN de ${name}` });
      }
      const sent = spy.mock.calls.filter(([url]) => String(url).includes("/pin")).map(([, init]) => JSON.parse(String(init?.body)));
      expect(sent).toEqual([{ endpoint: "https://push.example/aqui" }, {}]);
    } finally {
      Reflect.deleteProperty(navigator, "serviceWorker");
      vi.unstubAllGlobals();
    }
  });

  it("mostra quem errou o PIN e destrava sem trocar o PIN", async () => {
    team = [
      member("ana", "Ana", "waiter", { failedPinAttempts: 5 }),
      member("bia", "Bia", "kitchen", { failedPinAttempts: 2 }),
      member("caio", "Caio", "waiter"),
      member("demo-g", "Garçom da demo", "waiter", { system: true, failedPinAttempts: 5 }),
    ];
    const spy = mockApi();
    render(<TeamPanel meId="eu" />);
    expect(await screen.findByText("Garçom · 5 PINs errados", { exact: false })).toBeInTheDocument();
    expect(screen.getByText("2 PINs errados", { exact: false })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Destravar PIN de Bia" })).toBeInTheDocument();
    // Pessoas fixas também podem ser destravadas; quem não errou não tem o botão.
    expect(screen.getByRole("button", { name: "Destravar PIN de Garçom da demo" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Destravar PIN de Caio" })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Destravar PIN de Ana" }));
    expect(await screen.findByText("Ana pode entrar de novo com o PIN de sempre.")).toBeInTheDocument();
    expect(String(spy.mock.calls.find(([url]) => String(url).includes("/unlock"))?.[0])).toBe(
      "/api/staff/team/ana/unlock?role=manager",
    );
    expect(spy.mock.calls.some(([url]) => String(url).includes("/pin"))).toBe(false);
    expect(screen.queryByRole("button", { name: "Destravar PIN de Ana" })).not.toBeInTheDocument();
  });
});
