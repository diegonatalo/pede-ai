import { db } from "@/lib/db";
import { RESTAURANT } from "@/lib/seed-data";
import { createStore } from "@/lib/store/engine";
import { storeKind } from "@/lib/store/kind";
import type { PushStore } from "@/lib/push";
import { JOIN_LIMIT, type RateLimitConfig, type RateLimiter } from "@/lib/rate-limit";
import {
  createMemoryPushStore,
  createMemoryRateLimiter,
  createMemoryRegistry,
  createMemoryRepository,
  createMemoryWorld,
  type MemoryWorld,
} from "@/lib/store/memory";
import {
  createPostgresPushStore,
  createPostgresRateLimiter,
  createPostgresRegistry,
  createPostgresRepository,
} from "@/lib/store/postgres";
import type { RestaurantRegistry, Store } from "@/types/store";

// Guardado no globalThis para sobreviver ao recarregamento de módulos do `next dev`
// (e porque cada rota pode carregar a própria cópia deste módulo).
const holder = globalThis as typeof globalThis & {
  __pedeAiWorld?: MemoryWorld;
  __pedeAiStores?: Map<string, Store>;
  __pedeAiPostgresStores?: Map<string, Store>;
  __pedeAiRateLimiters?: Map<string, RateLimiter>;
  __pedeAiPushStore?: PushStore;
};

const methodsOf = (store: Store) => Object.keys(store).sort().join(",");

export { storeKind };

/** Mundo em memória do processo, refeito no `next dev` se o motor ganhou métodos novos. */
const memoryWorld = () => {
  if (holder.__pedeAiWorld && process.env.NODE_ENV !== "production") {
    const held = holder.__pedeAiStores?.values().next().value;
    const probe = createStore(createMemoryRepository(createMemoryWorld({ sample: true }), RESTAURANT.id));
    if (held && methodsOf(probe) !== methodsOf(held)) {
      holder.__pedeAiWorld = undefined;
      holder.__pedeAiStores = undefined;
    }
  }
  holder.__pedeAiWorld ??= createMemoryWorld();
  return holder.__pedeAiWorld;
};

/**
 * Camada de dados de UM restaurante: Postgres (Neon) em produção, memória no resto.
 * Tudo o que o store lê e grava fica dentro desse restaurante.
 *
 * No `next dev`, mudanças só dentro de um método do motor pedem reiniciar o `pnpm dev`.
 */
export const getStore = (restaurantId: string): Store => {
  if (storeKind(process.env) === "postgres") {
    holder.__pedeAiPostgresStores ??= new Map();
    let store = holder.__pedeAiPostgresStores.get(restaurantId);
    if (!store) {
      store = createStore(createPostgresRepository({ restaurantId, db }));
      holder.__pedeAiPostgresStores.set(restaurantId, store);
    }
    return store;
  }
  const world = memoryWorld();
  holder.__pedeAiStores ??= new Map();
  let store = holder.__pedeAiStores.get(restaurantId);
  if (!store) {
    store = createStore(createMemoryRepository(world, restaurantId), { pinKey: world.pinKey });
    holder.__pedeAiStores.set(restaurantId, store);
  }
  return store;
};

/**
 * Limitador de tentativas erradas, por padrão o dos códigos de mesa e PINs por endereço
 * (`JOIN_LIMIT`). Cada limite usa as próprias chaves; todos ficam na mesma tabela.
 */
export const getRateLimiter = (config: RateLimitConfig = JOIN_LIMIT): RateLimiter => {
  if (storeKind(process.env) === "postgres") {
    return createPostgresRateLimiter({ db, ...config });
  }
  holder.__pedeAiRateLimiters ??= new Map();
  const id = `${config.failures}:${config.windowMs}`;
  let limiter = holder.__pedeAiRateLimiters.get(id);
  if (!limiter) {
    limiter = createMemoryRateLimiter(config);
    holder.__pedeAiRateLimiters.set(id, limiter);
  }
  return limiter;
};

/** Aparelhos da equipe inscritos para receber avisos. */
export const getPushStore = (): PushStore => {
  if (storeKind(process.env) === "postgres") {
    return createPostgresPushStore({ db });
  }
  holder.__pedeAiPushStore ??= createMemoryPushStore();
  return holder.__pedeAiPushStore;
};

/** Cadastro dos restaurantes (achar pelo endereço ou pelo dono, criar um novo). */
export const getRegistry = (): RestaurantRegistry =>
  storeKind(process.env) === "postgres"
    ? createPostgresRegistry({ db })
    : createMemoryRegistry(memoryWorld());
