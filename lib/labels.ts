import type {
  CallReason,
  CallStatus,
  Cancellation,
  CancelReason,
  ItemStatus,
  Station,
  TabStatus,
} from "@/types/domain";

/** Textos exibidos para cada estado, do ponto de vista do cliente. */
export const ITEM_STATUS_LABEL: Record<ItemStatus, string> = {
  awaiting_approval: "Aguardando o garçom",
  sent: "Na fila",
  preparing: "Em preparo",
  ready: "Pronto",
  picked_up: "A caminho",
  delivered: "Entregue",
  canceled: "Cancelado",
};

export const TAB_STATUS_LABEL: Record<TabStatus, string> = {
  open: "Aberta",
  bill_requested: "Conta pedida",
  paid: "Paga",
  canceled: "Cancelada",
};

export const CALL_REASON_LABEL: Record<CallReason, string> = {
  question: "Tirar uma dúvida",
  bill: "Pedir a conta",
  other: "Outro assunto",
};

export const CALL_STATUS_LABEL: Record<CallStatus, string> = {
  open: "Chamando",
  acknowledged: "O garçom está a caminho",
  resolved: "Atendido",
};

export const STATION_LABEL: Record<Station, string> = {
  kitchen: "Cozinha",
  bar: "Bar",
};

/** "1 pessoa", "3 pessoas": quantas uma comanda cobre. */
export const peopleLabel = (count: number) => `${count} ${count === 1 ? "pessoa" : "pessoas"}`;

/** Motivos de cancelamento, como a equipe escolhe. */
export const CANCEL_REASON_LABEL: Record<CancelReason, string> = {
  out_of_stock: "Acabou",
  wrong_order: "Pedido errado",
  changed_mind: "Cliente desistiu",
  dish_problem: "Problema no prato",
  not_at_table: "Não encontrei na mesa",
  other: "Outro motivo",
};

/** O mesmo motivo, dito a quem pediu. */
export const CANCEL_REASON_FOR_CUSTOMER: Record<CancelReason, string> = {
  out_of_stock: "Este item acabou.",
  wrong_order: "O pedido estava errado.",
  changed_mind: "Você desistiu deste item.",
  dish_problem: "Houve um problema com o prato.",
  not_at_table: "O garçom não encontrou você na mesa. Se você está aí, peça de novo ou chame o garçom.",
  other: "Cancelado pelo restaurante. Se tiver dúvida, chame o garçom.",
};

/** O motivo para os números e a planilha, inclusive sem motivo escolhido. */
export const cancellationLabel = (cancellation: Cancellation | undefined) => {
  if (!cancellation) return "Sem motivo registrado";
  if (cancellation.by === "customer") return "Cancelado pelo cliente";
  return CANCEL_REASON_LABEL[cancellation.reason ?? "other"];
};
