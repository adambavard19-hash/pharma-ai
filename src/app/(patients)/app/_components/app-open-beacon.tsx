"use client";

import { useEffect } from "react";

/**
 * Dans l'appli de l'App Store seulement : une fois par ouverture, l'appli dit au serveur qu'elle a été ouverte, avec un
 * identifiant tiré au hasard à la première ouverture et gardé sur le téléphone. C'est le compteur « Téléchargements » de la console.
 */
export function AppOpenBeacon() {
  useEffect(() => {
    if (!/PharmaBoostPatients/.test(navigator.userAgent)) return;
    let id: string | null = null;
    try {
      if (sessionStorage.getItem("pb-appli-ouverte")) return;
      sessionStorage.setItem("pb-appli-ouverte", "1");
      id = localStorage.getItem("pb-appli-id");
      if (!id) {
        id = crypto.randomUUID();
        localStorage.setItem("pb-appli-id", id);
      }
    } catch {
      return;
    }
    fetch("/api/public/appli", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id }), keepalive: true }).catch(() => {});
  }, []);
  return null;
}
