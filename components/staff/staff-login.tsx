"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { CenteredScreen } from "@/components/ui/centered-screen";
import { BUTTON, CARD, EMPTY, INPUT, LABEL } from "@/components/ui/styles";
import type { StaffRole } from "@/lib/api/identity";
import { useApi } from "@/hooks/use-restaurant";

export const ROLE_LABEL: Record<StaffRole, string> = {
  kitchen: "Cozinha e bar",
  waiter: "Garçom",
  manager: "Gerente",
};

type Props = { role: StaffRole; onLoggedIn: () => void };

type Member = { id: string; name: string };

type Members = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; members: Member[] };

/**
 * Entrada da equipe: a pessoa escolhe o próprio nome e digita o PIN dela. Os PINs errados
 * contam por pessoa, então ninguém trava a equipe toda. O navegador pode entrar em mais de um papel.
 */
export const StaffLogin = ({ role, onLoggedIn }: Props) => {
  const apiRequest = useApi();
  const [members, setMembers] = useState<Members>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [staffId, setStaffId] = useState("");
  const [pin, setPin] = useState("");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const pinInput = useRef<HTMLInputElement>(null);
  const blocked = sending || !staffId || pin.length === 0;

  useEffect(() => {
    let current = true;
    void apiRequest<{ members: Member[] }>(`/api/staff/members?role=${role}`).then((response) => {
      if (!current) return;
      if (!response.ok) {
        setMembers({ status: "error", message: response.message });
        return;
      }
      setMembers({ status: "ready", members: response.data.members });
      // Uma pessoa só: já vem escolhida.
      if (response.data.members.length === 1) setStaffId(response.data.members[0].id);
    });
    return () => {
      current = false;
    };
  }, [apiRequest, role, attempt]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (blocked) return;
    setSending(true);
    setMessage("");
    const response = await apiRequest("/api/staff/login", { method: "POST", body: { role, staffId, pin } });
    setSending(false);
    if (response.ok) onLoggedIn();
    else {
      setMessage(response.message);
      setPin("");
      // o PIN foi apagado: o foco volta ao campo, para digitar de novo
      pinInput.current?.focus();
    }
  };

  const retry = () => {
    setMembers({ status: "loading" });
    setAttempt((value) => value + 1);
  };

  return (
    <CenteredScreen>
      <form onSubmit={submit} className={`${CARD} flex flex-col gap-4 p-6`}>
        <div>
          <p className="text-sm font-semibold text-accent">Equipe</p>
          <h1 className="mt-1 text-2xl font-bold">{ROLE_LABEL[role]}</h1>
          <p className="mt-2 text-muted">Escolha o seu nome e digite o seu PIN pessoal para usar esta tela neste aparelho.</p>
        </div>
        {members.status === "loading" && (
          <p className="text-sm text-muted" role="status">
            Carregando a equipe…
          </p>
        )}
        {members.status === "error" && (
          <div className="flex flex-col gap-2" role="alert">
            <p className="text-sm font-medium text-danger">{members.message}</p>
            <button type="button" className={BUTTON.secondary} onClick={retry}>
              Tentar de novo
            </button>
          </div>
        )}
        {members.status === "ready" && members.members.length === 0 && (
          <p className={EMPTY}>Ninguém da equipe pode usar esta tela ainda. Peça ao gerente para cadastrar você.</p>
        )}
        {members.status === "ready" && members.members.length > 0 && (
          <>
            <label className="flex flex-col gap-2">
              <span className={LABEL}>Quem é você?</span>
              <select
                className={INPUT}
                required
                value={staffId}
                onChange={(event) => {
                  setStaffId(event.target.value);
                  setMessage("");
                }}
              >
                <option value="" disabled>
                  Escolha o seu nome
                </option>
                {members.members.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-2">
              <span className={LABEL}>PIN</span>
              <input
                ref={pinInput}
                className={`${INPUT} text-center font-mono text-2xl tracking-[0.5em]`}
                type="password"
                inputMode="numeric"
                autoComplete="off"
                required
                value={pin}
                onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 8))}
              />
            </label>
            {message && (
              <p className="text-sm font-medium text-danger" role="alert">
                {message}
              </p>
            )}
            <button type="submit" className={BUTTON.primary} aria-disabled={blocked}>
              {sending ? "Entrando…" : "Entrar"}
            </button>
          </>
        )}
      </form>
    </CenteredScreen>
  );
};
