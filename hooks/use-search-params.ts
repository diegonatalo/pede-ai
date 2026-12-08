import { useSyncExternalStore } from "react";

const noSubscribe = () => () => {};
const read = () => window.location.search;

/**
 * Os parâmetros da URL depois de hidratar (`null` no servidor e na primeira
 * renderização). Assim a página continua estática e não depende da URL ao
 * renderizar no servidor.
 */
export const useSearchParams = (): URLSearchParams | null => {
  const search = useSyncExternalStore(noSubscribe, read, () => null);
  return search === null ? null : new URLSearchParams(search);
};
