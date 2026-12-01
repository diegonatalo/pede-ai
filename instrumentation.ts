import { storeStartupNotice } from "@/lib/store/kind";

/** Roda uma vez quando o servidor sobe: deixa no log qual banco o app vai usar se algo está errado. */
export function register() {
  const notice = storeStartupNotice(process.env);
  if (!notice) return;
  if (notice.level === "warn") {
    console.warn(`\n⚠ ${notice.message}\n`);
    return;
  }
  console.error(`\n✖ ${notice.message}\n`);
  // Configuração incompleta: o servidor não sobe, em vez de gravar dados onde não deve.
  throw new Error(notice.message);
}
