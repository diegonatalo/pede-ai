import { ALERT } from "@/components/ui/styles";
import { cn } from "@/lib/cn";

/**
 * Aviso de que a tela parou de se atualizar (queda de rede ou do servidor), com a hora da última
 * resposta. `since` vem do `useFeed`. A região existe antes do aviso, para o leitor de tela anunciá-lo.
 */
export const StaleNotice = ({ since }: { since: number | null | undefined }) => (
  <div role="status">
    {typeof since === "number" && (
      <p className={cn(ALERT.warning, "mx-4 mb-3")}>
        Sem conexão com o servidor: esta tela pode estar desatualizada. Última atualização às{" "}
        {new Date(since).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}. Ela volta sozinha.
      </p>
    )}
  </div>
);
