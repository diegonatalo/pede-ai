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
});
