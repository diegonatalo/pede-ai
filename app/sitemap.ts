import type { MetadataRoute } from "next";
import { ROUTES, SITE_URL } from "@/lib/site";

// Sem lastModified: a hora do pedido diria ao buscador que tudo mudou a cada visita, e ele
// passaria a ignorar o campo. Só vale com a data real do conteúdo.
export default function sitemap(): MetadataRoute.Sitemap {
  return ROUTES.map((route) => ({ url: `${SITE_URL}${route}` }));
}
