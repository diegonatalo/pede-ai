import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAttentionAlert } from "@/hooks/use-attention-alert";

const vibrate = vi.fn();
const start = vi.fn();

class FakeAudioContext {
  currentTime = 0;
  destination = {};
  resume = vi.fn(async () => {});
  createOscillator() {
    return { frequency: { value: 0 }, connect: (node: unknown) => node, start, stop: vi.fn() };
  }
  createGain() {
    return {
      gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
      connect: (node: unknown) => node,
    };
  }
}

beforeEach(() => {
  vibrate.mockClear();
  start.mockClear();
  Object.defineProperty(navigator, "vibrate", { value: vibrate, configurable: true });
  vi.stubGlobal("AudioContext", FakeAudioContext);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("useAttentionAlert", () => {
  it("vibra quando aparece algo novo, e não quando diminui", () => {
    const { rerender } = renderHook(({ ids }) => useAttentionAlert(ids), { initialProps: { ids: ["a"] } });
    expect(vibrate).not.toHaveBeenCalled();
    rerender({ ids: ["a", "b"] });
    expect(vibrate).toHaveBeenCalledOnce();
    rerender({ ids: ["b"] });
    rerender({ ids: [] });
    expect(vibrate).toHaveBeenCalledOnce();
  });

  it("vibra quando um entra na mesma atualização em que outro sai", () => {
    const { rerender } = renderHook(({ ids }) => useAttentionAlert(ids), { initialProps: { ids: ["a"] } });
    rerender({ ids: ["b"] });
    expect(vibrate).toHaveBeenCalledOnce();
  });

  it("não avisa o que já existia fora do filtro", () => {
    const { rerender } = renderHook(({ ids, known }) => useAttentionAlert(ids, known), {
      initialProps: { ids: ["bar"], known: ["bar", "cozinha"] },
    });
    rerender({ ids: ["bar", "cozinha"], known: ["bar", "cozinha"] });
    expect(vibrate).not.toHaveBeenCalled();
    // chegou fora do filtro: também não avisa, nem depois, ao voltar para ele
    rerender({ ids: ["bar"], known: ["bar", "cozinha", "outro"] });
    rerender({ ids: ["bar", "cozinha", "outro"], known: ["bar", "cozinha", "outro"] });
    expect(vibrate).not.toHaveBeenCalled();
    rerender({ ids: ["bar", "novo"], known: ["bar", "cozinha", "outro", "novo"] });
    expect(vibrate).toHaveBeenCalledOnce();
  });

  it("toca o som só depois de ligado", () => {
    const { result, rerender } = renderHook(({ ids }) => useAttentionAlert(ids), { initialProps: { ids: [] as string[] } });
    rerender({ ids: ["a"] });
    expect(start).not.toHaveBeenCalled();

    act(() => result.current.toggleSound());
    expect(result.current.soundOn).toBe(true);
    // Ao ligar, toca um bipe de teste (dois tons).
    expect(start).toHaveBeenCalledTimes(2);

    rerender({ ids: ["a", "b"] });
    expect(start).toHaveBeenCalledTimes(4);

    act(() => result.current.toggleSound());
    expect(result.current.soundOn).toBe(false);
  });
});
