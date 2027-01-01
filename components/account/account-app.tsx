"use client";

import { useEffect, useId } from "react";
import { AccountData } from "@/components/account/account-data";
import { DeleteAccount } from "@/components/account/delete-account";
import { OwnRestaurants } from "@/components/account/own-restaurants";
import { SignOutButton } from "@/components/account/sign-out-button";
import { SignOutEverywhere } from "@/components/account/sign-out-everywhere";
import { TermsGate } from "@/components/account/terms-gate";
import { BUTTON, CARD } from "@/components/ui/styles";
import { useAccount } from "@/hooks/use-account";
import { ACCOUNT_PATH, SIGN_IN_PATH, signInPath } from "@/lib/auth/paths";
import { needsTermsAcceptance } from "@/lib/terms";

/** Sai da conta com navegação completa, para o servidor esquecer a sessão junto. */
const leave = async (signOut: () => Promise<boolean>) => {
  const left = await signOut();
  if (left) window.location.assign(SIGN_IN_PATH);
  return left;
};

/** Área do dono do restaurante: a conta e os restaurantes dela. */
export const AccountApp = () => {
  const privacyTitleId = useId();
  const { state, refresh, signOut } = useAccount();

  // Cookie que não vale mais (sessão vencida ou apagada): volta para entrar.
  useEffect(() => {
    if (state.status === "guest") window.location.assign(signInPath(ACCOUNT_PATH));
  }, [state.status]);

  if (state.status === "error") {
    return (
      <div className="flex flex-col items-center gap-3 px-4 py-20 text-center">
        <p role="alert">Não foi possível abrir a conta. Confira a internet e tente de novo.</p>
        <button type="button" className={BUTTON.secondary} onClick={() => void refresh()}>
          Tentar de novo
        </button>
      </div>
    );
  }

  if (state.status !== "signed-in") {
    return (
      <p className="py-20 text-center text-muted" role="status">
        Carregando…
      </p>
    );
  }

  const { account } = state;
  if (needsTermsAcceptance(account.termsVersion)) {
    return (
      <TermsGate
        updated={account.termsVersion !== null}
        onAccepted={() => void refresh()}
        onSignOut={() => leave(signOut)}
      />
    );
  }
  return (
    <main id="conteudo" className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-4 px-4 py-10">
      <section className={`${CARD} flex flex-wrap items-start justify-between gap-4 p-6`}>
        <div>
          <p className="text-sm font-semibold text-accent">Sua conta</p>
          <h1 className="mt-1 text-2xl font-bold">Olá, {account.name}</h1>
          <p className="mt-1 text-muted">{account.email}</p>
        </div>
        <SignOutButton onSignOut={() => leave(signOut)} />
      </section>
      <section className={`${CARD} p-6`} aria-label="Restaurantes">
        <OwnRestaurants />
      </section>
      <section className={`${CARD} flex flex-col gap-3 p-6`} aria-labelledby={privacyTitleId}>
        <h2 id={privacyTitleId} className="text-lg font-bold">
          Seus dados
        </h2>
        <AccountData name={account.name} onSaved={() => void refresh()} />
        <p className="text-sm text-muted">
          Você pode excluir a conta quando quiser. Os restaurantes dela e tudo o que eles guardam são apagados junto.
        </p>
        <SignOutEverywhere onSignedOut={() => window.location.assign(SIGN_IN_PATH)} />
        <DeleteAccount onDeleted={() => window.location.assign(SIGN_IN_PATH)} />
      </section>
    </main>
  );
};
