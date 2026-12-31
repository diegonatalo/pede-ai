"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ROLE_LABEL } from "@/components/staff/staff-login";
import { Digits } from "@/components/ui/digits";
import { BUTTON, CARD, INPUT, LABEL, SELECT } from "@/components/ui/styles";
import { useFocusAfter } from "@/hooks/use-focus-after";
import { currentPushEndpoint } from "@/hooks/use-push";
import { useApi } from "@/hooks/use-restaurant";
import { cn } from "@/lib/cn";
import { keepFocusInList } from "@/lib/focus";
import { ownerStaffIdFor } from "@/lib/restaurant-template";
import type { StaffRole, TeamMember } from "@/types/domain";

type Props = {
  /** Pessoa que está usando a tela do gerente (não pode desativar a si mesma). */
  meId?: string;
};

type NewPin = { id: string; name: string; pin: string };

const ROLES: StaffRole[] = ["waiter", "kitchen", "manager"];

/** Situação do PIN na lista: quantos erros seguidos já tem. */
const pinStatus = (member: TeamMember) => {
  if (member.failedPinAttempts === 1) return " · 1 PIN errado";
  if (member.failedPinAttempts > 1) return ` · ${member.failedPinAttempts} PINs errados`;
  return "";
};

/**
 * Equipe do restaurante: cadastrar quem trabalha, ver o PIN gerado uma vez só, trocar o PIN,
 * destravar quem errou o PIN (ou foi travado por outra pessoa), desativar quem saiu e, depois,
 * remover de vez o nome de quem foi desativado. Pessoas fixas do sistema aparecem, mas não podem
 * ser alteradas (só destravadas).
 */
export const TeamPanel = ({ meId }: Props) => {
  const apiRequest = useApi();
  const [team, setTeam] = useState<TeamMember[] | null>(null);
  const [name, setName] = useState("");
  const [role, setRole] = useState<StaffRole>("waiter");
  const [newPin, setNewPin] = useState<NewPin | null>(null);
  const [message, setMessage] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  /** Pessoa desativada com a confirmação de "Remover" aberta. */
  const [removing, setRemoving] = useState<string | null>(null);
  const pinBox = useRef<HTMLElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const focusAfter = useFocusAfter();
  /** O botão de uma ação (`data-action`) no cartão de uma pessoa da lista. */
  const actionButton = (id: string, action: string) =>
    list.current?.querySelector<HTMLElement>(`[data-action="${action}"][data-member="${CSS.escape(id)}"]`);
  /** O botão "Novo PIN" de uma pessoa da lista. */
  const pinButton = (id: string) => list.current?.querySelector<HTMLElement>(`[data-new-pin="${CSS.escape(id)}"]`);
  /** O PIN novo aparece em cima e só uma vez: o foco vai para ele. */
  const showPin = (pin: NewPin) => {
    setNewPin(pin);
    focusAfter(() => pinBox.current);
  };

  const load = useCallback(async () => {
    const response = await apiRequest<TeamMember[]>("/api/staff/team?role=manager");
    if (response.ok) setTeam(response.data);
    else setMessage(response.message);
  }, [apiRequest]);

  useEffect(() => {
    let active = true;
    void apiRequest<TeamMember[]>("/api/staff/team?role=manager").then((response) => {
      if (!active) return;
      if (response.ok) setTeam(response.data);
      else setMessage(response.message);
    });
    return () => {
      active = false;
    };
  }, [apiRequest]);

  const create = async (event: FormEvent) => {
    event.preventDefault();
    if (busy === "novo" || !name.trim()) return;
    setBusy("novo");
    setMessage("");
    setNotice("");
    const response = await apiRequest<{ member: TeamMember; pin: string }>("/api/staff/team?role=manager", {
      method: "POST",
      body: { name, role },
    });
    setBusy(null);
    if (!response.ok) {
      setMessage(response.message);
      return;
    }
    showPin({ id: response.data.member.id, name: response.data.member.name, pin: response.data.pin });
    setName("");
    await load();
  };

  const resetPin = async (member: TeamMember) => {
    if (busy) return;
    setBusy(member.id);
    setMessage("");
    setNotice("");
    // o próprio PIN: este aparelho continua com o acesso, e com os avisos se estavam ligados
    const endpoint = member.id === meId ? await currentPushEndpoint() : undefined;
    const response = await apiRequest<{ pin: string }>(`/api/staff/team/${member.id}/pin?role=manager`, {
      method: "POST",
      body: { endpoint },
    });
    setBusy(null);
    if (!response.ok) {
      setMessage(response.message);
      return;
    }
    showPin({ id: member.id, name: member.name, pin: response.data.pin });
    // O PIN novo também destrava: a lista mostra a situação nova.
    await load();
  };

  const unlock = async (member: TeamMember) => {
    if (busy) return;
    // o "Destravar PIN" some: o foco fica no cartão da mesma pessoa
    const restoreFocus = keepFocusInList(document.activeElement);
    setBusy(member.id);
    setMessage("");
    setNotice("");
    const response = await apiRequest(`/api/staff/team/${member.id}/unlock?role=manager`, { method: "POST" });
    setBusy(null);
    if (!response.ok) {
      setMessage(response.message);
      return;
    }
    setNotice(`${member.name} pode entrar de novo com o PIN de sempre.`);
    await load();
    restoreFocus();
  };

  const setActive = async (member: TeamMember, active: boolean) => {
    if (busy) return;
    const restoreFocus = keepFocusInList(document.activeElement);
    setBusy(member.id);
    setMessage("");
    setNotice("");
    const response = await apiRequest(`/api/staff/team/${member.id}/active?role=manager`, {
      method: "POST",
      body: { active },
    });
    setBusy(null);
    if (!response.ok) setMessage(response.message);
    await load();
    restoreFocus();
  };

  const openRemove = (member: TeamMember, open: boolean) => {
    setRemoving(open ? member.id : null);
    focusAfter(() => actionButton(member.id, open ? "confirm-remove" : "remove"));
  };

  const remove = async (member: TeamMember) => {
    if (busy) return;
    // o cartão some: o foco vai para o cartão que ficou no lugar
    const restoreFocus = keepFocusInList(document.activeElement);
    setBusy(member.id);
    setMessage("");
    setNotice("");
    const response = await apiRequest(`/api/staff/team/${member.id}/remove?role=manager`, { method: "POST" });
    setBusy(null);
    setRemoving(null);
    if (!response.ok) setMessage(response.message);
    else setNotice(`${member.name} saiu da equipe. O nome não fica mais guardado.`);
    await load();
    restoreFocus();
  };

  return (
    <div className="flex flex-col gap-6">
      {newPin && (
        <section
          ref={pinBox}
          tabIndex={-1}
          className="flex flex-col gap-2 rounded-2xl border-2 border-accent bg-card p-5 focus:outline-none"
          role="status"
          aria-label={`PIN de ${newPin.name}`}
        >
          <p className="font-semibold">PIN de {newPin.name}</p>
          <p className="font-mono text-4xl font-bold tracking-[0.3em]">
            <Digits value={newPin.pin} />
          </p>
          <p className="text-sm text-muted">
            Anote e entregue à pessoa: o PIN não aparece de novo. Se perder, gere outro.
          </p>
          <button
            type="button"
            className={`${BUTTON.secondary} self-start`}
            onClick={() => {
              // o aviso some: o foco volta à pessoa (ou ao campo do nome, para cadastrar outra)
              const id = newPin.id;
              setNewPin(null);
              focusAfter(() => pinButton(id) ?? nameInput.current);
            }}
          >
            Já anotei
          </button>
        </section>
      )}

      <form onSubmit={create} className={`${CARD} flex flex-col gap-4 p-5 sm:flex-row sm:items-end`}>
        <label className="flex flex-1 flex-col gap-2">
          <span className={LABEL}>Nome</span>
          <input ref={nameInput} className={INPUT} required maxLength={40} value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <label className="flex flex-col gap-2">
          <span className={LABEL}>Papel</span>
          <select
            className={SELECT}
            value={role}
            onChange={(event) => setRole(event.target.value as StaffRole)}
          >
            {ROLES.map((entry) => (
              <option key={entry} value={entry}>
                {ROLE_LABEL[entry]}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className={BUTTON.primary} aria-disabled={busy === "novo" || !name.trim()}>
          Cadastrar
        </button>
      </form>

      {/* a região existe antes do aviso, para o leitor de tela anunciá-lo */}
      <div role="status">{notice && <p className="rounded-2xl bg-card p-3 text-sm font-medium">{notice}</p>}</div>

      {message && (
        <p className="rounded-2xl bg-danger-soft p-3 text-sm font-medium text-danger" role="alert">
          {message}
        </p>
      )}

      {!team ? (
        <p className="text-muted" role="status">
          Carregando a equipe…
        </p>
      ) : (
        <ul ref={list} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-label="Equipe">
          {team.map((member) => (
            <li key={member.id} className={cn(CARD, "flex flex-col gap-3 p-4", !member.active && "opacity-70")}>
              <div>
                <p className="font-semibold">{member.name}</p>
                <p className="text-sm text-muted">
                  {ROLE_LABEL[member.role]}
                  {!member.active && " · desativado"}
                  {member.system && " · fixo"}
                  {member.id === ownerStaffIdFor(member.restaurantId) && " · dono"}
                  {pinStatus(member)}
                </p>
              </div>
              {member.failedPinAttempts > 0 && (
                <button
                  type="button"
                  className={`${BUTTON.small} self-start`}
                  aria-disabled={busy === member.id}
                  onClick={() => void unlock(member)}
                  aria-label={`Destravar PIN de ${member.name}`}
                >
                  Destravar PIN
                </button>
              )}
              {member.system ? (
                <p className="text-sm text-muted">PIN fixo; não pode ser alterado.</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {member.active && (
                    <button
                      type="button"
                      className={BUTTON.small}
                      data-new-pin={member.id}
                      aria-disabled={busy === member.id}
                      onClick={() => void resetPin(member)}
                      aria-label={`Novo PIN para ${member.name}`}
                    >
                      Novo PIN
                    </button>
                  )}
                  {member.id !== meId && member.id !== ownerStaffIdFor(member.restaurantId) && (
                    <button
                      type="button"
                      className={BUTTON.smallGhost}
                      aria-disabled={busy === member.id}
                      onClick={() => void setActive(member, !member.active)}
                      aria-label={`${member.active ? "Desativar" : "Reativar"} ${member.name}`}
                    >
                      {member.active ? "Desativar" : "Reativar"}
                    </button>
                  )}
                  {!member.active && member.id !== meId && removing !== member.id && (
                    <button
                      type="button"
                      className={cn(BUTTON.smallGhost, "text-danger")}
                      data-action="remove"
                      data-member={member.id}
                      aria-disabled={busy === member.id}
                      onClick={() => openRemove(member, true)}
                      aria-label={`Remover ${member.name} da equipe`}
                    >
                      Remover
                    </button>
                  )}
                </div>
              )}
              {removing === member.id && (
                <div className="flex flex-col gap-2 rounded-2xl bg-danger-soft p-3">
                  <p className="text-sm font-medium text-danger">
                    O nome e o PIN de {member.name} saem do sistema de vez. Para trabalhar de novo, a pessoa precisa
                    ser cadastrada outra vez.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      className={BUTTON.smallDanger}
                      data-action="confirm-remove"
                      data-member={member.id}
                      aria-disabled={busy === member.id}
                      onClick={() => void remove(member)}
                    >
                      Remover de vez
                    </button>
                    <button type="button" className={BUTTON.smallGhost} onClick={() => openRemove(member, false)}>
                      Cancelar
                    </button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
