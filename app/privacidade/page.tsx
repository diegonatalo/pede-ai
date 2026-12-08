import type { Metadata } from "next";
import { PrivacyPage } from "@/components/privacy-page";

// O texto fica em components/privacy-page.tsx, com os serviços que recebem dados: Vercel,
// Neon e Resend (os e-mails da conta do dono).
export const metadata: Metadata = {
  title: "Privacidade",
  description: "O que o Pede Aí guarda, para quê, por quanto tempo e como apagar.",
  alternates: { canonical: "/privacidade" },
};

export default function Page() {
  return <PrivacyPage />;
}
