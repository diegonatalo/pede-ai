"use client";

import { useId, useState, type FormEvent } from "react";
import { AuthCard, AuthError, AuthNotice, BackToSignIn } from "@/components/account/auth-card";
import { BUTTON, INPUT, LABEL } from "@/components/ui/styles";
import { useTypedBeforeLoad } from "@/hooks/use-typed-before-load";
import { authClient } from "@/lib/auth/client";
import { authErrorMessage, emailError } from "@/lib/auth/messages";
import { paths } from "@/lib/auth/paths";

/** "Esqueci minha senha": pede o e-mail e manda o link para escolher uma senha nova. */
export const ForgotPasswordScreen = () => {
  const errorId = useId();
  const [email, setEmail] = useState("");
  const input = useTypedBeforeLoad(setEmail);
  const [fieldError, setFieldError] = useState<string | undefined>();
  const [formError, setFormError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (sending) return;
    const found = emailError(email);
    setFieldError(found);
    setFormError(null);
    if (found) {
      input.current?.focus();
      return;
    }
    setSending(true);
    const address = email.trim();
    try {
      const { error } = await authClient.requestPasswordReset({ email: address, redirectTo: paths.resetPassword });
      if (error) setFormError(authErrorMessage(error));
      else setSentTo(address);
    } catch {
      setFormError(authErrorMessage(null));
    }
    setSending(false);
  };

  return (
    <AuthCard
      title="Esqueci minha senha"
      lead="Informe o e-mail da sua conta. Enviamos um link para você escolher uma senha nova."
    >
      {sentTo ? (
        // a mesma resposta com ou sem conta, para a tela não revelar quem tem conta
        <AuthNotice focus>
          Se existir uma conta com <strong>{sentTo}</strong>, o link já está a caminho. Ele vale por 1 hora. Não chegou?
          Veja a caixa de spam.
        </AuthNotice>
      ) : (
        <form method="post" noValidate onSubmit={submit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <label className="flex flex-col gap-2">
              <span className={LABEL}>E-mail</span>
              <input
                ref={input}
                className={INPUT}
                type="email"
                autoComplete="email"
                inputMode="email"
                value={email}
                aria-invalid={fieldError ? true : undefined}
                aria-describedby={fieldError ? errorId : undefined}
                onChange={(event) => {
                  setEmail(event.target.value);
                  if (fieldError) setFieldError(undefined);
                }}
              />
            </label>
            {fieldError && (
              <p id={errorId} className="text-sm font-medium text-danger">
                {fieldError}
              </p>
            )}
          </div>
          {formError && <AuthError>{formError}</AuthError>}
          <button type="submit" aria-disabled={sending} className={BUTTON.primary}>
            {sending ? "Enviando…" : "Enviar link"}
          </button>
        </form>
      )}
      <BackToSignIn />
    </AuthCard>
  );
};
