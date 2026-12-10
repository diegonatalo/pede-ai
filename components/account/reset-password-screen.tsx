"use client";

import Link from "next/link";
import { useId, useRef, useState, type FormEvent } from "react";
import { AuthCard, AuthError, AuthNotice, BackToSignIn, TEXT_LINK } from "@/components/account/auth-card";
import { PasswordInput } from "@/components/ui/password-input";
import { BUTTON, LABEL } from "@/components/ui/styles";
import { useSearchParams } from "@/hooks/use-search-params";
import { authClient } from "@/lib/auth/client";
import { PASSWORD_MIN } from "@/lib/auth/config";
import { authErrorMessage, newPasswordError } from "@/lib/auth/messages";
import { paths } from "@/lib/auth/paths";

const EXPIRED = "Esse link venceu ou já foi usado.";

/**
 * Aberta pelo link do e-mail: o Better Auth confere o link e volta para cá com
 * `?token=` (válido) ou `?error=INVALID_TOKEN`.
 */
export const ResetPasswordScreen = () => {
  const params = useSearchParams();
  const token = params?.get("token") ?? null;
  const [done, setDone] = useState(false);
  const [expired, setExpired] = useState(false);

  const body = () => {
    if (params === null) return null; // antes de hidratar, ainda sem a URL
    if (done)
      return (
        <>
          <AuthNotice focus>Senha alterada. Os outros aparelhos saíram da conta; entre com a senha nova.</AuthNotice>
          <BackToSignIn label="Entrar" />
        </>
      );
    if (!token || expired)
      return (
        <>
          <AuthError>{EXPIRED}</AuthError>
          <p className="text-center text-sm">
            <Link href={paths.forgotPassword} className={TEXT_LINK}>
              Pedir um link novo
            </Link>
          </p>
        </>
      );
    return <NewPasswordForm token={token} onDone={() => setDone(true)} onExpired={() => setExpired(true)} />;
  };

  return (
    <AuthCard title="Senha nova" lead="Escolha a senha que você vai usar para entrar.">
      {body()}
    </AuthCard>
  );
};

type FormProps = { token: string; onDone: () => void; onExpired: () => void };

const NewPasswordForm = ({ token, onDone, onExpired }: FormProps) => {
  const inputId = useId();
  const hintId = useId();
  const errorId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [password, setPassword] = useState("");
  const [fieldError, setFieldError] = useState<string | undefined>();
  const [formError, setFormError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (sending) return;
    const found = newPasswordError(password);
    setFieldError(found);
    setFormError(null);
    if (found) {
      input.current?.focus();
      return;
    }
    setSending(true);
    try {
      const { error } = await authClient.resetPassword({ newPassword: password, token });
      if (!error) return onDone();
      if (error.code === "INVALID_TOKEN") return onExpired();
      setFormError(authErrorMessage(error));
    } catch {
      setFormError(authErrorMessage(null));
    }
    setSending(false);
  };

  return (
    <form method="post" noValidate onSubmit={submit} className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <label htmlFor={inputId} className={LABEL}>
          Senha nova
        </label>
        <PasswordInput
          ref={input}
          id={inputId}
          autoComplete="new-password"
          value={password}
          aria-invalid={fieldError ? true : undefined}
          aria-describedby={fieldError ? `${hintId} ${errorId}` : hintId}
          onChange={(event) => {
            setPassword(event.target.value);
            if (fieldError) setFieldError(undefined);
          }}
        />
        <p id={hintId} className="text-sm text-muted">
          Pelo menos {PASSWORD_MIN} caracteres.
        </p>
        {fieldError && (
          <p id={errorId} className="text-sm font-medium text-danger">
            {fieldError}
          </p>
        )}
      </div>
      {formError && <AuthError>{formError}</AuthError>}
      <button type="submit" aria-disabled={sending} className={BUTTON.primary}>
        {sending ? "Salvando…" : "Salvar senha"}
      </button>
    </form>
  );
};
