import type { SharesError } from "@/lib/billing";
import type { Floor, FloorChange } from "@/lib/floor-editor";
import type { MenuChange } from "@/lib/menu-editor";
import type { PrepStats } from "@/lib/prep-stats";
import type { RestaurantData } from "@/lib/restaurant-template";
import type {
  Actor,
  CallReason,
  CallStatus,
  CancelReason,
  Cents,
  IsoDateTime,
  ItemShare,
  ItemStatus,
  MapSpot,
  MenuCategory,
  MenuItem,
  Order,
  OrderItem,
  Restaurant,
  Role,
  StaffMember,
  StaffRole,
  Tab,
  TabStatus,
  Table,
  TableSession,
  TeamMember,
  WaiterCall,
} from "@/types/domain";

/** PINs errados de uma pessoa desde o último acerto (só para o gerente ver; não trava o login dela). */
export type StaffPinGuard = { staffId: string; failedAttempts: number };

export type StoreError =
  | "not_found"
  | "invalid_input"
  | "invalid_transition"
  | "forbidden"
  | "session_closed"
  | "tab_closed"
  /** O pedido com este id já chegou, com outros itens ou em outra comanda. */
  | "order_already_sent"
  | "item_unavailable"
  | "cannot_close"
  /** Fechar a mesa com item não entregue, sem a confirmação de quem fecha. */
  | "items_undelivered"
  | "already_open"
  | "wrong_code"
  | "locked"
  /** Outra pessoa mudou a mesma mesa ao mesmo tempo, mais de uma vez seguida. */
  | "conflict"
  | "wrong_pin"
  /** Categoria com itens não pode ser excluída. */
  | "category_not_empty"
  /** Cardápio no limite de categorias ou de itens. */
  | "menu_full"
  /** Já existe uma mesa com esse nome. */
  | "duplicate_label"
  /** Salão no limite de mesas ou de pontos no mapa. */
  | "floor_full"
  /** Mesa aberta agora não pode sair do salão. */
  | "table_in_use"
  /** Mesa no limite de comandas abertas pelo celular do cliente. */
  | "too_many_tabs"
  /** Mesa no teto de comandas abertas, também para a equipe. */
  | "table_full"
  /** Comanda no limite de chamados abertos. */
  | "too_many_calls"
  /** Chamado novo da mesma comanda antes do intervalo mínimo. */
  | "call_too_soon"
  /** Comanda no teto de chamados na janela (conta também os já resolvidos). */
  | "too_many_recent_calls"
  | "too_many_recent_orders"
  /** Mesa no teto de chamados na janela, somando todas as comandas. */
  | "table_calls_limit"
  /** A conta mudou depois que a pessoa viu o total: confere de novo antes de receber. */
  | "bill_changed"
  /** Item com parte já paga: a divisão não muda mais. */
  | "split_paid"
  /** Item com parte já paga: ninguém cancela antes de o gerente desfazer o pagamento. */
  | "cancel_paid"
  /** Comanda que divide um item com outra: refaz a divisão (ou cancela o item) antes de cancelar. */
  | "tab_shared"
  | "team_full"
  | SharesError;

/** Falha de uma operação. Nos bloqueios, `retryAt` diz quando dá para tentar de novo (ms). */
export type Failure = { ok: false; error: StoreError; retryAt?: number };

export type Result<T> = { ok: true; value: T } | Failure;

export type EventType =
  | "session_opened"
  | "session_closed"
  | "tab_created"
  | "tab_approved"
  | "tab_status_changed"
  /** O gerente desfez um pagamento. */
  | "tab_payment_undone"
  /** A equipe tirou a taxa de serviço de uma comanda, ou voltou a cobrar. */
  | "tab_service_fee_waived"
  | "tab_service_fee_restored"
  /** A equipe corrigiu quantas pessoas a comanda cobre. */
  | "tab_people_changed"
  | "order_placed"
  /** Primeiro pedido de uma comanda recusado pela equipe. */
  | "order_refused"
  | "item_status_changed"
  | "item_shares_changed"
  | "item_availability_changed"
  | "menu_updated"
  | "floor_updated"
  | "call_created"
  | "call_status_changed"
  | "restaurant_updated"
  | "staff_created"
  | "staff_updated";

/** Registro de cada mudança. As telas consultam os eventos depois do último `seq` que viram. */
export type StoreEvent = {
  seq: number;
  type: EventType;
  at: IsoDateTime;
  actor: Role;
  /** Pessoa da equipe que fez a ação, quando foi alguém da equipe com PIN pessoal. */
  actorStaffId?: string;
  sessionId?: string;
  /** Id da entidade que mudou (comanda, item, chamado...). */
  entityId: string;
};

export type Menu = { categories: MenuCategory[]; items: MenuItem[] };

/** Tudo de uma mesa aberta: o que o cliente e o garçom precisam numa só leitura. */
export type SessionSnapshot = {
  session: TableSession;
  table: Table;
  tabs: Tab[];
  orders: Order[];
  items: OrderItem[];
  calls: WaiterCall[];
};

export type OrderLineInput = { menuItemId: string; quantity: number; note?: string };

export type RestaurantSettings = Partial<
  Pick<Restaurant, "name" | "serviceFeePercent" | "couvertCents" | "requireFirstOrderApproval">
>;

/**
 * Camada de dados. Assíncrona porque o adaptador do Postgres é. Cada comando valida
 * a entrada e as permissões do papel antes de gravar, e grava um evento.
 * Quem chama (os Route Handlers) é responsável por saber qual comanda é do cliente.
 */
export type Store = {
  getRestaurant(): Promise<Restaurant>;
  updateRestaurant(settings: RestaurantSettings, actor: Actor): Promise<Result<Restaurant>>;
  /** Mesas em uso, na ordem do salão. */
  listTables(): Promise<Table[]>;
  listMapSpots(): Promise<MapSpot[]>;
  getMenu(): Promise<Menu>;
  /** O cardápio (ou o esgotado de um item) mudou depois deste evento? */
  hasMenuChanged(afterSeq: number): Promise<boolean>;
  setItemAvailability(menuItemId: string, available: boolean, actor: Actor): Promise<Result<MenuItem>>;
  /** Gerente cria, edita, ordena ou exclui itens e categorias. Devolve o cardápio novo. */
  editMenu(change: MenuChange, actor: Actor): Promise<Result<Menu>>;
  /** Gerente cria, renomeia, ordena e arquiva mesas, e desenha o mapa. Devolve o salão em uso. */
  editFloor(change: FloorChange, actor: Actor): Promise<Result<{ tables: Table[]; mapSpots: MapSpot[] }>>;

  openSession(tableId: string, joinCode: string, actor: Actor): Promise<Result<TableSession>>;
  /** Código da mesa, para o garçom mostrar ao cliente. */
  getJoinCode(sessionId: string, actor: Actor): Promise<Result<string>>;
  /** Códigos de todas as mesas abertas (id da sessão → código), numa leitura só. */
  listJoinCodes(actor: Actor): Promise<Result<Record<string, string>>>;
  /** Confere o código digitado. Os erros contam por endereço, fora do store (lib/rate-limit.ts). */
  verifyJoinCode(sessionId: string, code: string): Promise<Result<true>>;
  getOpenSessionByTable(tableId: string): Promise<TableSession | null>;
  getSessionSnapshot(sessionId: string): Promise<Result<SessionSnapshot>>;
  /** Todas as mesas abertas, para a cozinha, o garçom e o gerente. */
  listOpenSessions(): Promise<SessionSnapshot[]>;
  /**
   * Fecha com todas as comandas pagas ou canceladas. Com item não entregue, recusa com
   * `items_undelivered`, a não ser que `confirmUndelivered` diga que a pessoa já confirmou.
   */
  closeSession(sessionId: string, actor: Actor, confirmUndelivered?: boolean): Promise<Result<TableSession>>;
  /**
   * Mesas abertas agora e as abertas desde `since` (inclusive as já fechadas), para o gerente.
   * Com `until`, só as abertas antes dele (as abertas agora vêm sempre).
   */
  listSessionsSince(since: IsoDateTime, actor: Actor, until?: IsoDateTime): Promise<Result<SessionSnapshot[]>>;
  /**
   * As mesas abertas no período (só elas), em lotes, da mais antiga para a mais nova: para arquivos
   * grandes, que não cabem de uma vez na memória. Só o gerente.
   */
  streamSessions(period: SessionPeriod, actor: Actor): Result<AsyncIterable<SessionSnapshot[]>>;
  /**
   * Tempos de preparo (p50/p90) por item, estação e hora do dia, dos últimos `PREP_WINDOW_DAYS`
   * dias (lib/prep-stats.ts). Só números agregados, sem dados de ninguém: quem chama decide quem vê.
   */
  getPrepStats(): Promise<PrepStats>;

  /**
   * Com `requestId` (sorteado no celular), reenviar a mesma criação devolve a comanda que já foi gravada,
   * com o nome e as pessoas do último envio enquanto ela não tem pedido.
   */
  createTab(
    input: { sessionId: string; customerName: string; peopleCount: number; requestId?: string },
    actor: Actor,
  ): Promise<Result<Tab>>;
  approveTab(tabId: string, actor: Actor): Promise<Result<Tab>>;
  /**
   * `paid` grava a conta (`paidBill`). Com `expectedTotalCents` (o total que a pessoa viu ao receber),
   * recusa com `bill_changed` se a conta de agora é outra. O gerente desfaz o pagamento com
   * `bill_requested`, enquanto a mesa está aberta: os valores gravados saem da comanda, e o registro
   * guarda o pagamento e o desfazer.
   */
  setTabStatus(
    tabId: string,
    to: Exclude<TabStatus, "canceled">,
    actor: Actor,
    expectedTotalCents?: Cents,
  ): Promise<Result<Tab>>;
  /**
   * Tira a taxa de serviço de uma comanda, ou volta a cobrar (só a equipe). Só antes do pagamento: a
   * conta paga não muda. Repetir não muda nada.
   */
  setServiceFeeWaived(tabId: string, waived: boolean, actor: Actor): Promise<Result<Tab>>;
  /**
   * Corrige quantas pessoas a comanda cobre, que multiplicam o couvert (só a equipe). Só antes do
   * pagamento, com os mesmos limites de `createTab`. Repetir não muda nada.
   */
  setPeopleCount(tabId: string, peopleCount: number, actor: Actor): Promise<Result<Tab>>;
  /**
   * Recusa os itens que esperam a confirmação. A comanda continua aberta e sem confirmar: o próximo
   * pedido dela também espera.
   */
  refuseOrder(tabId: string, reason: CancelReason, actor: Actor): Promise<Result<Tab>>;
  /**
   * Cancela a comanda e todos os itens dela (regras em lib/cancellation.ts). O motivo vai em cada
   * item; só uma comanda sem itens dispensa.
   */
  cancelTab(tabId: string, reason: CancelReason | undefined, actor: Actor): Promise<Result<Tab>>;

  /**
   * Com `requestId` (sorteado no celular), reenviar o mesmo pedido devolve o que já foi gravado, com
   * `repeated`. O mesmo id com outros itens ou em outra comanda da mesa é `order_already_sent`.
   */
  placeOrder(
    input: { tabId: string; lines: OrderLineInput[]; requestId?: string },
    actor: Actor,
  ): Promise<Result<{ order: Order; items: OrderItem[]; repeated?: true }>>;
  /** Cancelar pede o motivo, menos ao cliente (regras em lib/cancellation.ts). */
  setItemStatus(itemId: string, to: ItemStatus, actor: Actor, reason?: CancelReason): Promise<Result<OrderItem>>;
  /** O garçom avisou a mesa que a cozinha recusou o item. Repetir não muda nada. */
  markTableTold(itemId: string, actor: Actor): Promise<Result<OrderItem>>;
  setItemShares(itemId: string, shares: ItemShare[], actor: Actor): Promise<Result<OrderItem>>;

  createCall(
    input: { sessionId: string; tabId?: string; reason: CallReason; message?: string },
    actor: Actor,
  ): Promise<Result<WaiterCall>>;
  setCallStatus(callId: string, to: CallStatus, actor: Actor): Promise<Result<WaiterCall>>;

  /** Equipe do restaurante, sem os PINs (só o gerente). */
  listStaff(actor: Actor): Promise<Result<TeamMember[]>>;
  /** Cadastra a pessoa e devolve o PIN gerado, que só aparece desta vez. */
  createStaff(input: { name: string; role: StaffRole }, actor: Actor): Promise<Result<{ member: StaffMember; pin: string }>>;
  resetStaffPin(staffId: string, actor: Actor): Promise<Result<{ member: StaffMember; pin: string }>>;
  /** Encerra as telas em que a própria pessoa entrou, em todos os aparelhos. O PIN continua o mesmo. */
  endOwnSeats(actor: Actor): Promise<Result<StaffMember>>;
  setStaffActive(staffId: string, active: boolean, actor: Actor): Promise<Result<StaffMember>>;
  /**
   * Tira da equipe, de vez, quem já foi desativado (LGPD): apaga nome, papel e PIN. Os eventos
   * antigos continuam, só com o id. Pessoa ativa precisa ser desativada antes.
   */
  removeStaff(staffId: string, actor: Actor): Promise<Result<{ id: string }>>;
  /**
   * Zera os PINs errados da pessoa (só o gerente). A API também apaga as contagens de cada
   * endereço contra ela (o aparelho que errou demais volta a entrar); gerar um PIN novo também.
   */
  unlockStaff(staffId: string, actor: Actor): Promise<Result<StaffMember>>;
  /**
   * Confere o PIN da pessoa escolhida. O erro só é anotado (para o gerente ver): a trava é por
   * endereço e pessoa, fora do store (`STAFF_PIN_PERSON_LIMIT` em lib/rate-limit.ts). Uma trava
   * só por pessoa deixava qualquer um bloquear o login de outra, até do dono, e o PIN certo não entrava.
   */
  verifyStaffPin(staffId: string, pin: string): Promise<Result<StaffMember>>;
  /** Quem pode entrar nas telas da equipe (pessoas ativas), só id, nome e papel: aparece antes do login. */
  listStaffForLogin(): Promise<StaffLoginOption[]>;
  /** A pessoa, para conferir a cada requisição se ela continua ativa. */
  getStaffMember(staffId: string): Promise<StaffMember | null>;
  /**
   * Eventos depois de `afterSeq` e o último `seq` existente. Com `sessionId`, só os daquela
   * mesa e os gerais (cardápio, configuração).
   */
  getEvents(afterSeq: number, sessionId?: string): Promise<{ events: StoreEvent[]; lastSeq: number }>;
  /**
   * A consulta periódica das telas: só diz se há evento depois de `afterSeq` (com `sessionId`, os daquela
   * mesa e os gerais) e se a mesa continua aberta, sem carregar nada.
   */
  getFeed(afterSeq: number, sessionId?: string): Promise<FeedStatus>;
};

/** Mesas abertas a partir de `since` e, se houver, antes de `until`. */
export type SessionPeriod = { since: IsoDateTime; until?: IsoDateTime };

/** `sessionOpen`: a mesa pedida existe neste restaurante e está aberta (sempre `false` sem mesa). */
export type FeedStatus = { changed: boolean; lastSeq: number; sessionOpen: boolean };

/** Dados secretos da mesa: só a equipe vê o código. */
export type SessionSecret = { joinCode: string };

/** Tudo de uma mesa, como o repositório guarda. `version` sobe a cada gravação. */
export type SessionRecord = {
  session: TableSession;
  secret: SessionSecret;
  tabs: Tab[];
  orders: Order[];
  items: OrderItem[];
  calls: WaiterCall[];
  version: number;
};

/** O que um comando mudou numa mesa: só as linhas novas ou alteradas. */
export type SessionChanges = {
  session?: TableSession;
  secret?: SessionSecret;
  tabs?: Tab[];
  orders?: Order[];
  items?: OrderItem[];
  calls?: WaiterCall[];
};

export type NewEvent = Omit<StoreEvent, "seq">;

/** O que se edita inteiro, e os eventos que mudam cada um. Abrir mesa conta no salão: mesa aberta não é arquivada. */
export type SetupScope = "menu" | "floor";

/** PINs errados de uma pessoa desde o último acerto, para a lista do gerente. */
export type StaffGuard = { failedAttempts: number };

/** O que a tela de entrada mostra de cada pessoa. */
export type StaffLoginOption = Pick<StaffMember, "id" | "name" | "role">;

export type SessionRef = { openAtTable: string } | { tabId: string } | { itemId: string } | { callId: string };

/**
 * Onde os dados ficam (memória ou Postgres). Só carrega e grava; as regras ficam em
 * `lib/store/engine.ts`, iguais para os dois. Listas sempre na ordem em que foram criadas.
 */
export type Repository = {
  getRestaurant(): Promise<Restaurant>;
  /**
   * Grava só os ajustes dados e devolve o restaurante como ficou: duas pessoas mudando ajustes
   * diferentes ao mesmo tempo não desfazem uma à outra.
   */
  saveRestaurant(changes: RestaurantSettings, event: NewEvent): Promise<Restaurant>;
  /** Todas as mesas, inclusive as arquivadas (o histórico precisa delas). */
  listTables(): Promise<Table[]>;
  listMapSpots(): Promise<MapSpot[]>;
  /**
   * `seq` do último evento que mexeu no cardápio ou no salão (0 sem nenhum), só entre os que vêm depois de
   * `afterSeq`, se ele for dado. Lido ANTES dos dados, vai em
   * `expectedSeq` ao gravar: se outra pessoa gravou depois, a gravação é recusada, e nada dela se perde.
   */
  setupSeq(scope: SetupScope, afterSeq?: number): Promise<number>;
  /** Troca mesas e mapa de uma vez (a ordem das mesas é a ordem do salão). `false` se mudou depois de `expectedSeq`. */
  saveFloor(floor: Floor, event: NewEvent, expectedSeq: number): Promise<boolean>;
  getMenu(): Promise<Menu>;
  /** Marca só o esgotado de um item, sem tocar no resto dele. `false` se o item não existe mais. */
  saveItemAvailability(menuItemId: string, available: boolean, event: NewEvent): Promise<boolean>;
  /**
   * Troca o cardápio inteiro (a ordem das listas é a ordem de exibição), numa gravação só. `false` se
   * mudou depois de `expectedSeq`.
   */
  saveMenu(menu: Menu, event: NewEvent, expectedSeq: number): Promise<boolean>;

  findSessionId(ref: SessionRef): Promise<string | null>;
  loadSession(sessionId: string): Promise<SessionRecord | null>;
  /** Mesas abertas, ou abertas e as criadas a partir de `since` e antes de `until` (ISO). */
  listSessions(filter: { since?: IsoDateTime; until?: IsoDateTime }): Promise<SessionRecord[]>;
  /** Ids das mesas abertas no período, abertas ou já fechadas, na ordem em que foram criadas. */
  listSessionIds(period: SessionPeriod): Promise<string[]>;
  /** As mesas pedidas, na ordem em que foram criadas; as que não existem ficam de fora. */
  loadSessions(sessionIds: string[]): Promise<SessionRecord[]>;
  /**
   * Tempos de preparo dos itens que ficaram prontos desde `since`, nas mesas abertas desde
   * `sessionsSince`, agregados sem carregar as mesas (no Postgres, a conta é feita no banco).
   */
  prepStats(filter: { since: IsoDateTime; sessionsSince: IsoDateTime; timeZone: string }): Promise<PrepStats>;
  /** Id e código de cada mesa aberta, sem carregar comandas e itens. */
  listOpenJoinCodes(): Promise<{ sessionId: string; joinCode: string }[]>;
  /** Cria a sessão, conferindo na própria gravação se a mesa ainda está no salão e se não está aberta. */
  insertSession(record: Omit<SessionRecord, "version">, event: NewEvent): Promise<"created" | "already_open" | "not_found">;
  /**
   * Grava as mudanças só se a mesa ainda está na versão `expectedVersion` (ninguém mexeu
   * desde a leitura). `false` em caso de conflito; quem chama lê de novo e tenta outra vez.
   */
  saveSession(
    sessionId: string,
    expectedVersion: number,
    changes: SessionChanges,
    event: NewEvent | null,
  ): Promise<boolean>;
  getEvents(afterSeq: number, sessionId?: string): Promise<{ events: StoreEvent[]; lastSeq: number }>;
  /** Os três valores do mesmo instante: é a consulta mais frequente, feita numa leitura só. */
  getFeed(afterSeq: number, sessionId?: string): Promise<FeedStatus>;

  listStaff(): Promise<StaffMember[]>;
  findStaffByPinKey(pinKey: string): Promise<StaffMember | null>;
  findStaffById(staffId: string): Promise<StaffMember | null>;
  /** Grava a pessoa nova. `false` se a chave do PIN já é de outra pessoa do restaurante. */
  insertStaff(member: StaffMember, pinKey: string, event: NewEvent): Promise<boolean>;
  /**
   * Muda só o que veio: trocar o PIN não reativa quem acabou de ser desativado. Com PIN novo, a
   * versão sobe e os erros e o bloqueio da pessoa são zerados. `false` se o PIN novo já é de outra.
   */
  updateStaff(staffId: string, changes: { active?: boolean; pinKey?: string }, event: NewEvent): Promise<boolean>;
  /** Sobe a versão do PIN sem trocar o PIN: os cookies de antes deixam de valer. */
  bumpStaffVersion(staffId: string, event: NewEvent): Promise<void>;
  /** Apaga a pessoa (nome, papel, chave do PIN e erros). Os eventos guardam só o id dela. */
  deleteStaff(staffId: string, event: NewEvent): Promise<void>;
  /** Soma um PIN errado da pessoa, numa operação só (não trava nada). */
  recordStaffPinFailure(staffId: string): Promise<void>;
  /** Zera a contagem da pessoa (PIN certo ou gerente destravando). */
  resetStaffPinAttempts(staffId: string): Promise<void>;
  /** PINs errados de cada pessoa que tem algum (para a lista do gerente). */
  listStaffPinGuards(): Promise<StaffPinGuard[]>;
};

/**
 * Prazos da rotina de privacidade (ISO): mesas fechadas antes de `closedBefore`; nas que continuam
 * abertas, cada nome, observação e recado escrito antes de `writtenBefore`.
 */
export type RetentionCutoffs = { closedBefore: IsoDateTime; writtenBefore: IsoDateTime };

/** Restaurante no cadastro geral (sem os dados de dentro dele). */
export type RestaurantRecord = { id: string; slug: string; name: string; ownerUserId: string | null };

/**
 * Cadastro dos restaurantes, fora de qualquer restaurante: achar pelo endereço ou pelo dono
 * e criar um novo. Os dados de dentro de cada restaurante ficam no `Repository` dele.
 */
export type RestaurantRegistry = {
  findBySlug(slug: string): Promise<RestaurantRecord | null>;
  listByOwner(ownerUserId: string): Promise<RestaurantRecord[]>;
  /** Grava o restaurante com salão, cardápio e equipe. `false` se o endereço já é de outro. */
  create(data: RestaurantData): Promise<boolean>;
  /** Apaga o restaurante e tudo dele (salão, cardápio, equipe, mesas, pedidos, eventos). Não tem volta. */
  remove(restaurantId: string): Promise<void>;
  /**
   * LGPD: em todos os restaurantes, nas mesas fechadas antes de `closedBefore`, troca o nome das
   * comandas por "Cliente" e apaga observações e recados; nas que continuam abertas, só o que foi
   * escrito antes de `writtenBefore`. Valores e horários ficam para os números.
   * Devolve quantas comandas mudaram.
   */
  anonymizeExpired(cutoffs: RetentionCutoffs): Promise<number>;
};
