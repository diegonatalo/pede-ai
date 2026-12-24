import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { AskFirst } from "@/components/ui/ask-first";

const setup = (busy = false) => {
  const onChoose = vi.fn();
  render(
    <AskFirst
      trigger="Cancelar"
      triggerLabel="Cancelar: Chope de Ana"
      question="Por que cancelar 1× Chope?"
      choices={[
        { id: "stock", label: "Acabou" },
        { id: "other", label: "Outro motivo" },
      ]}
      busy={busy}
      onChoose={onChoose}
    />,
  );
  return onChoose;
};

const trigger = () => screen.getByRole("button", { name: "Cancelar: Chope de Ana" });

describe("AskFirst", () => {
  it("o primeiro toque só pergunta; o segundo escolhe", async () => {
    const onChoose = setup();
    await userEvent.click(trigger());
    expect(onChoose).not.toHaveBeenCalled();
    expect(screen.getByRole("group", { name: "Por que cancelar 1× Chope?" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Acabou" })).toHaveFocus();
    await userEvent.click(screen.getByRole("button", { name: "Outro motivo" }));
    expect(onChoose).toHaveBeenCalledExactlyOnceWith("other");
  });

  it("Voltar e Esc fecham sem escolher, com o foco de volta no botão", async () => {
    const onChoose = setup();
    await userEvent.click(trigger());
    await userEvent.click(screen.getByRole("button", { name: "Voltar" }));
    expect(trigger()).toHaveFocus();
    await userEvent.click(trigger());
    await userEvent.keyboard("{Escape}");
    expect(trigger()).toHaveFocus();
    expect(onChoose).not.toHaveBeenCalled();
  });

  it("em andamento, ignora o toque sem perder o foco", async () => {
    setup(true);
    expect(trigger()).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(trigger());
    expect(screen.queryByRole("group")).not.toBeInTheDocument();
  });
});
