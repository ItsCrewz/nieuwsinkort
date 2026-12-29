import { verlaatBerichtPadVoorHash } from "./berichtnavigatie";
import { createPortal } from "react-dom";
import { Icon, type IconName } from "./icons";

export type NavKeuze = "vandaag" | "rubrieken" | "bewaard";
const KEUZES: [NavKeuze, string, IconName][] = [
  ["vandaag", "Vandaag", "news"],
  ["rubrieken", "Rubrieken", "grid"],
  ["bewaard", "Bewaard", "bookmark"],
];

// Gedeelde mobiele ondernavigatie: zoeken staat op elke pagina op dezelfde plek.
export default function OnderNavigatie({ actief, onKies }: { actief?: string; onKies?: (m: NavKeuze) => void }) {
  if (typeof document === "undefined") return null;
  const ga = (m: NavKeuze) => {
    if (onKies) { onKies(m); return; }
    const hash = m === "rubrieken" ? "#/rubrieken" : m === "bewaard" ? "#/bewaard" : "#/";
    if (/^\/(?:over|contact)(?:\.html|\/)?$/i.test(window.location.pathname)) window.location.href = `/${hash}`;
    else if (!verlaatBerichtPadVoorHash(hash)) window.location.hash = hash;
  };
  return createPortal(
    <nav className="zweef app modal-root" aria-label="Hoofdnavigatie">
      {KEUZES.map(([m, label, icon]) => (
        <button key={m} type="button" aria-current={actief === m ? "page" : undefined} onClick={() => ga(m)}>
          <Icon name={icon} /><span>{label}</span>
        </button>
      ))}
      <button type="button" data-zoek="" onClick={() => document.querySelector<HTMLButtonElement>(".zoek-knop")?.click()}>
        <Icon name="search" /><span>Zoek</span>
      </button>
    </nav>,
    document.body
  );
}
