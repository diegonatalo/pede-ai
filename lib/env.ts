type Env = Record<string, string | undefined>;

/**
 * Segredos que faltam no build de produção da Vercel. Fora dele (computador, CI,
 * o app já rodando) devolve vazio: a conferência nunca derruba o site no ar.
 */
export const missingProductionSecrets = (env: Env, names: readonly string[]): string[] =>
  env.NEXT_PHASE === "phase-production-build" && env.VERCEL_ENV === "production"
    ? names.filter((name) => !env[name])
    : [];

/**
 * Para o deploy de produção quando falta um segredo obrigatório. Sem isto, o app
 * subia com uma chave sorteada por instância e só avisava no log: os cookies e os
 * PINs da equipe deixavam de valer entre instâncias. O build falha e o site no ar
 * continua na versão anterior até o segredo ser definido.
 */
export const assertProductionSecrets = (names: readonly string[], env: Env = process.env) => {
  const missing = missingProductionSecrets(env, names);
  if (missing.length) {
    throw new Error(`Defina na Vercel (Production): ${missing.join(", ")}. O deploy foi interrompido para não subir sem eles.`);
  }
};
