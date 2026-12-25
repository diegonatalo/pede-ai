import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SignOutEverywhere } from "@/components/account/sign-out-everywhere";

const auth = vi.hoisted(() => ({ revokeOtherSessions: vi.fn(), signOut: vi.fn() }));

vi.mock("@/lib/auth/client", () => ({ authClient: auth }));

beforeEach(() => {
  vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json({ left: true }));
});

afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe("SignOutEverywhere", () => {
  it("encerra os outros aparelhos e depois este", async () => {
    auth.revokeOtherSessions.mockResolvedValue({ data: {}, error: null });
    auth.signOut.mockResolvedValue({ data: {}, error: null });
    const onSignedOut = vi.fn();
    render(<SignOutEverywhere onSignedOut={onSignedOut} />);
    await userEvent.click(screen.getByRole("button", { name: "Sair de todos os aparelhos" }));
    const [url, init] = vi.mocked(fetch).mock.calls[0];
    expect([url, init?.body]).toEqual(["/api/account/leave", JSON.stringify({ everywhere: true })]);
    expect(auth.revokeOtherSessions).toHaveBeenCalledOnce();
    expect(auth.signOut).toHaveBeenCalledOnce();
    expect(auth.revokeOtherSessions.mock.invocationCallOrder[0]).toBeLessThan(auth.signOut.mock.invocationCallOrder[0]);
    expect(onSignedOut).toHaveBeenCalledOnce();
  });

  it("se as telas do gerente não saírem, avisa e continua na conta", async () => {
    vi.mocked(fetch).mockRejectedValue(new TypeError("offline"));
    const onSignedOut = vi.fn();
    render(<SignOutEverywhere onSignedOut={onSignedOut} />);
    await userEvent.click(screen.getByRole("button", { name: "Sair de todos os aparelhos" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível sair.");
    expect(auth.revokeOtherSessions).not.toHaveBeenCalled();
    expect(auth.signOut).not.toHaveBeenCalled();
    expect(onSignedOut).not.toHaveBeenCalled();
  });

  it("se não der para encerrar os outros aparelhos, avisa e continua na conta", async () => {
    auth.revokeOtherSessions.mockRejectedValue(new Error("offline"));
    const onSignedOut = vi.fn();
    render(<SignOutEverywhere onSignedOut={onSignedOut} />);
    await userEvent.click(screen.getByRole("button", { name: "Sair de todos os aparelhos" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível sair.");
    expect(auth.signOut).not.toHaveBeenCalled();
    expect(onSignedOut).not.toHaveBeenCalled();
  });
});
