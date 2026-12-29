import { act, fireEvent, screen } from "@testing-library/react";
import { useState } from "react";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, expect, it } from "vitest";
import { useTypedBeforeLoad } from "@/hooks/use-typed-before-load";

const Form = () => {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const input = useTypedBeforeLoad(setEmail);
  return (
    <>
      <input ref={input} aria-label="E-mail" value={email} onChange={(event) => setEmail(event.target.value)} />
      <input aria-label="Senha" value={password} onChange={(event) => setPassword(event.target.value)} />
      <output>{email}</output>
    </>
  );
};

let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  document.body.replaceChildren();
});

/** Põe na página o HTML do servidor, digita (ou não) e só depois carrega o React. */
const load = (typed: string) => {
  const container = document.createElement("div");
  container.innerHTML = renderToString(<Form />);
  document.body.append(container);
  screen.getByLabelText<HTMLInputElement>("E-mail").value = typed;
  act(() => {
    root = hydrateRoot(container, <Form />);
  });
};

it("guarda o que foi digitado antes de carregar, mesmo quando outro campo muda", () => {
  load("ana@exemplo.com");
  expect(screen.getByRole("status")).toHaveTextContent("ana@exemplo.com");
  fireEvent.change(screen.getByLabelText("Senha"), { target: { value: "senha" } });
  expect(screen.getByLabelText("E-mail")).toHaveValue("ana@exemplo.com");
});

it("sem nada digitado, o campo continua vazio", () => {
  load("");
  expect(screen.getByLabelText("E-mail")).toHaveValue("");
});
