// @vitest-environment node
import { spawnSync } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PRODUCTION_SECRETS } from "@/lib/api/config";
import { DEPLOY_SECRETS, missingDeploySecrets } from "@/scripts/check-deploy-env.mjs";
import packageJson from "@/package.json";

const SCRIPT = path.resolve(import.meta.dirname, "check-deploy-env.mjs");
const run = (env: Record<string, string>) => {
  const clean: NodeJS.ProcessEnv = { ...process.env };
  for (const name of ["VERCEL_ENV", ...DEPLOY_SECRETS]) delete clean[name];
  return spawnSync(process.execPath, [SCRIPT], { env: { ...clean, ...env }, encoding: "utf-8" });
};

describe("conferência dos segredos antes das migrações", () => {
  it("roda antes do vercel-build, que migra o banco", () => {
    expect(packageJson.scripts["prevercel-build"]).toBe("node scripts/check-deploy-env.mjs");
    expect(packageJson.scripts["vercel-build"]).toMatch(/^drizzle-kit migrate/);
  });

  it("confere os mesmos segredos que o build", () => {
    expect(DEPLOY_SECRETS).toEqual([...PRODUCTION_SECRETS]);
  });

  it("lista o que falta só no deploy de produção da Vercel", () => {
    expect(missingDeploySecrets({ VERCEL_ENV: "production" })).toEqual(["SESSION_SECRET", "CRON_SECRET"]);
    expect(missingDeploySecrets({ VERCEL_ENV: "production", SESSION_SECRET: "x" })).toEqual(["CRON_SECRET"]);
    expect(missingDeploySecrets({ VERCEL_ENV: "preview" })).toEqual([]);
    expect(missingDeploySecrets({})).toEqual([]);
  });

  it("para o deploy com o nome do que falta, e deixa passar com tudo definido", () => {
    const failed = run({ VERCEL_ENV: "production", SESSION_SECRET: "x" });
    expect(failed.status).toBe(1);
    expect(failed.stderr).toContain("CRON_SECRET");
    expect(run({ VERCEL_ENV: "production", SESSION_SECRET: "x", CRON_SECRET: "y" }).status).toBe(0);
    expect(run({}).status).toBe(0);
  });
});
