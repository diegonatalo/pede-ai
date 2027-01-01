"use client";

import { useId, useState, type FormEvent } from "react";
import { BUTTON, INPUT, LABEL } from "@/components/ui/styles";
import { apiRequest } from "@/lib/api-client";
import { USER_NAME_MAX } from "@/lib/auth/config";
import { authClient } from "@/lib/auth/client";
import { authErrorMessage } from "@/lib/auth/messages";
import { PRIVACY_EMAIL } from "@/lib/site";

/** Nome do arquivo de "Baixar meus dados", com a data do aparelho. */
export const exportFileName = (now: Date) => {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `pede-ai-meus-dados-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.json`;
};

/** Salva o JSON como arquivo no aparelho. */
const download = (name: string, data: unknown) => {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
};

type Props = { name: string; onSaved: () => void };

/**
 * Direitos do dono sobre os próprios dados (LGPD, art. 18): corrigir o nome e baixar tudo o
 * que a conta guarda. Trocar o e-mail é pelo contato de privacidade.
 */
export const AccountData = ({ name: current, onSaved }: Props) => {
  const nameId = useId();
  const errorId = useId();
  const [name, setName] = useState(current);
  const [nameError, setNameError] = useState("");
  const [exportError, setExportError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState<"name" | "export" | null>(null);

  const saveName = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const value = name.trim();
    setNotice("");
    setExportError("");
    if (!value || value.length > USER_NAME_MAX) {
      setNameError(`O nome precisa ter de 1 a ${USER_NAME_MAX} caracteres.`);
      event.currentTarget.querySelector<HTMLInputElement>("input")?.focus();
      return;
    }
    setBusy("name");
    setNameError("");
    try {
      const { error: failure } = await authClient.updateUser({ name: value });
      if (failure) return setNameError(authErrorMessage(failure));
      setNotice("Nome salvo.");
      onSaved();
    } catch {
      setNameError(authErrorMessage(null));
    } finally {
      setBusy(null);
    }
  };

  const exportData = async () => {
    if (busy) return;
    setBusy("export");
    setNotice("");
    setNameError("");
    setExportError("");
    const response = await apiRequest<unknown>("/api/account/export");
    setBusy(null);
    if (!response.ok) {
      setExportError(response.message);
      return;
    }
    download(exportFileName(new Date()), response.data);
    setNotice("Arquivo com os seus dados baixado.");
  };

  return (
    <div className="flex flex-col gap-4">
      <form onSubmit={saveName} className="flex flex-col gap-2 sm:flex-row sm:items-end" noValidate>
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <label htmlFor={nameId} className={LABEL}>
            Seu nome
          </label>
          <input
            id={nameId}
            className={INPUT}
            autoComplete="name"
            maxLength={USER_NAME_MAX}
            value={name}
            aria-invalid={nameError ? true : undefined}
            aria-describedby={nameError ? errorId : undefined}
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        <button type="submit" className={BUTTON.secondary} aria-disabled={busy !== null}>
          {busy === "name" ? "Salvando…" : "Salvar nome"}
        </button>
      </form>
      <p className="text-sm text-muted">
        Para trocar o e-mail da conta, escreva para{" "}
        <a href={`mailto:${PRIVACY_EMAIL}`} className="font-semibold text-accent underline underline-offset-2">
          {PRIVACY_EMAIL}
        </a>
        .
      </p>
      <div className="flex flex-col gap-2">
        <p className="text-sm text-muted">
          Baixe um arquivo com a sua conta e tudo dos seus restaurantes: cardápio, mesas, equipe e pedidos.
        </p>
        <button
          type="button"
          className={`${BUTTON.secondary} self-start`}
          aria-disabled={busy !== null}
          onClick={() => void exportData()}
        >
          {busy === "export" ? "Preparando…" : "Baixar meus dados"}
        </button>
      </div>
      {/* as regiões existem antes do aviso, para o leitor de tela anunciá-lo */}
      <div role="status">{notice && <p className="text-sm font-medium text-success">{notice}</p>}</div>
      <div role="alert">
        {nameError && (
          <p id={errorId} className="text-sm font-medium text-danger">
            {nameError}
          </p>
        )}
        {exportError && <p className="text-sm font-medium text-danger">{exportError}</p>}
      </div>
    </div>
  );
};
