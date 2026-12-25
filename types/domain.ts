/** Valor em centavos inteiros. Nunca use float para dinheiro. */
export type Cents = number;

/** Data e hora em ISO 8601 (UTC). */
export type IsoDateTime = string;

export type Station = "kitchen" | "bar";

export type Role = "customer" | "kitchen" | "waiter" | "manager";

export type StaffRole = Exclude<Role, "customer">;

/** Quem faz uma ação: só o papel (cliente, testes) ou o papel e a pessoa da equipe. */
export type Actor = Role | { role: Role; staffId: string };

/** Pessoa da equipe. O PIN nunca fica aqui: o banco guarda só uma chave derivada dele. */
export type StaffMember = {
  id: string;
  restaurantId: string;
  name: string;
  role: StaffRole;
  active: boolean;
  /** Pessoas da demonstração: PIN público, não podem ser desativadas nem mudar de PIN. */
  system: boolean;
  /** Sobe a cada PIN novo: quem entrou com o PIN anterior perde o acesso (vai no cookie). */
  pinVersion: number;
  createdAt: IsoDateTime;
};

/** A pessoa na lista do gerente, com os PINs errados dela. */
export type TeamMember = StaffMember & {
  /** PINs errados seguidos desde o último acerto ou destravamento, de qualquer endereço. */
  failedPinAttempts: number;
};

export type Restaurant = {
  id: string;
  /** Endereço do restaurante (`/r/<slug>`). */
  slug: string;
  name: string;
  serviceFeePercent: number;
  couvertCents: Cents;
  /** O primeiro pedido de cada comanda espera a confirmação do garçom. */
  requireFirstOrderApproval: boolean;
};

export type Table = {
  id: string;
  restaurantId: string;
  label: string;
  /** Mesa que saiu do salão: some das telas e do QR, mas fica para o histórico de vendas. */
  archived: boolean;
};

export type MapSpotKind = "table" | "restroom" | "cashier" | "kitchen" | "bar" | "entrance";

/** Retângulo no mapa do salão, em unidades de uma grade de 100 × 100. */
export type MapSpot = {
  id: string;
  restaurantId: string;
  kind: MapSpotKind;
  label: string;
  /** Mesa ligada ao ponto, quando `kind` é `table`. */
  tableId?: string;
  x: number;
  y: number;
  w: number;
  h: number;
};

export type MenuCategory = {
  id: string;
  restaurantId: string;
  name: string;
  position: number;
};

export type MenuItem = {
  id: string;
  restaurantId: string;
  categoryId: string;
  name: string;
  description: string;
  priceCents: Cents;
  station: Station;
  available: boolean;
  /** Foto do item (envio pelo gerente na próxima etapa). Sem ela, as telas mostram uma ilustração. */
  photoUrl?: string;
};

export type TableSessionStatus = "open" | "closed";

export type TableSession = {
  id: string;
  restaurantId: string;
  tableId: string;
  status: TableSessionStatus;
  openedAt: IsoDateTime;
  closedAt?: IsoDateTime;
};

export type TabStatus = "open" | "bill_requested" | "paid" | "canceled";

/**
 * A conta como foi paga: mudar a taxa, o couvert ou cancelar um item depois não muda estes valores.
 * O detalhe dos itens continua neles (preço e divisão não mudam depois do pagamento).
 */
export type PaidBill = {
  at: IsoDateTime;
  subtotalCents: Cents;
  serviceFeePercent: number;
  serviceFeeCents: Cents;
  /** Couvert da comanda inteira (já vezes as pessoas). */
  couvertCents: Cents;
  totalCents: Cents;
};

/** Comanda: a conta de uma pessoa (ou de um casal) dentro da sessão da mesa. */
export type Tab = {
  id: string;
  sessionId: string;
  customerName: string;
  /** Pessoas na comanda, usado no couvert. */
  peopleCount: number;
  status: TabStatus;
  /** O garçom já confirmou o primeiro pedido desta comanda. */
  approved: boolean;
  createdAt: IsoDateTime;
  /** A equipe tirou a taxa de serviço desta comanda. Ausente quando a taxa do restaurante vale. */
  serviceFeeWaived?: boolean;
  /** Só nas comandas pagas; ausente nas pagas antes de o app guardar estes valores. */
  paidBill?: PaidBill;
};

/** Uma rodada de itens enviada de uma vez por uma comanda. O status é derivado dos itens. */
export type Order = {
  id: string;
  sessionId: string;
  tabId: string;
  createdAt: IsoDateTime;
  /** Id que o celular deu ao pedido: um reenvio com o mesmo id não cria outro. Único na mesa. */
  requestId?: string;
};

export type ItemStatus =
  | "awaiting_approval"
  | "sent"
  | "preparing"
  | "ready"
  | "picked_up"
  | "delivered"
  | "canceled";

/** Por que a equipe cancelou um item ou recusou um pedido. O cliente vê o motivo no pedido dele. */
export type CancelReason =
  | "out_of_stock"
  | "wrong_order"
  | "changed_mind"
  | "dish_problem"
  /** Só ao recusar o primeiro pedido de uma comanda. */
  | "not_at_table"
  | "other";

export type Cancellation = {
  by: Role;
  /** Estado em que o item estava: o cancelado no meio do preparo vira aviso na cozinha. */
  from: ItemStatus;
  /** Ausente quando o próprio cliente cancelou. */
  reason?: CancelReason;
  /** Recusado pela cozinha: quando o garçom avisou a mesa. */
  toldAt?: IsoDateTime;
};

/** Parte de um item que cabe a uma comanda. Sem divisão, há uma só, da comanda do pedido. */
export type ItemShare = {
  tabId: string;
  parts: number;
};

export type OrderItem = {
  id: string;
  orderId: string;
  menuItemId: string;
  /** Nome e preço no momento do pedido: mudar o cardápio não muda a conta. */
  nameSnapshot: string;
  unitPriceCents: Cents;
  quantity: number;
  note?: string;
  station: Station;
  status: ItemStatus;
  shares: ItemShare[];
  updatedAt: IsoDateTime;
  /**
   * Quando o item entrou em cada estado (o último vale, se voltou atrás; só "não estava pronto"
   * mantém o começo do preparo). Base dos tempos médios.
   */
  timeline: Partial<Record<ItemStatus, IsoDateTime>>;
  /** Só nos itens cancelados; ausente nos cancelados antes de o app guardar o motivo. */
  cancellation?: Cancellation;
};

export type CallReason = "question" | "bill" | "other";

export type CallStatus = "open" | "acknowledged" | "resolved";

export type WaiterCall = {
  id: string;
  sessionId: string;
  tabId?: string;
  reason: CallReason;
  message?: string;
  status: CallStatus;
  createdAt: IsoDateTime;
};
