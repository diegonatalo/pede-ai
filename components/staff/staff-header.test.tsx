import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaffHeader } from "@/components/staff/staff-header";

const ENDPOINT = "https://fcm.googleapis.com/fcm/send/1";

/** O que aconteceu, na ordem: chamadas à API ("MÉTODO caminho") e o `unsubscribe` do navegador. */
let log: string[];
let bodies: Record<string, unknown>;

/** Navegador com Web Push e uma inscrição guardada; `mine` é o que o servidor diz dela. */
const setup = ({ mine = true, elsewhere = false, offline = (): boolean => false } = {}) => {
  const subscription = {
    endpoint: ENDPOINT,
    unsubscribe: vi.fn(async () => {
      log.push("unsubscribe");
      return true;
    }),
  };
  vi.stubGlobal("PushManager", class {});
  vi.stubGlobal("Notification", { permission: "granted" });
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: { getRegistration: async () => ({ pushManager: { getSubscription: async () => subscription } }) },
  });
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const call = `${init?.method ?? "GET"} ${String(input)}`;
    log.push(call);
    if (init?.body) bodies[call] = JSON.parse(init.body as string);
    if (offline() && init?.method) throw new TypeError("offline");
    if (call.startsWith("GET")) return Response.json({ publicKey: "chave" });
    return Response.json({ subscribed: mine, pushElsewhere: elsewhere });
  });
};

beforeEach(() => {
  log = [];
  bodies = {};
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});

afterEach(() => {
  Reflect.deleteProperty(navigator, "serviceWorker");
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("StaffHeader: sem conexão", () => {
  it("avisa a hora da última atualização numa região que já existe, e o aviso some", () => {
    const since = new Date(2026, 10, 18, 20, 5).getTime();
    const header = (staleSince: number | null) => (
      <StaffHeader role="kitchen" restaurantName="Cantina" staleSince={staleSince} onLoggedOut={vi.fn()} />
    );
    const { rerender } = render(header(null));
    const region = screen.getByRole("status");
    expect(region).toBeEmptyDOMElement();
    rerender(header(since));
    expect(region).toHaveTextContent("Sem conexão com o servidor: esta tela pode estar desatualizada. Última atualização às 20:05.");
    rerender(header(null));
    expect(region).toBeEmptyDOMElement();
  });
});

describe("StaffHeader: avisos do aparelho", () => {
  const DELETE = "DELETE /api/staff/push?role=waiter";
  const LOGOUT = "POST /api/staff/logout";

  it("sair leva os avisos do aparelho junto com o acesso", async () => {
    setup();
    const onLoggedOut = vi.fn();
    render(<StaffHeader role="waiter" restaurantName="Cantina" push onLoggedOut={onLoggedOut} />);
    await screen.findByRole("button", { name: "Desligar avisos" });
    log = [];
    await userEvent.click(screen.getByRole("button", { name: "Sair" }));
    await waitFor(() => expect(onLoggedOut).toHaveBeenCalledOnce());
    expect(log).toEqual([LOGOUT, "unsubscribe"]);
    expect(bodies[LOGOUT]).toEqual({ role: "waiter", endpoint: ENDPOINT });
  });

  it("se o servidor não responder, a tela diz que a pessoa não saiu, e os avisos continuam", async () => {
    let offline = false;
    setup({ offline: () => offline });
    const onLoggedOut = vi.fn();
    render(<StaffHeader role="waiter" restaurantName="Cantina" push onLoggedOut={onLoggedOut} />);
    await screen.findByRole("button", { name: "Desligar avisos" });
    offline = true;
    await userEvent.click(screen.getByRole("button", { name: "Sair" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Você ainda não saiu desta tela.");
    expect(onLoggedOut).not.toHaveBeenCalled();
    expect(log).not.toContain("unsubscribe");

    offline = false;
    await userEvent.click(screen.getByRole("button", { name: "Sair" }));
    await waitFor(() => expect(onLoggedOut).toHaveBeenCalledOnce());
  });

  it("com outro restaurante usando a inscrição do aparelho, sair deste não a desfaz", async () => {
    setup({ elsewhere: true });
    const onLoggedOut = vi.fn();
    render(<StaffHeader role="waiter" restaurantName="Cantina" push onLoggedOut={onLoggedOut} />);
    await userEvent.click(await screen.findByRole("button", { name: "Desligar avisos" }));
    expect(await screen.findByRole("button", { name: "Ligar avisos" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Sair" }));
    await waitFor(() => expect(onLoggedOut).toHaveBeenCalledOnce());
    expect(log).toContain(DELETE);
    expect(log).not.toContain("unsubscribe");
  });

  it("desligar os avisos só vale quando o servidor confirma", async () => {
    let offline = false;
    setup({ offline: () => offline });
    render(<StaffHeader role="waiter" restaurantName="Cantina" push onLoggedOut={vi.fn()} />);
    const button = await screen.findByRole("button", { name: "Desligar avisos" });
    offline = true;
    await userEvent.click(button);
    expect(await screen.findByRole("alert")).toHaveTextContent("Sem conexão.");
    expect(log).not.toContain("unsubscribe");

    offline = false;
    await userEvent.click(screen.getByRole("button", { name: "Desligar avisos" }));
    expect(await screen.findByRole("button", { name: "Ligar avisos" })).toBeInTheDocument();
    expect(bodies[DELETE]).toEqual({ endpoint: ENDPOINT });
    expect(log).toContain("unsubscribe");
  });

  it("com a inscrição de outra pessoa no aparelho, mostra os avisos como desligados", async () => {
    setup({ mine: false });
    render(<StaffHeader role="waiter" restaurantName="Cantina" push onLoggedOut={vi.fn()} />);
    expect(await screen.findByRole("button", { name: "Ligar avisos" })).toBeInTheDocument();
    expect(bodies["POST /api/staff/push/check?role=waiter"]).toEqual({ endpoint: ENDPOINT });
  });

  describe("no iPhone, sem Web Push no navegador", () => {
    const INSTRUCTION = /Adicionar à Tela de Início/;
    const setupPhone = (publicKey: string | null, props: Record<string, unknown> = {}) => {
      vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X)", maxTouchPoints: 5, ...props });
      return vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json({ publicKey }));
    };
    const show = () => render(<StaffHeader role="waiter" restaurantName="Cantina" push onLoggedOut={vi.fn()} />);

    it("diz como chegar aos avisos, também no iPad, que se apresenta como Mac", async () => {
      setupPhone("chave");
      const { unmount } = show();
      expect(await screen.findByText(INSTRUCTION)).toBeInTheDocument();
      unmount();
      setupPhone("chave", { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)" });
      show();
      expect(await screen.findByText(INSTRUCTION)).toBeInTheDocument();
    });

    it("sem as chaves no servidor, não promete avisos", async () => {
      const fetched = setupPhone(null);
      show();
      await waitFor(() => expect(fetched).toHaveBeenCalled());
      expect(screen.queryByText(INSTRUCTION)).toBeNull();
    });

    it("no atalho de um iPhone antigo e num Mac, não mostra nada", async () => {
      for (const props of [{ standalone: true }, { userAgent: "Mozilla/5.0 (Macintosh)", maxTouchPoints: 0 }]) {
        const fetched = setupPhone("chave", props);
        const { unmount } = show();
        await Promise.resolve();
        expect(fetched).not.toHaveBeenCalled();
        expect(screen.queryByText(INSTRUCTION)).toBeNull();
        unmount();
      }
    });
  });

  it("nas telas sem avisos, sair não mexe na inscrição", async () => {
    setup();
    const onLoggedOut = vi.fn();
    render(<StaffHeader role="kitchen" restaurantName="Cantina" onLoggedOut={onLoggedOut} />);
    await userEvent.click(screen.getByRole("button", { name: "Sair" }));
    await waitFor(() => expect(onLoggedOut).toHaveBeenCalledOnce());
    expect(log).toEqual([LOGOUT]);
  });
});
