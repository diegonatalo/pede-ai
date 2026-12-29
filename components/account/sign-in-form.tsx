"use client";

import Link from "next/link";
import { useId, useState, type FormEvent } from "react";
import { TEXT_LINK } from "@/components/account/auth-card";
import { CheckEmail } from "@/components/account/check-email";
import { CenteredScreen } from "@/components/ui/centered-screen";
import { PasswordInput } from "@/components/ui/password-input";
import { BUTTON, CARD, INPUT, LABEL } from "@/components/ui/styles";
import { useTypedBeforeLoad } from "@/hooks/use-typed-before-load";
import { authClient } from "@/lib/auth/client";
import { PASSWORD_MIN, USER_NAME_MAX } from "@/lib/auth/config";
import { authErrorMessage } from "@/lib/auth/messages";
import { RETURN_PARAM, paths, safeReturnPath } from "@/lib/auth/paths";
import { cn } from "@/lib/cn";
import { TERMS_VERSION } from "@/lib/terms";

type Mode = "sign-in" | "sign-up";

/** Falta confirmar o e-mail: depois de criar a conta, ou ao entrar sem ter confirmado. */
type Pending = { email: string; reason: "sign-up" | "unverified" };

/** Navegação completa: o servidor (e o proxy) passam a ver o cookie novo da sessão. */
const goToAccount = () =>
  window.location.assign(safeReturnPath(new URLSearchParams(window.location.search).get(RETURN_PARAM)));

/**
 * Entrar ou criar a conta do dono do restaurante, com e-mail e senha. O e-mail precisa ser
 * confirmado pelo link antes de entrar: o cadastro não abre sessão e mostra "Confira seu e-mail".
 */
export const SignInForm = ({ onSignedIn = goToAccount }: { onSignedIn?: () => void }) => {
  const passwordId = useId();
  const passwordHintId = useId();
  const [mode, setMode] = useState<Mode>("sign-in");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const emailInput = useTypedBeforeLoad(setEmail);
  const passwordInput = useTypedBeforeLoad(setPassword);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);

  const switchTo = (next: Mode) => {
    setMode(next);
    setMessage("");
  };

  const fail = (text: string) => {
    setMessage(text);
    setPassword("");
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (sending) return;
    setSending(true);
    setMessage("");
    const address = email.trim();
    // o link do e-mail de confirmação volta para /confirmar-email, já com a sessão aberta
    const callbackURL = paths.confirmEmail;
    try {
      if (mode === "sign-up") {
        // Com a confirmação obrigatória, o cadastro não abre sessão. Se o e-mail já tiver conta,
        // a resposta é a mesma (para não revelar quem tem conta) e o aviso vai por e-mail.
        const { error } = await authClient.signUp.email({
          name: name.trim(),
          email: address,
          password,
          termsVersion: acceptedTerms ? TERMS_VERSION : undefined,
          callbackURL,
        });
        if (error) return fail(authErrorMessage(error));
        setPassword("");
        setPending({ email: address, reason: "sign-up" });
        return;
      }
      const { error } = await authClient.signIn.email({ email: address, password, callbackURL });
      if (error?.code === "EMAIL_NOT_VERIFIED") {
        setPassword("");
        setPending({ email: address, reason: "unverified" });
        return;
      }
      if (error) return fail(authErrorMessage(error));
      onSignedIn();
    } catch {
      fail(authErrorMessage(null));
    } finally {
      setSending(false);
    }
  };

  if (pending) {
    return (
      <CenteredScreen>
        <div className={`${CARD} flex flex-col gap-4 p-6`}>
          <CheckEmail
            email={pending.email}
            reason={pending.reason}
            onBack={() => {
              setPending(null);
              switchTo("sign-in");
            }}
          />
        </div>
      </CenteredScreen>
    );
  }

  return (
    <CenteredScreen>
      <form onSubmit={submit} className={`${CARD} flex flex-col gap-4 p-6`}>
        <div>
          <p className="text-sm font-semibold text-accent">Para restaurantes</p>
          <h1 className="mt-1 text-2xl font-bold">{mode === "sign-in" ? "Entrar na sua conta" : "Criar sua conta"}</h1>
        </div>

        <div role="group" aria-label="Escolha" className="grid grid-cols-2 rounded-full border border-border p-1">
          {(
            [
              ["sign-in", "Entrar"],
              ["sign-up", "Criar conta"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={mode === id}
              onClick={() => switchTo(id)}
              className={cn(
                "min-h-10 rounded-full text-sm font-semibold",
                mode === id ? "bg-accent text-on-accent" : "text-muted hover:text-foreground",
              )}
            >
              {label}
            </button>
          ))}
        </div>

        {mode === "sign-up" && (
          <label className="flex flex-col gap-2">
            <span className={LABEL}>Seu nome</span>
            <input
              className={INPUT}
              autoComplete="name"
              required
              maxLength={USER_NAME_MAX}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
        )}
        <label className="flex flex-col gap-2">
          <span className={LABEL}>E-mail</span>
          <input
            ref={emailInput}
            className={INPUT}
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </label>
        <div className="flex flex-col gap-2">
          <label htmlFor={passwordId} className={LABEL}>
            Senha
          </label>
          <PasswordInput
            ref={passwordInput}
            id={passwordId}
            autoComplete={mode === "sign-up" ? "new-password" : "current-password"}
            minLength={mode === "sign-up" ? PASSWORD_MIN : undefined}
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            aria-describedby={mode === "sign-up" ? passwordHintId : undefined}
          />
          {mode === "sign-up" && (
            <p id={passwordHintId} className="text-sm text-muted">
              Pelo menos {PASSWORD_MIN} caracteres.
            </p>
          )}
        </div>

        {mode === "sign-up" && (
          <label className="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              className="mt-0.5 size-5 accent-accent"
              required
              checked={acceptedTerms}
              onChange={(event) => setAcceptedTerms(event.target.checked)}
            />
            <span>
              Li e aceito os{" "}
              <Link href="/termos" target="_blank" className="font-semibold text-accent underline-offset-2 hover:underline">
                termos de uso
              </Link>{" "}
              e a{" "}
              <Link href="/privacidade" target="_blank" className="font-semibold text-accent underline-offset-2 hover:underline">
                política de privacidade
              </Link>
              .
            </span>
          </label>
        )}

        {message && (
          <p className="text-sm font-medium text-danger" role="alert">
            {message}
          </p>
        )}
        <button type="submit" className={BUTTON.primary} aria-disabled={sending}>
          {sending ? "Aguarde…" : mode === "sign-in" ? "Entrar na conta" : "Criar minha conta"}
        </button>
        {mode === "sign-in" && (
          <p className="text-sm">
            <Link href={paths.forgotPassword} className={TEXT_LINK}>
              Esqueci minha senha
            </Link>
          </p>
        )}
        <p className="text-xs text-muted">
          <Link href="/privacidade" className="underline hover:text-foreground">
            Como cuidamos dos seus dados
          </Link>
        </p>
      </form>
    </CenteredScreen>
  );
};
