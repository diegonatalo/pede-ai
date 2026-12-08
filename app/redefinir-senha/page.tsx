import type { Metadata } from "next";
import { ResetPasswordScreen } from "@/components/account/reset-password-screen";

export const metadata: Metadata = {
  title: "Senha nova",
  description: "Escolha uma senha nova para a conta do seu restaurante no Pede Aí.",
  alternates: { canonical: "/redefinir-senha" },
  robots: { index: false, follow: true },
};

export default function Page() {
  return <ResetPasswordScreen />;
}
