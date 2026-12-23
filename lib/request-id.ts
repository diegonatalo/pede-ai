/** Formato do id que o celular dá a cada pedido (ver `newRequestId`). */
export const REQUEST_ID = /^[0-9a-f]{32}$/;

/**
 * Id de um pedido, sorteado no celular antes do envio e repetido se a pessoa tentar de novo: com
 * ele o servidor reconhece o reenvio. Não usa `crypto.randomUUID`, que não existe fora de HTTPS e
 * de localhost (o celular aberto no endereço do computador, em desenvolvimento).
 */
export const newRequestId = (
  random: (bytes: Uint8Array<ArrayBuffer>) => Uint8Array = (bytes) => crypto.getRandomValues(bytes),
) => Array.from(random(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
