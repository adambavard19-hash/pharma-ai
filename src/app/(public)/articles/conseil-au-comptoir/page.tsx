import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import article from "./article.json";

/**
 * L'article de la newsletter PharmagoraPlus (envoi de février 2027 à plus de 50 000 contacts du monde de la pharmacie) :
 * une page qui ne montre QUE l'article, sans le reste du site (fondateur, 1er déc. 2026). Le texte (article.json) est le
 * même que celui du fichier Word remis à Pharmagora ; « **…** » s'écrit en gras.
 */

const DIR = "/articles/conseil-au-comptoir";

type Block =
  | { type: "lead" | "p" | "goal" | "small" | "final"; text: string }
  | { type: "h"; text: string; step?: string }
  | { type: "ul"; items: string[] }
  | { type: "img"; src: string; alt: string; caption: string };

export const metadata: Metadata = {
  title: article.title,
  description: article.subtitle,
  openGraph: { title: article.title, description: article.subtitle, type: "article", images: [{ url: `${DIR}/image-principale-grande.png`, width: 1170, height: 900 }] },
};

/** « un **probiotique** avec » → du texte avec ses passages en gras. */
function rich(text: string): ReactNode[] {
  return text.split("**").map((part, index) => (index % 2 === 1 ? <strong key={index} className="font-bold text-[#0F2F2A]">{part}</strong> : part));
}

function render(block: Block, index: number): ReactNode {
  switch (block.type) {
    case "lead":
      return (
        <p key={index} className="mt-8 border-l-4 border-[#2FB38A] pl-5 text-[20px] leading-[1.65] text-[#23332F] sm:text-[21px]">
          {rich(block.text)}
        </p>
      );
    case "h":
      return (
        <h2 key={index} className="mt-14 flex items-center gap-3 text-[27px] leading-tight font-extrabold text-[#0F2F2A] sm:text-[30px]">
          {block.step && <span className="grid size-10 shrink-0 place-items-center rounded-full bg-[#297669] text-[19px] text-white">{block.step}</span>}
          {block.text}
        </h2>
      );
    case "p":
      return (
        <p key={index} className="mt-4 text-[19px] leading-[1.7] text-[#2D403B]">
          {rich(block.text)}
        </p>
      );
    case "ul":
      return (
        <ul key={index} className="mt-4 space-y-3">
          {block.items.map((item) => (
            <li key={item} className="flex gap-3 rounded-xl bg-white px-4 py-3 text-[18.5px] leading-[1.55] text-[#2D403B] shadow-[0_1px_0_#D6E4DF]">
              <span aria-hidden="true" className="mt-[9px] size-2.5 shrink-0 rounded-full bg-[#2FB38A]" />
              <span>{rich(item)}</span>
            </li>
          ))}
        </ul>
      );
    case "img":
      return (
        <figure key={index} className="mt-8">
          <img src={`${DIR}/${block.src}`} alt={block.alt} loading="lazy" className="w-full rounded-2xl border border-[#D6E4DF] shadow-[0_12px_32px_rgba(15,47,42,0.08)]" />
          <figcaption className="mt-2.5 text-center text-[14px] text-[#5A6E69] italic">{block.caption}</figcaption>
        </figure>
      );
    case "goal":
      return (
        <p key={index} className="mt-5 rounded-2xl bg-[#E8F6F1] p-6 text-[20px] leading-[1.6] text-[#23332F] sm:text-[21px]">
          {rich(block.text)}
        </p>
      );
    case "small":
      return (
        <p key={index} className="mt-4 text-[14.5px] leading-[1.6] text-[#5A6E69]">
          {block.text}
        </p>
      );
    case "final":
      return (
        <p key={index} className="mt-8 text-center text-[23px] leading-snug font-extrabold text-[#297669] sm:text-[25px]">
          {block.text}
        </p>
      );
  }
}

export default function PharmagoraArticlePage() {
  return (
    <main className="min-h-screen bg-[#F3F8F6] text-[#0F2F2A]">
      <article className="mx-auto max-w-3xl px-5 pt-10 pb-16 sm:pt-14">
        <p className="flex items-center gap-2 text-[13px] font-bold tracking-[0.14em] text-[#297669]">
          <img src="/logo-robot.svg" alt="" className="size-7" />
          PHARMABOOST
        </p>
        <h1 className="mt-5 text-[36px] leading-[1.08] font-extrabold tracking-[-0.02em] sm:text-[48px]">{article.title}</h1>
        <p className="mt-4 text-[20px] leading-[1.5] font-medium text-[#297669]">{article.subtitle}</p>
        <img src={`${DIR}/image-principale-grande.png`} alt="PharmaBoost, le conseil au comptoir réinventé par l'IA" className="mt-8 w-full rounded-2xl shadow-[0_20px_50px_rgba(15,47,42,0.18)]" />
        {(article.blocks as Block[]).map(render)}
        <div className="mt-12 rounded-2xl bg-gradient-to-br from-[#2A7A6E] to-[#054038] p-7 text-white sm:p-9">
          <p className="text-[24px] leading-snug font-bold">{article.cta}.</p>
          <p className="mt-2 text-[16px] text-[#D8F3EA]">Une démonstration en visio, avec notre équipe.</p>
          <Link href="/decouvrir" className="mt-5 inline-flex rounded-full bg-white px-6 py-3 text-[17px] font-bold text-[#054038] hover:bg-[#E8F6F1]">
            Découvrir PharmaBoost →
          </Link>
        </div>
      </article>
    </main>
  );
}
