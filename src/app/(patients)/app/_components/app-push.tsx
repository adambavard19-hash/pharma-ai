"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Bell } from "lucide-react";
import { Card, GRAD } from "./ui";

/**
 * Les notifications de l'appli patients (fondateur, 2 déc. 2026). La permission n'est JAMAIS demandée au démarrage : c'est
 * l'encart « Activer les notifications » de Mon espace qui le fait. Une fois acceptées, le jeton du téléphone est redonné au
 * serveur à chaque ouverture (Apple peut le changer, et l'espace connecté s'y rattache) ; toucher une notification ouvre son écran.
 */
type Listener = { remove: () => Promise<void> };
type PushPlugin = {
  checkPermissions: () => Promise<{ receive: string }>;
  requestPermissions: () => Promise<{ receive: string }>;
  register: () => Promise<void>;
  addListener: (event: string, callback: (data: never) => void) => Promise<Listener>;
};

function pushPlugin(): PushPlugin | null {
  if (typeof window === "undefined" || !/PharmaBoostPatients/.test(navigator.userAgent)) return null;
  return (window as unknown as { Capacitor?: { Plugins?: { PushNotifications?: PushPlugin } } }).Capacitor?.Plugins?.PushNotifications ?? null;
}

function sendToken(token: string) {
  void fetch("/api/public/appli/notifications", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token, environment: "production" }) }).catch(() => undefined);
}

export function AppPushListener() {
  useEffect(() => {
    const push = pushPlugin();
    if (!push) return;
    const listeners = [
      push.addListener("registration", ((token: { value: string }) => sendToken(token.value)) as (data: never) => void),
      push.addListener("pushNotificationActionPerformed", ((action: { notification?: { data?: { url?: unknown } } }) => {
        const url = action.notification?.data?.url;
        if (typeof url === "string" && /^\/app(\/|$|\?)/.test(url)) window.location.assign(url);
      }) as (data: never) => void),
    ];
    void push.checkPermissions().then((status) => (status.receive === "granted" ? push.register() : undefined)).catch(() => undefined);
    return () => {
      for (const listener of listeners) void listener.then((handle) => handle.remove()).catch(() => undefined);
    };
  }, []);
  return null;
}

const noop = () => () => undefined;

/** L'encart de Mon espace : dans l'appli seulement, tant que les notifications ne sont pas acceptées. */
export function AppPushCard() {
  const native = useSyncExternalStore(noop, () => pushPlugin() !== null, () => false);
  const [state, setState] = useState<"unknown" | "granted" | "denied" | "prompt">("unknown");
  useEffect(() => {
    const push = pushPlugin();
    if (!push) return;
    void push.checkPermissions().then((status) => setState(status.receive === "granted" ? "granted" : status.receive === "denied" ? "denied" : "prompt")).catch(() => undefined);
  }, []);
  if (!native || state === "unknown" || state === "granted") return null;
  return (
    <Card data-app-notifications="" className="mt-3">
      <p className="flex items-center gap-2 text-[15px] font-bold">
        <Bell className="size-5 text-[#0E8A7B]" aria-hidden="true" /> Les rappels de PharmaBoost
      </p>
      <p className="mt-1 text-[13px] leading-5 text-[#4B6A62]">Un petit mot de temps en temps : penser à scanner un médicament, ajouter sa prise de sang, les nouvelles offres de votre pharmacie.</p>
      {state === "denied" ? (
        <p className="mt-3 rounded-2xl bg-[#F3F8F6] px-3 py-2 text-[12.5px] text-[#4B6A62]">Les notifications sont coupées : Réglages de l&apos;iPhone › PharmaBoost › Notifications.</p>
      ) : (
        <button
          type="button"
          onClick={() => {
            const push = pushPlugin();
            if (!push) return;
            void push
              .requestPermissions()
              .then((status) => {
                if (status.receive === "granted") {
                  setState("granted");
                  return push.register();
                }
                setState("denied");
              })
              .catch(() => undefined);
          }}
          className="mt-3 h-11 w-full rounded-2xl text-[14.5px] font-bold text-white"
          style={{ background: GRAD }}
        >
          Activer les notifications
        </button>
      )}
    </Card>
  );
}
