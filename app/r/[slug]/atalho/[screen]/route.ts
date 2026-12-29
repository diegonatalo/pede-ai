import { staffShortcut } from "@/lib/staff-shortcut";

/** O manifesto que faz o atalho na tela de início abrir a tela da equipe (`lib/staff-shortcut.ts`). */
export const GET = async (_request: Request, { params }: RouteContext<"/r/[slug]/atalho/[screen]">) => {
  const { slug, screen } = await params;
  const manifest = staffShortcut(slug, screen);
  if (!manifest) return new Response(null, { status: 404 });
  return Response.json(manifest, { headers: { "content-type": "application/manifest+json" } });
};
