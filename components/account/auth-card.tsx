"use client";

import Link from "next/link";
import { useEffect, useRef, type ReactNode, type Ref } from "react";
import { CenteredScreen } from "@/components/ui/centered-screen";
import { ALERT, CARD } from "@/components/ui/styles";
import { paths } from "@/lib/auth/paths";

/** Link de texto das telas da conta. */
export const TEXT_LINK = "font-semibold text-accent underline-offset-2 hover:underline";

/**
 * Título e texto de abertura de um cartão da conta. Com `headingRef`, o título aceita o foco
 * (`tabIndex={-1}`): a tela que troca sem navegação leva o foco a ele.
 */
export const AuthHeading = ({
  title,
  lead,
  headingRef,
}: {
  title: string;
  lead?: ReactNode;
  headingRef?: Ref<HTMLHeadingElement>;
}) => (
  <div>
    <p className="text-sm font-semibold text-accent">Para restaurantes</p>
    <h1
      ref={headingRef}
      tabIndex={headingRef ? -1 : undefined}
      className="mt-1 text-2xl font-bold focus:outline-none"
    >
      {title}
    </h1>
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

/**
 * Aviso de que deu certo (ou do que fazer agora), lido pelo leitor de tela. Com `focus`, o aviso
 * recebe o foco ao aparecer: é o caso de quando ele substitui o formulário e o botão que tinha
 * o foco some.
 */
export const AuthNotice = ({ children, focus = false }: { children: ReactNode; focus?: boolean }) => {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (focus) ref.current?.focus();
  }, [focus]);
  return (
    <p ref={ref} role="status" tabIndex={focus ? -1 : undefined} className={`${ALERT.success} focus:outline-none`}>
      {children}
    </p>
  );
};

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
