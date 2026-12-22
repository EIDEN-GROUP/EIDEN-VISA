import { useEffect } from "react";
import { useLangue } from "../i18n";
import { definirSeo } from "../lib/seo";

interface BlogCardData {
  slug: string;
  title: string;
  excerpt: string;
  category: string;
  image: string;
  readingTime: string;
}

const cards: BlogCardData[] = [
  {
    slug: "/blog/suivi-demande-visa-maroc",
    title: "Suivi de demande de visa au Maroc : France et Espagne",
    excerpt:
      "Où suivre un dossier France ou Espagne, ce que chaque statut veut dire et quoi faire si le délai est dépassé.",
    category: "Suivi",
    image: "/images/optimized/blog-suivi-demande-visa-maroc.webp",
    readingTime: "8 min",
  },
  {
    slug: "/blog/remplir-formulaire-france-visas",
    title: "Formulaire France-Visas : le remplir sans erreur",
    excerpt:
      "Créer le compte, choisir le bon visa, remplir chaque champ et corriger une erreur avant le rendez-vous.",
    category: "Formulaire",
    image: "/images/optimized/blog-remplir-formulaire-france-visas.webp",
    readingTime: "8 min",
  },
  {
    slug: "/blog/visa-etudiant-france-maroc",
    title: "Visa étudiant France depuis le Maroc : étapes 2027",
    excerpt:
      "De Campus France au visa : les étapes, les ressources à justifier et les démarches après l’arrivée.",
    category: "Études",
    image: "/images/optimized/blog-visa-etudiant-france-maroc.webp",
    readingTime: "8 min",
  },
  {
    slug: "/blog/visa-conjoint-regroupement-familial-france-maroc",
    title: "Visa conjoint et regroupement familial France Maroc",
    excerpt:
      "Conjoint de Français ou regroupement familial : deux démarches différentes, leurs conditions et leurs pièces.",
    category: "Famille",
    image: "/images/optimized/blog-visa-conjoint-regroupement-familial-france-maroc.webp",
    readingTime: "8 min",
  },
  {
    slug: "/blog/assurance-voyage-visa-schengen-maroc",
    title: "Assurance voyage visa Schengen : garanties et attestation",
    excerpt:
      "Couverture de 30 000 €, dates, pays et attestation : ce qu’il faut vérifier avant de payer.",
    category: "Assurance",
    image: "/images/optimized/blog-assurance-voyage-visa-schengen-maroc.webp",
    readingTime: "7 min",
  },
  {
    slug: "/blog/duree-visa-schengen-90-180-jours-ees",
    title: "Validité et durée du visa Schengen : 90/180 jours et EES",
    excerpt:
      "Lire sa vignette, compter les 90 jours sur 180 et comprendre le contrôle aux frontières.",
    category: "Séjour",
    image: "/images/optimized/blog-duree-visa-schengen-90-180-jours-ees.webp",
    readingTime: "8 min",
  },
  {
    slug: "/blog/dossier-visa-schengen-maroc-releve-bancaire",
    title: "Relevé bancaire pour visa Schengen au Maroc : mois, montants et garant",
    excerpt:
      "Un relevé bancaire ne suffit pas à lui seul. Comprenez comment présenter vos ressources, votre situation au Maroc et le motif du voyage dans un dossier cohérent.",
    category: "Dossier",
    image: "/images/optimized/blog-dossier-visa-schengen-maroc-releve-bancaire.webp",
    readingTime: "5 min",
  },
  {
    slug: "/blog/refus-visa-schengen-maroc-motifs-recours",
    title: "Refus visa Schengen : motifs 1 à 17 et recours",
    excerpt:
      "Lisez la décision, vérifiez le délai de recours applicable et choisissez entre contester et déposer un dossier corrigé.",
    category: "Refus",
    image: "/images/optimized/blog-refus-visa-schengen-maroc-motifs-recours.webp",
    readingTime: "6 min",
  },
  {
    slug: "/blog/recruter-salarie-marocain-autorisation-travail",
    title: "Recruter un salarié marocain en France : contrat, autorisation et visa",
    excerpt:
      "Repères pour l’employeur : vérifier le titre requis, déposer une demande si nécessaire et préparer un dossier de recrutement cohérent.",
    category: "Recrutement",
    image: "/images/optimized/blog-recruter-salarie-marocain-autorisation-travail.webp",
    readingTime: "7 min",
  },
  {
    slug: "/blog/rendez-vous-tlscontact-bls-agadir-2026",
    title: "TLScontact ou BLS à Agadir : quel centre choisir ?",
    excerpt:
      "France ou Espagne : comparez la résidence, le rendez-vous et le suivi pour vous adresser au bon centre.",
    category: "Rendez-vous",
    image: "/images/blog-rendez-vous-tlscontact-bls-agadir-2026.webp",
    readingTime: "8 min",
  },
];

export function BlogPage() {
  const { langue } = useLangue();
  const estArabe = langue === "ar";

  useEffect(() => {
    const url = "https://visa.eiden-group.com/images/optimized/blog-banniere-eiden-visa.webp";
    definirSeo({
      titre: "Guides visa France et Schengen depuis le Maroc | EIDEN Visa",
      description:
        "Guides pratiques pour préparer un dossier visa depuis le Maroc, comprendre un refus et vérifier les démarches officielles.",
      url: "/blog",
    });
    const og = document.querySelector('meta[property="og:image"]');
    if (og) og.setAttribute("content", url);
    const tw = document.querySelector('meta[name="twitter:image"]');
    if (tw) tw.setAttribute("content", url);
  }, []);

  return (
    <div className="bg-cream font-sans text-ink">
      <main id="contenu" className="relative overflow-x-clip">
        <section className="relative isolate overflow-hidden bg-[#0d0c0e] text-white">
          <img
            src="/images/optimized/blog-banniere-eiden-visa.webp"
            alt="Blog EIDEN Visa : guides visa Schengen depuis le Maroc"
            width={1800}
            height={1014}
            className="absolute inset-0 w-full h-full object-cover -z-10 opacity-60"
            loading="eager"
          />
          <div className="absolute inset-0 bg-[#0d0c0e]/55 -z-9" />
          <div className="container-page relative flex min-h-[280px] items-end pt-40 pb-12">
            <div className="max-w-[720px]">
              <p className="eyebrow text-white/90">EIDEN Visa - Blog</p>
              <h1 className="mt-3 font-serif text-[clamp(2.2rem,3.8vw,3.4rem)] leading-tight">
                {estArabe
                  ? "أدلة تأشيرة فرنسا وشنغن من المغرب"
                  : "Guides visa France et Schengen depuis le Maroc"}
              </h1>
              <p className="mt-4 max-w-[60ch] text-[15px] leading-relaxed text-white/85">
                {estArabe
                  ? "أدلة عملية لإعداد ملفك وفهم رفض التأشيرة وتنظيم الموعد من المغرب (المقالات بالفرنسية مع ملخص بالعربية). السلطة القنصلية وحدها تقرر منح التأشيرة."
                  : "Des guides pratiques pour préparer votre dossier, comprendre un refus de visa et organiser un rendez-vous depuis le Maroc. Nos articles expliquent les démarches et leurs limites : seule l’autorité consulaire décide de délivrer un visa."}
              </p>
            </div>
          </div>
        </section>

        <section className="container-page py-14">
          <ul className="blog-grid">
            {cards.map((card) => (
              <li key={card.slug}>
                <a
                  href={card.slug.endsWith("/") ? card.slug : `${card.slug}/`}
                  className="blog-card"
                >
                  <div className="blog-card-image-wrap">
                    <img
                      src={card.image}
                      alt={card.title}
                      width={1200}
                      height={675}
                      className="blog-card-image"
                      loading="lazy"
                    />
                  </div>
                  <div className="blog-card-body">
                    <div className="blog-card-meta">
                      <span className="blog-card-category">{card.category}</span>
                      <span className="blog-card-reading">{card.readingTime}</span>
                    </div>
                    <h2 className="blog-card-title" lang="fr" dir="ltr">
                      {card.title}
                    </h2>
                    <p className="blog-card-excerpt" lang="fr" dir="ltr">
                      {card.excerpt}
                    </p>
                    <span className="blog-card-cta">
                      {estArabe ? "قراءة الدليل ←" : "Lire le guide →"}
                    </span>
                  </div>
                </a>
              </li>
            ))}
          </ul>
        </section>
      </main>
    </div>
  );
}
