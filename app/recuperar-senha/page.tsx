import type { Metadata } from "next";
import { ForgotPasswordScreen } from "@/components/account/forgot-password-screen";

export const metadata: Metadata = {
  title: "Esqueci minha senha",
  description: "Peça um link para escolher uma senha nova na conta do seu restaurante no Pede Aí.",
  alternates: { canonical: "/recuperar-senha" },
  robots: { index: false, follow: true },
};

export default function Page() {
  return <ForgotPasswordScreen />;
}
