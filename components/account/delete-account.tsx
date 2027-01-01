"use client";

import { useId, useRef, useState, type FormEvent } from "react";
import { PasswordInput } from "@/components/ui/password-input";
import { useFocusAfter } from "@/hooks/use-focus-after";
import { BUTTON, LABEL } from "@/components/ui/styles";
import { authClient } from "@/lib/auth/client";
import { authErrorMessage } from "@/lib/auth/messages";

/**
 * Excluir a própria conta (e os restaurantes dela), confirmando com a senha. Ao abrir, o foco
 * vai para o campo da senha; ao cancelar, volta para "Excluir minha conta".
 */
export const DeleteAccount = ({ onDeleted }: { onDeleted: () => void }) => {
  const passwordId = useId();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const focusAfter = useFocusAfter();

  const toggle = (next: boolean) => {
    setOpen(next);
    focusAfter(() => (next ? field : opener).current);
  };

  if (!open) {
    return (
      <button
        ref={opener}
        type="button"
        className={`${BUTTON.smallGhost} self-start text-danger`}
        onClick={() => toggle(true)}
      >
        Excluir minha conta
      </button>
    );
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (sending || !password) return;
    setSending(true);
    setMessage("");
    try {
      const { error } = await authClient.deleteUser({ password });
      if (!error) return onDeleted();
      setMessage(authErrorMessage(error));
      setPassword("");
    } catch {
      setMessage(authErrorMessage(null));
    } finally {
      setSending(false);
    }
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 rounded-2xl bg-danger-soft p-4" aria-label="Excluir minha conta">
      <p className="text-sm font-medium text-danger">
        Isso apaga a sua conta e todos os seus restaurantes, com cardápio, mesas, equipe, pedidos e números. Não tem como
        desfazer.
      </p>
      <div className="flex flex-col gap-1">
        <label htmlFor={passwordId} className={LABEL}>
          Sua senha
        </label>
        <PasswordInput
          ref={field}
          id={passwordId}
          autoComplete="current-password"
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
      </div>
      {message && (
        <p className="text-sm font-medium text-danger" role="alert">
          {message}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={BUTTON.danger} aria-disabled={sending || !password}>
          {sending ? "Excluindo…" : "Excluir conta para sempre"}
        </button>
        <button
          type="button"
          className={BUTTON.ghost}
          onClick={() => {
            toggle(false);
            setPassword("");
          }}
        >
          Cancelar
        </button>
      </div>
    </form>
  );
};
