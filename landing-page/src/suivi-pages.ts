// Pages statiques (`public/**`) : même consentement et même suivi que l'app React.
// Compilé en `/suivi-pages.js` (nom fixe, voir `vite.config.ts`).
import { choisirConsentement, initialiserSuivi, lirePreferences } from "./lib/suivi";

const TEXTES =
  document.documentElement.lang === "ar"
    ? {
        titre: "نحترم خصوصيتكم",
        texte:
          "نستعمل ملفات تعريف الارتباط لقياس الزيارات وتحسين تجربتكم. يُحفظ اختياركم لمدة 12 شهراً.",
        plus: "معرفة المزيد",
        accepter: "قبول الكل",
        refuser: "رفض الكل",
      }
    : {
        titre: "Nous respectons votre vie privée",
        texte:
          "Nous utilisons des cookies pour mesurer les visites et améliorer votre expérience. Votre choix est conservé 12 mois.",
        plus: "En savoir plus",
        accepter: "Tout accepter",
        refuser: "Tout refuser",
      };

function afficherBandeau(): void {
  if (document.querySelector(".bandeau-cookies")) return;
  const bandeau = document.createElement("div");
  bandeau.className = "bandeau-cookies";
  bandeau.setAttribute("role", "dialog");
  bandeau.setAttribute("aria-label", TEXTES.titre);
  bandeau.innerHTML = `
    <p class="bandeau-titre">${TEXTES.titre}</p>
    <p>${TEXTES.texte} <a href="/cookies">${TEXTES.plus}</a></p>
    <div>
      <button type="button" data-choix="accepte" data-sans-suivi>${TEXTES.accepter}</button>
      <button type="button" data-choix="refuse" data-sans-suivi>${TEXTES.refuser}</button>
    </div>`;
  bandeau.addEventListener("click", (e) => {
    const choix = (e.target as HTMLElement).dataset.choix;
    if (choix !== "accepte" && choix !== "refuse") return;
    choisirConsentement(choix);
    bandeau.remove();
  });
  document.body.append(bandeau);
}

initialiserSuivi();
if (lirePreferences() === null) afficherBandeau();
document.querySelector("[data-cookies]")?.addEventListener("click", afficherBandeau);
