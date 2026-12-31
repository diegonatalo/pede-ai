import { JOIN_CODE_LENGTH } from "@/lib/join-code";
import type { Role } from "@/types/domain";

/** Limites de entrada, iguais nos dois adaptadores. */
export const LIMITS = {
  customerName: 40,
  note: 140,
  callMessage: 280,
  peopleCount: 20,
  quantity: 20,
  linesPerOrder: 30,
  restaurantName: 60,
  serviceFeePercent: 30,
  couvertCents: 10_000,
  /**
   * Comandas abertas (ou com a conta pedida) por mesa até onde o cliente ainda abre uma pelo
   * celular: freia quem cria comandas sem parar. A equipe continua abrindo até `openTabsPerSessionStaff`.
   */
  openTabsPerSession: 20,
  /**
   * Teto da equipe: um cliente que esgota as vagas dos celulares não impede o garçom de abrir
   * comanda, e uma mesa grande de verdade (evento) passa das 20 pela equipe.
   */
  openTabsPerSessionStaff: 60,
  /** Comandas abertas de um mesmo celular (cookie da mesa); mais que isso, pelo garçom. */
  openTabsPerDevice: 5,
  /** Chamados ainda não resolvidos por comanda (ou da mesa, sem comanda). */
  openCallsPerTab: 2,
  /** Intervalo mínimo entre dois chamados da mesma comanda; cada chamado avisa o celular da equipe. */
  callIntervalSeconds: 30,
  /**
   * Janela dos tetos abaixo. Eles contam todo chamado criado, mesmo o que o próprio cliente já
   * encerrou: encerrar e chamar de novo não devolve a vaga (senão sobrava 1 aviso a cada 30 s por
   * comanda, ~40 por minuto com 20 comandas).
   */
  callWindowMinutes: 5,
  /** Chamados de uma comanda (ou da mesa, sem comanda) por janela: chamar, desistir e chamar de novo cabe. */
  callsPerTabWindow: 3,
  /** Chamados da mesa toda por janela: no máximo 6 avisos a cada 5 min por mesa, somando as comandas. */
  callsPerSessionWindow: 6,
  /**
   * Pedidos que o cliente manda pelo celular, por comanda e por janela: freia quem enche a fila da
   * cozinha (cada pedido já tem no máximo 30 linhas). A equipe lança sem esse limite.
   */
  ordersPerTabWindow: 10,
  orderWindowMinutes: 5,
  /** Pessoas na equipe, contando as desativadas (o gerente remove de vez quem saiu). */
  staffMembers: 100,
} as const;

export const STAFF: readonly Role[] = ["waiter", "manager"];

export const isIntInRange = (value: unknown, min: number, max: number): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;

/** Tira espaços das pontas; devolve `null` se ficar vazio ou passar do limite. */
export const cleanText = (value: unknown, max: number): string | null => {
  if (typeof value !== "string") return null;
  const text = value.trim().replace(/\s+/g, " ");
  return text.length > 0 && text.length <= max ? text : null;
};

/** Texto opcional: vazio vira `undefined`; acima do limite é inválido (`null`). */
export const cleanOptionalText = (value: unknown, max: number): string | undefined | null => {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (text.length === 0) return undefined;
  return text.length <= max ? text : null;
};

export const isJoinCode = (value: unknown): value is string =>
  typeof value === "string" && value.length === JOIN_CODE_LENGTH && /^\d+$/.test(value);
