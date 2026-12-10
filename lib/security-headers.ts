import type { NextConfig } from "next";

export type HeaderRule = Awaited<ReturnType<NonNullable<NextConfig["headers"]>>>[number];

/** Domínios de fora que a página pode chamar (`fetch`), além do próprio site. */
export type ExternalOrigins = { connect?: string[] };

/**
 * Política de conteúdo só com o que não depende dos scripts do Next: uma CSP
 * completa pediria nonce em cada script inline (o do tema e os do próprio Next).
 * `frame-ancestors 'none'` impede que outro site abra o app num iframe para
 * induzir cliques (num botão "Excluir conta", por exemplo). `connect-src`,
 * `img-src` e `font-src` limitam para onde a página manda dados: um script
 * injetado não consegue enviar a conta ou o `localStorage` para outro domínio.
 */
const csp = ({ connect = [] }: ExternalOrigins) =>
  [
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
    ["connect-src 'self'", ...connect].join(" "),
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "media-src 'self'",
    "frame-src 'none'",
    "worker-src 'self'",
    "manifest-src 'self'",
  ].join("; ");

/**
 * Cabeçalhos de segurança de todas as respostas, lidos pelo `next.config.ts`
 * (`headers: async () => securityHeaders()`). Um projeto que chama uma API de
 * fora direto do navegador passa o domínio: `securityHeaders({ connect: ["https://formspree.io"] })`.
 */
export const securityHeaders = (origins: ExternalOrigins = {}): HeaderRule[] => [
  {
    source: "/:path*",
    headers: [
      { key: "Content-Security-Policy", value: csp(origins) },
      // o mesmo que frame-ancestors, para navegadores antigos
      { key: "X-Frame-Options", value: "DENY" },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      // nenhum projeto usa câmera, microfone nem localização
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
    ],
  },
];

/** Os cabeçalhos de quem não chama nenhum domínio de fora pelo navegador. */
export const SECURITY_HEADERS = securityHeaders();
