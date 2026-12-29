import { useLayoutEffect, useRef } from "react";

/**
 * Ref de um campo controlado que já vem no HTML do servidor. Quem digita antes de a página
 * terminar de carregar escreve num campo que o React ainda não acompanha: o estado continua
 * vazio, e o texto some assim que outro campo muda. Ao carregar, este hook passa o que já foi
 * digitado para o estado.
 */
export const useTypedBeforeLoad = (setValue: (value: string) => void) => {
  const input = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    if (input.current?.value) setValue(input.current.value);
  }, [setValue]);
  return input;
};
