"use client";

import { useRef, useState, type FormEvent } from "react";
import { BADGE, BUTTON, CARD, INPUT, LABEL } from "@/components/ui/styles";
import { cn } from "@/lib/cn";
import { FLOOR_LIMITS, type FloorChange } from "@/lib/floor-editor";
import { afterRender } from "@/lib/focus";
import type { Table } from "@/types/domain";

type Props = {
  tables: Table[];
  /** Mesas abertas agora (não dá para tirar do salão). */
  openTableIds: Set<string>;
  busy: string | null;
  run: (key: string, path: string, body?: unknown) => Promise<boolean>;
};

type Open = { kind: "rename"; id: string } | { kind: "archive"; id: string } | null;

/** Mesas do salão: criar, renomear, mudar a ordem e tirar do salão. */
export const TablesEditor = ({ tables, openTableIds, busy, run }: Props) => {
  const [open, setOpenState] = useState<Open>(null);
  const container = useRef<HTMLDivElement>(null);

  /** Um botão da mesa pelo `data-*` (ex.: `data-rename="<id>"`). */
  const control = (attribute: string, id: string) =>
    container.current?.querySelector<HTMLElement>(`[data-${attribute}="${CSS.escape(id)}"]`);

  /** Abre ou fecha o renomear e o confirmar: o botão tocado some, e o foco vai para o que ficou no lugar. */
  const setOpen = (next: Open) => {
    const previous = open;
    setOpenState(next);
    if (next) afterRender(() => control(next.kind === "rename" ? "rename-field" : "confirm", next.id)?.focus());
    else if (previous) afterRender(() => control(previous.kind, previous.id)?.focus());
  };

  const change = (key: string, body: FloorChange) => {
    const result = run(key, "/api/staff/floor", body);
    if (body.type === "move_table") {
      // a linha muda de lugar: o foco volta para a mesma seta, ou para a outra, se a mesa chegou à ponta
      const other = body.direction === "up" ? "down" : "up";
      void result.then(() =>
        afterRender(() => {
          const same = control("move", `${body.direction}:${body.id}`);
          (same?.getAttribute("aria-disabled") === "true" ? control("move", `${other}:${body.id}`) : same)?.focus();
        }),
      );
    }
    return result;
  };

  return (
    <div ref={container} className="flex flex-col gap-4">
      {tables.length === 0 ? (
        <p className="text-muted">Nenhuma mesa ainda. Cadastre a primeira abaixo.</p>
      ) : (
        <ul className={cn(CARD, "flex flex-col divide-y divide-border px-4")} aria-label="Mesas">
          {tables.map((table, index) => {
            const inUse = openTableIds.has(table.id);
            const sending = busy === table.id;
            const first = index === 0;
            const last = index === tables.length - 1;
            return (
              <li key={table.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                {open?.kind === "rename" && open.id === table.id ? (
                  <RenameTable
                    table={table}
                    busy={sending}
                    onSubmit={async (label) => {
                      if (await change(table.id, { type: "save_table", id: table.id, label })) setOpen(null);
                    }}
                    onCancel={() => setOpen(null)}
                  />
                ) : (
                  <>
                    <p className="font-semibold">
                      {table.label}
                      {inUse && <span className={cn(BADGE.accent, "ml-2")}>aberta</span>}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        className={BUTTON.small}
                        data-move={`up:${table.id}`}
                        aria-disabled={first || sending}
                        onClick={() => !first && !sending && void change(table.id, { type: "move_table", id: table.id, direction: "up" })}
                        aria-label={`Subir ${table.label}`}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        className={BUTTON.small}
                        data-move={`down:${table.id}`}
                        aria-disabled={last || sending}
                        onClick={() => !last && !sending && void change(table.id, { type: "move_table", id: table.id, direction: "down" })}
                        aria-label={`Descer ${table.label}`}
                      >
                        ↓
                      </button>
                      <button
                        type="button"
                        className={BUTTON.smallGhost}
                        data-rename={table.id}
                        onClick={() => setOpen({ kind: "rename", id: table.id })}
                        aria-label={`Renomear ${table.label}`}
                      >
                        Renomear
                      </button>
                      {open?.kind === "archive" && open.id === table.id ? (
                        <>
                          <button
                            type="button"
                            className={BUTTON.smallDanger}
                            data-confirm={table.id}
                            aria-disabled={sending}
                            onClick={() =>
                              !sending &&
                              void change(table.id, { type: "archive_table", id: table.id }).then((ok) => ok && setOpen(null))
                            }
                            aria-label={`Confirmar: tirar ${table.label} do salão`}
                          >
                            Confirmar
                          </button>
                          <button type="button" className={BUTTON.smallGhost} onClick={() => setOpen(null)}>
                            Cancelar
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className={BUTTON.smallGhost}
                          data-archive={table.id}
                          aria-disabled={inUse}
                          title={inUse ? "Feche a mesa antes de tirá-la do salão." : undefined}
                          onClick={() => !inUse && setOpen({ kind: "archive", id: table.id })}
                          aria-label={`Tirar do salão: ${table.label}`}
                        >
                          Tirar do salão
                        </button>
                      )}
                    </div>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <p className="text-sm text-muted">
        Mesa tirada do salão some das telas e do QR code, mas continua nos números dos dias em que foi usada.
      </p>
      {tables.length < FLOOR_LIMITS.tables && <NewTable busy={busy === "nova-mesa"} change={change} />}
    </div>
  );
};

const RenameTable = ({
  table,
  busy,
  onSubmit,
  onCancel,
}: {
  table: Table;
  busy: boolean;
  onSubmit: (label: string) => Promise<void>;
  onCancel: () => void;
}) => {
  const [label, setLabel] = useState(table.label);
  const blocked = busy || !label.trim();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!blocked) void onSubmit(label.trim());
  };
  return (
    <form onSubmit={submit} className="flex w-full flex-col gap-2 sm:flex-row sm:items-end" aria-label={`Renomear ${table.label}`}>
      <label className="flex flex-1 flex-col gap-1">
        <span className={LABEL}>Nome da mesa</span>
        <input
          className={INPUT}
          data-rename-field={table.id}
          required
          maxLength={FLOOR_LIMITS.tableLabel}
          value={label}
          onChange={(event) => setLabel(event.target.value)}
        />
      </label>
      <button type="submit" className={BUTTON.primary} aria-disabled={blocked}>
        Salvar
      </button>
      <button type="button" className={BUTTON.ghost} onClick={onCancel}>
        Cancelar
      </button>
    </form>
  );
};

const NewTable = ({ busy, change }: { busy: boolean; change: (key: string, body: FloorChange) => Promise<boolean> }) => {
  const [label, setLabel] = useState("");
  const blocked = busy || !label.trim();
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (blocked) return;
    if (await change("nova-mesa", { type: "save_table", label: label.trim() })) setLabel("");
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-2 sm:flex-row sm:items-end" aria-label="Nova mesa">
      <label className="flex flex-1 flex-col gap-1">
        <span className={LABEL}>Nova mesa</span>
        <input
          className={INPUT}
          required
          maxLength={FLOOR_LIMITS.tableLabel}
          placeholder="Ex.: Mesa 9 ou Varanda 2"
          value={label}
          onChange={(event) => setLabel(event.target.value)}
        />
      </label>
      <button type="submit" className={BUTTON.primary} aria-disabled={blocked}>
        Criar mesa
      </button>
    </form>
  );
};
