import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useFeed } from "@/hooks/use-feed";

const respond = (body: unknown, status = 200) => Promise.resolve(Response.json(body, { status }));

let visibility: DocumentVisibilityState = "visible";

beforeEach(() => {
  vi.useFakeTimers();
  visibility = "visible";
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const tick = async (ms: number) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
};

describe("useFeed", () => {
  it("consulta depois do último seq e avisa quando mudou", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementationOnce(() => respond({ lastSeq: 4, changed: false }))
      .mockImplementationOnce(() => respond({ lastSeq: 5, changed: true }));
    const onChange = vi.fn();
    renderHook(() => useFeed("/api/customer/feed", 4, onChange, 1000));

    await tick(1000);
    expect(fetchSpy.mock.calls[0][0]).toBe("/api/customer/feed?after=4");
    expect(onChange).not.toHaveBeenCalled();
    await tick(1000);
    expect(onChange).toHaveBeenCalledOnce();
  });

  it("sem novidade, a próxima consulta parte do último seq que o servidor viu", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(() => respond({ lastSeq: 9, changed: false }));
    renderHook(() => useFeed("/api/customer/feed", 4, vi.fn(), 1000));
    await tick(2000);
    expect(fetchSpy.mock.calls.map(([url]) => url)).toEqual(["/api/customer/feed?after=4", "/api/customer/feed?after=9"]);
  });

  it("junta o after a uma URL que já tem parâmetros", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(() => respond({ lastSeq: 1, changed: false }));
    renderHook(() => useFeed("/api/staff/feed?role=kitchen", 1, vi.fn(), 1000));
    await tick(1000);
    expect(fetchSpy.mock.calls[0][0]).toBe("/api/staff/feed?role=kitchen&after=1");
  });

  it("avisa quando perde o acesso, para a tela descobrir", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(() => respond({ error: "session_closed" }, 409));
    const onChange = vi.fn();
    renderHook(() => useFeed("/api/customer/feed", 1, onChange, 1000));
    await tick(1000);
    expect(onChange).toHaveBeenCalled();
  });

  it("não consulta com a aba escondida e consulta na hora ao voltar", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(() => respond({ lastSeq: 1, changed: false }));
    renderHook(() => useFeed("/api/customer/feed", 1, vi.fn(), 1000));
    visibility = "hidden";
    await tick(3000);
    expect(fetchSpy).not.toHaveBeenCalled();

    visibility = "visible";
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(fetchSpy).toHaveBeenCalledOnce();
  });

  it("sem resposta por 10 s, diz desde quando; a primeira resposta limpa", async () => {
    const start = Date.now();
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(() => respond({ lastSeq: 1, changed: false }));
    const { result } = renderHook(() => useFeed("/api/customer/feed", 1, vi.fn(), 3000));
    await tick(3000);
    expect(result.current).toBeNull();

    fetchSpy.mockRejectedValue(new TypeError("offline"));
    await tick(9000);
    expect(result.current).toBeNull();
    await tick(1000);
    expect(result.current).toBe(start + 3000);

    // erro do servidor não é resposta; recusa (a mesa fechou) é
    fetchSpy.mockImplementation(() => respond({}, 500));
    await tick(3000);
    expect(result.current).toBe(start + 3000);
    fetchSpy.mockImplementation(() => respond({ error: "session_closed" }, 409));
    await tick(3000);
    expect(result.current).toBeNull();
  });

  it("a consulta que nunca volta também conta como queda", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(() => new Promise(() => {}));
    const { result } = renderHook(() => useFeed("/api/customer/feed", 1, vi.fn(), 1000));
    await tick(10_000);
    expect(result.current).not.toBeNull();
  });

  it("aba escondida não vira aviso de queda", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(() => respond({ lastSeq: 1, changed: false }));
    const { result } = renderHook(() => useFeed("/api/customer/feed", 1, vi.fn(), 1000));
    const show = async (state: DocumentVisibilityState) => {
      visibility = state;
      await act(async () => {
        document.dispatchEvent(new Event("visibilitychange"));
      });
    };
    await show("hidden");
    await tick(60_000);
    expect(result.current).toBeNull();
    await show("visible");
    expect(result.current).toBeNull();
  });

  it("fica parado sem URL e para ao desmontar", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(() => respond({ lastSeq: 1, changed: false }));
    const { rerender, unmount } = renderHook(({ url }) => useFeed(url, 1, vi.fn(), 1000), {
      initialProps: { url: null as string | null },
    });
    await tick(3000);
    expect(fetchSpy).not.toHaveBeenCalled();
    rerender({ url: "/api/customer/feed" });
    await tick(1000);
    expect(fetchSpy).toHaveBeenCalledOnce();
    unmount();
    await tick(3000);
    expect(fetchSpy).toHaveBeenCalledOnce();
  });
});
