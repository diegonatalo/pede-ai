import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useAccount } from "@/hooks/use-account";

const auth = vi.hoisted(() => ({ getSession: vi.fn(), signOut: vi.fn() }));

vi.mock("@/lib/auth/client", () => ({ authClient: auth }));

afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe("useAccount", () => {
  it("ao sair, tira antes a tela do gerente deste aparelho, com a sessão ainda valendo", async () => {
    auth.getSession.mockResolvedValue({ data: { user: { id: "u1", name: "Ana", email: "ana@example.com" } } });
    auth.signOut.mockResolvedValue({ data: {}, error: null });
    const request = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ left: true }));
    const { result } = renderHook(() => useAccount());
    await waitFor(() => expect(result.current.state.status).toBe("signed-in"));

    await act(() => result.current.signOut());
    expect(request.mock.calls.map(([url]) => url)).toEqual(["/api/account/leave"]);
    expect(request.mock.invocationCallOrder[0]).toBeLessThan(auth.signOut.mock.invocationCallOrder[0]);
    expect(result.current.state).toEqual({ status: "guest" });
  });

  it("sem rede, diz que não deu para abrir, em vez de tratar como quem não entrou", async () => {
    auth.getSession.mockRejectedValueOnce(new TypeError("offline"));
    const { result } = renderHook(() => useAccount());
    await waitFor(() => expect(result.current.state).toEqual({ status: "error" }));

    auth.getSession.mockResolvedValue({ data: { user: { id: "u1", name: "Ana", email: "ana@example.com" } } });
    await act(() => result.current.refresh());
    expect(result.current.state.status).toBe("signed-in");
    auth.getSession.mockResolvedValue({ data: null, error: { status: 500 } });
    await act(() => result.current.refresh());
    expect(result.current.state.status).toBe("signed-in");
  });

  describe("quando o servidor não confirma a saída", () => {
    const signedIn = async () => {
      auth.getSession.mockResolvedValue({ data: { user: { id: "u1", name: "Ana", email: "ana@example.com" } } });
      const { result } = renderHook(() => useAccount());
      await waitFor(() => expect(result.current.state.status).toBe("signed-in"));
      return result;
    };

    it("sem rede, continua na conta e diz que não saiu", async () => {
      const request = vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("offline"));
      const result = await signedIn();
      expect(await act(() => result.current.signOut())).toBe(false);
      expect(auth.signOut).not.toHaveBeenCalled();

      request.mockResolvedValue(Response.json({ left: true }));
      auth.signOut.mockRejectedValue(new TypeError("offline"));
      expect(await act(() => result.current.signOut())).toBe(false);
      expect(result.current.state.status).toBe("signed-in");
    });

    it("com a sessão já vencida, sai assim mesmo", async () => {
      vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ error: "not_signed_in" }, { status: 401 }));
      auth.signOut.mockResolvedValue({ data: {}, error: null });
      const result = await signedIn();
      expect(await act(() => result.current.signOut())).toBe(true);
      expect(result.current.state).toEqual({ status: "guest" });
    });
  });
});
