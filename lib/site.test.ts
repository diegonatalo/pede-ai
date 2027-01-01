import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

it.each([
  ["", "https://dn-pede-ai.vercel.app"],
  ["https://exemplo.com/", "https://exemplo.com"],
])("com NEXT_PUBLIC_SITE_URL=%j, o endereço do site é %s", async (value, expected) => {
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", value);
  vi.resetModules();
  expect((await import("@/lib/site")).SITE_URL).toBe(expected);
});
