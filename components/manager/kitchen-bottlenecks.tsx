"use client";

import { useId } from "react";
import { CARD, EMPTY } from "@/components/ui/styles";
import { formatMinutes, hourLabel, kitchenBottlenecks, MIN_SAMPLES } from "@/lib/kitchen-eta";
import { STATION_LABEL } from "@/lib/labels";
import type { PrepGroup, PrepStats } from "@/lib/prep-stats";

type Row = PrepGroup & { key: string; label: string };

const plural = (count: number) => `${count} ${count === 1 ? "preparo" : "preparos"}`;

/** Uma lista de gargalos em tabela: rola para o lado só dentro do cartão, nunca a página. */
const SlowestTable = ({ title, column, rows, empty }: { title: string; column: string; rows: Row[]; empty: string }) => {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className="flex min-w-0 flex-col gap-2">
      <h3 id={titleId} className="font-bold">
        {title}
      </h3>
      {rows.length === 0 ? (
        <p className={EMPTY}>{empty}</p>
      ) : (
        <div className={`${CARD} overflow-x-auto`}>
          <table className="w-full text-sm">
            <thead className="text-left text-muted">
              <tr>
                <th scope="col" className="px-4 py-2 font-semibold">
                  {column}
                </th>
                <th scope="col" className="px-2 py-2 text-right font-semibold">
                  Mediana
                </th>
                <th scope="col" className="px-2 py-2 text-right font-semibold">
                  9 em 10 até
                </th>
                <th scope="col" className="px-4 py-2 text-right font-semibold">
                  Amostras
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border border-t border-border">
              {rows.map((row) => (
                <tr key={row.key}>
                  <th scope="row" className="px-4 py-2.5 text-left font-medium wrap-break-word">
                    {row.label}
                  </th>
                  <td className="px-2 py-2.5 text-right whitespace-nowrap tabular-nums">{formatMinutes(row.p50)}</td>
                  <td className="px-2 py-2.5 text-right font-semibold whitespace-nowrap tabular-nums">
                    {formatMinutes(row.p90)}
                  </td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap text-muted tabular-nums">{plural(row.count)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};

/**
 * "Gargalos da cozinha": os itens, estações e horários mais demorados da janela, do início do
 * preparo até pronto, cada um com quantos preparos sustentam o número.
 */
export const KitchenBottlenecks = ({ stats, windowDays }: { stats: PrepStats; windowDays: number }) => {
  const titleId = useId();
  const slowest = kitchenBottlenecks(stats);
  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-3">
      <div>
        <h2 id={titleId} className="text-lg font-bold">
          Gargalos da cozinha
        </h2>
        <p className="text-sm text-muted">
          Últimos {windowDays} dias, do início do preparo até ficar pronto. Mediana: metade dos preparos sai até esse
          tempo; &ldquo;9 em 10 até&rdquo;: quase todos. Só entra o que tem pelo menos {MIN_SAMPLES} preparos.
        </p>
      </div>
      {slowest.total < MIN_SAMPLES ? (
        <p className={EMPTY}>
          Ainda sem dados suficientes. Os tempos aparecem depois de {MIN_SAMPLES} itens marcados como prontos na cozinha.
        </p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-3">
          <SlowestTable
            title="Itens mais demorados"
            column="Item"
            empty={`Nenhum item com ${MIN_SAMPLES} preparos ou mais.`}
            rows={slowest.items.map((entry) => ({ ...entry, key: entry.menuItemId, label: entry.name }))}
          />
          <SlowestTable
            title="Estações"
            column="Estação"
            empty={`Nenhuma estação com ${MIN_SAMPLES} preparos ou mais.`}
            rows={slowest.stations.map((entry) => ({ ...entry, key: entry.station, label: STATION_LABEL[entry.station] }))}
          />
          <SlowestTable
            title="Horários mais demorados"
            column="Horário"
            empty={`Nenhum horário com ${MIN_SAMPLES} preparos ou mais.`}
            rows={slowest.hours.map((entry) => ({ ...entry, key: String(entry.hour), label: hourLabel(entry.hour) }))}
          />
        </div>
      )}
    </section>
  );
};
