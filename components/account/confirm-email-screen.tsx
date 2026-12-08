"use client";

import { AuthCard, AuthError, AuthNotice, BackToSignIn } from "@/components/account/auth-card";
import { BUTTON } from "@/components/ui/styles";
import { useSearchParams } from "@/hooks/use-search-params";
import { paths } from "@/lib/auth/paths";

/**
 * Para onde o link de confirmação leva. Com o link válido, o Better Auth já
 * confirmou o e-mail e abriu a sessão; com o link vencido, volta com `?error=`.
 */
export const ConfirmEmailScreen = () => {
  const params = useSearchParams();
  const failed = Boolean(params?.get("error"));

  return (
    <AuthCard title={params === null ? "Confirmar e-mail" : failed ? "Link vencido" : "E-mail confirmado"}>
      {params === null ? null : failed ? (
        <>
          <AuthError>Esse link venceu ou já foi usado.</AuthError>
          <p className="text-sm text-muted text-pretty">
            Entre com seu e-mail e senha: se a conta ainda não estiver confirmada, enviamos um link novo.
          </p>
          <BackToSignIn label="Entrar" />
        </>
      ) : (
        <>
          <AuthNotice>Tudo certo! Sua conta está confirmada.</AuthNotice>
          {/* navegação completa: a conta abre do zero, já com a sessão nova */}
          <a href={paths.account} className={BUTTON.primary}>
            Abrir o app
          </a>
        </>
      )}
    </AuthCard>
  );
};
