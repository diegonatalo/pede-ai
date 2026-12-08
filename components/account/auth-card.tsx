import Link from "next/link";
import type { ReactNode } from "react";
import { CenteredScreen } from "@/components/ui/centered-screen";
import { ALERT, CARD } from "@/components/ui/styles";
import { paths } from "@/lib/auth/paths";

/** Link de texto das telas da conta. */
export const TEXT_LINK = "font-semibold text-accent underline-offset-2 hover:underline";

/** Título e texto de abertura de um cartão da conta. */
export const AuthHeading = ({ title, lead }: { title: string; lead?: ReactNode }) => (
  <div>
    <p className="text-sm font-semibold text-accent">Para restaurantes</p>
    <h1 className="mt-1 text-2xl font-bold">{title}</h1>
    {lead && <p className="mt-2 text-sm text-muted text-pretty">{lead}</p>}
  </div>
);

/**
 * Moldura das telas da conta fora da tela de entrar: recuperar a senha, escolher uma
 * senha nova e confirmar o e-mail. O mesmo cartão centralizado da tela de entrar.
 */
export const AuthCard = ({ title, lead, children }: { title: string; lead?: ReactNode; children?: ReactNode }) => (
  <CenteredScreen>
    <div className={`${CARD} flex flex-col gap-4 p-6`}>
      <AuthHeading title={title} lead={lead} />
      {children}
    </div>
  </CenteredScreen>
);

/** Aviso de que deu certo (ou do que fazer agora), lido pelo leitor de tela. */
export const AuthNotice = ({ children }: { children: ReactNode }) => (
  <p role="status" className={ALERT.success}>
    {children}
  </p>
);

/** Erro de envio, lido na hora pelo leitor de tela. */
export const AuthError = ({ children }: { children: ReactNode }) => (
  <p role="alert" className={ALERT.danger}>
    {children}
  </p>
);

/** Volta para a tela de entrar. */
export const BackToSignIn = ({ label = "Voltar para entrar" }: { label?: string }) => (
  <p className="text-center text-sm">
    <Link href={paths.signIn} className={TEXT_LINK}>
      {label}
    </Link>
  </p>
);
