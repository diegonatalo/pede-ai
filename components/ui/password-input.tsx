"use client";

import { useState, type ComponentProps } from "react";
import { EyeIcon, EyeOffIcon } from "@/components/ui/icons";
import { INPUT } from "@/components/ui/styles";

/**
 * Campo de senha com o botão de mostrar o que foi digitado, dentro do campo. Ajuda quem erra
 * a digitação (dislexia, tremor) a conferir a senha antes de enviar. O botão tem nome fixo
 * e o estado vai no `aria-pressed`. O rótulo fica fora (`<label htmlFor={id}>`), para o nome do
 * botão não entrar no nome do campo.
 */
export const PasswordInput = ({ className, ...props }: Omit<ComponentProps<"input">, "type"> & { id: string }) => {
  const [shown, setShown] = useState(false);
  return (
    <span className="relative block">
      <input {...props} type={shown ? "text" : "password"} className={`${INPUT} pr-13 ${className ?? ""}`} />
      <button
        type="button"
        aria-label="Mostrar senha"
        aria-pressed={shown}
        onClick={() => setShown((value) => !value)}
        className="absolute inset-y-0 right-1 my-auto grid size-11 place-items-center rounded-full text-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-accent"
      >
        {shown ? <EyeOffIcon className="size-5" /> : <EyeIcon className="size-5" />}
      </button>
    </span>
  );
};
