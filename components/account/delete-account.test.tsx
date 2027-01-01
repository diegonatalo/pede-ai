import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { DeleteAccount } from "@/components/account/delete-account";

const auth = vi.hoisted(() => ({ deleteUser: vi.fn() }));
vi.mock("@/lib/auth/client", () => ({ authClient: auth }));

it("sem rede, avisa e o botão volta a funcionar", async () => {
  auth.deleteUser.mockRejectedValueOnce(new TypeError("offline")).mockResolvedValue({ data: {}, error: null });
  const onDeleted = vi.fn();
  render(<DeleteAccount onDeleted={onDeleted} />);
  await userEvent.click(screen.getByRole("button", { name: "Excluir minha conta" }));
  await userEvent.type(screen.getByLabelText("Sua senha"), "senha-da-ana");
  const submit = screen.getByRole("button", { name: "Excluir conta para sempre" });
  await userEvent.click(submit);
  expect(screen.getByRole("alert")).toHaveTextContent("Algo deu errado. Tente de novo.");
  expect(onDeleted).not.toHaveBeenCalled();
  await userEvent.click(submit);
  expect(onDeleted).toHaveBeenCalledOnce();
});
