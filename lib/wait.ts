/**
 * Textos do tempo de espera dos bloqueios (PIN da equipe, código da mesa, login): a pessoa
 * precisa saber quanto esperar, e não só "alguns minutos" (WCAG 2.2.1 e 3.3.1).
 */

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/**
 * Tempo de espera por extenso, arredondado para cima: "45 segundos", "1 minuto",
 * "5 minutos", "1 hora", "2 horas e 10 minutos".
 */
export const waitText = (seconds: number): string => {
  const total = Math.max(1, Math.ceil(seconds));
  if (total < 60) return plural(total, "segundo", "segundos");
  const minutes = Math.ceil(total / 60);
  if (minutes < 60) return plural(minutes, "minuto", "minutos");
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const hoursText = plural(hours, "hora", "horas");
  return rest === 0 ? hoursText : `${hoursText} e ${plural(rest, "minuto", "minutos")}`;
};

/** Segundos que faltam até `untilMs` (pelo menos 1). */
export const secondsUntil = (untilMs: number, nowMs: number) => Math.max(1, Math.ceil((untilMs - nowMs) / 1000));

/**
 * Hora em que o bloqueio acaba, no relógio de quem lê ("Libera às 14:32."), para a mensagem
 * continuar certa enquanto fica na tela (o bloqueio mais longo é de 24 horas, então é hoje ou amanhã). Esperas de menos de 1 minuto não precisam dela.
 */
export const releaseClockText = (retryAfterSeconds: number, nowMs: number = Date.now()): string | null => {
  if (!Number.isFinite(retryAfterSeconds) || retryAfterSeconds < 60) return null;
  // arredonda para o minuto seguinte, para a hora mostrada nunca chegar antes do fim do bloqueio
  const release = new Date(Math.ceil((nowMs + retryAfterSeconds * 1000) / 60_000) * 60_000);
  const time = release.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  const tomorrow = release.toDateString() !== new Date(nowMs).toDateString();
  return tomorrow ? `Libera amanhã às ${time}.` : `Libera às ${time}.`;
};
