"use client";

import { useId, useState, type FormEvent } from "react";
import { BUTTON, CARD, INPUT, LABEL } from "@/components/ui/styles";
import { useApi } from "@/hooks/use-restaurant";
import { formatCents, parseCents } from "@/lib/money";
import { LIMITS } from "@/lib/store/input";
import type { Restaurant } from "@/types/domain";
import type { RestaurantSettings } from "@/types/store";

type Props = { restaurant: Restaurant; onSaved: () => Promise<void> };

type Fields = { name: string; fee: string; couvert: string; approval: boolean };

const toFields = (restaurant: Restaurant): Fields => ({
  name: restaurant.name,
  fee: String(restaurant.serviceFeePercent),
  couvert: formatCents(restaurant.couvertCents).replace(/R\$\s?/, ""),
  approval: restaurant.requireFirstOrderApproval,
});

/**
 * Nome do restaurante, taxa de serviço, couvert e a confirmação do primeiro pedido. Cada campo segue
 * o que está salvo até alguém mexer nele, e só o que mudou vai para o servidor: outra pessoa pode
 * estar mudando outro ajuste ao mesmo tempo.
 */
export const SettingsForm = ({ restaurant, onSaved }: Props) => {
  const nameHintId = useId();
  const feeHintId = useId();
  const couvertHintId = useId();
  const apiRequest = useApi();
  const [draft, setDraft] = useState<Partial<Fields>>({});
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const saved = toFields(restaurant);
  const { name, fee, couvert, approval } = { ...saved, ...draft };
  const change = (fields: Partial<Fields>) =>
    setDraft((current) => {
      // o campo que voltou ao que está salvo não mudou: continua seguindo o salvo
      const changed = Object.entries({ ...current, ...fields }).filter(([key, value]) => value !== saved[key as keyof Fields]);
      return Object.fromEntries(changed);
    });

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    if (name.trim().length < 2) {
      setMessage({ ok: false, text: "O nome do restaurante precisa de pelo menos 2 letras." });
      return;
    }
    const serviceFeePercent = Number(fee);
    const couvertCents = parseCents(couvert);
    if (!Number.isInteger(serviceFeePercent) || serviceFeePercent < 0 || serviceFeePercent > LIMITS.serviceFeePercent) {
      setMessage({ ok: false, text: `A taxa precisa ser um número inteiro de 0 a ${LIMITS.serviceFeePercent}.` });
      return;
    }
    if (couvertCents === null || couvertCents > LIMITS.couvertCents) {
      setMessage({ ok: false, text: `Couvert inválido. Use um valor como 15,00 (até ${formatCents(LIMITS.couvertCents)}).` });
      return;
    }
    const sent = draft;
    const body: RestaurantSettings = {
      ...(name.trim() !== restaurant.name && { name: name.trim() }),
      ...(serviceFeePercent !== restaurant.serviceFeePercent && { serviceFeePercent }),
      ...(couvertCents !== restaurant.couvertCents && { couvertCents }),
      ...(approval !== restaurant.requireFirstOrderApproval && { requireFirstOrderApproval: approval }),
    };
    if (Object.keys(body).length === 0) {
      setDraft({});
      setMessage({ ok: true, text: "Nada mudou: os ajustes já estão assim." });
      return;
    }
    setSaving(true);
    setMessage(null);
    const response = await apiRequest("/api/staff/restaurant?role=manager", { method: "PATCH", body });
    if (response.ok) {
      await onSaved();
      // volta a seguir o que está salvo, a não ser que a pessoa já tenha mexido de novo
      setDraft((current) => (current === sent ? {} : current));
    }
    setSaving(false);
    setMessage(response.ok ? { ok: true, text: "Ajustes salvos." } : { ok: false, text: response.message });
  };

  return (
    <form onSubmit={submit} className={`${CARD} flex max-w-lg flex-col gap-5 p-6`}>
      <div className="flex flex-col gap-2">
        <label className="flex flex-col gap-2">
          <span className={LABEL}>Nome do restaurante</span>
          <input
            className={INPUT}
            required
            maxLength={LIMITS.restaurantName}
            value={name}
            onChange={(event) => change({ name: event.target.value })}
            aria-describedby={nameHintId}
          />
        </label>
        <p id={nameHintId} className="text-sm text-muted">
          Aparece no topo das telas e no celular do cliente. O endereço (/r/…) continua o mesmo.
        </p>
      </div>
      {/* A ajuda fica fora do label: entra como descrição, não como parte do nome do campo. */}
      <div className="flex flex-col gap-2">
        <label className="flex flex-col gap-2">
          <span className={LABEL}>Taxa de serviço (%)</span>
          <input
            className={INPUT}
            inputMode="numeric"
            value={fee}
            onChange={(event) => change({ fee: event.target.value.replace(/\D/g, "").slice(0, 2) })}
            aria-describedby={feeHintId}
          />
        </label>
        <p id={feeHintId} className="text-sm text-muted">
          Cobrada sobre os itens de cada comanda. Use 0 para não cobrar.
        </p>
      </div>
      <div className="flex flex-col gap-2">
        <label className="flex flex-col gap-2">
          <span className={LABEL}>Couvert por pessoa (R$)</span>
          <input
            className={INPUT}
            inputMode="decimal"
            value={couvert}
            onChange={(event) => change({ couvert: event.target.value })}
            aria-describedby={couvertHintId}
          />
        </label>
        <p id={couvertHintId} className="text-sm text-muted">
          Multiplicado pelo número de pessoas da comanda, sem taxa de serviço.
        </p>
      </div>
      <label className="flex items-start gap-3">
        <input
          type="checkbox"
          className="mt-1 size-5 accent-accent"
          checked={approval}
          onChange={(event) => change({ approval: event.target.checked })}
        />
        <span>
          <span className="block font-semibold">Garçom confirma o primeiro pedido de cada comanda</span>
          <span className="text-sm text-muted">
            Evita pedidos de quem não está na mesa (por exemplo, com a foto do QR code).
          </span>
        </span>
      </label>
      {/* as regiões existem antes da mensagem, para o leitor de tela anunciá-la */}
      <p role="status" className="text-sm font-medium text-success empty:hidden">
        {message?.ok && message.text}
      </p>
      <p role="alert" className="text-sm font-medium text-danger empty:hidden">
        {message && !message.ok && message.text}
      </p>
      <button type="submit" className={`${BUTTON.primary} self-start`} aria-disabled={saving}>
        {saving ? "Salvando…" : "Salvar ajustes"}
      </button>
    </form>
  );
};
