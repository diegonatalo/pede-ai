"use client";

import { useCallback, useEffect, useState } from "react";
import { useApi } from "@/hooks/use-restaurant";
import type { Api } from "@/lib/api-client";
import { decodeBase64Url } from "@/lib/push";
import type { StaffRole } from "@/types/domain";

/**
 * Estado dos avisos neste aparelho:
 * `unsupported` (navegador sem Web Push), `needs-shortcut` (iPhone ou iPad com a página aberta
 * no navegador: lá os avisos só existem no atalho da tela de início),
 * `unavailable` (o servidor não tem as chaves), `denied` (a pessoa bloqueou), `off`, `on`.
 */
export type PushState = "loading" | "unsupported" | "needs-shortcut" | "unavailable" | "denied" | "off" | "on" | "busy";

const supported = () =>
  typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

/** iPhone ou iPad fora do atalho da tela de início. O iPad se apresenta como Mac, mas tem tela de toque. */
const needsShortcut = () => {
  const { userAgent, maxTouchPoints } = navigator;
  const ios = /iPhone|iPad|iPod/.test(userAgent) || (userAgent.includes("Macintosh") && maxTouchPoints > 1);
  return ios && !("standalone" in navigator && navigator.standalone === true);
};

/** A inscrição que este navegador guarda, se houver. */
const currentSubscription = async () => {
  const registration = await navigator.serviceWorker.getRegistration("/");
  return registration?.pushManager.getSubscription();
};

/** Endereço de avisos deste navegador, se houver. Nunca lança: sem ele, o servidor só não o poupa. */
export const currentPushEndpoint = async (): Promise<string | undefined> => {
  if (!supported()) return undefined;
  return currentSubscription().then((subscription) => subscription?.endpoint, () => undefined);
};

/**
 * Tira a inscrição deste aparelho do servidor e do navegador (desligar os avisos, sair da tela).
 * Sem rede, a do navegador sai mesmo assim: o endereço deixa de valer, e o servidor o apaga no
 * próximo envio. Nunca lança, para não prender quem está saindo.
 */
export const releasePush = async (apiRequest: Api, role: StaffRole) => {
  if (!supported()) return;
  try {
    const subscription = await currentSubscription();
    if (!subscription) return;
    await apiRequest(`/api/staff/push?role=${role}`, { method: "DELETE", body: { endpoint: subscription.endpoint } });
    await subscription.unsubscribe();
  } catch (error) {
    console.error("pede-ai: não deu para desligar os avisos deste aparelho", error);
  }
};

/** Liga e desliga os avisos da equipe neste aparelho (só no navegador). */
export const usePush = (role: StaffRole) => {
  const apiRequest = useApi();
  const [state, setState] = useState<PushState>("loading");
  const [publicKey, setPublicKey] = useState<string | null>(null);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    void (async () => {
      const missing = !supported() && (needsShortcut() ? "needs-shortcut" : "unsupported");
      if (missing === "unsupported") return active && setState(missing);
      const config = await apiRequest<{ publicKey: string | null }>(`/api/staff/push?role=${role}`);
      if (!active) return;
      // sem as chaves no servidor, o atalho também não receberia avisos
      if (!config.ok || !config.data.publicKey) return setState("unavailable");
      if (missing) return setState(missing);
      setPublicKey(config.data.publicKey);
      if (Notification.permission === "denied") return setState("denied");
      const subscription = await currentSubscription();
      if (!subscription) return active && setState("off");
      // a inscrição pode ser de quem usou o aparelho antes: só o servidor sabe de quem ela é
      const check = await apiRequest<{ subscribed: boolean }>(`/api/staff/push/check?role=${role}`, {
        method: "POST",
        body: { endpoint: subscription.endpoint },
      });
      if (active) setState(!check.ok || check.data.subscribed ? "on" : "off");
    })();
    return () => {
      active = false;
    };
  }, [apiRequest, role]);

  const enable = useCallback(async () => {
    if (!publicKey) return;
    setState("busy");
    setMessage("");
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") return setState(permission === "denied" ? "denied" : "off");
      const registration = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: decodeBase64Url(publicKey),
      });
      const saved = await apiRequest(`/api/staff/push?role=${role}`, {
        method: "POST",
        body: { subscription: subscription.toJSON() },
      });
      if (!saved.ok) {
        await subscription.unsubscribe();
        setMessage(saved.message);
        return setState("off");
      }
      setState("on");
    } catch {
      setMessage("Não deu para ligar os avisos neste aparelho.");
      setState("off");
    }
  }, [apiRequest, publicKey, role]);

  const disable = useCallback(async () => {
    setState("busy");
    await releasePush(apiRequest, role);
    setState("off");
  }, [apiRequest, role]);

  return { state, message, enable, disable };
};
