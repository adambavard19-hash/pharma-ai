import type { ReactNode } from "react";

/**
 * Les idées dessinées en bannière (fondateur, 6 déc. 2026 : « propose-moi à chaque fois des nouvelles idées, mais en bannière,
 * que je puisse voir à quoi ça ressemble »). Maquettes fixes, aux couleurs de la vraie bannière ; produits et prix : exemples.
 */

const INK = "#0F2B26";
const GREEN = "#0E8A7B";
const MUTED = "#5B6B66";
const VIOLET = "#6B4FD8";

function Frame({ children }: { children: ReactNode }) {
  return (
    <div className="w-[256px] rounded-[24px] p-2 shadow-[0_10px_30px_rgba(10,92,70,.18)]" style={{ background: "linear-gradient(135deg,#9BE0C3,#4DB98F)" }}>
      <div className="rounded-[18px] bg-white p-2" style={{ color: INK }}>
        {children}
      </div>
    </div>
  );
}

function Drug({ children, color = GREEN }: { children: ReactNode; color?: string }) {
  return <p className="text-[9.5px] leading-[13px] font-bold tracking-[0.12em] uppercase" style={{ color }}>{children}</p>;
}

function Name({ children }: { children: ReactNode }) {
  return <p className="text-[13px] leading-[16px] font-bold">{children}</p>;
}

function Price({ price, stock, tone = "ok" }: { price?: string; stock: string; tone?: "ok" | "low" | "grey" }) {
  const colors = tone === "ok" ? { fg: "#0B7A55", bg: "#E6F6EE" } : tone === "low" ? { fg: "#B54708", bg: "#FFF1E0" } : { fg: MUTED, bg: "#F1F4F3" };
  return (
    <p className="mt-0.5 flex items-center gap-2 text-[11px] font-semibold">
      {price && <span className="text-[13px] font-bold" style={{ color: GREEN }}>{price}</span>}
      <span className="inline-flex items-center gap-1 rounded-full px-1.5" style={{ color: colors.fg, background: colors.bg }}>
        <span className="size-1.5 rounded-full" style={{ background: colors.fg }} />
        {stock}
      </span>
    </p>
  );
}

function Row({ children, divider = false, faded = false }: { children: ReactNode; divider?: boolean; faded?: boolean }) {
  return <div className={`px-1 py-1${divider ? " mt-1 border-t border-[#E3EBE8] pt-1.5" : ""}${faded ? " opacity-45" : ""}`}>{children}</div>;
}

type Idea = { code: string; title: string; text: string; banner: ReactNode; star?: boolean };

const IDEAS: Idea[] = [
  {
    code: "P1",
    star: true,
    title: "Relier les médicaments : une pathologie, 1 à 3 conseils",
    text: "Amoxicilline + prednisolone + sirop contre la toux = une infection ORL. Au lieu d'un produit par médicament, PharmaBoost reconnaît la situation et propose la routine qui couvre tout, plus le conseil n° 1 (la flore sous antibiotique).",
    banner: (
      <>
        <div className="mb-1 rounded-lg px-2 py-1" style={{ background: "#F1EEFF" }}>
          <p className="text-[9.5px] font-bold tracking-[0.12em] uppercase" style={{ color: VIOLET }}>Ordonnance reconnue</p>
          <p className="text-[12.5px] leading-[16px] font-bold">Infection ORL avec toux</p>
          <p className="text-[10.5px]" style={{ color: MUTED }}>Amoxicilline · Prednisolone · Hélicidine</p>
        </div>
        <Row>
          <Drug>Conseil n° 1 · sous antibiotique</Drug>
          <Name>LACTIBIANE ATB 10 GELULES</Name>
          <Price price="11,90 €" stock="En stock · 7" />
        </Row>
        <Row divider>
          <Drug color={VIOLET}>Routine · nez et gorge</Drug>
          <Name>Rhume et toux, 3 produits</Name>
          <p className="text-[10.5px]" style={{ color: MUTED }}>Lavage du nez · spray gorge · pastilles</p>
        </Row>
      </>
    ),
  },
  {
    code: "F2",
    title: "Un petit ⚠ quand une précaution compte",
    text: "Juste le signe à côté du nom sur la bannière fermée ; le texte se lit en ouvrant le conseil.",
    banner: (
      <Row>
        <Drug>Pour Amoxicilline Biogaran 1 g</Drug>
        <Name>
          LACTIBIANE ATB 10 GELULES <span style={{ color: "#B42318" }}>⚠</span>
        </Name>
        <Price price="11,90 €" stock="En stock · 7" />
      </Row>
    ),
  },
  {
    code: "F3",
    title: "Vendu : coché, grisé, en bas",
    text: "Le logiciel de caisse dit qu'il est vendu : la coche apparaît, la carte descend et laisse la place aux autres.",
    banner: (
      <>
        <Row>
          <Drug>Pour Zolpidem Zentiva 10 mg</Drug>
          <Name>AEQUASYAL SPRAY BUCCAL 20ML</Name>
          <Price price="12,90 €" stock="En stock · 6" />
        </Row>
        <Row divider faded>
          <Drug>Pour Amoxicilline Biogaran 1 g</Drug>
          <Name>
            LACTIBIANE ATB 10 GELULES <span style={{ color: GREEN }}>✓ Vendu</span>
          </Name>
        </Row>
      </>
    ),
  },
  {
    code: "F4",
    title: "Le stock avec sa date",
    text: "Quand le fichier de stock a plus de 3 jours : le chiffre en gris avec sa date, au lieu de « Stock à vérifier ».",
    banner: (
      <Row>
        <Drug>Pour Zolpidem Zentiva 10 mg</Drug>
        <Name>AEQUASYAL SPRAY BUCCAL 20ML</Name>
        <Price stock="6 au 2 déc." tone="grey" />
      </Row>
    ),
  },
  {
    code: "O1",
    title: "La réponse propose, un clic l'adopte",
    text: "Sous la réponse du patient, « Proposer celui-ci » : la carte passe au produit adapté, prix et stock compris.",
    banner: (
      <Row>
        <p className="text-[12px] font-semibold">La bouche est sèche surtout la nuit ?</p>
        <div className="mt-1 flex gap-1">
          <span className="rounded-full px-2 py-0.5 text-[11px] font-semibold text-white" style={{ background: GREEN }}>Oui, la nuit</span>
          <span className="rounded-full border px-2 py-0.5 text-[11px] font-semibold" style={{ borderColor: "#B9D8CE" }}>Non</span>
        </div>
        <div className="mt-1.5 rounded-lg px-2 py-1.5 text-[11.5px]" style={{ background: "#F3F7F5" }}>
          <p>→ Un gel tient plus longtemps, au coucher.</p>
          <p className="mt-0.5 font-semibold">GUM HYDRAL GEL 50ML · <span style={{ color: GREEN }}>9,50 €</span></p>
          <span className="mt-1 inline-block rounded-md px-2 py-0.5 text-[11px] font-bold text-white" style={{ background: GREEN }}>Proposer celui-ci</span>
        </div>
      </Row>
    ),
  },
  {
    code: "O3",
    title: "« Sans interaction » quand c'est vérifié",
    text: "Une pastille verte qui rassure : VIDAL ne signale aucune interaction avec les médicaments de l'ordonnance.",
    banner: (
      <Row>
        <Drug>Pour Zolpidem Zentiva 10 mg</Drug>
        <Name>AEQUASYAL SPRAY BUCCAL 20ML</Name>
        <Price price="12,90 €" stock="En stock · 6" />
        <span className="mt-1 inline-block rounded-full px-2 py-0.5 text-[10.5px] font-semibold" style={{ background: "#E6F6EE", color: "#0B7A55" }}>✓ Sans interaction avec le Zolpidem</span>
      </Row>
    ),
  },
  {
    code: "O4",
    title: "Combien pour tout le traitement",
    text: "D'après la durée de l'ordonnance et la contenance VIDAL : le pharmacien vend la bonne quantité du premier coup.",
    banner: (
      <Row>
        <Drug>Pour Amoxicilline Biogaran 1 g · 7 jours</Drug>
        <Name>LACTIBIANE ATB 10 GELULES</Name>
        <Price price="11,90 €" stock="En stock · 7" />
        <p className="mt-1 rounded-md px-2 py-0.5 text-[11px] font-semibold" style={{ background: "#F3F7F5" }}>1 boîte pour les 7 jours</p>
      </Row>
    ),
  },
];

export function IdeaBanners() {
  return (
    <div className="mt-5 grid gap-x-6 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
      {IDEAS.map((idea) => (
        <div key={idea.code} className="flex flex-col gap-2.5">
          <p className="text-[14.5px] leading-[19px] font-bold">
            <span className={`mr-1 inline-flex h-[20px] min-w-[26px] items-center justify-center rounded-full px-1 align-middle text-[11px] font-extrabold ${idea.star ? "bg-violet-600 text-white" : "bg-amber-400 text-amber-950"}`}>{idea.code}</span> {idea.title}
          </p>
          <Frame>{idea.banner}</Frame>
          <p className="max-w-[300px] text-[13px] leading-[19px] text-[#3B4B46]">{idea.text}</p>
        </div>
      ))}
    </div>
  );
}
