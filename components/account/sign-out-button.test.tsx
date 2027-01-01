import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { SignOutButton } from "@/components/account/sign-out-button";

it("se não der para sair, avisa e deixa tentar de novo", async () => {
  const onSignOut = vi.fn(async () => false);
  render(<SignOutButton onSignOut={onSignOut} />);
  const button = screen.getByRole("button", { name: "Sair" });
  await userEvent.click(button);
  expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível sair. Verifique sua conexão e tente de novo.");

  onSignOut.mockResolvedValue(true);
  await userEvent.click(button);
  expect(onSignOut).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole("alert")).toBeNull();
});
