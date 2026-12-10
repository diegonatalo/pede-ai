"use client";

import { useCallback, useRef, useState } from "react";
import type { StaffRole } from "@/lib/api/identity";
import { useApi } from "@/hooks/use-restaurant";
import { keepFocusInList } from "@/lib/focus";

/**
 * Executa comandos da equipe (`POST` com `?role=`), relê a tela e guarda a mensagem de erro.
 * `busy` diz qual botão está em andamento (pela chave passada em `run`), e `run` diz se deu certo.
 *
 * Os botões usam `aria-disabled={busy === chave}` (não `disabled`, que tiraria o foco deles), e
 * o clique repetido durante o envio é ignorado aqui. Se o cartão do botão sumir da fila depois da
 * ação, o foco vai para o próximo cartão da mesma lista, ou para o título da seção.
 */
export const useStaffCommand = (role: StaffRole, refresh: () => Promise<void>) => {
  const apiRequest = useApi();
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const running = useRef(new Set<string>());

  const run = useCallback(
    async (key: string, path: string, body: unknown = {}) => {
      if (running.current.has(key)) return false;
      running.current.add(key);
      const restoreFocus = keepFocusInList(document.activeElement);
      setBusy(key);
      setMessage("");
      try {
        const response = await apiRequest(`${path}?role=${role}`, { method: "POST", body });
        setBusy(null);
        if (!response.ok) setMessage(response.message);
        await refresh();
        restoreFocus();
        return response.ok;
      } finally {
        running.current.delete(key);
      }
    },
    [apiRequest, role, refresh],
  );

  return { busy, message, run };
};
