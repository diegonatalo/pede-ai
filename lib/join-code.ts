/**
 * Tamanho do código que o garçom informa à mesa. Com 6 dígitos (1 milhão de combinações), quem
 * tenta adivinhar fica preso ao limite de erros por endereço (lib/rate-limit.ts) muito antes de
 * ter chance real de acertar; com 4, umas poucas centenas de tentativas já bastavam.
 */
export const JOIN_CODE_LENGTH = 6;

/**
 * Código da mesa, sorteado com `crypto.getRandomValues`; o viés do módulo 10^6 sobre 2³² é
 * desprezível.
 */
export const generateJoinCode = (
  random: (array: Uint32Array) => Uint32Array = (array) => crypto.getRandomValues(array),
): string => {
  const [value] = random(new Uint32Array(1));
  return String(value % 10 ** JOIN_CODE_LENGTH).padStart(JOIN_CODE_LENGTH, "0");
};
