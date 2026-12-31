import { NextResponse, type NextRequest } from "next/server";
import { privacyCleanupDeps } from "@/lib/api/privacy";
import { isCronAuthorized } from "@/lib/cron";
import { runPrivacyCleanup } from "@/lib/privacy-cleanup";

/**
 * Rotina diária de privacidade (agendada em `.github/workflows/privacy-cleanup.yml`): nas mesas
 * fechadas há mais de `RETENTION_DAYS` dias, e no que foi escrito há mais que isso nas abertas, apaga
 * nomes das comandas, observações e recados; apaga também as contagens de tentativas velhas e,
 * no login, as sessões e os links vencidos e os cadastros nunca confirmados (lib/privacy-cleanup.ts).
 */
export async function GET(request: NextRequest) {
  if (!isCronAuthorized(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: { "cache-control": "no-store" } });
  }
  const result = await runPrivacyCleanup(privacyCleanupDeps({ withAuth: true }));
  // só números, sem dado pessoal: o log da Vercel mostra que a rotina rodou e o que mudou
  console.info("Limpeza de privacidade:", JSON.stringify(result));
  return NextResponse.json({ ok: true, ...result }, { headers: { "cache-control": "no-store" } });
}
