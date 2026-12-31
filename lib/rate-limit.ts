import { createHmac } from "node:crypto";

/**
 * Códigos de mesa errados por endereço de internet, somando todas as mesas e restaurantes. A mesa
 * em si não trava: uma trava por mesa recusava também quem sabe o código, e 5 erros de qualquer
 * lugar deixavam a mesa sem pedidos. Com o código de 6 dígitos (lib/join-code.ts), este limite
 * basta contra quem tenta adivinhar.
 */
export const JOIN_LIMIT = { failures: 15, windowMs: 10 * 60_000 } as const;

/**
 * Teto do limite por endereço (`JOIN_LIMIT`). Entre um e outro, o código ou o PIN ainda é
 * conferido e o acerto entra; só o erro responde `locked`. No Wi-Fi do restaurante e no IPv4
 * compartilhado das operadoras (CGNAT) todos saem pelo mesmo endereço, e quem errou 15 vezes
 * barrava também quem sabia o código. Os acertos não contam, então só chega ao teto quem continua
 * errando de propósito; aí nada mais é conferido. O teto é o dobro: quem tenta adivinhar ganha no
 * máximo 15 tentativas a mais por janela, e o limite por pessoa da equipe (`STAFF_PIN_PERSON_LIMIT`) continua.
 */
export const JOIN_HARD_LIMIT = { failures: JOIN_LIMIT.failures * 2, windowMs: JOIN_LIMIT.windowMs } as const;

/** Começo das chaves do teto (`JOIN_HARD_LIMIT`) de um limite por endereço. */
export const hardScope = (scope: string) => `${scope}-hard`;

/**
 * Leituras públicas (cardápio, situação da mesa, nomes do login) por endereço e por minuto. Cada uma
 * consulta o banco e não pede identidade. O teto é alto de propósito: o Wi-Fi do restaurante e o CGNAT
 * põem o salão inteiro no mesmo endereço, e as telas abertas não passam por aqui (só o carregamento).
 */
export const PUBLIC_READ_LIMIT = { failures: 1200, windowMs: 60_000 } as const;

/**
 * Mudanças (tudo que não é leitura) de uma mesma pessoa da equipe por minuto: cada uma grava no banco
 * e fica no registro. Quatro por segundo, sem parar, é muito mais do que uma pessoa atendendo faz.
 */
export const STAFF_WRITE_LIMIT = { failures: 240, windowMs: 60_000 } as const;

/** Começo da chave de quem da equipe está mudando algo (`STAFF_WRITE_LIMIT`). */
export const staffWriteKey = (restaurantId: string, staffId: string) => `staff-write:${restaurantId}:${staffId}`;

/**
 * Mudanças de um mesmo aparelho de cliente por minuto (dividir, mudar e desistir; pedir e chamar têm
 * tetos próprios no store). O aparelho é reconhecido pela primeira comanda dele na mesa.
 */
export const CUSTOMER_WRITE_LIMIT = { failures: 60, windowMs: 60_000 } as const;

/** Chave do aparelho em `CUSTOMER_WRITE_LIMIT`; quem ainda não abriu comanda divide a da mesa. */
export const customerWriteKey = (sessionId: string, tabIds: string[]) =>
  `customer-write:${sessionId}:${tabIds[0] ?? "sem-comanda"}`;

/** Mudanças de uma mesma conta de dono por minuto (criar, abrir e apagar restaurante, sair). */
export const ACCOUNT_WRITE_LIMIT = { failures: 30, windowMs: 60_000 } as const;

/** Chave da conta em `ACCOUNT_WRITE_LIMIT`; sai junto com a conta quando ela é apagada. */
export const accountWriteKey = (userId: string) => `account-write:${userId}`;

/**
 * PINs errados de um mesmo endereço contra uma mesma pessoa da equipe. É a única trava por pessoa:
 * passou do limite, aquele endereço nem tem o PIN conferido para ela até a janela acabar, mas os
 * outros endereços continuam entrando com o PIN certo. Uma trava só por pessoa deixava qualquer um,
 * de qualquer lugar, bloquear o login de outra pessoa (até do dono). Somado ao limite por endereço
 * (`JOIN_LIMIT`), quem tenta adivinhar um PIN de 6 dígitos de um endereço só não chega perto.
 * O gerente destrava (ou gera um PIN novo) e apaga estas contagens.
 */
export const STAFF_PIN_PERSON_LIMIT = { failures: 5, windowMs: 15 * 60_000 } as const;

/**
 * Contagem de tentativas numa janela de tempo, guardada por chave. A tentativa é reservada
 * ANTES de conferir o código ou o PIN, numa operação só: conferir primeiro e somar o erro
 * depois deixava passar quantas tentativas chegassem ao mesmo tempo.
 */
export type RateLimiter = {
  /**
   * Soma uma tentativa (começa uma janela nova se a anterior acabou) e diz se ela ainda
   * cabe no limite. A contagem para em `failures + 1`.
   */
  claim(key: string, nowMs: number): Promise<boolean>;
  /** Devolve uma tentativa reservada que não era erro (código ou PIN certo). */
  refund(key: string, nowMs: number): Promise<void>;
  /**
   * Como está a janela da chave, sem contar nada: quantas tentativas ainda cabem (negativo
   * quando passou do limite) e quando a janela acaba. `null` sem janela em andamento.
   * Serve para a mensagem do bloqueio dizer quanto falta.
   */
  peek(key: string, nowMs: number): Promise<WindowStatus | null>;
  /** Apaga contagens de janelas que começaram antes de `beforeMs`. Devolve quantas. */
  prune(beforeMs: number): Promise<number>;
  /** Apaga as contagens cujas chaves começam com `prefix` (o gerente destravando alguém). Devolve quantas. */
  clear(prefix: string): Promise<number>;
};

export type RateLimitConfig = { failures: number; windowMs: number };

/** Janela de uma chave: tentativas que ainda cabem (negativo: passou do limite) e o fim dela. */
export type WindowStatus = { remaining: number; until: number };

/** A janela, a partir da contagem guardada (`null` se não há janela em andamento). */
export const windowStatus = (
  entry: { count: number; windowStart: number } | null | undefined,
  nowMs: number,
  { failures, windowMs }: RateLimitConfig,
): WindowStatus | null =>
  entry && windowActive(entry.windowStart, nowMs, windowMs)
    ? { remaining: failures - entry.count, until: entry.windowStart + windowMs }
    : null;

/** Limite de erros de quem está tentando (o endereço de internet), já com a chave dele. */
export type FailureGuard = {
  claim: () => Promise<boolean>;
  refund: () => Promise<void>;
  /** A janela desta chave (ver `RateLimiter.peek`). */
  peek?: () => Promise<WindowStatus | null>;
};

/**
 * Onde o endereço está no limite: `ok` (dentro), `over` (passou do limite: confere, mas o erro
 * responde `locked`) ou `blocked` (chegou ao teto: nem confere).
 */
export type AddressLevel = "ok" | "over" | "blocked";

/** Limite de erros de um endereço em dois níveis (`JOIN_LIMIT` e `JOIN_HARD_LIMIT`). */
export type AddressGuard = {
  claim: () => Promise<AddressLevel>;
  refund: () => Promise<void>;
  /** Até quando o endereço fica acima do limite (ou do teto), em ms; `null` se não está. */
  overUntil?: () => Promise<number | null>;
};

/** Até quando a chave fica acima do limite (`remaining` negativo), ou `null`. */
const overUntilOf = async (guard: FailureGuard) => {
  const status = await guard.peek?.();
  return status && status.remaining < 0 ? status.until : null;
};

/** Junta o limite (`soft`) e o teto (`hard`) do mesmo endereço. Os dois contam só os erros. */
export const addressGuardFor = (soft: FailureGuard, hard: FailureGuard): AddressGuard => ({
  claim: async () => {
    if (!(await hard.claim())) return "blocked";
    return (await soft.claim()) ? "ok" : "over";
  },
  // Chaves diferentes: devolver nas duas ao mesmo tempo não depende de ordem.
  refund: async () => {
    await Promise.all([soft.refund(), hard.refund()]);
  },
  // o teto acaba depois do limite (mesma janela, começada antes ou junto): ele manda
  overUntil: async () => (await overUntilOf(hard)) ?? (await overUntilOf(soft)),
});

/** O limitador preso a uma chave, no relógio da requisição. */
export const guardFor = (limiter: RateLimiter, key: string, now: () => number = Date.now): FailureGuard => ({
  claim: () => limiter.claim(key, now()),
  refund: () => limiter.refund(key, now()),
  peek: () => limiter.peek(key, now()),
});

/**
 * A rede de quem tentou: o próprio endereço no IPv4 e a faixa /64 no IPv6, que costuma ser
 * de um aparelho só e troca de endereço à vontade (contar o endereço inteiro dava uma
 * tentativa nova a cada um dos 2^64 endereços da faixa).
 */
export const networkOf = (ip: string): string => {
  const clean = ip.trim().replace(/^\[|\]$/g, "").replace(/%.*$/, "");
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(clean);
  if (mapped) return mapped[1];
  if (!clean.includes(":")) return clean;
  const [head, tail] = clean.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups =
    tail === undefined ? left : [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  return `${groups
    .slice(0, 4)
    .map((group) => (Number.parseInt(group, 16) || 0).toString(16))
    .join(":")}::/64`;
};

export type Attempt = { key: string; nowMs: number; windowMs: number; max: number };

/**
 * Soma uma tentativa e devolve a contagem da janela, numa operação só: instâncias que
 * contam ao mesmo tempo recebem números diferentes. A contagem para em `max + 1`.
 */
export type CountAttempt = (attempt: Attempt) => Promise<{ count: number; windowStart: number }>;

/**
 * Conta um pedido na chave e diz se ele ainda cabe em `max` por janela de `windowMs` (os envios
 * de e-mail da conta, por exemplo: `accountEmailAllowance` em lib/account-emails.ts). A chave vai
 * como está, então quem chama nunca põe nela um dado pessoal em claro (o e-mail vai como hash).
 */
export const consumeRateLimit = async (
  countAttempt: CountAttempt,
  key: string,
  { windowMs, max }: { windowMs: number; max: number },
  nowMs = Date.now(),
): Promise<boolean> => (await countAttempt({ key, nowMs, windowMs, max })).count <= max;

/** Uma janela ainda vale se começou há menos de `windowMs`. */
export const windowActive = (windowStart: number, nowMs: number, windowMs: number) => windowStart > nowMs - windowMs;

/**
 * Endereço de quem fez a requisição. Na Vercel, o primeiro do `x-forwarded-for` é o do aparelho
 * (a própria Vercel preenche o cabeçalho). Sem ele (computador local), todos dividem a mesma chave.
 */
export const clientIp = (headers: Headers) =>
  headers.get("x-forwarded-for")?.split(",")[0]?.trim() || headers.get("x-real-ip")?.trim() || "local";

/**
 * Chave guardada no banco: um HMAC do endereço com a chave do app, nunca o endereço em si
 * (endereço de internet é dado pessoal).
 */
export const rateKey = (scope: string, ip: string, secret: string) =>
  `${scope}:${createHmac("sha256", secret).update(networkOf(ip)).digest("base64url").slice(0, 32)}`;

/** Começo das chaves de uma pessoa da equipe em `STAFF_PIN_PERSON_LIMIT` (um endereço por chave). */
export const staffPinPersonScope = (staffId: string) => `staff-pin-person:${staffId}`;

/** Ids de pessoa que cabem numa chave do limitador; os de verdade são bem menores. */
export const MAX_STAFF_ID_LENGTH = 100;
