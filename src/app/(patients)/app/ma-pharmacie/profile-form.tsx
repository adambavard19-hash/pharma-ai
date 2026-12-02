"use client";

import { useState, useTransition } from "react";
import { saveAppProfileAction } from "@/server/actions/app-members";
import { AGE_RANGES, type AppProfile } from "@/core/patient-app/profile";
import { Card, GRAD } from "../_components/ui";

/** Le profil facultatif de l'espace : prénom, code postal, tranche d'âge, et à quoi ils servent. */
export function ProfileForm({ profile }: { profile: AppProfile }) {
  const [firstName, setFirstName] = useState(profile.firstName ?? "");
  const [postalCode, setPostalCode] = useState(profile.postalCode ?? "");
  const [ageRange, setAgeRange] = useState<string>(profile.ageRange ?? "");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const field = "mt-1 h-11 w-full rounded-xl border border-[#D7E4E0] bg-white px-3 text-[15px] outline-none focus:border-[#0E8A7B]";
  return (
    <Card data-app-profil="" className="mt-3">
      <label className="block text-[13px] font-semibold text-[#2F4A44]">
        Prénom
        <input value={firstName} onChange={(e) => setFirstName(e.target.value)} autoComplete="given-name" maxLength={40} className={field} placeholder="Facultatif" />
      </label>
      <label className="mt-3 block text-[13px] font-semibold text-[#2F4A44]">
        Code postal
        <input value={postalCode} onChange={(e) => setPostalCode(e.target.value)} autoComplete="postal-code" inputMode="numeric" maxLength={5} className={field} placeholder="Facultatif" />
      </label>
      <fieldset className="mt-3">
        <legend className="text-[13px] font-semibold text-[#2F4A44]">Âge</legend>
        <div className="mt-1.5 grid grid-cols-2 gap-2">
          {AGE_RANGES.map((range) => (
            <button
              key={range.key}
              type="button"
              onClick={() => setAgeRange(ageRange === range.key ? "" : range.key)}
              aria-pressed={ageRange === range.key}
              className={`h-10 rounded-xl border text-[13px] font-semibold ${ageRange === range.key ? "border-[#0E8A7B] bg-[#E8F3EF] text-[#0B6B5F]" : "border-[#D7E4E0] bg-white text-[#2F4A44]"}`}
            >
              {range.label}
            </button>
          ))}
        </div>
      </fieldset>
      <p className="mt-3 text-[12px] leading-[18px] text-[#6B8580]">Facultatif. Pour vous saluer par votre prénom, vous proposer les pharmacies proches et mieux connaître les personnes qui utilisent l&apos;appli. Jamais relié à vos médicaments ni à vos bilans.</p>
      {message && <p className={`mt-2 text-[13px] font-semibold ${message.ok ? "text-[#0B6B5F]" : "text-[#B42318]"}`}>{message.text}</p>}
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const result = await saveAppProfileAction({ firstName, postalCode, ageRange });
            setMessage(result.ok ? { ok: true, text: "C'est enregistré." } : { ok: false, text: result.error });
          })
        }
        className="mt-3 h-11 w-full rounded-2xl text-[14.5px] font-bold text-white disabled:opacity-50"
        style={{ background: GRAD }}
      >
        Enregistrer
      </button>
    </Card>
  );
}
